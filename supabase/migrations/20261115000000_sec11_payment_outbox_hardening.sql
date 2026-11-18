BEGIN;

-- Establish bounded lock timeout and statement timeout for migration transaction
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- ==============================================================================
-- DocuNexa 2.0: Revision 2.6.4 Additive Staging Migration (Critical SQL Remediation)
-- Target: SUPABASE STAGING ONLY (Production remains untouched)
-- All SQL empirically verified in PostgreSQL 16 WASM (PGlite Engine)
-- ==============================================================================

-- 0. Schema Preflight Assertion
-- Validates that prerequisite staging tables and columns exist before applying additive DDL.
DO $$
DECLARE
  v_missing TEXT := '';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'plan') THEN
    v_missing := v_missing || ' profiles.plan;';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'subscription_expires_at') THEN
    v_missing := v_missing || ' profiles.subscription_expires_at;';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'is_lifetime_ad_free') THEN
    v_missing := v_missing || ' profiles.is_lifetime_ad_free;';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'payment_orders' AND column_name = 'order_id') THEN
    v_missing := v_missing || ' payment_orders.order_id;';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'payment_orders' AND column_name = 'payment_amount_usdt') THEN
    v_missing := v_missing || ' payment_orders.payment_amount_usdt;';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'payment_orders' AND column_name = 'destination_address') THEN
    v_missing := v_missing || ' payment_orders.destination_address;';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'payment_orders' AND column_name = 'status') THEN
    v_missing := v_missing || ' payment_orders.status;';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'coupons') THEN
    v_missing := v_missing || ' coupons table;';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'support_tickets') THEN
    v_missing := v_missing || ' support_tickets table;';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'admin_users') THEN
    v_missing := v_missing || ' admin_users table;';
  END IF;

  IF v_missing <> '' THEN
    RAISE EXCEPTION 'PREFLIGHT CHECK FAILED: Required staging tables/columns are missing:%', v_missing
      USING ERRCODE = '42P01',
            HINT = 'Ensure preceding migrations are applied before running Revision 2.6.4.';
  END IF;
END $$;

-- 1. Create Separate Provisional Payment Observations Storage
-- order_id is NULLABLE to support quarantined unmatched transfers without binding to arbitrary orders
CREATE TABLE IF NOT EXISTS public.provisional_payment_observations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID REFERENCES public.payment_orders(id) ON DELETE CASCADE,
  chain_id INTEGER NOT NULL,
  token_contract TEXT NOT NULL,
  tx_hash TEXT NOT NULL,
  log_index INTEGER NOT NULL,
  from_address TEXT NOT NULL,
  to_address TEXT NOT NULL,
  amount_atomic NUMERIC NOT NULL,
  block_number BIGINT NOT NULL,
  block_hash TEXT NOT NULL,
  block_timestamp TIMESTAMPTZ NOT NULL,
  observed_confirmations INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('observed', 'consumed', 'rejected', 'expired', 'orphaned_reorg', 'quarantined')),
  rejection_reason TEXT,
  raw_from_address TEXT,
  raw_to_address TEXT,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  consumed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT unq_obs_event UNIQUE (chain_id, token_contract, tx_hash, log_index)
);

-- 2. Create Provisional Observation Attempt & Reorganization History
CREATE TABLE IF NOT EXISTS public.provisional_observation_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  observation_id UUID NOT NULL REFERENCES public.provisional_payment_observations(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  prior_block_number BIGINT,
  prior_block_hash TEXT,
  prior_block_timestamp TIMESTAMPTZ,
  prior_status TEXT,
  new_block_number BIGINT NOT NULL,
  new_block_hash TEXT NOT NULL,
  new_block_timestamp TIMESTAMPTZ NOT NULL,
  new_status TEXT NOT NULL,
  observed_confirmations INTEGER NOT NULL,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

-- 3. Create Consumed Payment Evidence (Immutable Ledger)
CREATE TABLE IF NOT EXISTS public.consumed_payment_evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chain_id INTEGER NOT NULL,
  token_contract TEXT NOT NULL,
  tx_hash TEXT NOT NULL,
  log_index INTEGER NOT NULL,
  order_id UUID NOT NULL REFERENCES public.payment_orders(id) ON DELETE RESTRICT,
  payer_address TEXT NOT NULL,
  recipient_address TEXT NOT NULL,
  amount_atomic NUMERIC NOT NULL,
  block_number BIGINT NOT NULL,
  block_hash TEXT NOT NULL,
  block_timestamp TIMESTAMPTZ NOT NULL,
  raw_payer_address TEXT,
  raw_recipient_address TEXT,
  verifier_metadata JSONB DEFAULT '{}'::jsonb,
  consumed_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT unq_consumed_event UNIQUE (chain_id, token_contract, tx_hash, log_index),
  CONSTRAINT uq_consumed_evidence_order UNIQUE (order_id)
);

-- 4. Create Post-Finality Payment Accounting Adjustments Ledger
CREATE TABLE IF NOT EXISTS public.payment_accounting_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.payment_orders(id) ON DELETE RESTRICT,
  evidence_id UUID REFERENCES public.consumed_payment_evidence(id) ON DELETE RESTRICT,
  adjustment_type TEXT NOT NULL CHECK (adjustment_type IN ('reorg_compensation', 'chargeback_reversal', 'manual_refund', 'administrative_credit')),
  amount_usdt NUMERIC(18, 6) NOT NULL,
  reason TEXT NOT NULL,
  admin_user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

-- 5. Immutability & Append-Only Triggers for Consumed Evidence and Accounting Adjustments
CREATE OR REPLACE FUNCTION public.prevent_consumed_evidence_mutation()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'Security Violation: consumed_payment_evidence rows are permanently immutable. UPDATE, DELETE, and TRUNCATE operations are forbidden.'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_consumed_evidence_mutation ON public.consumed_payment_evidence;
CREATE TRIGGER trg_prevent_consumed_evidence_mutation
  BEFORE UPDATE OR DELETE ON public.consumed_payment_evidence
  FOR EACH ROW EXECUTE FUNCTION public.prevent_consumed_evidence_mutation();

DROP TRIGGER IF EXISTS trg_prevent_consumed_evidence_truncate ON public.consumed_payment_evidence;
CREATE TRIGGER trg_prevent_consumed_evidence_truncate
  BEFORE TRUNCATE ON public.consumed_payment_evidence
  FOR EACH STATEMENT EXECUTE FUNCTION public.prevent_consumed_evidence_mutation();

CREATE OR REPLACE FUNCTION public.prevent_accounting_adjustments_mutation()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'Security Violation: payment_accounting_adjustments is strictly append-only. UPDATE, DELETE, and TRUNCATE operations are prohibited.'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_accounting_adjustments_mutation ON public.payment_accounting_adjustments;
CREATE TRIGGER trg_prevent_accounting_adjustments_mutation
  BEFORE UPDATE OR DELETE ON public.payment_accounting_adjustments
  FOR EACH ROW EXECUTE FUNCTION public.prevent_accounting_adjustments_mutation();

DROP TRIGGER IF EXISTS trg_prevent_accounting_adjustments_truncate ON public.payment_accounting_adjustments;
CREATE TRIGGER trg_prevent_accounting_adjustments_truncate
  BEFORE TRUNCATE ON public.payment_accounting_adjustments
  FOR EACH STATEMENT EXECUTE FUNCTION public.prevent_accounting_adjustments_mutation();

