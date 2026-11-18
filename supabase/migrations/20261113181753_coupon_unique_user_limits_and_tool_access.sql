-- ==============================================================================
-- DocuNexa Migration: Coupon Unique User Limits & Tool Access Management
-- Migration: 20261113181753_coupon_unique_user_limits_and_tool_access.sql
--
-- Objective:
-- 1. Add max_unique_users column and check constraint to public.coupons.
-- 2. Create public.tool_access_settings table for configurable tool access modes
--    ('public' vs 'signup_required') with RLS and admin atomic RPC.
-- 3. Upgrade public.create_payment_order_atomic() to atomically prevent over-reserving
--    coupon unique-user capacity across concurrent checkouts.
-- 4. Upgrade public.confirm_payment_order() to atomically enforce unique user limits,
--    auto-deactivate exhausted coupons (without touching expires_at), and route
--    exhausted-capacity paid orders into detected manual-review without entitlement.
-- 5. Upgrade public.admin_approve_payment_atomic() to atomically enforce unique user
--    limits and auto-deactivate exhausted coupons.
-- 6. Upgrade public.redeem_zero_cost_coupon_atomic() to atomically enforce unique
--    user limits and auto-deactivate exhausted coupons.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Schema: Coupon Unique User Limit
-- ------------------------------------------------------------------------------
ALTER TABLE public.coupons
  ADD COLUMN IF NOT EXISTS max_unique_users INTEGER DEFAULT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'public' AND t.relname = 'coupons' AND c.conname = 'coupons_max_unique_users_check'
  ) THEN
    ALTER TABLE public.coupons
      ADD CONSTRAINT coupons_max_unique_users_check
      CHECK (max_unique_users IS NULL OR max_unique_users > 0);
  END IF;
END $$;

-- Composite index to accelerate distinct user redemption lookups and counts
CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_coupon_user
  ON public.coupon_redemptions (coupon_id, user_id);

-- Partial index to accelerate active coupon reservation counts on pending orders
CREATE INDEX IF NOT EXISTS idx_payment_orders_active_coupon_user
  ON public.payment_orders (coupon_id, user_id)
  WHERE status IN ('pending', 'detected');

-- ------------------------------------------------------------------------------
-- 2. Schema: Tool Access Settings
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tool_access_settings (
  tool_id TEXT PRIMARY KEY,
  access_mode TEXT NOT NULL DEFAULT 'public' CHECK (access_mode IN ('public', 'signup_required')),
  description TEXT DEFAULT NULL,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.tool_access_settings ENABLE ROW LEVEL SECURITY;

-- Everyone (authenticated and anonymous) can read tool access settings to discover requirements
DROP POLICY IF EXISTS "Public can view tool access settings" ON public.tool_access_settings;
CREATE POLICY "Public can view tool access settings"
  ON public.tool_access_settings FOR SELECT
  USING (true);

-- Service role has full management privileges
DROP POLICY IF EXISTS "Service role manages tool access settings" ON public.tool_access_settings;
CREATE POLICY "Service role manages tool access settings"
  ON public.tool_access_settings FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Authenticated admins can update tool access settings directly
DROP POLICY IF EXISTS "Admins can update tool access settings" ON public.tool_access_settings;
CREATE POLICY "Admins can update tool access settings"
  ON public.tool_access_settings FOR ALL
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = auth.uid()));

