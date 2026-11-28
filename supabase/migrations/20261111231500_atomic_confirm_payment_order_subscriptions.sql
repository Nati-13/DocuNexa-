-- ==============================================================================
-- DocuNexa Migration: Atomic Subscription-Aware Payment Confirmation RPC
-- Migration: 20261111231500_atomic_confirm_payment_order_subscriptions.sql
--
-- Objective:
-- 1. Ensure public.profiles has explicit is_lifetime_ad_free tracking column,
--    backfilling existing grandfathered accounts so permanent ad-free entitlement
--    is preserved independently of temporary Pro subscriptions.
-- 2. Upgrade public.confirm_payment_order() to atomically resolve subscription
--    plan tiers, prevent active Pro plan downgrades upon standard plan purchases,
--    compute exact start and expiry timestamps, enforce strict replay protection
--    across both tx_id and bybit_deposit_id, and guarantee atomic execution
--    between payment_orders, coupons, and profiles in a single transaction.
-- ==============================================================================

-- 1. Add explicit is_lifetime_ad_free column to profiles if missing
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_lifetime_ad_free BOOLEAN NOT NULL DEFAULT false;

-- 2. Backfill existing grandfathered lifetime accounts
UPDATE public.profiles
SET is_lifetime_ad_free = true
WHERE plan = 'ad_free';

-- 3. Create partial index on is_lifetime_ad_free for fast entitlement evaluation
CREATE INDEX IF NOT EXISTS idx_profiles_is_lifetime_ad_free
  ON public.profiles(is_lifetime_ad_free)
  WHERE is_lifetime_ad_free = true;

-- 4. Atomic Subscription-Aware Payment Confirmation Stored Procedure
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

  -- 5. Process coupon redemption if attached to order
  IF v_order.coupon_id IS NOT NULL THEN
    SELECT * INTO v_coupon
    FROM public.coupons
    WHERE id = v_order.coupon_id
    FOR UPDATE;

    IF FOUND THEN
      -- Verify max redemptions limit if set
      IF v_coupon.max_redemptions IS NOT NULL AND v_coupon.redemption_count >= v_coupon.max_redemptions THEN
        RETURN jsonb_build_object(
          'success', false,
          'error', 'Coupon maximum redemptions reached',
          'code', 'COUPON_LIMIT_REACHED'
        );
      END IF;

      -- Verify per-user redemption limit
      SELECT count(*) INTO v_user_redemptions_count
      FROM public.coupon_redemptions
      WHERE coupon_id = v_order.coupon_id AND user_id = v_order.user_id;

      IF v_user_redemptions_count >= v_coupon.max_redemptions_per_user THEN
        RETURN jsonb_build_object(
          'success', false,
          'error', 'User maximum redemptions reached for this coupon',
          'code', 'USER_COUPON_LIMIT_REACHED'
        );
      END IF;

      -- Insert redemption record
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

      -- Increment coupon redemption count atomically
      UPDATE public.coupons
      SET redemption_count = redemption_count + 1,
          updated_at = v_now
      WHERE id = v_order.coupon_id;
    END IF;
  END IF;

  -- 6. Authoritative Plan & Duration Resolution
  v_purchased_plan := lower(COALESCE(v_order.plan_id, v_order.product, 'ad_free'));

  -- Free orders must not be confirmed via payment RPC
  IF v_purchased_plan = 'free' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Free orders cannot be confirmed through payment confirmation RPC.',
      'code', 'INVALID_FREE_ORDER'
    );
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

  -- Guard: Only validated plans are accepted
  IF v_purchased_plan NOT IN ('weekly', 'weekly_pro', 'monthly', 'monthly_pro', 'yearly', 'yearly_pro', 'ad_free') THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Unrecognized plan identifier: ' || COALESCE(v_purchased_plan, '<null>'),
      'code', 'UNKNOWN_PLAN'
    );
  END IF;

  -- 7. Lifetime Entitlement & Active Pro Status Evaluation
  v_is_purchased_pro := v_purchased_plan IN ('weekly_pro', 'monthly_pro', 'yearly_pro');
  v_is_active_pro := v_profile.plan IN ('weekly_pro', 'monthly_pro', 'yearly_pro')
                     AND v_profile.subscription_expires_at IS NOT NULL
                     AND v_profile.subscription_expires_at > v_now;

  -- Customer has lifetime entitlement if flagged on profile, on ad_free plan, or explicit ad_free order
  v_is_lifetime := COALESCE(v_profile.is_lifetime_ad_free, false)
                   OR v_profile.plan = 'ad_free'
                   OR v_purchased_plan = 'ad_free';

  -- 8. Pro Downgrade Protection: Never downgrade an active Pro plan when customer purchases standard
  IF v_is_active_pro AND NOT v_is_purchased_pro THEN
    v_target_plan := v_profile.plan;
  ELSE
    v_target_plan := v_purchased_plan;
  END IF;

  -- 9. Expiration & Start Calculation
  IF v_target_plan = 'ad_free' THEN
    v_expires_at := NULL;
    v_start_at := COALESCE(v_profile.subscription_started_at, v_now);
  ELSIF v_duration_days > 0 THEN
    -- Active subscription extension (stacks on existing expiry)
    IF v_profile.subscription_expires_at IS NOT NULL AND v_profile.subscription_expires_at > v_now THEN
      v_expires_at := v_profile.subscription_expires_at + (v_duration_days || ' days')::interval;
      v_start_at := COALESCE(v_profile.subscription_started_at, v_now);
    ELSE
      -- Expired or new subscription starts from current time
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

  -- 10. Update Payment Order atomically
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

  -- 11. Update Customer Profile Entitlement atomically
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

-- Security Hardening: Revoke public execution; grant strictly to service_role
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