-- 6. Provisional Payment Observation Ingestion RPC
CREATE OR REPLACE FUNCTION public.record_provisional_payment_observation(
  p_order_id TEXT, -- Nullable for unmatched transfers
  p_chain_id INTEGER,
  p_token_contract TEXT,
  p_tx_hash TEXT,
  p_log_index INTEGER,
  p_from_address TEXT,
  p_to_address TEXT,
  p_amount_atomic NUMERIC,
  p_block_number BIGINT,
  p_block_hash TEXT,
  p_block_timestamp TIMESTAMPTZ,
  p_confirmations INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now TIMESTAMPTZ := pg_catalog.now();
  v_order RECORD;
  v_existing_obs RECORD;
  v_expected_atomic NUMERIC;
  v_clean_tx_hash TEXT := pg_catalog.lower(pg_catalog.btrim(p_tx_hash));
  v_clean_token_contract TEXT := pg_catalog.lower(pg_catalog.btrim(p_token_contract));
  v_clean_from TEXT := pg_catalog.lower(pg_catalog.btrim(p_from_address));
  v_clean_to TEXT := pg_catalog.lower(pg_catalog.btrim(p_to_address));
  v_clean_block_hash TEXT := pg_catalog.lower(pg_catalog.btrim(p_block_hash));
  v_obs_id UUID;
  v_persisted_status TEXT;
BEGIN
  -- 1. Strict NULL checks on mandatory payload
  IF p_chain_id IS NULL OR p_token_contract IS NULL OR
     p_tx_hash IS NULL OR p_log_index IS NULL OR p_from_address IS NULL OR
     p_to_address IS NULL OR p_amount_atomic IS NULL OR p_block_number IS NULL OR
     p_block_hash IS NULL OR p_block_timestamp IS NULL OR p_confirmations IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'All provisional observation parameters except p_order_id must be non-null.', 'code', 'NULL_ARGUMENT');
  END IF;

  -- 2. Format & bounds validation
  IF v_clean_from !~* '^0x[0-9a-f]{40}$' OR v_clean_to !~* '^0x[0-9a-f]{40}$' THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Invalid EVM address format.', 'code', 'INVALID_ADDRESS_FORMAT');
  END IF;
  IF v_clean_token_contract !~* '^0x[0-9a-f]{40}$' THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Invalid token contract format.', 'code', 'INVALID_TOKEN_CONTRACT_FORMAT');
  END IF;
  IF v_clean_tx_hash !~* '^0x[0-9a-f]{64}$' OR v_clean_block_hash !~* '^0x[0-9a-f]{64}$' THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Invalid hash format.', 'code', 'INVALID_HASH_FORMAT');
  END IF;
  IF p_block_number <= 0 OR p_log_index < 0 THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Block number and log index must be positive.', 'code', 'INVALID_BLOCK_OR_LOG');
  END IF;
  IF p_confirmations < 0 THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Confirmations count cannot be negative.', 'code', 'INVALID_CONFIRMATIONS');
  END IF;
  IF p_amount_atomic <= 0 OR p_amount_atomic != pg_catalog.trunc(p_amount_atomic) THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Atomic payment amount must be a positive integer.', 'code', 'INVALID_ATOMIC_AMOUNT');
  END IF;
  IF p_block_timestamp > (v_now + interval '10 minutes') THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Block timestamp cannot be in the distant future.', 'code', 'INVALID_BLOCK_TIMESTAMP');
  END IF;

  -- 3. Staging chain allowlist
  IF p_chain_id = 137 THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Polygon Mainnet (Chain 137) is strictly disabled in Staging database.', 'code', 'MAINNET_DISABLED_IN_STAGING');
  ELSIF p_chain_id = 80002 THEN
    IF v_clean_token_contract NOT IN (
      '0x1fd06509f7a95088c3a1e948c2794eb3e9db745b', -- [MOCK] Staging Mock USDT
      '0x9c3c9283d3e44854697cd22d3caa2447db3b1234'  -- [MOCK] Secondary Testnet Mock Token
    ) THEN
      RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Invalid Polygon Amoy Testnet Mock USDT contract: ' || v_clean_token_contract, 'code', 'INVALID_TOKEN_CONTRACT');
    END IF;
  ELSE
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Unsupported blockchain chain ID: ' || p_chain_id, 'code', 'INVALID_CHAIN_ID');
  END IF;

  -- 4. CRITICAL: Lookup Existing Observation for this Event Key FIRST!
  SELECT * INTO v_existing_obs
  FROM public.provisional_payment_observations
  WHERE chain_id = p_chain_id
    AND token_contract = v_clean_token_contract
    AND tx_hash = v_clean_tx_hash
    AND log_index = p_log_index
  FOR UPDATE;

  IF FOUND THEN
    -- If order_id was provided, verify cross-order binding
    IF p_order_id IS NOT NULL THEN
      SELECT * INTO v_order
      FROM public.payment_orders
      WHERE order_id = p_order_id
      FOR UPDATE;

      IF FOUND AND v_existing_obs.order_id IS NOT NULL AND v_existing_obs.order_id IS DISTINCT FROM v_order.id THEN
        RETURN pg_catalog.jsonb_build_object(
          'success', false,
          'error', 'This on-chain payment event is already bound to a different payment order.',
          'code', 'EVENT_ALREADY_BOUND_TO_OTHER_ORDER',
          'bound_order_id', v_existing_obs.order_id
        );
      END IF;
    END IF;

    -- Idempotent return for already-rejected or quarantined observation
    IF v_existing_obs.status IN ('rejected', 'quarantined') THEN
      RETURN pg_catalog.jsonb_build_object(
        'success', false,
        'already_recorded', true,
        'observation_id', v_existing_obs.id,
        'status', v_existing_obs.status,
        'rejection_reason', v_existing_obs.rejection_reason,
        'code', 'OBSERVATION_ALREADY_RECORDED'
      );
    ELSIF v_existing_obs.status = 'consumed' THEN
      RETURN pg_catalog.jsonb_build_object(
        'success', true,
        'already_consumed', true,
        'observation_id', v_existing_obs.id,
        'order_id', p_order_id,
        'status', 'consumed',
        'confirmations', v_existing_obs.observed_confirmations
      );
    ELSIF v_existing_obs.status = 'expired' THEN
      RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Observation expired: ' || v_existing_obs.status, 'code', 'OBSERVATION_TERMINAL_STATE');
    END IF;

    -- Immutable transfer payload checks
    IF v_existing_obs.from_address <> v_clean_from OR
       v_existing_obs.to_address <> v_clean_to OR
       v_existing_obs.amount_atomic <> p_amount_atomic THEN
      RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Observation transfer payload divergence.', 'code', 'OBSERVATION_PAYLOAD_DIVERGENCE');
    END IF;

    -- Reorganization or Block Metadata Update
    IF p_block_number <> v_existing_obs.block_number OR
       v_clean_block_hash <> v_existing_obs.block_hash OR
       p_block_timestamp <> v_existing_obs.block_timestamp THEN

      IF p_block_number < v_existing_obs.block_number THEN
        RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Observation block regression without reorg status.', 'code', 'BLOCK_REGRESSION_DETECTED');
      END IF;

      INSERT INTO public.provisional_observation_history (
        observation_id, event_type,
        prior_block_number, prior_block_hash, prior_block_timestamp, prior_status,
        new_block_number, new_block_hash, new_block_timestamp,
        new_status, observed_confirmations
      ) VALUES (
        v_existing_obs.id, 'reorg_reincluded',
        v_existing_obs.block_number, v_existing_obs.block_hash, v_existing_obs.block_timestamp, v_existing_obs.status,
        p_block_number, v_clean_block_hash, p_block_timestamp,
        'observed', p_confirmations
      );

      UPDATE public.provisional_payment_observations
      SET block_number = p_block_number,
          block_hash = v_clean_block_hash,
          block_timestamp = p_block_timestamp,
          observed_confirmations = p_confirmations,
          status = 'observed',
          updated_at = v_now,
          expires_at = (v_now + interval '30 minutes')
      WHERE id = v_existing_obs.id;

      v_obs_id := v_existing_obs.id;
      v_persisted_status := 'observed';
    ELSE
      -- Unchanged metadata reorg recovery
      IF v_existing_obs.status = 'orphaned_reorg' THEN
        INSERT INTO public.provisional_observation_history (
          observation_id, event_type,
          prior_block_number, prior_block_hash, prior_block_timestamp, prior_status,
          new_block_number, new_block_hash, new_block_timestamp,
          new_status, observed_confirmations
        ) VALUES (
          v_existing_obs.id, 'reorg_reincluded_unchanged',
          v_existing_obs.block_number, v_existing_obs.block_hash, v_existing_obs.block_timestamp, v_existing_obs.status,
          p_block_number, v_clean_block_hash, p_block_timestamp,
          'observed', p_confirmations
        );

        UPDATE public.provisional_payment_observations
        SET observed_confirmations = p_confirmations,
            status = 'observed',
            updated_at = v_now,
            expires_at = (v_now + interval '30 minutes')
        WHERE id = v_existing_obs.id;

        v_persisted_status := 'observed';
      ELSE
        UPDATE public.provisional_payment_observations
        SET observed_confirmations = p_confirmations,
            updated_at = v_now
        WHERE id = v_existing_obs.id;

        v_persisted_status := v_existing_obs.status;
      END IF;
      v_obs_id := v_existing_obs.id;
    END IF;

    RETURN pg_catalog.jsonb_build_object(
      'success', true,
      'observation_id', v_obs_id,
      'order_id', p_order_id,
      'status', v_persisted_status,
      'confirmations', p_confirmations
    );
  END IF;

  -- 5. NEW EVENT: Handle Unmatched Transfer Path (p_order_id IS NULL)
  IF p_order_id IS NULL OR pg_catalog.btrim(p_order_id) = '' THEN
    INSERT INTO public.provisional_payment_observations (
      order_id, chain_id, token_contract, tx_hash, log_index,
      from_address, to_address, amount_atomic,
      block_number, block_hash, block_timestamp,
      observed_confirmations, status, rejection_reason,
      raw_from_address, raw_to_address,
      observed_at, updated_at, expires_at
    ) VALUES (
      NULL, p_chain_id, v_clean_token_contract, v_clean_tx_hash, p_log_index,
      v_clean_from, v_clean_to, p_amount_atomic,
      p_block_number, v_clean_block_hash, p_block_timestamp,
      p_confirmations, 'quarantined', 'unmatched_no_order',
      p_from_address, p_to_address,
      v_now, v_now, (v_now + interval '30 minutes')
    )
    ON CONFLICT (chain_id, token_contract, tx_hash, log_index) DO NOTHING
    RETURNING id INTO v_obs_id;

    IF v_obs_id IS NULL THEN
      -- Concurrency race: row inserted by another worker
      SELECT id, status INTO v_obs_id, v_persisted_status
      FROM public.provisional_payment_observations
      WHERE chain_id = p_chain_id AND token_contract = v_clean_token_contract AND tx_hash = v_clean_tx_hash AND log_index = p_log_index;

      RETURN pg_catalog.jsonb_build_object(
        'success', false,
        'already_recorded', true,
        'observation_id', v_obs_id,
        'status', v_persisted_status,
        'code', 'CONCURRENT_INSERT_HANDLED'
      );
    END IF;

    INSERT INTO public.provisional_observation_history (
      observation_id, event_type, prior_status,
      new_block_number, new_block_hash, new_block_timestamp,
      new_status, observed_confirmations, metadata
    ) VALUES (
      v_obs_id, 'quarantined_unmatched_transfer', NULL,
      p_block_number, v_clean_block_hash, p_block_timestamp,
      'quarantined', p_confirmations,
      pg_catalog.jsonb_build_object('reason', 'unmatched_no_order')
    );

    RETURN pg_catalog.jsonb_build_object(
      'success', false,
      'error', 'Transfer has no caller-associated order. Safely quarantined.',
      'code', 'UNMATCHED_TRANSFER_QUARANTINED',
      'observation_id', v_obs_id
    );
  END IF;

  -- 6. Lock order FOR UPDATE
  SELECT * INTO v_order
  FROM public.payment_orders
  WHERE order_id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Payment order not found: ' || p_order_id, 'code', 'ORDER_NOT_FOUND');
  END IF;

  -- Check order lifecycle eligibility
  IF v_order.status NOT IN ('pending', 'detected') THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Order not in eligible status for new observation: ' || v_order.status, 'code', 'ORDER_STATUS_NOT_ELIGIBLE');
  END IF;

  -- Check destination address matches order
  IF v_clean_to <> pg_catalog.lower(pg_catalog.btrim(v_order.destination_address)) THEN
    -- Prevent wrong-order binding: quarantine without linking to order
    INSERT INTO public.provisional_payment_observations (
      order_id, chain_id, token_contract, tx_hash, log_index,
      from_address, to_address, amount_atomic,
      block_number, block_hash, block_timestamp,
      observed_confirmations, status, rejection_reason,
      raw_from_address, raw_to_address,
      observed_at, updated_at, expires_at
    ) VALUES (
      NULL, p_chain_id, v_clean_token_contract, v_clean_tx_hash, p_log_index,
      v_clean_from, v_clean_to, p_amount_atomic,
      p_block_number, v_clean_block_hash, p_block_timestamp,
      p_confirmations, 'quarantined', 'unmatched_destination_mismatch',
      p_from_address, p_to_address,
      v_now, v_now, (v_now + interval '30 minutes')
    )
    ON CONFLICT (chain_id, token_contract, tx_hash, log_index) DO NOTHING
    RETURNING id INTO v_obs_id;

    IF v_obs_id IS NULL THEN
      SELECT id, status INTO v_obs_id, v_persisted_status
      FROM public.provisional_payment_observations
      WHERE chain_id = p_chain_id AND token_contract = v_clean_token_contract AND tx_hash = v_clean_tx_hash AND log_index = p_log_index;
    ELSE
      INSERT INTO public.provisional_observation_history (
        observation_id, event_type, prior_status,
        new_block_number, new_block_hash, new_block_timestamp,
        new_status, observed_confirmations, metadata
      ) VALUES (
        v_obs_id, 'quarantined_destination_mismatch', NULL,
        p_block_number, v_clean_block_hash, p_block_timestamp,
        'quarantined', p_confirmations,
        pg_catalog.jsonb_build_object('order_destination', v_order.destination_address, 'transfer_recipient', v_clean_to)
      );
    END IF;

    RETURN pg_catalog.jsonb_build_object(
      'success', false,
      'error', 'Transfer recipient does not match order destination address. Quarantined.',
      'code', 'RECIPIENT_MISMATCH_QUARANTINED',
      'observation_id', v_obs_id
    );
  END IF;

  -- 7. Late Payment Check against on-chain block timestamp
  IF p_block_timestamp > v_order.expires_at THEN
    INSERT INTO public.provisional_payment_observations (
      order_id, chain_id, token_contract, tx_hash, log_index,
      from_address, to_address, amount_atomic,
      block_number, block_hash, block_timestamp,
      observed_confirmations, status, rejection_reason,
      raw_from_address, raw_to_address,
      observed_at, updated_at, expires_at
    ) VALUES (
      v_order.id, p_chain_id, v_clean_token_contract, v_clean_tx_hash, p_log_index,
      v_clean_from, v_clean_to, p_amount_atomic,
      p_block_number, v_clean_block_hash, p_block_timestamp,
      p_confirmations, 'rejected', 'late_payment',
      p_from_address, p_to_address,
      v_now, v_now, (v_now + interval '30 minutes')
    )
    ON CONFLICT (chain_id, token_contract, tx_hash, log_index) DO NOTHING
    RETURNING id INTO v_obs_id;

    IF v_obs_id IS NULL THEN
      SELECT id, status INTO v_obs_id, v_persisted_status
      FROM public.provisional_payment_observations
      WHERE chain_id = p_chain_id AND token_contract = v_clean_token_contract AND tx_hash = v_clean_tx_hash AND log_index = p_log_index;
    ELSE
      INSERT INTO public.provisional_observation_history (
        observation_id, event_type, prior_status,
        new_block_number, new_block_hash, new_block_timestamp,
        new_status, observed_confirmations, metadata
      ) VALUES (
        v_obs_id, 'rejected_late_payment', NULL,
        p_block_number, v_clean_block_hash, p_block_timestamp,
        'rejected', p_confirmations,
        pg_catalog.jsonb_build_object('order_expires_at', v_order.expires_at, 'block_timestamp', p_block_timestamp)
      );

      UPDATE public.payment_orders
      SET status = 'late_payment',
          tx_id = v_clean_tx_hash,
          updated_at = v_now
      WHERE id = v_order.id;
    END IF;

    RETURN pg_catalog.jsonb_build_object(
      'success', false,
      'error', 'Payment on-chain timestamp occurred after order lease expired (Late Payment).',
      'code', 'ORDER_LATE_PAYMENT',
      'observation_id', v_obs_id
    );
  END IF;

  -- 8. Amount Check & Unrelated-Transfer Poisoning Prevention
  v_expected_atomic := (v_order.payment_amount_usdt * 1000000)::NUMERIC;
  IF p_amount_atomic <> v_expected_atomic THEN
    INSERT INTO public.provisional_payment_observations (
      order_id, chain_id, token_contract, tx_hash, log_index,
      from_address, to_address, amount_atomic,
      block_number, block_hash, block_timestamp,
      observed_confirmations, status, rejection_reason,
      raw_from_address, raw_to_address,
      observed_at, updated_at, expires_at
    ) VALUES (
      v_order.id, p_chain_id, v_clean_token_contract, v_clean_tx_hash, p_log_index,
      v_clean_from, v_clean_to, p_amount_atomic,
      p_block_number, v_clean_block_hash, p_block_timestamp,
      p_confirmations, 'quarantined', 'amount_mismatch_quarantined',
      p_from_address, p_to_address,
      v_now, v_now, (v_now + interval '30 minutes')
    )
    ON CONFLICT (chain_id, token_contract, tx_hash, log_index) DO NOTHING
    RETURNING id INTO v_obs_id;

    IF v_obs_id IS NULL THEN
      SELECT id, status INTO v_obs_id, v_persisted_status
      FROM public.provisional_payment_observations
      WHERE chain_id = p_chain_id AND token_contract = v_clean_token_contract AND tx_hash = v_clean_tx_hash AND log_index = p_log_index;
    ELSE
      INSERT INTO public.provisional_observation_history (
        observation_id, event_type, prior_status,
        new_block_number, new_block_hash, new_block_timestamp,
        new_status, observed_confirmations, metadata
      ) VALUES (
        v_obs_id, 'quarantined_amount_mismatch', NULL,
        p_block_number, v_clean_block_hash, p_block_timestamp,
        'quarantined', p_confirmations,
        pg_catalog.jsonb_build_object('expected_atomic', v_expected_atomic, 'observed_atomic', p_amount_atomic)
      );
    END IF;

    -- Order remains in existing status (pending/detected); never terminally poisoned!
    RETURN pg_catalog.jsonb_build_object(
      'success', false,
      'error', 'Observed amount does not match order expected amount. Quarantined without poisoning order.',
      'code', 'AMOUNT_MISMATCH_QUARANTINED',
      'observation_id', v_obs_id,
      'expected_atomic', v_expected_atomic,
      'observed_atomic', p_amount_atomic
    );
  END IF;

  -- 9. Insert Valid Observed Event
  INSERT INTO public.provisional_payment_observations (
    order_id, chain_id, token_contract, tx_hash, log_index,
    from_address, to_address, amount_atomic,
    block_number, block_hash, block_timestamp,
    observed_confirmations, status,
    raw_from_address, raw_to_address,
    observed_at, updated_at, expires_at
  ) VALUES (
    v_order.id, p_chain_id, v_clean_token_contract, v_clean_tx_hash, p_log_index,
    v_clean_from, v_clean_to, p_amount_atomic,
    p_block_number, v_clean_block_hash, p_block_timestamp,
    p_confirmations, 'observed',
    p_from_address, p_to_address,
    v_now, v_now, (v_now + interval '30 minutes')
  )
  ON CONFLICT (chain_id, token_contract, tx_hash, log_index) DO NOTHING
  RETURNING id, status INTO v_obs_id, v_persisted_status;

  IF v_obs_id IS NULL THEN
    -- Concurrency collision: retrieve already inserted row
    SELECT id, status INTO v_obs_id, v_persisted_status
    FROM public.provisional_payment_observations
    WHERE chain_id = p_chain_id AND token_contract = v_clean_token_contract AND tx_hash = v_clean_tx_hash AND log_index = p_log_index;
  ELSE
    INSERT INTO public.provisional_observation_history (
      observation_id, event_type,
      prior_block_number, prior_block_hash, prior_block_timestamp, prior_status,
      new_block_number, new_block_hash, new_block_timestamp,
      new_status, observed_confirmations
    ) VALUES (
      v_obs_id, 'initial_observation',
      NULL, NULL, NULL, NULL,
      p_block_number, v_clean_block_hash, p_block_timestamp,
      'observed', p_confirmations
    );
  END IF;

  -- 10. Transition Order to Detected if in Pending
  IF v_order.status = 'pending' THEN
    UPDATE public.payment_orders
    SET status = 'detected',
        tx_id = v_clean_tx_hash,
        updated_at = v_now
    WHERE id = v_order.id;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'observation_id', v_obs_id,
    'order_id', p_order_id,
    'status', v_persisted_status,
    'confirmations', p_confirmations
  );
