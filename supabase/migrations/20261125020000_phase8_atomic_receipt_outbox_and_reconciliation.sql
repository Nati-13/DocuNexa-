-- ==============================================================================
-- DocuNexa 2.0 — Phase 8 Group 6: Transactional Receipt Outbox & Reconciliation
-- Additive Migration ONLY (Not applied to staging or production)
-- ==============================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- 1. Transactional Helper: Enqueue receipt issuance job inside confirmation TX
CREATE OR REPLACE FUNCTION public.enqueue_receipt_issuance_job_tx(
  p_order_id TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_order RECORD;
BEGIN
  IF p_order_id IS NULL OR length(trim(p_order_id)) = 0 THEN
    RETURN false;
  END IF;

  SELECT order_id, user_id, status, confirmed_at, payment_amount_usdt
  INTO v_order
  FROM public.payment_orders
  WHERE order_id = p_order_id;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- Only confirmed, non-zero cash orders qualify for receipt issuance jobs
  IF v_order.status <> 'confirmed' OR v_order.confirmed_at IS NULL THEN
    RETURN false;
  END IF;

  IF COALESCE(v_order.payment_amount_usdt, 0) <= 0 THEN
    RETURN false;
  END IF;

  IF EXISTS (SELECT 1 FROM public.payment_receipts WHERE order_id = v_order.order_id) THEN
    RETURN false;
  END IF;

  INSERT INTO public.receipt_issuance_jobs (
    order_id,
    user_id,
    status,
    next_retry_at
  )
  VALUES (
    v_order.order_id,
    v_order.user_id,
    'pending',
    timezone('utc'::text, now())
  )
  ON CONFLICT (order_id) DO NOTHING;

  RETURN true;
END;
$$;

-- 2. Bounded, Concurrency-Safe Reconciliation Sweep for Missing Receipt Jobs
CREATE OR REPLACE FUNCTION public.reconcile_missing_receipt_issuance_jobs(
  p_lookback_hours INTEGER DEFAULT 168,
  p_batch_size INTEGER DEFAULT 50
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
  v_hours INTEGER := GREATEST(1, LEAST(COALESCE(p_lookback_hours, 168), 8760));
  v_limit INTEGER := GREATEST(1, LEAST(COALESCE(p_batch_size, 50), 100));
  v_cutoff TIMESTAMPTZ := v_now - make_interval(hours => v_hours);
  v_recovered_ids TEXT[] := ARRAY[]::TEXT[];
BEGIN
  WITH missing_orders AS (
    SELECT po.order_id, po.user_id
    FROM public.payment_orders po
    WHERE po.status = 'confirmed'
      AND po.confirmed_at IS NOT NULL
      AND po.confirmed_at >= v_cutoff
      AND COALESCE(po.payment_amount_usdt, 0) > 0
      AND NOT EXISTS (
        SELECT 1 FROM public.payment_receipts pr WHERE pr.order_id = po.order_id
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.receipt_issuance_jobs rij WHERE rij.order_id = po.order_id
      )
    ORDER BY po.confirmed_at ASC
    LIMIT v_limit
    FOR UPDATE OF po SKIP LOCKED
  ),
  inserted AS (
    INSERT INTO public.receipt_issuance_jobs (
      order_id,
      user_id,
      status,
      next_retry_at
    )
    SELECT mo.order_id, mo.user_id, 'pending', v_now
    FROM missing_orders mo
    ON CONFLICT (order_id) DO NOTHING
    RETURNING order_id
  )
  SELECT COALESCE(array_agg(order_id), ARRAY[]::TEXT[])
  INTO v_recovered_ids
  FROM inserted;

  RETURN jsonb_build_object(
    'recovered_count', COALESCE(array_length(v_recovered_ids, 1), 0),
    'order_ids', to_jsonb(v_recovered_ids)
  );
END;
$$;

-- 3. Upgrade public.confirm_payment_order to transactionally enqueue receipt_issuance_jobs
--    (Preserves all existing validation, coupon, replay, and entitlement logic;
--     confirm_polygon_usdt_payment_atomic delegates to this RPC inside the same TX.)
CREATE OR REPLACE FUNCTION public.confirm_payment_order(
  p_order_id TEXT,
  p_bybit_deposit_id TEXT,
  p_tx_id TEXT,
  p_block_hash TEXT DEFAULT NULL,
  p_confirmations INTEGER DEFAULT NULL,
  p_received_amount NUMERIC(18, 6) DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
  v_order RECORD;
  v_profile RECORD;
  v_coupon RECORD;
  v_user_redemptions_count INTEGER;
  v_unique_users_count INTEGER;
  v_is_new_unique_user BOOLEAN := false;
  v_should_deactivate BOOLEAN := false;
  v_target_plan TEXT;
  v_purchased_plan TEXT;
  v_duration_days INT;
  v_expires_at TIMESTAMPTZ;
  v_start_at TIMESTAMPTZ;
  v_clean_tx_id TEXT := NULLIF(trim(p_tx_id), '');
  v_clean_bybit_deposit_id TEXT := NULLIF(trim(p_bybit_deposit_id), '');
  v_is_lifetime BOOLEAN := false;
  v_is_active_pro BOOLEAN := false;
  v_is_purchased_pro BOOLEAN := false;
  v_final_is_lifetime BOOLEAN := false;
BEGIN
  SELECT * INTO v_order
  FROM public.payment_orders
  WHERE order_id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Payment order not found',
      'code', 'NOT_FOUND'
    );
  END IF;

  SELECT * INTO v_profile
  FROM public.profiles
  WHERE id = v_order.user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Customer profile not found for user ' || v_order.user_id,
      'code', 'PROFILE_NOT_FOUND'
    );
  END IF;

  IF v_order.status = 'confirmed' THEN
    IF v_clean_tx_id IS NOT NULL
       AND v_order.tx_id IS NOT NULL
       AND lower(trim(v_order.tx_id)) <> lower(v_clean_tx_id) THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Order is already confirmed with a conflicting transaction ID: ' || v_order.tx_id,
        'code', 'CONFLICTING_TX_ID'
      );
    END IF;

    IF v_clean_bybit_deposit_id IS NOT NULL
       AND v_order.bybit_deposit_id IS NOT NULL
       AND v_order.bybit_deposit_id <> v_clean_bybit_deposit_id THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Order is already confirmed with a conflicting Bybit deposit ID: ' || v_order.bybit_deposit_id,
        'code', 'CONFLICTING_DEPOSIT_ID'
      );
    END IF;

    PERFORM public.enqueue_receipt_issuance_job_tx(v_order.order_id);

    RETURN jsonb_build_object(
      'success', true,
      'already_confirmed', true,
      'order_id', p_order_id,
      'status', 'confirmed',
      'confirmed_at', v_order.confirmed_at,
      'user_id', v_order.user_id,
      'plan', v_profile.plan,
      'subscription_expires_at', v_profile.subscription_expires_at,
      'is_lifetime_ad_free', v_profile.is_lifetime_ad_free,
      'message', 'Payment order was previously confirmed with identical details.'
    );
  END IF;

  IF v_clean_tx_id IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.payment_orders
      WHERE id <> v_order.id
        AND status = 'confirmed'
        AND network = v_order.network
        AND lower(trim(tx_id)) = lower(v_clean_tx_id)
    ) THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Transaction ID already consumed by another confirmed order on network ' || v_order.network || '.',
        'code', 'TRANSACTION_ALREADY_CONSUMED'
      );
    END IF;
  END IF;

  IF v_clean_bybit_deposit_id IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.payment_orders
      WHERE id <> v_order.id
        AND bybit_deposit_id = v_clean_bybit_deposit_id
    ) THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Bybit deposit ID already associated with another order.',
        'code', 'BYBIT_DEPOSIT_ALREADY_CONSUMED'
      );
    END IF;
  END IF;

  v_purchased_plan := lower(COALESCE(v_order.plan_id, v_order.product, 'ad_free'));

  IF v_purchased_plan = 'free' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Free orders cannot be confirmed through payment confirmation RPC.',
      'code', 'INVALID_FREE_ORDER'
    );
  END IF;

  IF v_order.coupon_id IS NOT NULL THEN
    SELECT * INTO v_coupon
    FROM public.coupons
    WHERE id = v_order.coupon_id
    FOR UPDATE;

    IF FOUND THEN
      IF v_coupon.applicable_plan_ids IS NOT NULL AND array_length(v_coupon.applicable_plan_ids, 1) > 0 THEN
        IF NOT (v_purchased_plan = ANY(v_coupon.applicable_plan_ids)) THEN
          RETURN jsonb_build_object(
            'success', false,
            'error', 'Coupon is not valid for the purchased plan (' || v_purchased_plan || ').',
            'code', 'COUPON_NOT_VALID_FOR_PLAN'
          );
        END IF;
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM public.coupon_redemptions WHERE payment_order_id = v_order.id
      ) THEN
        IF v_coupon.max_redemptions IS NOT NULL AND v_coupon.redemption_count >= v_coupon.max_redemptions THEN
          UPDATE public.payment_orders
          SET status = 'detected',
              detected_at = COALESCE(detected_at, v_now),
              bybit_deposit_id = COALESCE(v_clean_bybit_deposit_id, bybit_deposit_id),
              tx_id = COALESCE(v_clean_tx_id, tx_id),
              block_hash = COALESCE(p_block_hash, block_hash),
              confirmations = COALESCE(p_confirmations, confirmations),
              received_amount = COALESCE(p_received_amount, received_amount, payment_amount_usdt),
              failure_reason = 'Coupon maximum redemptions reached; routed to manual review',
              updated_at = v_now
          WHERE id = v_order.id;

          RETURN jsonb_build_object(
            'success', false,
            'error', 'Coupon maximum redemptions reached. Payment evidence preserved for manual review.',
            'code', 'COUPON_LIMIT_REACHED',
            'routed_to_manual_review', true
          );
        END IF;

        SELECT count(*) INTO v_user_redemptions_count
        FROM public.coupon_redemptions
        WHERE coupon_id = v_order.coupon_id AND user_id = v_order.user_id;

        IF v_user_redemptions_count >= v_coupon.max_redemptions_per_user THEN
          UPDATE public.payment_orders
          SET status = 'detected',
              detected_at = COALESCE(detected_at, v_now),
              bybit_deposit_id = COALESCE(v_clean_bybit_deposit_id, bybit_deposit_id),
              tx_id = COALESCE(v_clean_tx_id, tx_id),
              block_hash = COALESCE(p_block_hash, block_hash),
              confirmations = COALESCE(p_confirmations, confirmations),
              received_amount = COALESCE(p_received_amount, received_amount, payment_amount_usdt),
              failure_reason = 'User maximum redemptions reached for this coupon; routed to manual review',
              updated_at = v_now
          WHERE id = v_order.id;

          RETURN jsonb_build_object(
            'success', false,
            'error', 'User maximum redemptions reached for this coupon. Payment evidence preserved for manual review.',
            'code', 'USER_COUPON_LIMIT_REACHED',
            'routed_to_manual_review', true
          );
        END IF;

        v_is_new_unique_user := NOT EXISTS (
          SELECT 1 FROM public.coupon_redemptions
          WHERE coupon_id = v_order.coupon_id AND user_id = v_order.user_id
        );

        IF v_is_new_unique_user AND v_coupon.max_unique_users IS NOT NULL THEN
          SELECT count(DISTINCT user_id) INTO v_unique_users_count
          FROM public.coupon_redemptions
          WHERE coupon_id = v_order.coupon_id;

          IF v_unique_users_count >= v_coupon.max_unique_users THEN
            UPDATE public.payment_orders
            SET status = 'detected',
                detected_at = COALESCE(detected_at, v_now),
                bybit_deposit_id = COALESCE(v_clean_bybit_deposit_id, bybit_deposit_id),
                tx_id = COALESCE(v_clean_tx_id, tx_id),
                block_hash = COALESCE(p_block_hash, block_hash),
                confirmations = COALESCE(p_confirmations, confirmations),
                received_amount = COALESCE(p_received_amount, received_amount, payment_amount_usdt),
                failure_reason = 'Coupon unique user capacity exhausted; routed to manual review',
                updated_at = v_now
            WHERE id = v_order.id;

            RETURN jsonb_build_object(
              'success', false,
              'error', 'Coupon unique user capacity has been exhausted. Payment evidence preserved for manual review.',
              'code', 'COUPON_CAPACITY_EXHAUSTED',
              'routed_to_manual_review', true
            );
          END IF;
        END IF;

        INSERT INTO public.coupon_redemptions (
          coupon_id,
          user_id,
          payment_order_id,
          discount_amount_usdt,
          redeemed_at
        )
        VALUES (
          v_order.coupon_id,
          v_order.user_id,
          v_order.id,
          COALESCE(v_order.discount_amount_usdt, 0),
          v_now
        )
        ON CONFLICT (payment_order_id) DO NOTHING;

        SELECT count(DISTINCT user_id) INTO v_unique_users_count
        FROM public.coupon_redemptions
        WHERE coupon_id = v_order.coupon_id;

        v_should_deactivate := (
          (v_coupon.max_redemptions IS NOT NULL AND (v_coupon.redemption_count + 1) >= v_coupon.max_redemptions)
          OR
          (v_coupon.max_unique_users IS NOT NULL AND v_unique_users_count >= v_coupon.max_unique_users)
        );

        UPDATE public.coupons
        SET redemption_count = redemption_count + 1,
            active = CASE WHEN v_should_deactivate THEN false ELSE active END,
            updated_at = v_now
        WHERE id = v_order.coupon_id;
      END IF;
    END IF;
  END IF;

  v_duration_days := v_order.subscription_duration_days;
  IF v_duration_days IS NULL OR v_duration_days = 0 THEN
    CASE v_purchased_plan
      WHEN 'weekly', 'weekly_pro' THEN v_duration_days := 7;
      WHEN 'monthly', 'monthly_pro' THEN v_duration_days := 30;
      WHEN 'yearly', 'yearly_pro' THEN v_duration_days := 365;
      WHEN 'ad_free' THEN v_duration_days := 0;
      ELSE v_duration_days := NULL;
    END CASE;
  END IF;

  IF v_purchased_plan NOT IN ('weekly', 'weekly_pro', 'monthly', 'monthly_pro', 'yearly', 'yearly_pro', 'ad_free') THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Unrecognized plan identifier: ' || COALESCE(v_purchased_plan, '<null>'),
      'code', 'UNKNOWN_PLAN'
    );
  END IF;

  v_is_purchased_pro := v_purchased_plan IN ('weekly_pro', 'monthly_pro', 'yearly_pro');
  v_is_active_pro := v_profile.plan IN ('weekly_pro', 'monthly_pro', 'yearly_pro')
                     AND v_profile.subscription_expires_at IS NOT NULL
                     AND v_profile.subscription_expires_at > v_now;

  v_is_lifetime := COALESCE(v_profile.is_lifetime_ad_free, false)
                   OR v_profile.plan = 'ad_free'
                   OR v_purchased_plan = 'ad_free';

  IF v_is_active_pro AND NOT v_is_purchased_pro THEN
    v_target_plan := v_profile.plan;
  ELSE
    v_target_plan := v_purchased_plan;
  END IF;

  IF v_target_plan = 'ad_free' THEN
    v_expires_at := NULL;
    v_start_at := COALESCE(v_profile.subscription_started_at, v_now);
  ELSIF v_duration_days > 0 THEN
    IF v_profile.subscription_expires_at IS NOT NULL AND v_profile.subscription_expires_at > v_now THEN
      v_expires_at := v_profile.subscription_expires_at + (v_duration_days || ' days')::interval;
      v_start_at := COALESCE(v_profile.subscription_started_at, v_now);
    ELSE
      v_expires_at := v_now + (v_duration_days || ' days')::interval;
      v_start_at := v_now;
    END IF;
  ELSE
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Unable to resolve valid entitlement for plan "' || v_target_plan || '".',
      'code', 'INVALID_ENTITLEMENT_RESOLUTION'
    );
  END IF;

  UPDATE public.payment_orders
  SET status = 'confirmed',
      confirmed_at = v_now,
      bybit_deposit_id = COALESCE(v_clean_bybit_deposit_id, bybit_deposit_id),
      tx_id = COALESCE(v_clean_tx_id, tx_id),
      block_hash = COALESCE(p_block_hash, block_hash),
      confirmations = COALESCE(p_confirmations, confirmations),
      received_amount = COALESCE(p_received_amount, received_amount, payment_amount_usdt),
      failure_reason = NULL,
      updated_at = v_now
  WHERE id = v_order.id;

  v_final_is_lifetime := CASE WHEN v_is_lifetime THEN true ELSE v_profile.is_lifetime_ad_free END;

  UPDATE public.profiles
  SET plan = v_target_plan,
      is_lifetime_ad_free = v_final_is_lifetime,
      subscription_started_at = v_start_at,
      subscription_expires_at = v_expires_at,
      updated_at = v_now
  WHERE id = v_order.user_id;

  -- Transactional outbox enqueue: commits or rolls back atomically with payment confirmation
  PERFORM public.enqueue_receipt_issuance_job_tx(v_order.order_id);

  RETURN jsonb_build_object(
    'success', true,
    'already_confirmed', false,
    'order_id', p_order_id,
    'status', 'confirmed',
    'confirmed_at', v_now,
    'user_id', v_order.user_id,
    'plan', v_target_plan,
    'is_lifetime_ad_free', v_final_is_lifetime,
    'subscription_expires_at', v_expires_at
  );
