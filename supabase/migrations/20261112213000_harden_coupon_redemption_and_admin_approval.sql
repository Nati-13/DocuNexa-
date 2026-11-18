-- ==============================================================================
-- DocuNexa Migration: Coupon Redemption Final Hardening & Plan Enforcement
-- Migration: 20261112213000_harden_coupon_redemption_and_admin_approval.sql
--
-- Objective:
-- 1. Upgrade public.admin_approve_payment_atomic() to:
--    - Lock and validate attached coupon records before approving payment orders.
--    - Enforce coupon plan applicability (applicable_plan_ids) against the order's plan.
--    - Atomically enforce coupon validity, active state, global & per-user limits.
--    - Atomically record coupon redemption and increment redemption counters.
--    - Preserve Pro downgrade protection and grandfathered lifetime ad-free entitlements.
--
-- 2. Upgrade public.redeem_zero_cost_coupon_atomic() to:
--    - Accept server-validated p_plan_id rather than hardcoding 'ad_free'.
--    - Atomically enforce coupon plan applicability (applicable_plan_ids) in SQL.
--    - Support multi-tier plans (weekly, weekly_pro, monthly, monthly_pro, yearly, yearly_pro, ad_free).
--    - Atomically perform order creation, coupon redemption, and profile upgrade.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Upgrade public.admin_approve_payment_atomic
-- ------------------------------------------------------------------------------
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
  -- 1. Authorization check: caller must be a registered administrator in public.admin_users
  IF NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = p_admin_user_id) THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Unauthorized: caller is not a registered administrator.',
      'code', 'UNAUTHORIZED'
    );
  END IF;

  -- 2. Lock payment order FOR UPDATE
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

  -- 3. Lock profile early FOR UPDATE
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

  -- 4. Idempotency & Conflicting Transaction Check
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

    -- Return idempotent confirmation without re-mutating profile or coupon counters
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

  -- Verify order status is eligible for review
  IF v_order.status NOT IN ('pending', 'detected', 'ambiguous', 'amount_mismatch', 'late_payment', 'expired', 'cancelled') THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Order in status "' || v_order.status || '" cannot be approved.',
      'code', 'INVALID_STATUS'
    );
  END IF;

  -- Exceptional statuses require a detailed justification of at least 10 characters
  IF v_order.status IN ('amount_mismatch', 'expired', 'cancelled') AND (p_review_notes IS NULL OR length(trim(p_review_notes)) < 10) THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Approval of order in status "' || v_order.status || '" requires a detailed review note of at least 10 characters.',
      'code', 'INSUFFICIENT_JUSTIFICATION'
    );
  END IF;

  -- Payment evidence enforcement: Reject approval if no evidence exists on order or in request
  IF v_clean_tx_id IS NULL AND v_clean_bybit_deposit_id IS NULL AND v_order.tx_id IS NULL AND v_order.bybit_deposit_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Cannot confirm payment order without transaction ID or Bybit deposit ID evidence.',
      'code', 'MISSING_PAYMENT_EVIDENCE'
    );
  END IF;

  -- 5. Replay Protection: Check if transaction identity has been consumed by another confirmed order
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

  -- 6. Authoritative Plan Resolution
  v_purchased_plan := lower(trim(COALESCE(v_order.plan_id, v_order.product, 'ad_free')));

  -- Free orders must not grant paid entitlements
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

  -- 7. Validate and process coupon if attached to order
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

    -- Validate Plan Applicability: NULL or empty array preserves unrestricted compatibility across all plans
    IF v_coupon.applicable_plan_ids IS NOT NULL AND array_length(v_coupon.applicable_plan_ids, 1) > 0 THEN
      IF NOT (v_purchased_plan = ANY(v_coupon.applicable_plan_ids)) THEN
        RETURN jsonb_build_object(
          'success', false,
          'error', 'Attached coupon ' || v_coupon.code || ' is not valid for plan ' || v_purchased_plan || '.',
          'code', 'COUPON_NOT_VALID_FOR_PLAN'
        );
      END IF;
    END IF;

    -- Check if this order was already redeemed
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

      -- Insert redemption record atomically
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

      -- Increment coupon redemption count atomically
      UPDATE public.coupons
      SET redemption_count = redemption_count + 1,
          updated_at = v_now
      WHERE id = v_order.coupon_id;
    END IF;
  END IF;

  -- 8. Plan Duration Resolution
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

  -- 9. Lifetime Entitlement & Active Pro Status Evaluation
  v_is_purchased_pro := v_purchased_plan IN ('weekly_pro', 'monthly_pro', 'yearly_pro');
  v_is_active_pro := v_profile.plan IN ('weekly_pro', 'monthly_pro', 'yearly_pro')
                     AND v_profile.subscription_expires_at IS NOT NULL
                     AND v_profile.subscription_expires_at > v_now;

  v_is_lifetime := COALESCE(v_profile.is_lifetime_ad_free, false)
                   OR v_profile.plan = 'ad_free'
                   OR v_purchased_plan = 'ad_free';

  -- Pro Downgrade Protection: Never downgrade an active Pro plan when purchasing standard
  IF v_is_active_pro AND NOT v_is_purchased_pro THEN
    v_target_plan := v_profile.plan;
  ELSE
    v_target_plan := v_purchased_plan;
  END IF;

  -- 10. Expiration & Start Calculation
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

  -- 11. Update Payment Order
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

  -- 12. Update Customer Profile Entitlement
  UPDATE public.profiles
  SET plan = v_target_plan,
      is_lifetime_ad_free = v_final_is_lifetime,
      subscription_started_at = v_start_at,
      subscription_expires_at = v_expires_at,
      updated_at = v_now
  WHERE id = v_order.user_id;

  -- 13. Insert Admin Audit Log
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