END;
$$;

-- 7. Payment Confirmation RPC (Atomic Entitlement Stack with Guaranteed Rollback)
CREATE OR REPLACE FUNCTION public.confirm_polygon_usdt_payment_atomic(
  p_order_id TEXT,
  p_chain_id INTEGER,
  p_token_contract TEXT,
  p_tx_hash TEXT,
  p_log_index INTEGER,
  p_payer_address TEXT,
  p_recipient_address TEXT,
  p_amount_atomic NUMERIC,
  p_block_number BIGINT,
  p_block_hash TEXT,
  p_block_timestamp TIMESTAMPTZ,
  p_confirmation_depth INTEGER,
  p_verifier_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now TIMESTAMPTZ := pg_catalog.now();
  v_order RECORD;
  v_obs RECORD;
  v_clean_tx_hash TEXT := pg_catalog.lower(pg_catalog.btrim(p_tx_hash));
  v_clean_token_contract TEXT := pg_catalog.lower(pg_catalog.btrim(p_token_contract));
  v_clean_payer TEXT := pg_catalog.lower(pg_catalog.btrim(p_payer_address));
  v_clean_recipient TEXT := pg_catalog.lower(pg_catalog.btrim(p_recipient_address));
  v_clean_block_hash TEXT := pg_catalog.lower(pg_catalog.btrim(p_block_hash));
  v_confirm_res JSONB;
  v_existing_evidence RECORD;
BEGIN
  -- 1. Strict NULL checks
  IF p_order_id IS NULL OR p_chain_id IS NULL OR p_token_contract IS NULL OR
     p_tx_hash IS NULL OR p_log_index IS NULL OR p_payer_address IS NULL OR
     p_recipient_address IS NULL OR p_amount_atomic IS NULL OR p_block_number IS NULL OR
     p_block_hash IS NULL OR p_block_timestamp IS NULL OR p_confirmation_depth IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'All 12 confirmation parameters must be non-null.', 'code', 'NULL_ARGUMENT');
  END IF;

  -- 2. Format & bounds checks
  IF v_clean_payer !~* '^0x[0-9a-f]{40}$' OR v_clean_recipient !~* '^0x[0-9a-f]{40}$' THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Invalid EVM address format.', 'code', 'INVALID_ADDRESS_FORMAT');
  END IF;
  IF v_clean_token_contract !~* '^0x[0-9a-f]{40}$' THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Invalid token contract format.', 'code', 'INVALID_TOKEN_CONTRACT_FORMAT');
  END IF;
  IF v_clean_tx_hash !~* '^0x[0-9a-f]{64}$' OR v_clean_block_hash !~* '^0x[0-9a-f]{64}$' THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Invalid hash format.', 'code', 'INVALID_HASH_FORMAT');
  END IF;
  IF p_block_number <= 0 OR p_log_index < 0 OR p_confirmation_depth < 0 THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Block number, log index, and confirmations must be valid non-negative values.', 'code', 'INVALID_NUMERIC_BOUNDS');
  END IF;
  IF p_amount_atomic <= 0 OR p_amount_atomic != pg_catalog.trunc(p_amount_atomic) THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Atomic payment amount must be a positive integer.', 'code', 'INVALID_ATOMIC_AMOUNT');
  END IF;

  -- 3. Staging chain allowlist
  IF p_chain_id = 137 THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Polygon Mainnet (Chain 137) is strictly disabled in Staging database.', 'code', 'MAINNET_DISABLED_IN_STAGING');
  ELSIF p_chain_id = 80002 THEN
    IF v_clean_token_contract NOT IN (
      '0x1fd06509f7a95088c3a1e948c2794eb3e9db745b', -- [MOCK] Staging Mock USDT
      '0x9c3c9283d3e44854697cd22d3caa2447db3b1234'  -- [MOCK] Secondary Testnet Mock Token
    ) THEN
      RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Invalid Polygon Amoy Testnet Mock USDT contract: ' || v_clean_token_contract, 'code', 'INVALID_TOKEN_CONTRACT');
    END IF;
  ELSE
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Unsupported blockchain chain ID: ' || p_chain_id, 'code', 'INVALID_CHAIN_ID');
  END IF;

  -- 4. Validate order
  SELECT * INTO v_order
  FROM public.payment_orders
  WHERE order_id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Payment order not found.', 'code', 'ORDER_NOT_FOUND');
  END IF;

  -- 5. Order Idempotency & Conflict Check
  IF v_order.status = 'confirmed' THEN
    SELECT * INTO v_existing_evidence
    FROM public.consumed_payment_evidence
    WHERE order_id = v_order.id;

    IF FOUND THEN
      IF v_existing_evidence.chain_id = p_chain_id AND
         v_existing_evidence.token_contract = v_clean_token_contract AND
         v_existing_evidence.tx_hash = v_clean_tx_hash AND
         v_existing_evidence.log_index = p_log_index THEN
        RETURN pg_catalog.jsonb_build_object(
          'success', true,
          'already_confirmed', true,
          'order_id', p_order_id,
          'status', 'confirmed',
          'tx_id', v_order.tx_id
        );
      ELSE
        RETURN pg_catalog.jsonb_build_object(
          'success', false,
          'error', 'Order is already confirmed with different payment evidence.',
          'code', 'CONFLICTING_EVENT_KEY'
        );
      END IF;
    ELSE
      IF v_order.tx_id IS NOT NULL AND pg_catalog.lower(pg_catalog.btrim(v_order.tx_id)) = v_clean_tx_hash THEN
        RETURN pg_catalog.jsonb_build_object('success', true, 'already_confirmed', true, 'order_id', p_order_id, 'status', 'confirmed', 'tx_id', v_order.tx_id);
      ELSE
        RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Order is already confirmed with conflicting transaction ID.', 'code', 'CONFLICTING_TX_ID');
      END IF;
    END IF;
  END IF;

  IF v_order.status NOT IN ('pending', 'detected') THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Order not in eligible status for confirmation: ' || v_order.status, 'code', 'ORDER_STATUS_NOT_ELIGIBLE');
  END IF;

  -- 6. Validate provisional observation exists and is in observed state
  SELECT * INTO v_obs
  FROM public.provisional_payment_observations
  WHERE chain_id = p_chain_id
    AND token_contract = v_clean_token_contract
    AND tx_hash = v_clean_tx_hash
    AND log_index = p_log_index
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'No provisional observation found for this event.', 'code', 'PROVISIONAL_OBSERVATION_NOT_FOUND');
  END IF;

  IF v_obs.status <> 'observed' THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Observation not in observed status: ' || v_obs.status, 'code', 'OBSERVATION_NOT_ELIGIBLE');
  END IF;

  IF v_obs.order_id IS DISTINCT FROM v_order.id THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Observation bound to different order.', 'code', 'OBSERVATION_ORDER_MISMATCH');
  END IF;

  -- 7. Validate confirmation inputs against the persisted provisional observation
  IF v_clean_payer <> v_obs.from_address THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Confirmation payer address does not match persisted observation.', 'code', 'PAYER_MISMATCH');
  END IF;
  IF v_clean_recipient <> v_obs.to_address THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Confirmation recipient address does not match persisted observation.', 'code', 'RECIPIENT_MISMATCH');
  END IF;
  IF p_amount_atomic <> v_obs.amount_atomic THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Confirmation atomic amount does not match persisted observation.', 'code', 'AMOUNT_MISMATCH');
  END IF;
  IF p_block_number <> v_obs.block_number THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Confirmation block number does not match persisted observation.', 'code', 'BLOCK_NUMBER_MISMATCH');
  END IF;
  IF v_clean_block_hash <> v_obs.block_hash THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Confirmation block hash does not match persisted observation.', 'code', 'BLOCK_HASH_MISMATCH');
  END IF;
  IF p_block_timestamp <> v_obs.block_timestamp THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Confirmation block timestamp does not match persisted observation.', 'code', 'BLOCK_TIMESTAMP_MISMATCH');
  END IF;

  -- 8. Invoke Canonical Subscription Confirmation Procedure
  v_confirm_res := public.confirm_payment_order(
    p_order_id := v_order.order_id,
    p_bybit_deposit_id := NULL,
    p_tx_id := v_clean_tx_hash,
    p_block_hash := v_obs.block_hash,
    p_confirmations := p_confirmation_depth,
    p_received_amount := (v_obs.amount_atomic / 1000000.0)::NUMERIC(18, 6)
  );

  -- CRITICAL ROLLBACK SAFETY: Fail closed if canonical confirmation did not succeed!
  -- Raising an exception guarantees rollback of any partial changes and prevents
  -- consumed evidence from being committed when fulfillment fails.
  IF (v_confirm_res->>'success')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'Canonical payment confirmation failed for order %: % (code: %)',
      p_order_id,
      COALESCE(v_confirm_res->>'error', 'Unknown confirmation error'),
      COALESCE(v_confirm_res->>'code', 'CANONICAL_CONFIRMATION_FAILED')
      USING ERRCODE = 'P0001';
  END IF;

  -- 9. Canonical confirmation succeeded: Insert immutable consumed evidence from PERSISTED observation values
  INSERT INTO public.consumed_payment_evidence (
    chain_id, token_contract, tx_hash, log_index,
    order_id, payer_address, recipient_address,
    amount_atomic, block_number, block_hash, block_timestamp,
    raw_payer_address, raw_recipient_address,
    verifier_metadata, consumed_at
  ) VALUES (
    v_obs.chain_id, v_obs.token_contract, v_obs.tx_hash, v_obs.log_index,
    v_order.id, v_obs.from_address, v_obs.to_address,
    v_obs.amount_atomic, v_obs.block_number, v_obs.block_hash, v_obs.block_timestamp,
    v_obs.raw_from_address, v_obs.raw_to_address,
    p_verifier_metadata, v_now
  );

  -- 10. Update observation status to consumed
  UPDATE public.provisional_payment_observations
  SET status = 'consumed',
      consumed_at = v_now,
      updated_at = v_now
  WHERE id = v_obs.id;

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'order_id', p_order_id,
    'status', 'confirmed',
    'tx_id', v_clean_tx_hash,
    'plan', v_confirm_res->>'plan',
    'subscription_expires_at', v_confirm_res->>'subscription_expires_at'
  );
