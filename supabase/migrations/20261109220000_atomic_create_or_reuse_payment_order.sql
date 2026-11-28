-- Migration: 20261109220000_atomic_create_or_reuse_payment_order.sql
-- Description: Atomic PostgreSQL procedure for cross-instance checkout serialization,
--              safe order reuse, expiry reconciliation, plan-aware superseding,
--              contention-safe unique amount allocation, and active order uniqueness.
-- Deployment: Execute via Supabase SQL Editor or Supabase CLI. Requires service_role.

-- 1. Shared pure predicate identifying orders with recorded payment/tx evidence.
-- Orders with ANY evidence (tx_id, deposit ID, detected_at, confirmations, received_amount > 0,
-- confirmed_at, block_hash) must NEVER be automatically expired or superseded.
CREATE OR REPLACE FUNCTION public.payment_order_has_evidence(
  p_detected_at TIMESTAMPTZ,
  p_confirmed_at TIMESTAMPTZ,
  p_tx_id TEXT,
  p_bybit_deposit_id TEXT,
  p_block_hash TEXT,
  p_confirmations INTEGER,
  p_received_amount NUMERIC
)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public
AS $$
  SELECT (
    p_detected_at IS NOT NULL
    OR p_confirmed_at IS NOT NULL
    OR NULLIF(btrim(coalesce(p_tx_id, '')), '') IS NOT NULL
    OR NULLIF(btrim(coalesce(p_bybit_deposit_id, '')), '') IS NOT NULL
    OR NULLIF(btrim(coalesce(p_block_hash, '')), '') IS NOT NULL
    OR p_confirmations IS NOT NULL
    OR coalesce(p_received_amount, 0) > 0
  );
$$;

REVOKE ALL ON FUNCTION public.payment_order_has_evidence(TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, TEXT, INTEGER, NUMERIC) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.payment_order_has_evidence(TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, TEXT, INTEGER, NUMERIC) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.payment_order_has_evidence(TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, TEXT, INTEGER, NUMERIC) TO service_role;

-- 2. Safely expire elapsed, evidence-free pending orders whose payment window has passed
--    before installing the partial unique active-order index. Never touches unexpired orders,
--    'detected'/'confirmed' rows, or any row with recorded payment evidence.
UPDATE public.payment_orders
SET status = 'expired',
    failure_reason = COALESCE(NULLIF(trim(failure_reason), ''), '20-minute validity period expired without payment'),
    updated_at = now()
WHERE status = 'pending'
  AND expires_at <= now()
  AND NOT public.payment_order_has_evidence(
    detected_at, confirmed_at, tx_id, bybit_deposit_id, block_hash, confirmations, received_amount
  );

-- 3. Partial unique index guaranteeing at most ONE active (pending/detected) order per user
-- This serves as database-level defense-in-depth against race conditions.
CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_orders_user_active_unique
  ON public.payment_orders (user_id)
  WHERE status IN ('pending', 'detected');

-- 4. Partial index accelerating stale pending-order expiration sweeps
CREATE INDEX IF NOT EXISTS idx_payment_orders_pending_expires_at
  ON public.payment_orders (expires_at)
  WHERE status = 'pending';

