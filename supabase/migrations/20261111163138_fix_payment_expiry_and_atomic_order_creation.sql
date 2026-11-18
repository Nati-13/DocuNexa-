-- Migration: 20261111163138_fix_payment_expiry_and_atomic_order_creation.sql
-- Description: Forward-only repair updating public.create_payment_order_atomic,
--              installing public.payment_order_has_evidence, and conditionally
--              creating idx_payment_orders_pending_expires_at after verifying
--              existing catalog definitions, indexes, ownership, and grants.
-- Safety:      Does not modify migration history, does not repeat historical
--              table-wide expiry updates, and never deletes orders or alters
--              historical payment evidence. Fails closed on catalog mismatch.

-- 1. Pre-flight catalog verification: verify payment_orders column types,
--    existing partial unique indexes, optional expiry index definition, and
--    existing RPC signature/security attributes before replacing or creating objects.
DO $$
DECLARE
  v_col RECORD;
  v_idx RECORD;
  v_expected_idx_def TEXT;
  v_proc RECORD;
  v_proc_count INTEGER;
  v_expected_atomic_identity TEXT :=
    'p_user_id uuid, p_order_id text, p_plan_id text, p_duration_days integer, ' ||
    'p_base_amount_usd numeric, p_original_amount_usd numeric, ' ||
    'p_discount_amount_usdt numeric, p_final_amount_usdt numeric, ' ||
    'p_coupon_id uuid, p_coupon_code text, p_discount_type text, ' ||
    'p_currency text, p_network text, p_destination_address text, ' ||
    'p_expires_at timestamp with time zone, p_preferred_amount numeric';
  v_expected_atomic_full TEXT :=
    'p_user_id uuid, p_order_id text, p_plan_id text, p_duration_days integer, ' ||
    'p_base_amount_usd numeric, p_original_amount_usd numeric, ' ||
    'p_discount_amount_usdt numeric, p_final_amount_usdt numeric, ' ||
    'p_coupon_id uuid, p_coupon_code text, p_discount_type text, ' ||
    'p_currency text, p_network text, p_destination_address text, ' ||
    'p_expires_at timestamp with time zone, p_preferred_amount numeric DEFAULT NULL::numeric';
  v_expected_evidence_identity TEXT :=
    'p_detected_at timestamp with time zone, p_confirmed_at timestamp with time zone, ' ||
    'p_tx_id text, p_bybit_deposit_id text, p_block_hash text, ' ||
    'p_confirmations integer, p_received_amount numeric';