END;
$$;

-- 8. Reconcile and Expire Payments Maintenance RPC
CREATE OR REPLACE FUNCTION public.reconcile_and_expire_payments()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now TIMESTAMPTZ := pg_catalog.now();
  v_expired_obs INTEGER := 0;
  v_expired_orders INTEGER := 0;
  v_expired_detected INTEGER := 0;
BEGIN
  -- Expire unconfirmed provisional observations past 30-min lease
  UPDATE public.provisional_payment_observations
  SET status = 'expired',
      updated_at = v_now
  WHERE status = 'observed'
    AND expires_at < v_now;
  GET DIAGNOSTICS v_expired_obs = ROW_COUNT;

  -- Expire un-observed pending payment orders past 20-min lease
  UPDATE public.payment_orders
  SET status = 'expired',
      updated_at = v_now
  WHERE status = 'pending'
    AND expires_at < v_now;
  GET DIAGNOSTICS v_expired_orders = ROW_COUNT;

  -- Expire detected orders whose observations are all dead
  UPDATE public.payment_orders po
  SET status = 'expired',
      updated_at = v_now
  WHERE po.status = 'detected'
    AND po.expires_at < v_now
    AND NOT EXISTS (
      SELECT 1 FROM public.provisional_payment_observations ppo
      WHERE ppo.order_id = po.id
        AND ppo.status IN ('observed', 'consumed')
    );
  GET DIAGNOSTICS v_expired_detected = ROW_COUNT;

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'expired_observations', v_expired_obs,
    'expired_orders', v_expired_orders + v_expired_detected,
    'expired_pending_orders', v_expired_orders,
    'expired_detected_orders', v_expired_detected,
    'timestamp', v_now
  );
END;
$$;


-- 9. Support System Schema Additions & Pre-Existing Support Tickets Alterations

-- 9.1 Add new columns to public.support_tickets as nullable
ALTER TABLE public.support_tickets 
  ADD COLUMN IF NOT EXISTS ticket_ref TEXT,
  ADD COLUMN IF NOT EXISTS channel TEXT DEFAULT 'web',
  ADD COLUMN IF NOT EXISTS telegram_chat_id TEXT;

-- 9.2 Channel Constraint Verification & Enforcement
DO $$
DECLARE
  v_invalid_count INT;
  v_has_constraint BOOLEAN;
BEGIN
  -- Inspect if the CHECK constraint already exists on public.support_tickets
  SELECT EXISTS (
    SELECT 1 
    FROM pg_catalog.pg_constraint con
    JOIN pg_catalog.pg_class rel ON rel.oid = con.conrelid
    JOIN pg_catalog.pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public' 
      AND rel.relname = 'support_tickets'
      AND con.contype = 'c'
      AND (
        con.conname = 'chk_support_tickets_channel'
        OR pg_catalog.pg_get_constraintdef(con.oid) ILIKE '%channel%web%widget%telegram%'
      )
  ) INTO v_has_constraint;

  IF NOT v_has_constraint THEN
    -- Check for any rows with invalid channel values
    SELECT COUNT(*) INTO v_invalid_count
    FROM public.support_tickets
    WHERE channel IS NOT NULL AND channel NOT IN ('web', 'widget', 'telegram');

    IF v_invalid_count > 0 THEN
      RAISE EXCEPTION 'MIGRATION BLOCKED: Found % support_ticket record(s) with invalid channel values. Allowed: web, widget, telegram.', v_invalid_count
        USING ERRCODE = '23514',
              HINT = 'Audit and reconcile invalid channel values before applying the channel CHECK constraint.';
    END IF;

    -- Backfill any existing NULL channel to default 'web'
    UPDATE public.support_tickets
    SET channel = 'web'
    WHERE channel IS NULL;

    -- Add the check constraint explicitly
    ALTER TABLE public.support_tickets
      ADD CONSTRAINT chk_support_tickets_channel CHECK (channel IN ('web', 'widget', 'telegram'));
  END IF;