-- Security Hardening: Revoke from public/anon/authenticated, grant to service_role
DO $$
BEGIN
  REVOKE ALL ON FUNCTION public.admin_approve_payment_atomic(UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.admin_approve_payment_atomic(UUID, UUID, TEXT, TEXT, TEXT) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION public.admin_approve_payment_atomic(UUID, UUID, TEXT, TEXT, TEXT) FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.admin_approve_payment_atomic(UUID, UUID, TEXT, TEXT, TEXT) TO service_role;
  END IF;
END $$;


-- ------------------------------------------------------------------------------
-- 2. Upgrade public.redeem_zero_cost_coupon_atomic
-- ------------------------------------------------------------------------------
-- Drop historical 3-argument signature if present to avoid overload ambiguity
DROP FUNCTION IF EXISTS public.redeem_zero_cost_coupon_atomic(UUID, UUID, TEXT);

CREATE OR REPLACE FUNCTION public.redeem_zero_cost_coupon_atomic(
  p_user_id UUID,
  p_coupon_id UUID,
  p_order_id TEXT,
  p_plan_id TEXT DEFAULT 'ad_free'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
  v_existing_order RECORD;
  v_coupon RECORD;
  v_profile RECORD;
  v_user_redemptions INT;
  v_requested_plan TEXT;
  v_target_plan TEXT;
  v_duration_days INT;
  v_base_price NUMERIC(10, 2);
  v_expires_at TIMESTAMPTZ;
  v_start_at TIMESTAMPTZ;
  v_payment_order_id UUID;
  v_is_lifetime BOOLEAN := false;
  v_is_active_pro BOOLEAN := false;
  v_is_purchased_pro BOOLEAN := false;
  v_final_is_lifetime BOOLEAN := false;
BEGIN
  -- 1. Resolve and validate requested plan early
  v_requested_plan := lower(trim(COALESCE(p_plan_id, 'ad_free')));
  IF v_requested_plan NOT IN ('weekly', 'weekly_pro', 'monthly', 'monthly_pro', 'yearly', 'yearly_pro', 'ad_free') THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Unrecognized plan identifier: ' || v_requested_plan,
      'code', 'UNKNOWN_PLAN'
    );
  END IF;

  -- 2. Lock and check existing payment order by order_id (Hierarchy 1: Payment Order)
  SELECT * INTO v_existing_order
  FROM public.payment_orders
  WHERE order_id = p_order_id
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing_order.status = 'confirmed' THEN
      -- Strict ownership check: Must belong to p_user_id
      IF v_existing_order.user_id <> p_user_id THEN
        RETURN jsonb_build_object(
          'success', false,
          'error', 'Order ID already exists and is associated with another customer account.',
          'code', 'ORDER_OWNERSHIP_MISMATCH'
        );
      END IF;

      -- Strict coupon check: Must match p_coupon_id
      IF v_existing_order.coupon_id IS DISTINCT FROM p_coupon_id THEN
        RETURN jsonb_build_object(
          'success', false,
          'error', 'Order ID was confirmed with a different coupon.',
          'code', 'ORDER_COUPON_MISMATCH'
        );
      END IF;

      -- Strict plan check: Stored purchased plan must match requested plan
      IF lower(COALESCE(v_existing_order.plan_id, v_existing_order.product, '')) <> v_requested_plan THEN
        RETURN jsonb_build_object(
          'success', false,
          'error', 'Order ID was confirmed with a different subscription plan.',
          'code', 'ORDER_PLAN_MISMATCH'
        );
      END IF;

      -- Verified idempotent replay: returns success without duplicate counters or state changes
      RETURN jsonb_build_object(
        'success', true,
        'already_confirmed', true,
        'order_id', p_order_id,
        'payment_order_id', v_existing_order.id,
        'plan', COALESCE(v_existing_order.plan_id, v_existing_order.product),
        'message', 'Complimentary order was previously confirmed with identical details.'
      );
    ELSE
      -- Order exists with status other than confirmed (pending, cancelled, expired, etc.)
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Order ID already exists in status "' || v_existing_order.status || '" and cannot be redeemed.',
        'code', 'ORDER_ALREADY_EXISTS'
      );
    END IF;
  END IF;

  -- 2.B. Lock all lingering pending/detected orders for this customer in deterministic primary key order
  --      (Hierarchy Level 1: payment_orders).
  --      CRITICAL ARCHITECTURE SAFEGUARD:
  --      Acquiring pending order locks BEFORE acquiring the profile lock guarantees a strictly
  --      consistent lock acquisition hierarchy across all procedures:
  --        1. payment_orders -> 2. profiles -> 3. coupons
  --      This eliminates the lock inversion between zero-cost redemption (which cancels lingering
  --      pending orders) and payment confirmation / admin approval webhooks (which lock an order
  --      then request the profile lock).
  PERFORM 1
  FROM public.payment_orders
  WHERE user_id = p_user_id
    AND status IN ('pending', 'detected')
  ORDER BY id
  FOR UPDATE;

  -- 3. Lock profile early FOR UPDATE (Hierarchy 2: Profile)
  SELECT * INTO v_profile
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Customer profile not found.',
      'code', 'PROFILE_NOT_FOUND'
    );
  END IF;

  -- Check if user is already on lifetime ad-free and requested plan is standard ad_free
  IF (v_profile.plan = 'ad_free' OR COALESCE(v_profile.is_lifetime_ad_free, false)) AND v_requested_plan = 'ad_free' THEN
    RETURN jsonb_build_object(
      'success', true,
      'already_paid', true,
      'message', 'Your account is already grandfathered with permanent Lifetime Ad-Free access.'
    );
  END IF;

  -- 4. Lock coupon row for concurrency safety (Hierarchy 3: Coupon)
  SELECT * INTO v_coupon
  FROM public.coupons
  WHERE id = p_coupon_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Coupon not found in database.',
      'code', 'COUPON_NOT_FOUND'
    );
  END IF;

  -- Verify active status
  IF NOT v_coupon.active THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'This coupon is currently inactive.',
      'code', 'COUPON_INACTIVE'
    );
  END IF;

  -- Verify date validity
  IF v_coupon.starts_at IS NOT NULL AND v_coupon.starts_at > v_now THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'This coupon is not yet active.',
      'code', 'COUPON_NOT_YET_ACTIVE'
    );
  END IF;

  IF v_coupon.expires_at IS NOT NULL AND v_coupon.expires_at < v_now THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'This coupon has expired.',
      'code', 'COUPON_EXPIRED'
    );
  END IF;

  -- Validate Plan Applicability
  -- NULL or empty array preserves unrestricted compatibility across all plans
  IF v_coupon.applicable_plan_ids IS NOT NULL AND array_length(v_coupon.applicable_plan_ids, 1) > 0 THEN
    IF NOT (v_requested_plan = ANY(v_coupon.applicable_plan_ids)) THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Coupon is not valid for the selected plan (' || v_requested_plan || ').',
        'code', 'COUPON_NOT_VALID_FOR_PLAN'
      );
    END IF;
  END IF;

  -- Verify global redemption limit
  IF v_coupon.max_redemptions IS NOT NULL AND v_coupon.redemption_count >= v_coupon.max_redemptions THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'This coupon has reached its maximum global redemptions.',
      'code', 'COUPON_LIMIT_REACHED'
    );
  END IF;

  -- Verify per-user redemption limit
  SELECT count(*) INTO v_user_redemptions
  FROM public.coupon_redemptions
  WHERE coupon_id = p_coupon_id AND user_id = p_user_id;

  IF v_user_redemptions >= v_coupon.max_redemptions_per_user THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'You have already redeemed this coupon.',
      'code', 'USER_COUPON_LIMIT_REACHED'
    );
  END IF;

  -- 10. Duration & Base Price Resolution
  CASE v_requested_plan
    WHEN 'weekly' THEN v_duration_days := 7; v_base_price := 1.00;
    WHEN 'weekly_pro' THEN v_duration_days := 7; v_base_price := 2.00;
    WHEN 'monthly' THEN v_duration_days := 30; v_base_price := 3.00;
    WHEN 'monthly_pro' THEN v_duration_days := 30; v_base_price := 6.00;
    WHEN 'yearly' THEN v_duration_days := 365; v_base_price := 24.00;
    WHEN 'yearly_pro' THEN v_duration_days := 365; v_base_price := 54.00;
    WHEN 'ad_free' THEN v_duration_days := 0; v_base_price := 2.00;
  END CASE;

  -- 11. Lifetime Entitlement & Active Pro Status Evaluation
  v_is_purchased_pro := v_requested_plan IN ('weekly_pro', 'monthly_pro', 'yearly_pro');
  v_is_active_pro := v_profile.plan IN ('weekly_pro', 'monthly_pro', 'yearly_pro')
                     AND v_profile.subscription_expires_at IS NOT NULL
                     AND v_profile.subscription_expires_at > v_now;

  v_is_lifetime := COALESCE(v_profile.is_lifetime_ad_free, false)
                   OR v_profile.plan = 'ad_free'
                   OR v_requested_plan = 'ad_free';

  -- Pro Downgrade Protection: Never downgrade an active Pro plan when customer redeems standard
  IF v_is_active_pro AND NOT v_is_purchased_pro THEN
    v_target_plan := v_profile.plan;
  ELSE
    v_target_plan := v_requested_plan;
  END IF;

  -- Expiration & Start Calculation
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
  END IF;

  v_final_is_lifetime := CASE WHEN v_is_lifetime THEN true ELSE v_profile.is_lifetime_ad_free END;

  -- 12. Insert confirmed zero-cost order
  INSERT INTO public.payment_orders (
    order_id, user_id, product, plan_id, subscription_duration_days,
    base_amount_usd, original_amount_usd, discount_amount_usdt, final_amount_usdt,
    payment_amount_usdt, received_amount, currency, network, destination_address,
    status, coupon_id, coupon_code, discount_type,
    confirmed_at, expires_at, created_at, updated_at
  ) VALUES (
    p_order_id, p_user_id, v_requested_plan, v_requested_plan, v_duration_days,
    v_base_price, v_base_price, v_base_price, 0.000000,
    0.000000, 0.000000, 'USDT', 'Polygon', 'COMPLIMENTARY_ACTIVATION',
    'confirmed', v_coupon.id, v_coupon.code, v_coupon.discount_type,
    v_now, v_now, v_now, v_now
  ) RETURNING id INTO v_payment_order_id;

  -- 13. Record coupon redemption
  INSERT INTO public.coupon_redemptions (
    coupon_id, user_id, payment_order_id, discount_amount_usdt, redeemed_at
  ) VALUES (
    v_coupon.id, p_user_id, v_payment_order_id, v_base_price, v_now
  );

  -- 14. Increment coupon redemption count
  UPDATE public.coupons
  SET redemption_count = redemption_count + 1,
      updated_at = v_now
  WHERE id = v_coupon.id;

  -- 15. Upgrade user plan
  UPDATE public.profiles
  SET plan = v_target_plan,
      is_lifetime_ad_free = v_final_is_lifetime,
      subscription_started_at = v_start_at,
      subscription_expires_at = v_expires_at,
      updated_at = v_now
  WHERE id = p_user_id;

  -- 16. Cancel lingering pending orders
  UPDATE public.payment_orders
  SET status = 'cancelled', updated_at = v_now
  WHERE user_id = p_user_id AND status IN ('pending', 'detected') AND id <> v_payment_order_id;

  RETURN jsonb_build_object(
    'success', true,
    'order_id', p_order_id,
    'payment_order_id', v_payment_order_id,
    'plan', v_target_plan,
    'is_lifetime_ad_free', v_final_is_lifetime,
    'subscription_expires_at', v_expires_at
  );
END;
$$;

-- Security Hardening: Revoke from public/anon/authenticated, grant to service_role
DO $$
BEGIN
  REVOKE ALL ON FUNCTION public.redeem_zero_cost_coupon_atomic(UUID, UUID, TEXT, TEXT) FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.redeem_zero_cost_coupon_atomic(UUID, UUID, TEXT, TEXT) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION public.redeem_zero_cost_coupon_atomic(UUID, UUID, TEXT, TEXT) FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.redeem_zero_cost_coupon_atomic(UUID, UUID, TEXT, TEXT) TO service_role;
  END IF;
END $$;