BEGIN
  IF pg_catalog.to_regclass('public.payment_orders') IS NULL THEN
    RAISE EXCEPTION 'Pre-flight failed: table public.payment_orders does not exist.';
  END IF;

  -- Verify exact payment_orders column types consumed by payment_order_has_evidence
  FOR v_col IN
    SELECT col_name, expected_sql_type
    FROM (
      VALUES
        ('detected_at', 'timestamp with time zone'),
        ('confirmed_at', 'timestamp with time zone'),
        ('tx_id', 'text'),
        ('bybit_deposit_id', 'text'),
        ('block_hash', 'text'),
        ('confirmations', 'integer'),
        ('received_amount', 'numeric(18,6)')
    ) AS expected(col_name, expected_sql_type)
  LOOP
    SELECT pg_catalog.format_type(a.atttypid, a.atttypmod) AS actual_sql_type
    INTO v_idx
    FROM pg_catalog.pg_attribute a
    WHERE a.attrelid = 'public.payment_orders'::regclass
      AND a.attname = v_col.col_name
      AND a.attnum > 0
      AND NOT a.attisdropped;

    IF NOT FOUND OR v_idx.actual_sql_type IS DISTINCT FROM v_col.expected_sql_type THEN
      RAISE EXCEPTION
        'Pre-flight failed: public.payment_orders.% expected type %, found %.',
        v_col.col_name,
        v_col.expected_sql_type,
        coalesce(v_idx.actual_sql_type, '<missing>');
    END IF;
  END LOOP;

  -- Verify idx_unique_active_payment_amount exists and matches exact partial unique definition
  v_expected_idx_def :=
    'CREATE UNIQUE INDEX idx_unique_active_payment_amount ON public.payment_orders USING btree (payment_amount_usdt) WHERE (status = ANY (ARRAY[''pending''::text, ''detected''::text]))';
  SELECT i.indisunique, i.indisvalid, pg_catalog.pg_get_indexdef(i.indexrelid) AS index_def
  INTO v_idx
  FROM pg_catalog.pg_index i
  JOIN pg_catalog.pg_class c ON c.oid = i.indexrelid
  WHERE i.indrelid = 'public.payment_orders'::regclass
    AND c.relname = 'idx_unique_active_payment_amount';

  IF NOT FOUND
     OR NOT v_idx.indisunique
     OR NOT v_idx.indisvalid
     OR v_idx.index_def IS DISTINCT FROM v_expected_idx_def THEN
    RAISE EXCEPTION
      'Pre-flight failed: idx_unique_active_payment_amount mismatch or missing (found: %).',
      coalesce(v_idx.index_def, '<missing>');
  END IF;

  -- Verify idx_payment_orders_user_active_unique exists and matches exact partial unique definition
  v_expected_idx_def :=
    'CREATE UNIQUE INDEX idx_payment_orders_user_active_unique ON public.payment_orders USING btree (user_id) WHERE (status = ANY (ARRAY[''pending''::text, ''detected''::text]))';
  SELECT i.indisunique, i.indisvalid, pg_catalog.pg_get_indexdef(i.indexrelid) AS index_def
  INTO v_idx
  FROM pg_catalog.pg_index i
  JOIN pg_catalog.pg_class c ON c.oid = i.indexrelid
  WHERE i.indrelid = 'public.payment_orders'::regclass
    AND c.relname = 'idx_payment_orders_user_active_unique';

  IF NOT FOUND
     OR NOT v_idx.indisunique
     OR NOT v_idx.indisvalid
     OR v_idx.index_def IS DISTINCT FROM v_expected_idx_def THEN
    RAISE EXCEPTION
      'Pre-flight failed: idx_payment_orders_user_active_unique mismatch or missing (found: %).',
      coalesce(v_idx.index_def, '<missing>');
  END IF;

  -- Verify idx_payment_orders_pending_expires_at if already present (do not assume IF NOT EXISTS validates definition)
  v_expected_idx_def :=
    'CREATE INDEX idx_payment_orders_pending_expires_at ON public.payment_orders USING btree (expires_at) WHERE (status = ''pending''::text)';
  SELECT i.indisunique, i.indisvalid, pg_catalog.pg_get_indexdef(i.indexrelid) AS index_def
  INTO v_idx
  FROM pg_catalog.pg_index i
  JOIN pg_catalog.pg_class c ON c.oid = i.indexrelid
  WHERE i.indrelid = 'public.payment_orders'::regclass
    AND c.relname = 'idx_payment_orders_pending_expires_at';

  IF FOUND THEN
    IF v_idx.indisunique
       OR NOT v_idx.indisvalid
       OR v_idx.index_def IS DISTINCT FROM v_expected_idx_def THEN
      RAISE EXCEPTION
        'Pre-flight failed: existing idx_payment_orders_pending_expires_at has unexpected definition: %.',
        v_idx.index_def;
    END IF;
  ELSIF pg_catalog.to_regclass('public.idx_payment_orders_pending_expires_at') IS NOT NULL THEN
    RAISE EXCEPTION
      'Pre-flight failed: relation public.idx_payment_orders_pending_expires_at already exists outside public.payment_orders.';
  END IF;

  -- Verify existing public.create_payment_order_atomic signature, volatility, owner, and SECURITY DEFINER
  SELECT count(*) INTO v_proc_count
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'create_payment_order_atomic';

  IF v_proc_count <> 1 THEN
    RAISE EXCEPTION
      'Pre-flight failed: expected 1 overload of public.create_payment_order_atomic, found %.',
      v_proc_count;
  END IF;

  SELECT
    pg_catalog.pg_get_function_identity_arguments(p.oid) AS identity_args,
    pg_catalog.pg_get_function_arguments(p.oid) AS full_args,
    pg_catalog.pg_get_function_result(p.oid) AS result_type,
    pg_catalog.pg_get_userbyid(p.proowner) AS owner_name,
    p.prosecdef AS security_definer,
    p.provolatile AS volatility
  INTO v_proc
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'create_payment_order_atomic';

  IF v_proc.identity_args IS DISTINCT FROM v_expected_atomic_identity
     OR v_proc.full_args IS DISTINCT FROM v_expected_atomic_full
     OR v_proc.result_type IS DISTINCT FROM 'jsonb'
     OR NOT v_proc.security_definer
     OR v_proc.volatility IS DISTINCT FROM 'v'
     OR v_proc.owner_name IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION
      'Pre-flight failed: existing public.create_payment_order_atomic definition differs unexpectedly (args=%, result=%, secdef=%, owner=%).',
      v_proc.full_args,
      v_proc.result_type,
      v_proc.security_definer,
      v_proc.owner_name;
  END IF;

  -- Verify public.payment_order_has_evidence if already present (e.g., after repaired 20261109220000)
  SELECT count(*) INTO v_proc_count
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'payment_order_has_evidence';

  IF v_proc_count > 1 THEN
    RAISE EXCEPTION
      'Pre-flight failed: expected at most 1 overload of public.payment_order_has_evidence, found %.',
      v_proc_count;
  ELSIF v_proc_count = 1 THEN
    SELECT
      pg_catalog.pg_get_function_identity_arguments(p.oid) AS identity_args,
      pg_catalog.pg_get_function_result(p.oid) AS result_type,
      pg_catalog.pg_get_userbyid(p.proowner) AS owner_name,
      p.prosecdef AS security_definer,
      p.provolatile AS volatility
    INTO v_proc
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'payment_order_has_evidence';

    IF v_proc.identity_args IS DISTINCT FROM v_expected_evidence_identity
       OR v_proc.result_type IS DISTINCT FROM 'boolean'
       OR v_proc.security_definer
       OR v_proc.volatility IS DISTINCT FROM 'i'
       OR v_proc.owner_name IS DISTINCT FROM 'postgres' THEN
      RAISE EXCEPTION
        'Pre-flight failed: existing public.payment_order_has_evidence differs unexpectedly (args=%, result=%, secdef=%, owner=%).',
        v_proc.identity_args,
        v_proc.result_type,
        v_proc.security_definer,
        v_proc.owner_name;
    END IF;
  END IF;