END $$;

-- 9.3 Drop NOT NULL constraint on email to accommodate Telegram-originated customer inquiries
ALTER TABLE public.support_tickets ALTER COLUMN email DROP NOT NULL;

-- 9.4 Idempotently Backfill Any Existing Legacy Web Tickets Lacking ticket_ref
UPDATE public.support_tickets
SET ticket_ref = 'DNX-LEGACY-' || id::text
WHERE ticket_ref IS NULL;

-- 9.5 Ensure Unique Index on ticket_ref
-- Architecture Note: Standard CREATE UNIQUE INDEX runs safely inside transaction block.
-- For zero write-blocking on active high-volume production, CREATE INDEX CONCURRENTLY must be run out-of-band.
CREATE UNIQUE INDEX IF NOT EXISTS idx_support_tickets_ref ON public.support_tickets(ticket_ref);

-- 9.6 Enforce NOT NULL on ticket_ref (safe after backfill and on repeated runs)
ALTER TABLE public.support_tickets ALTER COLUMN ticket_ref SET NOT NULL;

-- 9.7 Add Canonical Foreign Key Column to telegram_support_tickets
ALTER TABLE IF EXISTS public.telegram_support_tickets
  ADD COLUMN IF NOT EXISTS canonical_ticket_id UUID REFERENCES public.support_tickets(id);

-- 9.8 Canonical Telegram Linkage Preflight Verification
DO $$
DECLARE
  v_mismatched_ref_count INT;
  v_mismatched_channel_count INT;
  v_mismatched_chat_count INT;
  v_orphan_count INT;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'telegram_support_tickets' AND column_name = 'canonical_ticket_id') THEN
    -- Check for orphaned foreign keys
    SELECT COUNT(*) INTO v_orphan_count
    FROM public.telegram_support_tickets tg
    LEFT JOIN public.support_tickets st ON st.id = tg.canonical_ticket_id
    WHERE tg.canonical_ticket_id IS NOT NULL AND st.id IS NULL;

    IF v_orphan_count > 0 THEN
      RAISE EXCEPTION 'MIGRATION BLOCKED: Found % telegram_support_tickets record(s) with orphaned canonical_ticket_id pointing to non-existent support_tickets.', v_orphan_count
        USING ERRCODE = '23503',
              HINT = 'Resolve orphaned canonical_ticket_id references before proceeding.';
    END IF;

    -- Check for mismatched ticket_ref
    SELECT COUNT(*) INTO v_mismatched_ref_count
    FROM public.telegram_support_tickets tg
    JOIN public.support_tickets st ON st.id = tg.canonical_ticket_id
    WHERE tg.ticket_ref IS DISTINCT FROM st.ticket_ref;

    IF v_mismatched_ref_count > 0 THEN
      RAISE EXCEPTION 'MIGRATION BLOCKED: Found % telegram_support_tickets record(s) with canonical_ticket_id linked to mismatched ticket_ref.', v_mismatched_ref_count
        USING ERRCODE = '23505',
              HINT = 'Reconcile mismatched canonical_ticket_id and ticket_ref associations.';
    END IF;

    -- Check for mismatched channel (must be 'telegram')
    SELECT COUNT(*) INTO v_mismatched_channel_count
    FROM public.telegram_support_tickets tg
    JOIN public.support_tickets st ON st.id = tg.canonical_ticket_id
    WHERE st.channel IS DISTINCT FROM 'telegram';

    IF v_mismatched_channel_count > 0 THEN
      RAISE EXCEPTION 'MIGRATION BLOCKED: Found % telegram_support_tickets record(s) with canonical_ticket_id linked to non-telegram support_tickets.', v_mismatched_channel_count
        USING ERRCODE = '23514',
              HINT = 'Ensure linked support_tickets records have channel = ''telegram''.';
    END IF;

    -- Check for mismatched chat identities
    SELECT COUNT(*) INTO v_mismatched_chat_count
    FROM public.telegram_support_tickets tg
    JOIN public.support_tickets st ON st.id = tg.canonical_ticket_id
    WHERE st.telegram_chat_id IS NOT NULL 
      AND st.telegram_chat_id IS DISTINCT FROM tg.customer_chat_id;

    IF v_mismatched_chat_count > 0 THEN
      RAISE EXCEPTION 'MIGRATION BLOCKED: Found % telegram_support_tickets record(s) with canonical_ticket_id linked to conflicting customer_chat_id.', v_mismatched_chat_count
        USING ERRCODE = '23514',
              HINT = 'Ensure customer_chat_id matches the linked support ticket chat ID.';
    END IF;
  END IF;
END $$;

-- 9.7 Sequence & Auto-Assignment Trigger for Incoming Tickets
CREATE SEQUENCE IF NOT EXISTS public.support_ticket_ref_seq START WITH 1000;

CREATE OR REPLACE FUNCTION public.fn_set_support_ticket_ref()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.ticket_ref IS NULL OR pg_catalog.btrim(NEW.ticket_ref) = '' THEN
    NEW.ticket_ref := 'DNX-' || to_char(pg_catalog.now() AT TIME ZONE 'UTC', 'YYYYMMDD') || '-' || 
                      lpad(nextval('public.support_ticket_ref_seq')::text, 4, '0');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_set_support_ticket_ref ON public.support_tickets;
CREATE TRIGGER trg_set_support_ticket_ref
  BEFORE INSERT ON public.support_tickets
  FOR EACH ROW EXECUTE FUNCTION public.fn_set_support_ticket_ref();

CREATE TABLE IF NOT EXISTS public.support_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  channel TEXT NOT NULL DEFAULT 'web' CHECK (channel IN ('web', 'widget', 'telegram')),
  session_id TEXT,
  telegram_chat_id BIGINT,
  user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT chk_conversation_channel_integrity CHECK (
    (channel IN ('web', 'widget') AND session_id IS NOT NULL AND telegram_chat_id IS NULL) OR
    (channel = 'telegram' AND session_id IS NULL AND telegram_chat_id IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS public.support_chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.support_conversations(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('customer', 'agent', 'system', 'ai')),
  sender_channel TEXT NOT NULL CHECK (sender_channel IN ('web', 'widget', 'telegram')),
  message_text TEXT NOT NULL,
  source_identifier TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

-- 10. Telegram Processed Updates & Transactional Outbox
CREATE TABLE IF NOT EXISTS public.telegram_processed_updates (
  update_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('processing', 'completed', 'failed')),
  processing_fencing_token UUID,
  received_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  claimed_at TIMESTAMPTZ,
  lease_expires_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ
);

ALTER TABLE public.telegram_processed_updates
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('processing', 'completed', 'failed')),
  ADD COLUMN IF NOT EXISTS processing_fencing_token UUID,
  ADD COLUMN IF NOT EXISTS received_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS lease_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.telegram_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key TEXT UNIQUE NOT NULL,
  update_id TEXT,
  chat_id BIGINT NOT NULL,
  ticket_id UUID REFERENCES public.support_tickets(id) ON DELETE SET NULL,
  action_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'leased', 'sent', 'failed', 'dead_letter')),
  delivery_fencing_token UUID,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  lease_expires_at TIMESTAMPTZ,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  sent_at TIMESTAMPTZ
);

