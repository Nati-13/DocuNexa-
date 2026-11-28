-- Migration: 20261113080000_harmonize_create_payment_order_lock_hierarchy.sql
-- Description: Harmonize row lock hierarchy in public.create_payment_order_atomic to prevent
--              deadlocks with concurrent payment confirmation, admin approval, and zero-cost redemption.
--
-- Global Lock Hierarchy:
--   Level 1: payment_orders (ordered deterministically by id)
--   Level 2: profiles
--   Level 3: coupons
--
-- Prior to this migration, create_payment_order_atomic locked public.profiles FOR UPDATE before
-- locking or updating existing public.payment_orders rows. When a concurrent webhook or admin
-- approval locked a payment order and attempted to lock the profile, a circular wait (deadlock 40P01)
-- could occur. This migration pre-locks all existing pending/detected orders for the user in
-- primary-key order before acquiring the profile lock.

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
  --    Locks are acquired in deterministic ascending order of id to prevent deadlocks
  --    with concurrent confirmation, approval, or webhook transactions.
  --    Do NOT use LIMIT 1 here because subsequent steps inspect, expire, supersede, or reuse rows.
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

  -- 4. Check grandfathered permanent Ad-Free status
  IF v_profile.plan = 'ad_free' AND p_plan_id NOT IN ('weekly_pro', 'monthly_pro', 'yearly_pro') THEN
    RETURN pg_catalog.jsonb_build_object(
      'success', true,
      'already_paid', true,
      'message', 'Your account is already grandfathered with permanent Lifetime Ad-Free access.'
    );
  END IF;

  v_normalized_preferred := CASE
    WHEN p_preferred_amount IS NOT NULL AND p_preferred_amount > 0 THEN pg_catalog.round(p_preferred_amount, 6)::NUMERIC(18, 6)
    ELSE NULL
  END;

  -- 5.A. Expire elapsed, evidence-free pending orders for this user so expired rows never
  --      permanently block future checkouts. Never expires detected/confirmed or evidenced rows.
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

  -- 5.B. Locate any remaining active order (unexpired pending, detected, or evidenced order)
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
      -- Evaluate plan, coupon, network, currency, and remaining expiration window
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

  -- 6.A. Non-blocking global sweep of unlocked stale evidence-free pending orders so expired
  --      amount slots are freed without waiting on concurrent payment verifiers.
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

  -- 6.B & 7. Atomic subtransaction (savepoint): supersede prior unexpired order if needed,
  --          acquire non-blocking 64-bit per-amount advisory lock, re-check active rows,
  --          and retry inside inner savepoint if idx_unique_active_payment_amount collides.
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
        -- Matches idx_unique_active_payment_amount predicate across all pending/detected rows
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

      -- Re-verify after obtaining per-amount advisory lock against concurrent commits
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

-- Function security attributes and role permissions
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

-- Verification block
DO $$
DECLARE
  v_proc RECORD;
BEGIN
  SELECT p.proname, p.prosecdef, pg_get_functiondef(p.oid) AS def
  INTO v_proc
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'create_payment_order_atomic';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Verification failed: public.create_payment_order_atomic does not exist.';
  END IF;

  IF NOT v_proc.prosecdef THEN
    RAISE EXCEPTION 'Verification failed: public.create_payment_order_atomic must be SECURITY DEFINER.';
  END IF;
END $$;