-- 5. Atomic procedure for payment order creation, expiry cleanup, plan-aware reuse, and cancellation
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
SET search_path = public, pg_temp
AS $$
DECLARE
  v_profile RECORD;
  v_active RECORD;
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
BEGIN
  -- 1. PostgreSQL transaction-level advisory lock keyed by user ID
  -- Serializes checkout requests for the same user across all Vercel serverless instances
  PERFORM pg_advisory_xact_lock(hashtext('user_checkout_lock:' || p_user_id::TEXT));

  -- 2. Lock profile row FOR UPDATE
  SELECT * INTO v_profile
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Customer profile not found in database.',
      'code', 'PROFILE_NOT_FOUND'
    );
  END IF;

  -- 3. Check grandfathered permanent Ad-Free status
  IF v_profile.plan = 'ad_free' AND p_plan_id NOT IN ('weekly_pro', 'monthly_pro', 'yearly_pro') THEN
    RETURN jsonb_build_object(
      'success', true,
      'already_paid', true,
      'message', 'Your account is already grandfathered with permanent Lifetime Ad-Free access.'
    );
  END IF;

  v_normalized_preferred := CASE
    WHEN p_preferred_amount IS NOT NULL AND p_preferred_amount > 0 THEN round(p_preferred_amount, 6)::NUMERIC(18, 6)
    ELSE NULL
  END;

  -- 4.A. Expire elapsed evidence-free pending orders for this user so expired rows never block
  --      a new checkout. Preserves all rows with payment evidence or non-pending status.
  UPDATE public.payment_orders
  SET status = 'expired',
      failure_reason = COALESCE(NULLIF(trim(failure_reason), ''), '20-minute validity period expired without payment'),
      updated_at = now()
  WHERE user_id = p_user_id
    AND status = 'pending'
    AND expires_at <= now()
    AND NOT public.payment_order_has_evidence(
      detected_at, confirmed_at, tx_id, bybit_deposit_id, block_hash, confirmations, received_amount
    );

  -- 4.B. Locate any remaining active order (unexpired pending, detected, or evidenced order)
  SELECT * INTO v_active
  FROM public.payment_orders
  WHERE user_id = p_user_id
    AND status IN ('pending', 'detected')
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    -- Protect on-chain/provider detected payments even if the 20m window elapsed during settlement
    IF v_active.status = 'detected' THEN
      RETURN jsonb_build_object(
        'success', false,
        'conflict', true,
        'code', 'ORDER_PAYMENT_DETECTED',
        'order_id', v_active.order_id,
        'error', 'A payment has already been detected for this order and is being verified. Please wait for confirmation.'
      );
    END IF;

    -- Protect any pending order carrying transaction/deposit evidence (e.g., submitted Bybit txID)
    IF public.payment_order_has_evidence(
      v_active.detected_at,
      v_active.confirmed_at,
      v_active.tx_id,
      v_active.bybit_deposit_id,
      v_active.block_hash,
      v_active.confirmations,
      v_active.received_amount
    ) THEN
      RETURN jsonb_build_object(
        'success', false,
        'conflict', true,
        'code', 'ORDER_PAYMENT_PENDING_REVIEW',
        'order_id', v_active.order_id,
        'error', 'Payment evidence has already been submitted for an existing order and is awaiting verification. Please wait for review or contact support.'
      );
    END IF;

    IF v_active.expires_at > now() THEN
      -- Evaluate plan, coupon, network, currency, and remaining expiration window
      v_remaining_seconds := GREATEST(0, floor(extract(epoch FROM (v_active.expires_at - now())))::INTEGER);
      v_active_plan := lower(trim(coalesce(v_active.plan_id, v_active.product, '')));
      v_normalized_active_coupon := lower(trim(coalesce(v_active.coupon_code, '')));
      v_normalized_req_coupon := lower(trim(coalesce(p_coupon_code, '')));

      -- Exact match: identical plan, identical coupon, identical network, identical currency, and >120s remaining
      IF v_active_plan = lower(trim(p_plan_id))
         AND v_normalized_active_coupon = v_normalized_req_coupon
         AND v_active.network = p_network
         AND v_active.currency = p_currency
         AND v_remaining_seconds > 120 THEN

        RETURN jsonb_build_object(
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

      -- Incompatible or nearing expiry: prepare cancellation inside atomic supersede/insert savepoint
      IF v_active_plan <> lower(trim(p_plan_id)) THEN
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
          failure_reason = COALESCE(NULLIF(trim(failure_reason), ''), '20-minute validity period expired without payment'),
          updated_at = now()
      WHERE id = v_active.id
        AND status = 'pending'
        AND expires_at <= now()
        AND NOT public.payment_order_has_evidence(
          detected_at, confirmed_at, tx_id, bybit_deposit_id, block_hash, confirmations, received_amount
        );
    END IF;
  END IF;

  -- 5.A. Non-blocking global sweep of unlocked stale evidence-free pending orders so expired
  --      slots are freed without waiting on concurrent verifiers. Any locked row skipped here
  --      remains status='pending' and is still excluded by Step 5.B's strict status filter.
  WITH stale_expired AS (
    SELECT id
    FROM public.payment_orders
    WHERE status = 'pending'
      AND expires_at <= now()
      AND NOT public.payment_order_has_evidence(
        detected_at, confirmed_at, tx_id, bybit_deposit_id, block_hash, confirmations, received_amount
      )
    ORDER BY id
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.payment_orders po
  SET status = 'expired',
      failure_reason = COALESCE(NULLIF(trim(po.failure_reason), ''), '20-minute validity period expired without payment'),
      updated_at = now()
  FROM stale_expired
  WHERE po.id = stale_expired.id
    AND po.status = 'pending';

  -- 5.B & 6. Atomic subtransaction: supersede prior unexpired order (if needed), acquire
  -- non-blocking per-amount lock, double-check active status, and insert with unique-violation retry.
  BEGIN
    IF v_needs_supersede THEN
      UPDATE public.payment_orders
      SET status = 'cancelled',
          failure_reason = v_cancel_reason,
          updated_at = now()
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
        SELECT 1 AS prio, round(p_final_amount_usdt + (n::NUMERIC / 10000.0), 4)::NUMERIC(18, 6) AS cand_amt, random() AS rnd
        FROM generate_series(10, 99) AS s(n)
        WHERE v_normalized_preferred IS NULL
           OR round(p_final_amount_usdt + (n::NUMERIC / 10000.0), 4)::NUMERIC(18, 6) <> v_normalized_preferred
      ) candidates
      WHERE NOT EXISTS (
        -- Matches idx_unique_active_payment_amount predicate across all pending/detected rows
        SELECT 1 FROM public.payment_orders po
        WHERE po.status IN ('pending', 'detected')
          AND po.payment_amount_usdt = candidates.cand_amt
      )
      ORDER BY prio ASC, rnd ASC
    )
    LOOP
      IF NOT pg_try_advisory_xact_lock(hashtext('payment_amount_lock:' || v_cand_amount::TEXT)) THEN
        CONTINUE;
      END IF;

      -- Re-verify after obtaining per-amount lock against concurrent commits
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
          now(),
          now()
        );

        v_unique_amount := v_cand_amount;
        v_inserted := true;
        EXIT;
      EXCEPTION
        WHEN unique_violation THEN
          GET STACKED DIAGNOSTICS v_constraint_name = CONSTRAINT_NAME;
          IF v_constraint_name = 'idx_unique_active_payment_amount' THEN
            -- Contended amount was committed by a concurrent transaction; try next free candidate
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
        RETURN jsonb_build_object(
          'success', false,
          'error', 'Failed to safely cancel prior pending order. Order state may have changed concurrently.',
          'code', 'CANCELLATION_FAILED'
        );
      ELSIF SQLERRM = 'DOCUNEXA_AMOUNTS_EXHAUSTED' THEN
        RETURN jsonb_build_object(
          'success', false,
          'error', 'All unique payment amounts for this price are currently in use. Please retry in a few moments.',
          'code', 'AMOUNTS_EXHAUSTED'
        );
      END IF;
      RAISE;
  END;

  RETURN jsonb_build_object(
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

-- Security: Service role access only
REVOKE ALL ON FUNCTION public.create_payment_order_atomic FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.create_payment_order_atomic FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_payment_order_atomic TO service_role;