-- 11. Telegram Claim RPC (Safe Atomic Claim & Reclaim)
CREATE OR REPLACE FUNCTION public.claim_telegram_update_atomic(
  p_update_id TEXT,
  p_lease_seconds INTEGER DEFAULT 60
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now TIMESTAMPTZ := pg_catalog.now();
  v_lease_sec INTEGER;
  v_new_token UUID := gen_random_uuid();
  v_existing RECORD;
BEGIN
  IF p_update_id IS NULL OR pg_catalog.btrim(p_update_id) = '' THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Update ID cannot be null or empty.', 'code', 'NULL_UPDATE_ID');
  END IF;

  IF p_lease_seconds IS NULL THEN
    v_lease_sec := 60;
  ELSE
    v_lease_sec := LEAST(GREATEST(p_lease_seconds, 5), 300);
  END IF;

  -- Atomic insert to avoid concurrency race
  INSERT INTO public.telegram_processed_updates (
    update_id, status, processing_fencing_token,
    received_at, claimed_at, lease_expires_at
  ) VALUES (
    p_update_id, 'processing', v_new_token,
    v_now, v_now, (v_now + (v_lease_sec || ' seconds')::interval)
  )
  ON CONFLICT (update_id) DO NOTHING;

  IF FOUND THEN
    RETURN pg_catalog.jsonb_build_object('success', true, 'claimed', true, 'update_id', p_update_id, 'fencing_token', v_new_token);
  END IF;

  -- Existing row: lock FOR UPDATE
  SELECT * INTO v_existing
  FROM public.telegram_processed_updates
  WHERE update_id = p_update_id
  FOR UPDATE;

  IF v_existing.status = 'completed' THEN
    RETURN pg_catalog.jsonb_build_object('success', true, 'claimed', false, 'already_completed', true, 'update_id', p_update_id);
  END IF;

  IF v_existing.status = 'processing' AND v_existing.lease_expires_at > v_now THEN
    RETURN pg_catalog.jsonb_build_object('success', true, 'claimed', false, 'active_lease', true, 'update_id', p_update_id, 'lease_expires_at', v_existing.lease_expires_at);
  END IF;

  -- Reclaim expired or failed processing lease
  UPDATE public.telegram_processed_updates
  SET status = 'processing',
      claimed_at = v_now,
      processing_fencing_token = v_new_token,
      lease_expires_at = (v_now + (v_lease_sec || ' seconds')::interval)
  WHERE update_id = p_update_id;

  RETURN pg_catalog.jsonb_build_object('success', true, 'claimed', true, 'reclaimed', true, 'update_id', p_update_id, 'fencing_token', v_new_token);
END;
$$;

-- 12. Overload Cleanup (Drop Old 7-Arg and Intermediate Overloads)
DROP FUNCTION IF EXISTS public.execute_telegram_admin_action_atomic(
  TEXT, UUID, UUID, TEXT, TEXT, UUID, BIGINT
);
DROP FUNCTION IF EXISTS public.execute_telegram_admin_action_atomic(
  TEXT, UUID, UUID, TEXT, TEXT, UUID, BIGINT, BIGINT
);

-- 13. Admin Telegram Identities (Authoritative Mapping, User ID Separation & Audit Trail)
CREATE TABLE IF NOT EXISTS public.admin_telegram_identities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id UUID NOT NULL REFERENCES public.admin_users(user_id) ON DELETE CASCADE,
  telegram_user_id BIGINT UNIQUE NOT NULL,
  telegram_username TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  enrolled_by UUID NOT NULL REFERENCES public.admin_users(user_id),
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  revoked_at TIMESTAMPTZ,
  revoked_by UUID REFERENCES public.admin_users(user_id),
  revocation_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_admin_telegram_identities_user_id
  ON public.admin_telegram_identities(telegram_user_id);
CREATE INDEX IF NOT EXISTS idx_admin_telegram_identities_admin_user
  ON public.admin_telegram_identities(admin_user_id);

-- 14. Admin Telegram Enrollment Challenges (One-Time Token & Replay Defense)
CREATE TABLE IF NOT EXISTS public.admin_telegram_enrollment_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id UUID NOT NULL REFERENCES public.admin_users(user_id) ON DELETE CASCADE,
  challenge_token_hash TEXT NOT NULL UNIQUE,
  created_by UUID NOT NULL REFERENCES public.admin_users(user_id),
  expires_at TIMESTAMPTZ NOT NULL,
  claimed_at TIMESTAMPTZ,
  claimed_by_telegram_user_id BIGINT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'claimed', 'expired', 'revoked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_admin_telegram_challenges_hash
  ON public.admin_telegram_enrollment_challenges(challenge_token_hash);

-- 15. Telegram Administrator Enrollment Challenge Generator RPC
CREATE OR REPLACE FUNCTION public.create_admin_telegram_enrollment_challenge(
  p_creator_admin_id UUID,
  p_target_admin_id UUID,
  p_challenge_token_hash TEXT,
  p_expires_in_minutes INT DEFAULT 15
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now TIMESTAMPTZ := pg_catalog.now();
  v_creator_profile RECORD;
  v_target_profile RECORD;
  v_challenge_id UUID;
BEGIN
  IF p_creator_admin_id IS NULL OR p_target_admin_id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Admin IDs cannot be null.', 'code', 'NULL_ADMIN_IDS');
  END IF;
  IF p_challenge_token_hash IS NULL OR pg_catalog.btrim(p_challenge_token_hash) = '' THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Token hash cannot be null or empty.', 'code', 'NULL_TOKEN_HASH');
  END IF;

  -- Fail-closed check on creator admin: must exist and is_suspended must be strictly false
  SELECT p.id, p.is_suspended INTO v_creator_profile
  FROM public.admin_users au
  JOIN public.profiles p ON p.id = au.user_id
  WHERE au.user_id = p_creator_admin_id;

  IF NOT FOUND OR v_creator_profile.is_suspended IS DISTINCT FROM false THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Forbidden: Creator admin is not active or suspended.', 'code', 'CREATOR_ADMIN_SUSPENDED_OR_INVALID');
  END IF;

  -- Fail-closed check on target admin: must exist and is_suspended must be strictly false
  SELECT p.id, p.is_suspended INTO v_target_profile
  FROM public.admin_users au
  JOIN public.profiles p ON p.id = au.user_id
  WHERE au.user_id = p_target_admin_id;

  IF NOT FOUND OR v_target_profile.is_suspended IS DISTINCT FROM false THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Forbidden: Target admin is not active or suspended.', 'code', 'TARGET_ADMIN_SUSPENDED_OR_INVALID');
  END IF;

  -- Invalidate prior pending challenges for this target admin
  UPDATE public.admin_telegram_enrollment_challenges
  SET status = 'revoked'
  WHERE admin_user_id = p_target_admin_id AND status = 'pending';

  -- Insert new challenge
  INSERT INTO public.admin_telegram_enrollment_challenges (
    admin_user_id, challenge_token_hash, created_by, expires_at, status, created_at
  ) VALUES (
    p_target_admin_id, p_challenge_token_hash, p_creator_admin_id, (v_now + (p_expires_in_minutes || ' minutes')::interval), 'pending', v_now
  )
  RETURNING id INTO v_challenge_id;

  RETURN pg_catalog.jsonb_build_object('success', true, 'challenge_id', v_challenge_id, 'expires_at', (v_now + (p_expires_in_minutes || ' minutes')::interval));
END;
$$;

-- 16. Telegram Administrator Enrollment Completion RPC (Anti-Silent-Reactivation)
CREATE OR REPLACE FUNCTION public.complete_admin_telegram_enrollment(
  p_challenge_token_hash TEXT,
  p_telegram_user_id BIGINT,
  p_telegram_username TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now TIMESTAMPTZ := pg_catalog.now();
  v_challenge RECORD;
  v_existing RECORD;
  v_target_profile RECORD;
BEGIN
  IF p_challenge_token_hash IS NULL OR pg_catalog.btrim(p_challenge_token_hash) = '' THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Token hash required.', 'code', 'NULL_TOKEN_HASH');
  END IF;
  IF p_telegram_user_id IS NULL OR p_telegram_user_id <= 0 THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Valid Telegram user ID required.', 'code', 'INVALID_TELEGRAM_USER_ID');
  END IF;

  -- Lock challenge
  SELECT * INTO v_challenge
  FROM public.admin_telegram_enrollment_challenges
  WHERE challenge_token_hash = p_challenge_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Challenge not found.', 'code', 'CHALLENGE_NOT_FOUND');
  END IF;

  IF v_challenge.status <> 'pending' THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Challenge already claimed or revoked.', 'code', 'CHALLENGE_ALREADY_CLAIMED');
  END IF;

  IF v_challenge.expires_at <= v_now THEN
    UPDATE public.admin_telegram_enrollment_challenges
    SET status = 'expired'
    WHERE id = v_challenge.id;
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Challenge expired.', 'code', 'CHALLENGE_EXPIRED');
  END IF;

  -- Fail-closed target admin check: is_suspended must be strictly false
  SELECT p.id, p.is_suspended INTO v_target_profile
  FROM public.admin_users au
  JOIN public.profiles p ON p.id = au.user_id
  WHERE au.user_id = v_challenge.admin_user_id;

  IF NOT FOUND OR v_target_profile.is_suspended IS DISTINCT FROM false THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Target administrator is suspended or invalid.', 'code', 'ADMIN_ACCOUNT_SUSPENDED');
  END IF;

  -- Check existing mapping for this Telegram user ID
  SELECT * INTO v_existing
  FROM public.admin_telegram_identities
  WHERE telegram_user_id = p_telegram_user_id
  FOR UPDATE;

  IF FOUND THEN
    -- Anti-Silent-Reactivation: Revoked identities cannot be reactivated via challenge
    IF v_existing.status = 'revoked' THEN
      RETURN pg_catalog.jsonb_build_object(
        'success', false,
        'error', 'This Telegram identity was revoked. Reinstatement requires explicit administrative un-revocation.',
        'code', 'REVOKED_IDENTITY_REQUIRES_REINSTATEMENT'
      );
    END IF;

    IF v_existing.status = 'active' AND v_existing.admin_user_id <> v_challenge.admin_user_id THEN
      RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Telegram user already mapped to another admin.', 'code', 'TELEGRAM_USER_ALREADY_MAPPED');
    END IF;

    -- Update existing active mapping
    UPDATE public.admin_telegram_identities
    SET admin_user_id = v_challenge.admin_user_id,
        telegram_username = COALESCE(p_telegram_username, telegram_username),
        enrolled_by = v_challenge.created_by,
        enrolled_at = v_now,
        updated_at = v_now
    WHERE id = v_existing.id;
  ELSE
    -- Insert new verified identity
    INSERT INTO public.admin_telegram_identities (
      admin_user_id, telegram_user_id, telegram_username, status, enrolled_by, enrolled_at, created_at, updated_at
    ) VALUES (
      v_challenge.admin_user_id, p_telegram_user_id, p_telegram_username, 'active', v_challenge.created_by, v_now, v_now, v_now
    );
  END IF;

  -- Mark challenge claimed
  UPDATE public.admin_telegram_enrollment_challenges
  SET status = 'claimed',
      claimed_at = v_now,
      claimed_by_telegram_user_id = p_telegram_user_id
  WHERE id = v_challenge.id;

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'admin_user_id', v_challenge.admin_user_id,
    'telegram_user_id', p_telegram_user_id,
    'enrolled_at', v_now
  );
END;
$$;

-- 17. Telegram Administrator Identity Revocation RPC
CREATE OR REPLACE FUNCTION public.revoke_admin_telegram_identity(
  p_revoking_admin_id UUID,
  p_telegram_user_id BIGINT,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now TIMESTAMPTZ := pg_catalog.now();
  v_revoker_profile RECORD;
  v_id RECORD;
BEGIN
  -- Fail-closed check on revoker
  SELECT p.id, p.is_suspended INTO v_revoker_profile
  FROM public.admin_users au
  JOIN public.profiles p ON p.id = au.user_id
  WHERE au.user_id = p_revoking_admin_id;

  IF NOT FOUND OR v_revoker_profile.is_suspended IS DISTINCT FROM false THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Unauthorized or suspended revoker.', 'code', 'UNAUTHORIZED_REVOKER');
  END IF;

  SELECT * INTO v_id
  FROM public.admin_telegram_identities
  WHERE telegram_user_id = p_telegram_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Identity not found.', 'code', 'IDENTITY_NOT_FOUND');
  END IF;

  UPDATE public.admin_telegram_identities
  SET status = 'revoked',
      revoked_at = v_now,
      revoked_by = p_revoking_admin_id,
      revocation_reason = p_reason,
      updated_at = v_now
  WHERE id = v_id.id;

  RETURN pg_catalog.jsonb_build_object('success', true, 'telegram_user_id', p_telegram_user_id, 'revoked_at', v_now);
END;
$$;

-- 18. Telegram Administrator Identity Reinstatement RPC
CREATE OR REPLACE FUNCTION public.reinstate_admin_telegram_identity(
  p_authorizing_admin_id UUID,
  p_telegram_user_id BIGINT,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now TIMESTAMPTZ := pg_catalog.now();
  v_auth_profile RECORD;
  v_id RECORD;
BEGIN
  -- Fail-closed check on authorizing admin
  SELECT p.id, p.is_suspended INTO v_auth_profile
  FROM public.admin_users au
  JOIN public.profiles p ON p.id = au.user_id
  WHERE au.user_id = p_authorizing_admin_id;

  IF NOT FOUND OR v_auth_profile.is_suspended IS DISTINCT FROM false THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Unauthorized or suspended authorizing admin.', 'code', 'UNAUTHORIZED_ADMIN');
  END IF;

  SELECT * INTO v_id
  FROM public.admin_telegram_identities
  WHERE telegram_user_id = p_telegram_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Identity not found.', 'code', 'IDENTITY_NOT_FOUND');
  END IF;

  UPDATE public.admin_telegram_identities
  SET status = 'active',
      revoked_at = NULL,
      revoked_by = NULL,
      revocation_reason = NULL,
      enrolled_by = p_authorizing_admin_id,
      enrolled_at = v_now,
      updated_at = v_now
  WHERE id = v_id.id;

  RETURN pg_catalog.jsonb_build_object('success', true, 'telegram_user_id', p_telegram_user_id, 'reinstated_at', v_now);
END;
$$;

-- 19. Telegram Admin Action RPC (Zero-Mutation Rollback, Fail-Closed Suspension & Binding Integrity)
CREATE OR REPLACE FUNCTION public.execute_telegram_admin_action_atomic(
  p_update_id TEXT,
  p_processing_fencing_token UUID,
  p_ticket_id UUID,
  p_new_status TEXT,
  p_reply_text TEXT,
  p_admin_user_id UUID,
  p_admin_telegram_user_id BIGINT,
  p_customer_chat_id BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now TIMESTAMPTZ := pg_catalog.now();
  v_tpu RECORD;
  v_ticket RECORD;
  v_outbox_id UUID;
  v_conv_id UUID;
  v_conv_chat_id BIGINT;
  v_mapped_identity RECORD;
  v_admin_profile RECORD;
BEGIN
  -- 1. Strict NULL and boundary checks
  IF p_update_id IS NULL OR pg_catalog.btrim(p_update_id) = '' THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Update ID cannot be null or empty.', 'code', 'NULL_UPDATE_ID');
  END IF;
  IF p_processing_fencing_token IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Processing fencing token cannot be null.', 'code', 'NULL_FENCING_TOKEN');
  END IF;
  IF p_ticket_id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Ticket ID cannot be null.', 'code', 'NULL_TICKET_ID');
  END IF;
  IF p_new_status IS NULL OR pg_catalog.btrim(p_new_status) = '' THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Ticket status cannot be null or empty.', 'code', 'NULL_STATUS');
  END IF;
  IF p_admin_user_id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Admin user ID cannot be null.', 'code', 'NULL_ADMIN_USER');
  END IF;
  IF p_admin_telegram_user_id IS NULL OR p_admin_telegram_user_id <= 0 THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Admin Telegram user ID must be a positive integer.', 'code', 'INVALID_ADMIN_TELEGRAM_USER_ID');
  END IF;
  IF p_customer_chat_id IS NULL OR p_customer_chat_id <= 0 THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Customer chat ID must be a positive integer.', 'code', 'INVALID_CUSTOMER_CHAT_ID');
  END IF;

  -- 2. Status Allowlist Validation
  IF p_new_status NOT IN ('in_progress', 'resolved', 'closed') THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Invalid ticket status. Allowed: in_progress, resolved, closed.', 'code', 'INVALID_TICKET_STATUS');
  END IF;

  -- 3. Cryptographic Telegram Identity & Server-Side Mapping Assertion
  -- Step 3a: Verify that the Telegram user ID is enrolled
  SELECT * INTO v_mapped_identity
  FROM public.admin_telegram_identities ati
  WHERE ati.telegram_user_id = p_admin_telegram_user_id;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'success', false,
      'error', 'Unauthorized: Telegram user is not mapped to any administrator account.',
      'code', 'UNMAPPED_TELEGRAM_SENDER'
    );
  END IF;

  IF v_mapped_identity.status <> 'active' THEN
    RETURN pg_catalog.jsonb_build_object(
      'success', false,
      'error', 'Forbidden: Administrator Telegram enrollment has been revoked.',
      'code', 'ADMIN_TELEGRAM_IDENTITY_REVOKED'
    );
  END IF;

  -- Step 3b: Anti-forgery check: asserted admin_user_id must match the mapped Telegram identity
  IF v_mapped_identity.admin_user_id IS DISTINCT FROM p_admin_user_id THEN
    RETURN pg_catalog.jsonb_build_object(
      'success', false,
      'error', 'Unauthorized: Forged administrator identity. Telegram user is mapped to a different admin UUID.',
      'code', 'FORGED_ADMIN_IDENTITY'
    );
  END IF;

  -- Step 3c: Fail-closed check: administrator MUST exist in profiles and is_suspended MUST be strictly FALSE
  SELECT p.id, p.is_suspended INTO v_admin_profile
  FROM public.admin_users au
  JOIN public.profiles p ON p.id = au.user_id
  WHERE au.user_id = v_mapped_identity.admin_user_id;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'success', false,
      'error', 'Unauthorized: Administrator account not found in active directory.',
      'code', 'UNAUTHORIZED_ADMIN'
    );
  END IF;

  IF v_admin_profile.is_suspended IS DISTINCT FROM false THEN
    RETURN pg_catalog.jsonb_build_object(
      'success', false,
      'error', 'Forbidden: Administrator account is suspended or invalid.',
      'code', 'ADMIN_ACCOUNT_SUSPENDED'
    );
  END IF;

  -- 4. Check update claim fencing token and lease
  SELECT * INTO v_tpu
  FROM public.telegram_processed_updates
  WHERE update_id = p_update_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Update not found.', 'code', 'UPDATE_NOT_FOUND');
  END IF;

  IF v_tpu.status = 'completed' THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Update already completed.', 'code', 'UPDATE_ALREADY_COMPLETED');
  END IF;

  IF v_tpu.processing_fencing_token IS DISTINCT FROM p_processing_fencing_token THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Stale processing claim token.', 'code', 'STALE_PROCESSING_CLAIM');
  END IF;

  IF v_tpu.lease_expires_at <= v_now THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Processing lease expired before execution.', 'code', 'LEASE_EXPIRED_NOT_RECLAIMED');
  END IF;

  -- 5. Lock and validate support ticket
  SELECT * INTO v_ticket
  FROM public.support_tickets
  WHERE id = p_ticket_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Support ticket not found.', 'code', 'TICKET_NOT_FOUND');
  END IF;

  -- Ticket chat association check: ticket MUST have a telegram_chat_id AND it must match p_customer_chat_id
  IF v_ticket.telegram_chat_id IS NULL OR pg_catalog.btrim(v_ticket.telegram_chat_id) = '' THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Support ticket is not bound to a Telegram chat.', 'code', 'TICKET_NOT_TELEGRAM_BOUND');
  END IF;

  IF v_ticket.telegram_chat_id <> p_customer_chat_id::text THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Support ticket does not belong to the specified Telegram chat.', 'code', 'TICKET_CHAT_MISMATCH');
  END IF;

  -- 6. Lock and validate support conversation BEFORE ANY MUTATION
  SELECT id, telegram_chat_id INTO v_conv_id, v_conv_chat_id
  FROM public.support_conversations
  WHERE ticket_id = p_ticket_id
  FOR UPDATE;

  IF v_conv_id IS NOT NULL THEN
    IF v_conv_chat_id IS NULL THEN
      RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Support conversation is not bound to a Telegram chat.', 'code', 'CONVERSATION_NOT_TELEGRAM_BOUND');
    END IF;

    IF v_conv_chat_id <> p_customer_chat_id THEN
      RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Support conversation bound to different chat.', 'code', 'CONVERSATION_CHAT_MISMATCH');
    END IF;
  END IF;

  -- =========================================================================
  -- ALL VALIDATIONS AND OWNERSHIP CHECKS PASSED. PROCEED TO ATOMIC MUTATIONS.
  -- =========================================================================

  -- 7. Update ticket status
  UPDATE public.support_tickets
  SET status = p_new_status,
      updated_at = v_now
  WHERE id = p_ticket_id;

  -- 8. Ensure Conversation Exists
  IF v_conv_id IS NULL THEN
    INSERT INTO public.support_conversations (
      ticket_id, channel, telegram_chat_id
    ) VALUES (
      p_ticket_id, 'telegram', p_customer_chat_id
    )
    ON CONFLICT (ticket_id) DO UPDATE SET updated_at = v_now
    RETURNING id INTO v_conv_id;
  END IF;

  -- 9. Post message & outbox item if reply provided
  IF p_reply_text IS NOT NULL AND pg_catalog.btrim(p_reply_text) <> '' THEN
    INSERT INTO public.support_chat_messages (
      conversation_id, sender_role, sender_channel, message_text, created_at
    ) VALUES (
      v_conv_id, 'agent', 'telegram', p_reply_text, v_now
    );

    INSERT INTO public.telegram_outbox (
      idempotency_key, update_id, chat_id, ticket_id, action_type, payload, status, created_at, next_attempt_at
    ) VALUES (
      'tg_admin_' || p_update_id || '_' || p_ticket_id::text,
      p_update_id,
      p_customer_chat_id,
      p_ticket_id,
      'send_message',
      pg_catalog.jsonb_build_object('text', p_reply_text, 'admin_user_id', p_admin_user_id),
      'pending',
      v_now,
      v_now
    )
    RETURNING id INTO v_outbox_id;
  END IF;

  -- 10. Complete the processed update (prevents fencing token reuse)
  UPDATE public.telegram_processed_updates
  SET status = 'completed',
      completed_at = v_now
  WHERE update_id = p_update_id;

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'ticket_id', p_ticket_id,
    'ticket_status', p_new_status,
    'outbox_id', v_outbox_id,
    'completed', true
  );
END;
$$;

-- 20. Telegram Outbox Leaser RPC (Bounded Crash Loop Protection)
CREATE OR REPLACE FUNCTION public.lease_telegram_outbox_batch(
  p_batch_size INTEGER DEFAULT 10,
  p_lease_seconds INTEGER DEFAULT 30
)
RETURNS TABLE (
  id UUID,
  chat_id BIGINT,
  action_type TEXT,
  payload JSONB,
  delivery_fencing_token UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now TIMESTAMPTZ := pg_catalog.now();
  v_batch_size INTEGER;
  v_lease_sec INTEGER;
BEGIN
  IF p_batch_size IS NULL OR p_lease_seconds IS NULL THEN
    RAISE EXCEPTION 'p_batch_size and p_lease_seconds cannot be null.'
      USING ERRCODE = '22004';
  END IF;

  v_batch_size := LEAST(GREATEST(p_batch_size, 1), 100);
  v_lease_sec := LEAST(GREATEST(p_lease_seconds, 5), 300);

  -- Bounded Retry Policy: Transition abandoned expired leases with >= 5 attempts to dead_letter
  UPDATE public.telegram_outbox
  SET status = 'dead_letter',
      last_error = COALESCE(last_error, 'Abandoned expired lease exceeded retry limit (worker crash loop)'),
      delivery_fencing_token = NULL,
      lease_expires_at = NULL
  WHERE status = 'leased'
    AND lease_expires_at < v_now
    AND attempt_count >= 5;

  -- Lease available rows and increment attempt_count to count crashes toward limit
  RETURN QUERY
  WITH available_rows AS (
    SELECT ob.id AS row_id
    FROM public.telegram_outbox ob
    WHERE ((ob.status = 'pending' AND ob.next_attempt_at <= v_now)
       OR (ob.status = 'leased' AND ob.lease_expires_at < v_now))
      AND ob.attempt_count < 5
    ORDER BY ob.created_at ASC
    LIMIT v_batch_size
    FOR UPDATE SKIP LOCKED
  ),
  updated_rows AS (
    UPDATE public.telegram_outbox target
    SET status = 'leased',
        delivery_fencing_token = pg_catalog.gen_random_uuid(),
        attempt_count = target.attempt_count + 1,
        lease_expires_at = (v_now + (v_lease_sec || ' seconds')::interval)
    FROM available_rows
    WHERE target.id = available_rows.row_id
    RETURNING target.id, target.chat_id, target.action_type, target.payload, target.delivery_fencing_token
  )
  SELECT * FROM updated_rows;
END;
$$;

-- 14. Telegram Outbox Delivery Finalization RPC
CREATE OR REPLACE FUNCTION public.finalize_telegram_outbox_delivery(
  p_outbox_id UUID,
  p_delivery_token UUID,
  p_status TEXT,
  p_last_error TEXT DEFAULT NULL,
  p_retry_delay_seconds INTEGER DEFAULT 30
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now TIMESTAMPTZ := pg_catalog.now();
  v_retry_sec INTEGER;
  v_row RECORD;
BEGIN
  -- 1. Strict NULL checks
  IF p_outbox_id IS NULL OR p_delivery_token IS NULL OR p_status IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Outbox ID, delivery token, and status cannot be null.', 'code', 'NULL_ARGUMENT');
  END IF;

  IF p_status NOT IN ('sent', 'failed', 'dead_letter') THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Invalid delivery status: ' || p_status, 'code', 'INVALID_STATUS');
  END IF;

  IF p_retry_delay_seconds IS NULL THEN
    v_retry_sec := 30;
  ELSE
    v_retry_sec := LEAST(GREATEST(p_retry_delay_seconds, 1), 3600);
  END IF;

  SELECT * INTO v_row
  FROM public.telegram_outbox
  WHERE id = p_outbox_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Outbox row not found.', 'code', 'OUTBOX_NOT_FOUND');
  END IF;

  IF v_row.status <> 'leased' THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Outbox row is not in active leased status: ' || v_row.status, 'code', 'OUTBOX_NOT_IN_LEASED_STATE');
  END IF;

  IF v_row.delivery_fencing_token IS DISTINCT FROM p_delivery_token THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Stale delivery token.', 'code', 'STALE_DELIVERY_TOKEN');
  END IF;

  IF v_row.lease_expires_at <= v_now THEN
    RETURN pg_catalog.jsonb_build_object('success', false, 'error', 'Delivery lease expired before completion.', 'code', 'LEASE_EXPIRED');
  END IF;

  IF p_status = 'sent' THEN
    UPDATE public.telegram_outbox
    SET status = 'sent',
        sent_at = v_now,
        delivery_fencing_token = NULL,
        lease_expires_at = NULL,
        last_error = NULL
    WHERE id = p_outbox_id;
  ELSIF p_status = 'failed' THEN
    IF v_row.attempt_count >= 5 THEN
      UPDATE public.telegram_outbox
      SET status = 'dead_letter',
          last_error = p_last_error,
          delivery_fencing_token = NULL,
          lease_expires_at = NULL
      WHERE id = p_outbox_id;
    ELSE
      UPDATE public.telegram_outbox
      SET status = 'pending',
          last_error = p_last_error,
          next_attempt_at = (v_now + (v_retry_sec || ' seconds')::interval),
          delivery_fencing_token = NULL,
          lease_expires_at = NULL
      WHERE id = p_outbox_id;
    END IF;
  ELSIF p_status = 'dead_letter' THEN
    UPDATE public.telegram_outbox
    SET status = 'dead_letter',
        last_error = p_last_error,
        delivery_fencing_token = NULL,
        lease_expires_at = NULL
    WHERE id = p_outbox_id;
  END IF;

  RETURN pg_catalog.jsonb_build_object('success', true, 'status', p_status, 'outbox_id', p_outbox_id);
END;
$$;

-- 15. Support Migration Preflight Collision Assertion & Resumable Backfill
-- Accurate Disclosure: Historical telegram_support_tickets records only capture the initial ticket opening message;
-- ongoing conversation threads were handled out-of-band and cannot be reconstructed.
DO $$
DECLARE
  v_collision_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_collision_count
  FROM public.telegram_support_tickets tg
  INNER JOIN public.support_tickets st ON st.ticket_ref = tg.ticket_ref
  WHERE st.channel IS DISTINCT FROM 'telegram'
     OR (st.telegram_chat_id IS NOT NULL AND st.telegram_chat_id IS DISTINCT FROM tg.customer_chat_id);

  IF v_collision_count > 0 THEN
    RAISE EXCEPTION 'MIGRATION BLOCKED: Found % ticket_ref collision(s) with conflicting source identity between telegram_support_tickets and support_tickets.', v_collision_count
      USING ERRCODE = '23505',
            HINT = 'Resolve conflicting ticket_ref values before running the unified support migration.';
  END IF;
END $$;

-- Resumable Backfill: Step A - Initial Telegram Tickets
INSERT INTO public.support_tickets (
  ticket_ref, channel, telegram_chat_id, name, email, category, subject, message, status, created_at, updated_at
)
SELECT
  tg.ticket_ref,
  'telegram',
  tg.customer_chat_id,
  COALESCE(tg.customer_name, 'Telegram Customer'),
  NULL,
  'Other',
  'Telegram Support: ' || tg.ticket_ref,
  tg.message_text,
  'open',
  tg.created_at,
  tg.created_at
FROM public.telegram_support_tickets tg
WHERE NOT EXISTS (
  SELECT 1 FROM public.support_tickets st WHERE st.ticket_ref = tg.ticket_ref
);


-- Resumable Backfill: Step A.1 - Link canonical_ticket_id in telegram_support_tickets
UPDATE public.telegram_support_tickets tg
SET canonical_ticket_id = st.id
FROM public.support_tickets st
WHERE tg.ticket_ref = st.ticket_ref
  AND tg.canonical_ticket_id IS NULL;

-- Resumable Backfill: Step B - Create Support Conversations
INSERT INTO public.support_conversations (
  ticket_id, channel, session_id, telegram_chat_id, created_at
)
SELECT
  st.id,
  'telegram',
  NULL,
  st.telegram_chat_id::BIGINT,
  st.created_at
FROM public.support_tickets st
WHERE st.channel = 'telegram'
  AND NOT EXISTS (
    SELECT 1 FROM public.support_conversations sc WHERE sc.ticket_id = st.id
  );

-- Resumable Backfill: Step C - Initial Customer Chat Messages
INSERT INTO public.support_chat_messages (
  conversation_id, sender_role, sender_channel, message_text, source_identifier, created_at
)
SELECT
  sc.id,
  'customer',
  'telegram',
  st.message,
  'tg_ticket_' || st.ticket_ref,
  st.created_at
FROM public.support_tickets st
JOIN public.support_conversations sc ON sc.ticket_id = st.id
WHERE st.channel = 'telegram'
ON CONFLICT (source_identifier) DO NOTHING;

-- RLS Enablement & Privileges Hardening
ALTER TABLE public.provisional_payment_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provisional_observation_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consumed_payment_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_accounting_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telegram_processed_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telegram_outbox ENABLE ROW LEVEL SECURITY;

-- Revoke all table privileges from public, anon, and authenticated
REVOKE ALL ON TABLE public.provisional_payment_observations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.provisional_observation_history FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.consumed_payment_evidence FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.payment_accounting_adjustments FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.support_conversations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.support_chat_messages FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.telegram_processed_updates FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.telegram_outbox FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.admin_telegram_identities FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.admin_telegram_enrollment_challenges FROM PUBLIC, anon, authenticated;

-- Append-Only: Strict Revocation of UPDATE, DELETE, TRUNCATE on immutability tables from ALL roles
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.consumed_payment_evidence FROM PUBLIC, anon, authenticated, service_role;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.payment_accounting_adjustments FROM PUBLIC, anon, authenticated, service_role;

-- Grant controlled service_role permissions
GRANT SELECT, INSERT ON TABLE public.consumed_payment_evidence TO service_role;
GRANT SELECT, INSERT ON TABLE public.payment_accounting_adjustments TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.provisional_payment_observations TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.provisional_observation_history TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.support_conversations TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.support_chat_messages TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.telegram_processed_updates TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.telegram_outbox TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.admin_telegram_identities TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.admin_telegram_enrollment_challenges TO service_role;

-- Revoke public execution of SECURITY DEFINER RPCs and grant exclusively to service_role with exact signatures
REVOKE EXECUTE ON FUNCTION public.record_provisional_payment_observation FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.confirm_polygon_usdt_payment_atomic FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.reconcile_and_expire_payments FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.claim_telegram_update_atomic FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.create_admin_telegram_enrollment_challenge(UUID, UUID, TEXT, INT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.complete_admin_telegram_enrollment(TEXT, BIGINT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.revoke_admin_telegram_identity(UUID, BIGINT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.reinstate_admin_telegram_identity(UUID, BIGINT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.execute_telegram_admin_action_atomic(TEXT, UUID, UUID, TEXT, TEXT, UUID, BIGINT, BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.lease_telegram_outbox_batch FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.finalize_telegram_outbox_delivery FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.record_provisional_payment_observation TO service_role;
GRANT EXECUTE ON FUNCTION public.confirm_polygon_usdt_payment_atomic TO service_role;
GRANT EXECUTE ON FUNCTION public.reconcile_and_expire_payments TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_telegram_update_atomic TO service_role;
GRANT EXECUTE ON FUNCTION public.create_admin_telegram_enrollment_challenge(UUID, UUID, TEXT, INT) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_admin_telegram_enrollment(TEXT, BIGINT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.revoke_admin_telegram_identity(UUID, BIGINT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.reinstate_admin_telegram_identity(UUID, BIGINT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.execute_telegram_admin_action_atomic(TEXT, UUID, UUID, TEXT, TEXT, UUID, BIGINT, BIGINT) TO service_role;
GRANT EXECUTE ON FUNCTION public.lease_telegram_outbox_batch TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_telegram_outbox_delivery TO service_role;

COMMIT;