-- Atomic Procedure for Admin Tool Access Management
CREATE OR REPLACE FUNCTION public.admin_update_tool_access_atomic(
  p_tool_id TEXT,
  p_access_mode TEXT,
  p_admin_user_id UUID,
  p_description TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := timezone('utc'::text, now());
  v_clean_tool_id TEXT := lower(trim(p_tool_id));
  v_clean_mode TEXT := lower(trim(p_access_mode));
  v_prev_mode TEXT;
BEGIN
  -- 1. Authorization: caller must be a registered administrator
  IF NOT EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = p_admin_user_id) THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Unauthorized: caller is not a registered administrator.',
      'code', 'UNAUTHORIZED'
    );
  END IF;

  -- 2. Validation
  IF v_clean_tool_id IS NULL OR v_clean_tool_id = '' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Tool ID is required.',
      'code', 'INVALID_TOOL_ID'
    );
  END IF;

  IF v_clean_mode NOT IN ('public', 'signup_required') THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Invalid access mode. Must be "public" or "signup_required".',
      'code', 'INVALID_ACCESS_MODE'
    );
  END IF;

  -- 3. Retrieve previous access mode
  SELECT access_mode INTO v_prev_mode
  FROM public.tool_access_settings
  WHERE tool_id = v_clean_tool_id;

  -- 4. Upsert tool access setting
  INSERT INTO public.tool_access_settings (
    tool_id,
    access_mode,
    description,
    updated_by,
    created_at,
    updated_at
  ) VALUES (
    v_clean_tool_id,
    v_clean_mode,
    p_description,
    p_admin_user_id,
    v_now,
    v_now
  )
  ON CONFLICT (tool_id) DO UPDATE
  SET access_mode = EXCLUDED.access_mode,
      description = COALESCE(EXCLUDED.description, public.tool_access_settings.description),
      updated_by = EXCLUDED.updated_by,
      updated_at = v_now;

  -- 5. Insert audit log
  INSERT INTO public.admin_audit_logs (
    admin_user_id,
    action,
    target_user_id,
    metadata,
    created_at
  ) VALUES (
    p_admin_user_id,
    'tool_access_mode_updated',
    NULL,
    jsonb_build_object(
      'toolId', v_clean_tool_id,
      'previousAccessMode', COALESCE(v_prev_mode, 'public'),
      'newAccessMode', v_clean_mode,
      'description', p_description
    ),
    v_now
  );

  RETURN jsonb_build_object(
    'success', true,
    'tool_id', v_clean_tool_id,
    'access_mode', v_clean_mode,
    'updated_at', v_now
  );
END;
$$;