END;
$$;

-- 4. Upgrade public.admin_approve_payment_atomic to transactionally enqueue receipt_issuance_jobs
CREATE OR REPLACE FUNCTION public.admin_approve_payment_atomic(
  p_payment_id UUID,
  p_admin_user_id UUID,
  p_tx_id TEXT DEFAULT NULL,
  p_bybit_deposit_id TEXT DEFAULT NULL,
  p_review_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
  v_order RECORD;
  v_profile RECORD;
  v_coupon RECORD;
  v_user_redemptions_count INT;
  v_unique_users_count INT;
  v_is_new_unique_user BOOLEAN := false;
  v_should_deactivate BOOLEAN := false;
  v_purchased_plan TEXT;
  v_target_plan TEXT;
  v_duration_days INT;
  v_expires_at TIMESTAMPTZ;
  v_start_at TIMESTAMPTZ;
  v_clean_tx_id TEXT := NULLIF(trim(p_tx_id), '');
  v_clean_bybit_deposit_id TEXT := NULLIF(trim(p_bybit_deposit_id), '');
  v_is_lifetime BOOLEAN := false;
  v_is_active_pro BOOLEAN := false;
  v_is_purchased_pro BOOLEAN := false;
  v_final_is_lifetime BOOLEAN := false;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = p_admin_user_id) THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Unauthorized: caller is not a registered administrator.',
      'code', 'UNAUTHORIZED'
    );
  END IF;

  SELECT * INTO v_order
  FROM public.payment_orders
  WHERE id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Payment order not found.',
      'code', 'NOT_FOUND'
    );
  END IF;

  SELECT * INTO v_profile
  FROM public.profiles
  WHERE id = v_order.user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Customer profile not found for user ' || v_order.user_id,
      'code', 'PROFILE_NOT_FOUND'
    );
  END IF;

  IF v_order.status = 'confirmed' THEN
    IF v_clean_tx_id IS NOT NULL
       AND v_order.tx_id IS NOT NULL
       AND lower(trim(v_order.tx_id)) <> lower(v_clean_tx_id) THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Order is already confirmed with a conflicting transaction ID: ' || v_order.tx_id,
        'code', 'CONFLICTING_TX_ID'
      );
    END IF;

    IF v_clean_bybit_deposit_id IS NOT NULL
       AND v_order.bybit_deposit_id IS NOT NULL
       AND v_order.bybit_deposit_id <> v_clean_bybit_deposit_id THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Order is already confirmed with a conflicting Bybit deposit ID: ' || v_order.bybit_deposit_id,
        'code', 'CONFLICTING_DEPOSIT_ID'
      );
    END IF;

    PERFORM public.enqueue_receipt_issuance_job_tx(v_order.order_id);

    RETURN jsonb_build_object(
      'success', true,
      'already_confirmed', true,
      'payment_id', p_payment_id,
      'order_id', v_order.order_id,
      'status', 'confirmed',
      'confirmed_at', v_order.confirmed_at,
      'user_id', v_order.user_id,
      'plan', v_profile.plan,
      'subscription_expires_at', v_profile.subscription_expires_at,
      'is_lifetime_ad_free', v_profile.is_lifetime_ad_free,
      'message', 'Payment order was previously confirmed with identical details.'
    );
  END IF;

  IF v_order.status NOT IN ('pending', 'detected', 'ambiguous', 'amount_mismatch', 'late_payment', 'expired', 'cancelled') THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Order in status "' || v_order.status || '" cannot be approved.',
      'code', 'INVALID_STATUS'
    );
  END IF;

  IF v_order.status IN ('amount_mismatch', 'expired', 'cancelled') AND (p_review_notes IS NULL OR length(trim(p_review_notes)) < 10) THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Approval of order in status "' || v_order.status || '" requires a detailed review note of at least 10 characters.',
      'code', 'INSUFFICIENT_JUSTIFICATION'
    );
  END IF;

  IF v_clean_tx_id IS NULL AND v_clean_bybit_deposit_id IS NULL AND v_order.tx_id IS NULL AND v_order.bybit_deposit_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Cannot confirm payment order without transaction ID or Bybit deposit ID evidence.',
      'code', 'MISSING_PAYMENT_EVIDENCE'
    );
  END IF;

  IF v_clean_tx_id IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.payment_orders
      WHERE id <> p_payment_id
        AND status = 'confirmed'
        AND network = v_order.network
        AND lower(trim(tx_id)) = lower(v_clean_tx_id)
    ) THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Transaction ID already consumed by another confirmed order on network ' || v_order.network || '.',
        'code', 'TRANSACTION_ALREADY_CONSUMED'
      );
    END IF;
  END IF;

  IF v_clean_bybit_deposit_id IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.payment_orders
      WHERE id <> p_payment_id
        AND bybit_deposit_id = v_clean_bybit_deposit_id
    ) THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Bybit deposit ID already associated with another order.',
        'code', 'BYBIT_DEPOSIT_ALREADY_CONSUMED'
      );
    END IF;
  END IF;

  v_purchased_plan := lower(trim(COALESCE(v_order.plan_id, v_order.product, 'ad_free')));

  IF v_purchased_plan = 'free' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Free orders cannot be approved as paid subscription entitlements.',
      'code', 'INVALID_FREE_ORDER'
    );
  END IF;

  IF v_purchased_plan NOT IN ('weekly', 'weekly_pro', 'monthly', 'monthly_pro', 'yearly', 'yearly_pro', 'ad_free') THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Unrecognized plan identifier: ' || v_purchased_plan,
      'code', 'UNKNOWN_PLAN'
    );
  END IF;

  IF v_order.coupon_id IS NOT NULL THEN
    SELECT * INTO v_coupon
    FROM public.coupons
    WHERE id = v_order.coupon_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Attached coupon not found in database.',
        'code', 'COUPON_NOT_FOUND'
      );
    END IF;

    IF NOT v_coupon.active THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Attached coupon ' || v_coupon.code || ' is currently inactive.',
        'code', 'COUPON_INACTIVE'
      );
    END IF;

    IF v_coupon.starts_at IS NOT NULL AND v_coupon.starts_at > v_now THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Attached coupon ' || v_coupon.code || ' is not yet active.',
        'code', 'COUPON_NOT_YET_ACTIVE'
      );
    END IF;

    IF v_coupon.expires_at IS NOT NULL AND v_coupon.expires_at < v_now THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Attached coupon ' || v_coupon.code || ' has expired.',
        'code', 'COUPON_EXPIRED'
      );
    END IF;

    IF v_coupon.applicable_plan_ids IS NOT NULL AND array_length(v_coupon.applicable_plan_ids, 1) > 0 THEN
      IF NOT (v_purchased_plan = ANY(v_coupon.applicable_plan_ids)) THEN
        RETURN jsonb_build_object(
          'success', false,
          'error', 'Attached coupon ' || v_coupon.code || ' is not valid for plan ' || v_purchased_plan || '.',
          'code', 'COUPON_NOT_VALID_FOR_PLAN'
        );
      END IF;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.coupon_redemptions WHERE payment_order_id = p_payment_id
    ) THEN
      IF v_coupon.max_redemptions IS NOT NULL AND v_coupon.redemption_count >= v_coupon.max_redemptions THEN
        RETURN jsonb_build_object(
          'success', false,
          'error', 'Attached coupon ' || v_coupon.code || ' maximum redemptions limit reached.',
          'code', 'COUPON_LIMIT_REACHED'
        );
      END IF;

      SELECT count(*) INTO v_user_redemptions_count
      FROM public.coupon_redemptions
      WHERE coupon_id = v_order.coupon_id AND user_id = v_order.user_id;

      IF v_user_redemptions_count >= v_coupon.max_redemptions_per_user THEN
        RETURN jsonb_build_object(
          'success', false,
          'error', 'User maximum redemptions reached for coupon ' || v_coupon.code || '.',
          'code', 'USER_COUPON_LIMIT_REACHED'
        );
      END IF;

      v_is_new_unique_user := NOT EXISTS (
        SELECT 1 FROM public.coupon_redemptions
        WHERE coupon_id = v_order.coupon_id AND user_id = v_order.user_id
      );

      IF v_is_new_unique_user AND v_coupon.max_unique_users IS NOT NULL THEN
        SELECT count(DISTINCT user_id) INTO v_unique_users_count
        FROM public.coupon_redemptions
        WHERE coupon_id = v_order.coupon_id;

        IF v_unique_users_count >= v_coupon.max_unique_users THEN
          RETURN jsonb_build_object(
            'success', false,
            'error', 'Attached coupon ' || v_coupon.code || ' has reached its maximum unique user capacity.',
            'code', 'COUPON_CAPACITY_EXHAUSTED'
          );
        END IF;
      END IF;

      INSERT INTO public.coupon_redemptions (
        coupon_id,
        user_id,
        payment_order_id,
        discount_amount_usdt,
        redeemed_at
      )
      VALUES (
        v_order.coupon_id,
        v_order.user_id,
        p_payment_id,
        COALESCE(v_order.discount_amount_usdt, 0),
        v_now
      )
      ON CONFLICT (payment_order_id) DO NOTHING;

      SELECT count(DISTINCT user_id) INTO v_unique_users_count
      FROM public.coupon_redemptions
      WHERE coupon_id = v_order.coupon_id;

      v_should_deactivate := (
        (v_coupon.max_redemptions IS NOT NULL AND (v_coupon.redemption_count + 1) >= v_coupon.max_redemptions)
        OR
        (v_coupon.max_unique_users IS NOT NULL AND v_unique_users_count >= v_coupon.max_unique_users)
      );

      UPDATE public.coupons
      SET redemption_count = redemption_count + 1,
          active = CASE WHEN v_should_deactivate THEN false ELSE active END,
          updated_at = v_now
      WHERE id = v_order.coupon_id;
    END IF;
  END IF;

  v_duration_days := v_order.subscription_duration_days;
  IF v_duration_days IS NULL OR v_duration_days = 0 THEN
    CASE v_purchased_plan
      WHEN 'weekly', 'weekly_pro' THEN v_duration_days := 7;
      WHEN 'monthly', 'monthly_pro' THEN v_duration_days := 30;
      WHEN 'yearly', 'yearly_pro' THEN v_duration_days := 365;
      WHEN 'ad_free' THEN v_duration_days := 0;
      ELSE v_duration_days := NULL;
    END CASE;
  END IF;

  v_is_purchased_pro := v_purchased_plan IN ('weekly_pro', 'monthly_pro', 'yearly_pro');
  v_is_active_pro := v_profile.plan IN ('weekly_pro', 'monthly_pro', 'yearly_pro')
                     AND v_profile.subscription_expires_at IS NOT NULL
                     AND v_profile.subscription_expires_at > v_now;

  v_is_lifetime := COALESCE(v_profile.is_lifetime_ad_free, false)
                   OR v_profile.plan = 'ad_free'
                   OR v_purchased_plan = 'ad_free';

  IF v_is_active_pro AND NOT v_is_purchased_pro THEN
    v_target_plan := v_profile.plan;
  ELSE
    v_target_plan := v_purchased_plan;
  END IF;

  IF v_target_plan = 'ad_free' THEN
    v_expires_at := NULL;
    v_start_at := COALESCE(v_profile.subscription_started_at, v_now);
  ELSIF v_duration_days > 0 THEN
    IF v_profile.subscription_expires_at IS NOT NULL AND v_profile.subscription_expires_at > v_now THEN
      v_expires_at := v_profile.subscription_expires_at + (v_duration_days || ' days')::interval;
      v_start_at := COALESCE(v_profile.subscription_started_at, v_now);
    ELSE
      v_expires_at := v_now + (v_duration_days || ' days')::interval;
      v_start_at := v_now;
    END IF;
  ELSE
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Unable to resolve valid entitlement for plan "' || v_target_plan || '".',
      'code', 'INVALID_ENTITLEMENT_RESOLUTION'
    );
  END IF;

  v_final_is_lifetime := CASE WHEN v_is_lifetime THEN true ELSE v_profile.is_lifetime_ad_free END;

  UPDATE public.payment_orders
  SET status = 'confirmed',
      confirmed_at = COALESCE(confirmed_at, v_now),
      tx_id = COALESCE(v_clean_tx_id, tx_id),
      bybit_deposit_id = COALESCE(v_clean_bybit_deposit_id, bybit_deposit_id),
      received_amount = COALESCE(received_amount, payment_amount_usdt),
      failure_reason = NULL,
      reviewed_by = p_admin_user_id,
      reviewed_at = v_now,
      review_notes = COALESCE(NULLIF(trim(p_review_notes), ''), review_notes),
      updated_at = v_now
  WHERE id = p_payment_id;

  UPDATE public.profiles
  SET plan = v_target_plan,
      is_lifetime_ad_free = v_final_is_lifetime,
      subscription_started_at = v_start_at,
      subscription_expires_at = v_expires_at,
      updated_at = v_now
  WHERE id = v_order.user_id;

  INSERT INTO public.admin_audit_logs (
    admin_user_id,
    action,
    target_user_id,
    target_payment_id,
    target_coupon_id,
    metadata,
    reason,
    created_at
  ) VALUES (
    p_admin_user_id,
    'payment_manually_approved',
    v_order.user_id,
    p_payment_id,
    v_order.coupon_id,
    jsonb_build_object(
      'orderId', v_order.order_id,
      'network', v_order.network,
      'currency', v_order.currency,
      'previousStatus', v_order.status,
      'paymentAmountUsdt', v_order.payment_amount_usdt,
      'evidenceTxId', COALESCE(v_clean_tx_id, v_order.tx_id),
      'bybitDepositId', COALESCE(v_clean_bybit_deposit_id, v_order.bybit_deposit_id),
      'grantedPlan', v_target_plan,
      'isLifetimeAdFree', v_final_is_lifetime,
      'durationDays', v_duration_days,
      'subscriptionExpiresAt', v_expires_at
    ),
    p_review_notes,
    v_now
  );

  -- Transactional outbox enqueue: commits or rolls back atomically with admin approval
  PERFORM public.enqueue_receipt_issuance_job_tx(v_order.order_id);

  RETURN jsonb_build_object(
    'success', true,
    'payment_id', p_payment_id,
    'order_id', v_order.order_id,
    'status', 'confirmed',
    'confirmed_at', v_now,
    'user_id', v_order.user_id,
    'plan', v_target_plan,
    'is_lifetime_ad_free', v_final_is_lifetime,
    'subscription_expires_at', v_expires_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.enqueue_receipt_issuance_job_tx(TEXT) FROM anon, public, authenticated;
REVOKE ALL ON FUNCTION public.reconcile_missing_receipt_issuance_jobs(INTEGER, INTEGER) FROM anon, public, authenticated;
REVOKE ALL ON FUNCTION public.confirm_payment_order(TEXT, TEXT, TEXT, TEXT, INTEGER, NUMERIC) FROM anon, public, authenticated;
REVOKE ALL ON FUNCTION public.admin_approve_payment_atomic(UUID, UUID, TEXT, TEXT, TEXT) FROM anon, public, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.enqueue_receipt_issuance_job_tx(TEXT) TO service_role;
    GRANT EXECUTE ON FUNCTION public.reconcile_missing_receipt_issuance_jobs(INTEGER, INTEGER) TO service_role;
    GRANT EXECUTE ON FUNCTION public.confirm_payment_order(TEXT, TEXT, TEXT, TEXT, INTEGER, NUMERIC) TO service_role;
    GRANT EXECUTE ON FUNCTION public.admin_approve_payment_atomic(UUID, UUID, TEXT, TEXT, TEXT) TO service_role;
  END IF;
END $$;

COMMIT;