END $$;

-- 2. Install/update pure immutable predicate identifying orders with recorded payment/tx evidence.
--    Orders carrying ANY payment evidence must never be auto-expired or superseded.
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
    OR NULLIF(pg_catalog.btrim(coalesce(p_tx_id, '')), '') IS NOT NULL
    OR NULLIF(pg_catalog.btrim(coalesce(p_bybit_deposit_id, '')), '') IS NOT NULL
    OR NULLIF(pg_catalog.btrim(coalesce(p_block_hash, '')), '') IS NOT NULL
    OR p_confirmations IS NOT NULL
    OR coalesce(p_received_amount, 0) > 0
  );
$$;

REVOKE ALL ON FUNCTION public.payment_order_has_evidence(
  TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, TEXT, INTEGER, NUMERIC
) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.payment_order_has_evidence(
  TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, TEXT, INTEGER, NUMERIC
) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.payment_order_has_evidence(
  TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, TEXT, INTEGER, NUMERIC
) TO service_role;

-- 3. Create pending-expiry partial index only if absent (existing definition already validated above).
DO $$
BEGIN
  IF pg_catalog.to_regclass('public.idx_payment_orders_pending_expires_at') IS NULL THEN
    CREATE INDEX idx_payment_orders_pending_expires_at
      ON public.payment_orders (expires_at)
      WHERE status = 'pending';
  END IF;
END $$;

-- 4. Replace public.create_payment_order_atomic preserving exact 16-argument signature & JSONB return contract.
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

  -- 2. Lock profile row FOR UPDATE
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

  -- 3. Check grandfathered permanent Ad-Free status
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

  -- 4.A. Expire elapsed, evidence-free pending orders for this user so expired rows never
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

  -- 4.B. Locate any remaining active order (unexpired pending, detected, or evidenced order)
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

  -- 5.A. Non-blocking global sweep of unlocked stale evidence-free pending orders so expired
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

  -- 5.B & 6. Atomic subtransaction (savepoint): supersede prior unexpired order if needed,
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