DO $$
BEGIN
  REVOKE ALL ON FUNCTION public.admin_update_tool_access_atomic(TEXT, TEXT, UUID, TEXT) FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.admin_update_tool_access_atomic(TEXT, TEXT, UUID, TEXT) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.admin_update_tool_access_atomic(TEXT, TEXT, UUID, TEXT) TO authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.admin_update_tool_access_atomic(TEXT, TEXT, UUID, TEXT) TO service_role;
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 3. Upgrade public.create_payment_order_atomic
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_payment_order_atomic(
  p_user_id UUID,
  p_order_id TEXT,
  p_plan_id TEXT,
  p_duration_days INTEGER,
  p_base_amount_usd NUMERIC,
  p_original_amount_usd NUMERIC,
  p_discount_amount_usdt NUMERIC,
  p_final_amount_usdt NUMERIC,
  p_coupon_id UUID,
  p_coupon_code TEXT,
  p_discount_type TEXT,
  p_currency TEXT,
  p_network TEXT,
  p_destination_address TEXT,
  p_expires_at TIMESTAMPTZ,
  p_preferred_amount NUMERIC DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_profile RECORD;
  v_active RECORD;
  v_coupon RECORD;
  v_active_plan TEXT;
  v_normalized_active_coupon TEXT;
  v_normalized_req_coupon TEXT;
  v_remaining_seconds INTEGER;
  v_cancel_reason TEXT;
  v_cancelled_count INTEGER;
  v_needs_supersede BOOLEAN := false;
  v_normalized_preferred NUMERIC(18, 6);
  v_cand_amount NUMERIC(18, 6);
  v_unique_amount NUMERIC(18, 6);
  v_inserted BOOLEAN := false;
  v_constraint_name TEXT;
  v_user_redemptions INT := 0;
  v_user_already_redeemed BOOLEAN := false;
  v_user_already_reserved BOOLEAN := false;
  v_active_unique_users INT := 0;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'success', false,
      'error', 'Customer profile not found in database.',
      'code', 'PROFILE_NOT_FOUND'
    );
  END IF;

  -- 1. Transaction-level 64-bit advisory lock scoped to user checkout serialization
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('user_checkout_lock:' || p_user_id::TEXT, 1)
  );

  -- 2. Pre-lock ALL pending and detected orders for this user in strict primary-key order
  --    (Hierarchy Level 1: payment_orders before Hierarchy Level 2: profiles).
  PERFORM 1
  FROM public.payment_orders
  WHERE user_id = p_user_id
    AND status IN ('pending', 'detected')
  ORDER BY id
  FOR UPDATE;

  -- 3. Lock profile row FOR UPDATE (Hierarchy Level 2: profiles)
  SELECT * INTO v_profile
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'success', false,
      'error', 'Customer profile not found in database.',
      'code', 'PROFILE_NOT_FOUND'
    );
  END IF;

  -- 4. Reject retired standalone ad_free or invalid purchaseable plan
  IF pg_catalog.lower(pg_catalog.btrim(COALESCE(p_plan_id, ''))) = 'ad_free' OR
     pg_catalog.lower(pg_catalog.btrim(COALESCE(p_plan_id, ''))) NOT IN (
       'weekly', 'weekly_pro', 'monthly', 'monthly_pro', 'yearly', 'yearly_pro'
     ) THEN
    RETURN pg_catalog.jsonb_build_object(
      'success', false,
      'error', 'The standalone Ad-Free upgrade is no longer available for purchase. Please select an active subscription plan.',
      'code', 'PLAN_RETIRED'
    );
  END IF;

  -- 4.B. Check grandfathered permanent Ad-Free status
  IF (v_profile.plan = 'ad_free' OR COALESCE(v_profile.is_lifetime_ad_free, false) = true)
     AND p_plan_id NOT IN ('weekly_pro', 'monthly_pro', 'yearly_pro') THEN
    RETURN pg_catalog.jsonb_build_object(
      'success', true,
      'already_paid', true,
      'message', 'Your account is already grandfathered with permanent Lifetime Ad-Free access.'
    );
  END IF;

  -- 5. Lock and validate Coupon if attached (Hierarchy Level 3: coupons)
  IF p_coupon_id IS NOT NULL THEN
    SELECT * INTO v_coupon
    FROM public.coupons
    WHERE id = p_coupon_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN pg_catalog.jsonb_build_object(
        'success', false,
        'error', 'Coupon not found in database.',
        'code', 'COUPON_NOT_FOUND'
      );
    END IF;

    IF NOT v_coupon.active THEN
      RETURN pg_catalog.jsonb_build_object(
        'success', false,
        'error', 'This coupon is currently inactive.',
        'code', 'COUPON_INACTIVE'
      );
    END IF;

    IF v_coupon.starts_at IS NOT NULL AND v_coupon.starts_at > pg_catalog.now() THEN
      RETURN pg_catalog.jsonb_build_object(
        'success', false,
        'error', 'This coupon is not yet active.',
        'code', 'COUPON_NOT_YET_ACTIVE'
      );
    END IF;

    IF v_coupon.expires_at IS NOT NULL AND v_coupon.expires_at < pg_catalog.now() THEN
      RETURN pg_catalog.jsonb_build_object(
        'success', false,
        'error', 'This coupon has expired.',
        'code', 'COUPON_EXPIRED'
      );
    END IF;

    -- Plan applicability check
    IF v_coupon.applicable_plan_ids IS NOT NULL AND array_length(v_coupon.applicable_plan_ids, 1) > 0 THEN
      IF NOT (p_plan_id = ANY(v_coupon.applicable_plan_ids)) THEN
        RETURN pg_catalog.jsonb_build_object(
          'success', false,
          'error', 'Coupon is not valid for the selected plan (' || p_plan_id || ').',
          'code', 'COUPON_NOT_VALID_FOR_PLAN'
        );
      END IF;
    END IF;

    -- Global redemption limit check
    IF v_coupon.max_redemptions IS NOT NULL AND v_coupon.redemption_count >= v_coupon.max_redemptions THEN
      RETURN pg_catalog.jsonb_build_object(
        'success', false,
        'error', 'This coupon code has reached its maximum redemptions limit.',
        'code', 'COUPON_LIMIT_REACHED'
      );
    END IF;

    -- Per-user limit check
    SELECT count(*) INTO v_user_redemptions
    FROM public.coupon_redemptions
    WHERE coupon_id = p_coupon_id AND user_id = p_user_id;

    IF v_user_redemptions >= v_coupon.max_redemptions_per_user THEN
      RETURN pg_catalog.jsonb_build_object(
        'success', false,
        'error', 'You have already reached the maximum redemptions for this coupon.',
        'code', 'USER_COUPON_LIMIT_REACHED'
      );
    END IF;

    -- Maximum Unique Users Capacity Check (atomically prevents over-reserving capacity across concurrent checkouts)
    IF v_coupon.max_unique_users IS NOT NULL THEN
      v_user_already_redeemed := (v_user_redemptions > 0);

      v_user_already_reserved := EXISTS (
        SELECT 1 FROM public.payment_orders
        WHERE user_id = p_user_id
          AND coupon_id = p_coupon_id
          AND status IN ('pending', 'detected')
          AND (expires_at > pg_catalog.now() OR public.payment_order_has_evidence(
            detected_at, confirmed_at, tx_id, bybit_deposit_id, block_hash, confirmations, received_amount
          ))
      );

      -- If the user does not already hold a confirmed redemption or an active pending reservation,
      -- check if available unique-user capacity has been exhausted.
      IF NOT v_user_already_redeemed AND NOT v_user_already_reserved THEN
        SELECT count(DISTINCT user_id) INTO v_active_unique_users
        FROM (
          SELECT user_id FROM public.coupon_redemptions WHERE coupon_id = p_coupon_id
          UNION
          SELECT user_id FROM public.payment_orders
          WHERE coupon_id = p_coupon_id
            AND status IN ('pending', 'detected')
            AND (expires_at > pg_catalog.now() OR public.payment_order_has_evidence(
              detected_at, confirmed_at, tx_id, bybit_deposit_id, block_hash, confirmations, received_amount
            ))
        ) active_holders;

        IF v_active_unique_users >= v_coupon.max_unique_users THEN
          RETURN pg_catalog.jsonb_build_object(
            'success', false,
            'error', 'This coupon code has reached its maximum unique user capacity.',
            'code', 'COUPON_CAPACITY_EXHAUSTED'
          );
        END IF;
      END IF;
    END IF;
  END IF;

  v_normalized_preferred := CASE
    WHEN p_preferred_amount IS NOT NULL AND p_preferred_amount > 0 THEN pg_catalog.round(p_preferred_amount, 6)::NUMERIC(18, 6)
    ELSE NULL
  END;

  -- 6.A. Expire elapsed, evidence-free pending orders for this user
  UPDATE public.payment_orders
  SET status = 'expired',
      failure_reason = COALESCE(NULLIF(pg_catalog.btrim(failure_reason), ''), '20-minute validity period expired without payment'),
      updated_at = pg_catalog.now()
  WHERE user_id = p_user_id
    AND status = 'pending'
    AND expires_at <= pg_catalog.now()
    AND NOT public.payment_order_has_evidence(
      detected_at, confirmed_at, tx_id, bybit_deposit_id, block_hash, confirmations, received_amount
    );

  -- 6.B. Locate any remaining active order (unexpired pending, detected, or evidenced order)
  SELECT * INTO v_active
  FROM public.payment_orders
  WHERE user_id = p_user_id
    AND status IN ('pending', 'detected')
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    -- Protect detected payments even after window expiry
    IF v_active.status = 'detected' THEN
      RETURN pg_catalog.jsonb_build_object(
        'success', false,
        'conflict', true,
        'code', 'ORDER_PAYMENT_DETECTED',
        'order_id', v_active.order_id,
        'error', 'A payment has already been detected for this order and is being verified. Please wait for confirmation.'
      );
    END IF;

    -- Protect any pending order carrying payment/deposit/chain evidence
    IF public.payment_order_has_evidence(
      v_active.detected_at,
      v_active.confirmed_at,
      v_active.tx_id,
      v_active.bybit_deposit_id,
      v_active.block_hash,
      v_active.confirmations,
      v_active.received_amount
    ) THEN
      RETURN pg_catalog.jsonb_build_object(
        'success', false,
        'conflict', true,
        'code', 'ORDER_PAYMENT_PENDING_REVIEW',
        'order_id', v_active.order_id,
        'error', 'Payment evidence has already been submitted for an existing order and is awaiting verification. Please wait for review or contact support.'
      );
    END IF;

    IF v_active.expires_at > pg_catalog.now() THEN
      v_remaining_seconds := GREATEST(
        0,
        pg_catalog.floor(extract(epoch FROM (v_active.expires_at - pg_catalog.now())))::INTEGER
      );
      v_active_plan := pg_catalog.lower(pg_catalog.btrim(coalesce(v_active.plan_id, v_active.product, '')));
      v_normalized_active_coupon := pg_catalog.lower(pg_catalog.btrim(coalesce(v_active.coupon_code, '')));
      v_normalized_req_coupon := pg_catalog.lower(pg_catalog.btrim(coalesce(p_coupon_code, '')));

      -- Exact match with >120s remaining: reuse active order
      IF v_active_plan = pg_catalog.lower(pg_catalog.btrim(p_plan_id))
         AND v_normalized_active_coupon = v_normalized_req_coupon
         AND v_active.network = p_network
         AND v_active.currency = p_currency
         AND v_remaining_seconds > 120 THEN
        RETURN pg_catalog.jsonb_build_object(
          'success', true,
          'reused', true,
          'order_id', v_active.order_id,
          'plan', coalesce(v_active.plan_id, v_active.product),
          'payment_amount_usdt', v_active.payment_amount_usdt,
          'original_amount_usd', v_active.original_amount_usd,
          'final_amount_usdt', v_active.final_amount_usdt,
          'discount_amount_usdt', coalesce(v_active.discount_amount_usdt, 0.0000),
          'coupon_code', v_active.coupon_code,
          'currency', v_active.currency,
          'network', v_active.network,
          'destination_address', v_active.destination_address,
          'expires_at', v_active.expires_at,
          'duration_days', v_active.subscription_duration_days,
          'expires_in_seconds', v_remaining_seconds
        );
      END IF;

      -- Incompatible or expiring soon: prepare supersede cancellation inside subtransaction
      IF v_active_plan <> pg_catalog.lower(pg_catalog.btrim(p_plan_id)) THEN
        v_cancel_reason := 'Superseded by switch to ' || p_plan_id || ' plan';
      ELSIF v_active.network <> p_network OR v_active.currency <> p_currency THEN
        v_cancel_reason := 'Superseded by switch to ' || p_currency || ' on ' || p_network;
      ELSIF v_normalized_active_coupon <> v_normalized_req_coupon THEN
        v_cancel_reason := 'Superseded by updated coupon checkout';
      ELSE
        v_cancel_reason := 'Superseded by refreshed payment checkout window';
      END IF;

      v_needs_supersede := true;
    ELSE
      UPDATE public.payment_orders
      SET status = 'expired',
          failure_reason = COALESCE(NULLIF(pg_catalog.btrim(failure_reason), ''), '20-minute validity period expired without payment'),
          updated_at = pg_catalog.now()
      WHERE id = v_active.id
        AND status = 'pending'
        AND expires_at <= pg_catalog.now()
        AND NOT public.payment_order_has_evidence(
          detected_at, confirmed_at, tx_id, bybit_deposit_id, block_hash, confirmations, received_amount
        );
    END IF;
  END IF;

  -- 7.A. Non-blocking global sweep of unlocked stale evidence-free pending orders
  WITH stale_expired AS (
    SELECT id
    FROM public.payment_orders
    WHERE status = 'pending'
      AND expires_at <= pg_catalog.now()
      AND NOT public.payment_order_has_evidence(
        detected_at, confirmed_at, tx_id, bybit_deposit_id, block_hash, confirmations, received_amount
      )
    ORDER BY id
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.payment_orders po
  SET status = 'expired',
      failure_reason = COALESCE(NULLIF(pg_catalog.btrim(po.failure_reason), ''), '20-minute validity period expired without payment'),
      updated_at = pg_catalog.now()
  FROM stale_expired
  WHERE po.id = stale_expired.id
    AND po.status = 'pending'
    AND NOT public.payment_order_has_evidence(
      po.detected_at, po.confirmed_at, po.tx_id, po.bybit_deposit_id, po.block_hash, po.confirmations, po.received_amount
    );

  -- 7.B. Atomic subtransaction: supersede prior unexpired order if needed and acquire unique payment amount
  BEGIN
    IF v_needs_supersede THEN
      UPDATE public.payment_orders
      SET status = 'cancelled',
          failure_reason = v_cancel_reason,
          updated_at = pg_catalog.now()
      WHERE id = v_active.id
        AND status = 'pending'
        AND NOT public.payment_order_has_evidence(
          detected_at, confirmed_at, tx_id, bybit_deposit_id, block_hash, confirmations, received_amount
        );

      GET DIAGNOSTICS v_cancelled_count = ROW_COUNT;
      IF v_cancelled_count = 0 THEN
        RAISE EXCEPTION 'DOCUNEXA_CANCELLATION_FAILED' USING ERRCODE = 'P0001';
      END IF;
    END IF;

    FOR v_cand_amount IN (
      SELECT cand_amt
      FROM (
        SELECT 0 AS prio, v_normalized_preferred AS cand_amt, 0.0::double precision AS rnd
        WHERE v_normalized_preferred IS NOT NULL
        UNION ALL
        SELECT 1 AS prio, pg_catalog.round(p_final_amount_usdt + (n::NUMERIC / 10000.0), 4)::NUMERIC(18, 6) AS cand_amt, pg_catalog.random() AS rnd
        FROM pg_catalog.generate_series(10, 99) AS s(n)
        WHERE v_normalized_preferred IS NULL
           OR pg_catalog.round(p_final_amount_usdt + (n::NUMERIC / 10000.0), 4)::NUMERIC(18, 6) <> v_normalized_preferred
      ) candidates
      WHERE NOT EXISTS (
        SELECT 1 FROM public.payment_orders po
        WHERE po.status IN ('pending', 'detected')
          AND po.payment_amount_usdt = candidates.cand_amt
      )
      ORDER BY prio ASC, rnd ASC
    )
    LOOP
      IF NOT pg_catalog.pg_try_advisory_xact_lock(
        pg_catalog.hashtextextended('payment_amount_lock:' || v_cand_amount::TEXT, 2)
      ) THEN
        CONTINUE;
      END IF;

      IF EXISTS (
        SELECT 1 FROM public.payment_orders po
        WHERE po.status IN ('pending', 'detected')
          AND po.payment_amount_usdt = v_cand_amount
      ) THEN
        CONTINUE;
      END IF;

      BEGIN
        INSERT INTO public.payment_orders (
          user_id,
          order_id,
          product,
          plan_id,
          subscription_duration_days,
          base_amount_usd,
          original_amount_usd,
          discount_amount_usdt,
          final_amount_usdt,
          coupon_id,
          coupon_code,
          discount_type,
          payment_amount_usdt,
          currency,
          network,
          destination_address,
          status,
          expires_at,
          created_at,
          updated_at
        ) VALUES (
          p_user_id,
          p_order_id,
          p_plan_id,
          p_plan_id,
          p_duration_days,
          p_base_amount_usd,
          p_original_amount_usd,
          p_discount_amount_usdt,
          p_final_amount_usdt,
          p_coupon_id,
          p_coupon_code,
          p_discount_type,
          v_cand_amount,
          p_currency,
          p_network,
          p_destination_address,
          'pending',
          p_expires_at,
          pg_catalog.now(),
          pg_catalog.now()
        );

        v_unique_amount := v_cand_amount;
        v_inserted := true;
        EXIT;
      EXCEPTION
        WHEN unique_violation THEN
          GET STACKED DIAGNOSTICS v_constraint_name = CONSTRAINT_NAME;
          IF v_constraint_name = 'idx_unique_active_payment_amount' THEN
            CONTINUE;
          END IF;
          RAISE;
      END;
    END LOOP;

    IF NOT v_inserted OR v_unique_amount IS NULL THEN
      RAISE EXCEPTION 'DOCUNEXA_AMOUNTS_EXHAUSTED' USING ERRCODE = 'P0001';
    END IF;
  EXCEPTION
    WHEN SQLSTATE 'P0001' THEN
      IF SQLERRM = 'DOCUNEXA_CANCELLATION_FAILED' THEN
        RETURN pg_catalog.jsonb_build_object(
          'success', false,
          'error', 'Failed to safely cancel prior pending order. Order state may have changed concurrently.',
          'code', 'CANCELLATION_FAILED'
        );
      ELSIF SQLERRM = 'DOCUNEXA_AMOUNTS_EXHAUSTED' THEN
        RETURN pg_catalog.jsonb_build_object(
          'success', false,
          'error', 'All unique payment amounts for this price are currently in use. Please retry in a few moments.',
          'code', 'AMOUNTS_EXHAUSTED'
        );
      END IF;
      RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'reused', false,
    'order_id', p_order_id,
    'plan', p_plan_id,
    'payment_amount_usdt', v_unique_amount,
    'original_amount_usd', p_original_amount_usd,
    'final_amount_usdt', p_final_amount_usdt,
    'discount_amount_usdt', coalesce(p_discount_amount_usdt, 0.0000),
    'coupon_code', p_coupon_code,
    'currency', p_currency,
    'network', p_network,
    'destination_address', p_destination_address,
    'expires_at', p_expires_at,
    'duration_days', p_duration_days,
    'expires_in_seconds', 1200
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_payment_order_atomic(
  UUID, TEXT, TEXT, INTEGER, NUMERIC, NUMERIC, NUMERIC, NUMERIC,
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, NUMERIC
) FROM PUBLIC;

REVOKE EXECUTE ON FUNCTION public.create_payment_order_atomic(
  UUID, TEXT, TEXT, INTEGER, NUMERIC, NUMERIC, NUMERIC, NUMERIC,
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, NUMERIC
) FROM anon, authenticated;

GRANT EXECUTE ON FUNCTION public.create_payment_order_atomic(
  UUID, TEXT, TEXT, INTEGER, NUMERIC, NUMERIC, NUMERIC, NUMERIC,
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, NUMERIC
) TO service_role;

-- ------------------------------------------------------------------------------
-- 4. Upgrade public.confirm_payment_order
-- ------------------------------------------------------------------------------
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
  -- 1. Select and lock the payment order FOR UPDATE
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

  -- 2. Select and lock user profile early FOR UPDATE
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

  -- 3. Idempotency & Conflicting Evidence Check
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

    -- Return idempotent confirmation without re-mutating profile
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

  -- 4. Replay Protection: Ensure tx_id and bybit_deposit_id are not consumed by other confirmed orders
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

  -- 5. Resolve Authoritative Purchased Plan Early
  v_purchased_plan := lower(COALESCE(v_order.plan_id, v_order.product, 'ad_free'));

  -- Free orders must not be confirmed via payment RPC
  IF v_purchased_plan = 'free' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Free orders cannot be confirmed through payment confirmation RPC.',
      'code', 'INVALID_FREE_ORDER'
    );
  END IF;

  -- 6. Process coupon redemption if attached to order
  IF v_order.coupon_id IS NOT NULL THEN
    SELECT * INTO v_coupon
    FROM public.coupons
    WHERE id = v_order.coupon_id
    FOR UPDATE;

    IF FOUND THEN
      -- 6.A. Validate Plan Applicability
      IF v_coupon.applicable_plan_ids IS NOT NULL AND array_length(v_coupon.applicable_plan_ids, 1) > 0 THEN
        IF NOT (v_purchased_plan = ANY(v_coupon.applicable_plan_ids)) THEN
          RETURN jsonb_build_object(
            'success', false,
            'error', 'Coupon is not valid for the purchased plan (' || v_purchased_plan || ').',
            'code', 'COUPON_NOT_VALID_FOR_PLAN'
          );
        END IF;
      END IF;

      -- Check if this order has not yet been redeemed
      IF NOT EXISTS (
        SELECT 1 FROM public.coupon_redemptions WHERE payment_order_id = v_order.id
      ) THEN
        -- 6.B. Verify max redemptions limit if set
        IF v_coupon.max_redemptions IS NOT NULL AND v_coupon.redemption_count >= v_coupon.max_redemptions THEN
          -- Route into detected/manual-review workflow without granting entitlement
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

        -- 6.C. Verify per-user redemption limit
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

        -- 6.D. Verify Maximum Unique Users Limit
        v_is_new_unique_user := NOT EXISTS (
          SELECT 1 FROM public.coupon_redemptions
          WHERE coupon_id = v_order.coupon_id AND user_id = v_order.user_id
        );

        IF v_is_new_unique_user AND v_coupon.max_unique_users IS NOT NULL THEN
          SELECT count(DISTINCT user_id) INTO v_unique_users_count
          FROM public.coupon_redemptions
          WHERE coupon_id = v_order.coupon_id;

          IF v_unique_users_count >= v_coupon.max_unique_users THEN
            -- Capacity exhausted: do NOT grant entitlement, preserve evidence and route to manual review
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

        -- 6.E. Insert redemption record atomically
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

        -- 6.F. Evaluate post-redemption exhaustion:
        --      Automatically set active = false after last permitted redemption without altering expires_at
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

  -- 7. Authoritative Plan Duration Resolution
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

  -- 8. Lifetime Entitlement & Active Pro Status Evaluation
  v_is_purchased_pro := v_purchased_plan IN ('weekly_pro', 'monthly_pro', 'yearly_pro');
  v_is_active_pro := v_profile.plan IN ('weekly_pro', 'monthly_pro', 'yearly_pro')
                     AND v_profile.subscription_expires_at IS NOT NULL
                     AND v_profile.subscription_expires_at > v_now;

  v_is_lifetime := COALESCE(v_profile.is_lifetime_ad_free, false)
                   OR v_profile.plan = 'ad_free'
                   OR v_purchased_plan = 'ad_free';

  -- 9. Pro Downgrade Protection: Never downgrade an active Pro plan when purchasing standard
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

  -- 11. Update Payment Order atomically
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

  -- 12. Update Customer Profile Entitlement atomically
  UPDATE public.profiles
  SET plan = v_target_plan,
      is_lifetime_ad_free = v_final_is_lifetime,
      subscription_started_at = v_start_at,
      subscription_expires_at = v_expires_at,
      updated_at = v_now
  WHERE id = v_order.user_id;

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

DO $$
BEGIN
  REVOKE ALL ON FUNCTION public.confirm_payment_order(TEXT, TEXT, TEXT, TEXT, INTEGER, NUMERIC) FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.confirm_payment_order(TEXT, TEXT, TEXT, TEXT, INTEGER, NUMERIC) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION public.confirm_payment_order(TEXT, TEXT, TEXT, TEXT, INTEGER, NUMERIC) FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.confirm_payment_order(TEXT, TEXT, TEXT, TEXT, INTEGER, NUMERIC) TO service_role;
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 5. Upgrade public.admin_approve_payment_atomic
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

  -- 5. Replay Protection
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

    -- Validate Plan Applicability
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

      -- Validate Maximum Unique Users Limit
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

      -- Post-redemption exhaustion evaluation: auto-deactivate without changing expires_at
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
-- 6. Upgrade public.redeem_zero_cost_coupon_atomic
-- ------------------------------------------------------------------------------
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
  v_unique_users_count INT;
  v_is_new_unique_user BOOLEAN := false;
  v_should_deactivate BOOLEAN := false;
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
      IF v_existing_order.user_id <> p_user_id THEN
        RETURN jsonb_build_object(
          'success', false,
          'error', 'Order ID already exists and is associated with another customer account.',
          'code', 'ORDER_OWNERSHIP_MISMATCH'
        );
      END IF;

      IF v_existing_order.coupon_id IS DISTINCT FROM p_coupon_id THEN
        RETURN jsonb_build_object(
          'success', false,
          'error', 'Order ID was confirmed with a different coupon.',
          'code', 'ORDER_COUPON_MISMATCH'
        );
      END IF;

      IF lower(COALESCE(v_existing_order.plan_id, v_existing_order.product, '')) <> v_requested_plan THEN
        RETURN jsonb_build_object(
          'success', false,
          'error', 'Order ID was confirmed with a different subscription plan.',
          'code', 'ORDER_PLAN_MISMATCH'
        );
      END IF;

      RETURN jsonb_build_object(
        'success', true,
        'already_confirmed', true,
        'order_id', p_order_id,
        'payment_order_id', v_existing_order.id,
        'plan', COALESCE(v_existing_order.plan_id, v_existing_order.product),
        'message', 'Complimentary order was previously confirmed with identical details.'
      );
    ELSE
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Order ID already exists in status "' || v_existing_order.status || '" and cannot be redeemed.',
        'code', 'ORDER_ALREADY_EXISTS'
      );
    END IF;
  END IF;

  -- 2.B. Lock lingering pending/detected orders for customer in ascending primary key order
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

  -- Check grandfathered permanent Ad-Free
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

  IF NOT v_coupon.active THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'This coupon is currently inactive.',
      'code', 'COUPON_INACTIVE'
    );
  END IF;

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

  -- Verify Maximum Unique Users Limit
  v_is_new_unique_user := NOT EXISTS (
    SELECT 1 FROM public.coupon_redemptions
    WHERE coupon_id = p_coupon_id AND user_id = p_user_id
  );

  IF v_is_new_unique_user AND v_coupon.max_unique_users IS NOT NULL THEN
    SELECT count(DISTINCT user_id) INTO v_unique_users_count
    FROM public.coupon_redemptions
    WHERE coupon_id = p_coupon_id;

    IF v_unique_users_count >= v_coupon.max_unique_users THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'This coupon has reached its maximum unique user capacity.',
        'code', 'COUPON_CAPACITY_EXHAUSTED'
      );
    END IF;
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

  -- 14. Increment coupon redemption count and auto-deactivate if capacity exhausted
  SELECT count(DISTINCT user_id) INTO v_unique_users_count
  FROM public.coupon_redemptions
  WHERE coupon_id = p_coupon_id;

  v_should_deactivate := (
    (v_coupon.max_redemptions IS NOT NULL AND (v_coupon.redemption_count + 1) >= v_coupon.max_redemptions)
    OR
    (v_coupon.max_unique_users IS NOT NULL AND v_unique_users_count >= v_coupon.max_unique_users)
  );

  UPDATE public.coupons
  SET redemption_count = redemption_count + 1,
      active = CASE WHEN v_should_deactivate THEN false ELSE active END,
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