-- 5. Post-migration verification: confirm security attributes, search_path,
--    ownership, execution privileges, and all three payment_orders indexes.
DO $$
DECLARE
  v_proc RECORD;
  v_idx RECORD;
BEGIN
  SELECT
    p.oid,
    pg_catalog.pg_get_function_identity_arguments(p.oid) AS identity_args,
    pg_catalog.pg_get_function_result(p.oid) AS result_type,
    pg_catalog.pg_get_userbyid(p.proowner) AS owner_name,
    p.prosecdef AS security_definer,
    p.provolatile AS volatility,
    p.proconfig,
    EXISTS (
      SELECT 1
      FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) AS acl
      WHERE acl.grantee = 0
        AND acl.privilege_type = 'EXECUTE'
    ) AS public_exec,
    pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
    pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
    pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role_exec
  INTO v_proc
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'payment_order_has_evidence';

  IF NOT FOUND
     OR v_proc.result_type IS DISTINCT FROM 'boolean'
     OR v_proc.security_definer
     OR v_proc.volatility IS DISTINCT FROM 'i'
     OR v_proc.owner_name IS DISTINCT FROM 'postgres'
     OR NOT ('search_path=pg_catalog, public' = ANY(coalesce(v_proc.proconfig, ARRAY[]::TEXT[])))
     OR v_proc.public_exec
     OR v_proc.anon_exec
     OR v_proc.auth_exec
     OR NOT v_proc.service_role_exec THEN
    RAISE EXCEPTION 'Post-check failed for public.payment_order_has_evidence security attributes/grants.';
  END IF;

  SELECT
    p.oid,
    pg_catalog.pg_get_function_identity_arguments(p.oid) AS identity_args,
    pg_catalog.pg_get_function_result(p.oid) AS result_type,
    pg_catalog.pg_get_userbyid(p.proowner) AS owner_name,
    p.prosecdef AS security_definer,
    p.provolatile AS volatility,
    p.proconfig,
    EXISTS (
      SELECT 1
      FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) AS acl
      WHERE acl.grantee = 0
        AND acl.privilege_type = 'EXECUTE'
    ) AS public_exec,
    pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
    pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
    pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role_exec
  INTO v_proc
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'create_payment_order_atomic';

  IF NOT FOUND
     OR v_proc.result_type IS DISTINCT FROM 'jsonb'
     OR NOT v_proc.security_definer
     OR v_proc.volatility IS DISTINCT FROM 'v'
     OR v_proc.owner_name IS DISTINCT FROM 'postgres'
     OR NOT ('search_path=pg_catalog, public, pg_temp' = ANY(coalesce(v_proc.proconfig, ARRAY[]::TEXT[])))
     OR v_proc.public_exec
     OR v_proc.anon_exec
     OR v_proc.auth_exec
     OR NOT v_proc.service_role_exec THEN
    RAISE EXCEPTION 'Post-check failed for public.create_payment_order_atomic security attributes/grants.';
  END IF;

  FOR v_idx IN
    SELECT c.relname AS index_name, i.indisvalid, pg_catalog.pg_get_indexdef(i.indexrelid) AS index_def
    FROM pg_catalog.pg_index i
    JOIN pg_catalog.pg_class c ON c.oid = i.indexrelid
    WHERE i.indrelid = 'public.payment_orders'::regclass
      AND c.relname IN (
        'idx_unique_active_payment_amount',
        'idx_payment_orders_user_active_unique',
        'idx_payment_orders_pending_expires_at'
      )
  LOOP
    IF NOT v_idx.indisvalid THEN
      RAISE EXCEPTION 'Post-check failed: index % is invalid.', v_idx.index_name;
    END IF;
  END LOOP;

  IF pg_catalog.to_regclass('public.idx_unique_active_payment_amount') IS NULL
     OR pg_catalog.to_regclass('public.idx_payment_orders_user_active_unique') IS NULL
     OR pg_catalog.to_regclass('public.idx_payment_orders_pending_expires_at') IS NULL THEN
    RAISE EXCEPTION 'Post-check failed: one or more required payment_orders indexes are missing.';
  END IF;
END $$;
