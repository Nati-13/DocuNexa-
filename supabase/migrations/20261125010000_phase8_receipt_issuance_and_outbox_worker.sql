-- ==============================================================================
-- DocuNexa 2.0 — Phase 8 Group 6: Durable Receipt Issuance Recovery & Email Outbox Worker
-- Additive Migration ONLY (Not applied to staging or production)
-- ==============================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- 1. Durable Receipt Issuance Queue (guarantees recovery if inline issuance fails)
CREATE TABLE IF NOT EXISTS public.receipt_issuance_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id TEXT NOT NULL UNIQUE REFERENCES public.payment_orders(order_id) ON DELETE RESTRICT,
  user_id UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'dead_letter')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  next_retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  lease_expires_at TIMESTAMPTZ NULL,
  fencing_token UUID NULL,
  last_error TEXT NULL,
  receipt_id UUID NULL REFERENCES public.payment_receipts(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_receipt_issuance_jobs_claimable
  ON public.receipt_issuance_jobs (status, next_retry_at, lease_expires_at)
  WHERE status IN ('pending', 'processing', 'failed');

ALTER TABLE public.receipt_issuance_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.receipt_issuance_jobs FROM anon, public, authenticated;

-- 2. Enhance receipt_email_outbox for atomic leasing, fencing tokens, and dead-lettering
ALTER TABLE public.receipt_email_outbox
  ADD COLUMN IF NOT EXISTS lease_expires_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS fencing_token UUID NULL;

ALTER TABLE public.receipt_email_outbox
  DROP CONSTRAINT IF EXISTS receipt_email_outbox_status_check;

ALTER TABLE public.receipt_email_outbox
  ADD CONSTRAINT receipt_email_outbox_status_check
  CHECK (status IN ('pending', 'processing', 'accepted', 'delivered', 'failed', 'dead_letter'));

DROP INDEX IF EXISTS idx_receipt_email_outbox_pending;
CREATE INDEX IF NOT EXISTS idx_receipt_email_outbox_claimable
  ON public.receipt_email_outbox (status, next_retry_at, lease_expires_at)
  WHERE status IN ('pending', 'processing', 'failed');

-- 3. Atomic Batch Leasing RPC for Receipt Issuance Recovery
CREATE OR REPLACE FUNCTION public.lease_receipt_issuance_jobs_batch(
  p_batch_size INTEGER DEFAULT 10,
  p_lease_seconds INTEGER DEFAULT 30
)
RETURNS SETOF public.receipt_issuance_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_lease_until TIMESTAMPTZ := NOW() + make_interval(secs => GREATEST(5, LEAST(p_lease_seconds, 300)));
BEGIN
  RETURN QUERY
  WITH claimable AS (
    SELECT id
    FROM public.receipt_issuance_jobs
    WHERE (
      (status IN ('pending', 'failed') AND next_retry_at <= v_now AND attempts < max_attempts)
      OR (status = 'processing' AND lease_expires_at IS NOT NULL AND lease_expires_at < v_now)
    )
    ORDER BY next_retry_at ASC, created_at ASC
    LIMIT GREATEST(1, LEAST(p_batch_size, 50))
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.receipt_issuance_jobs j
  SET
    status = 'processing',
    lease_expires_at = v_lease_until,
    fencing_token = gen_random_uuid(),
    updated_at = v_now
  FROM claimable c
  WHERE j.id = c.id
  RETURNING j.*;
END;
$$;

-- 4. Atomic Batch Leasing RPC for Receipt Email Outbox
CREATE OR REPLACE FUNCTION public.lease_receipt_email_outbox_batch(
  p_batch_size INTEGER DEFAULT 10,
  p_lease_seconds INTEGER DEFAULT 30
)
RETURNS SETOF public.receipt_email_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_lease_until TIMESTAMPTZ := NOW() + make_interval(secs => GREATEST(5, LEAST(p_lease_seconds, 300)));
BEGIN
  RETURN QUERY
  WITH claimable AS (
    SELECT id
    FROM public.receipt_email_outbox
    WHERE (
      (status IN ('pending', 'failed') AND next_retry_at <= v_now AND attempts < max_attempts)
      OR (status = 'processing' AND lease_expires_at IS NOT NULL AND lease_expires_at < v_now)
    )
    ORDER BY next_retry_at ASC, created_at ASC
    LIMIT GREATEST(1, LEAST(p_batch_size, 50))
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.receipt_email_outbox o
  SET
    status = 'processing',
    lease_expires_at = v_lease_until,
    fencing_token = gen_random_uuid(),
    updated_at = v_now
  FROM claimable c
  WHERE o.id = c.id
  RETURNING o.*;
END;
$$;

-- 5. Fenced Finalization RPC for Receipt Email Outbox
CREATE OR REPLACE FUNCTION public.finalize_receipt_email_outbox(
  p_outbox_id UUID,
  p_fencing_token UUID,
  p_status TEXT,
  p_transport_message_id TEXT DEFAULT NULL,
  p_last_error TEXT DEFAULT NULL,
  p_retry_delay_seconds INTEGER DEFAULT 300
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_updated INTEGER := 0;
BEGIN
  IF p_status NOT IN ('accepted', 'failed', 'dead_letter') THEN
    RAISE EXCEPTION 'Invalid finalization status: %', p_status;
  END IF;

  UPDATE public.receipt_email_outbox
  SET
    status = CASE
      WHEN p_status = 'failed' AND (attempts + 1) >= max_attempts THEN 'dead_letter'
      ELSE p_status
    END,
    attempts = CASE WHEN p_status IN ('failed', 'dead_letter') THEN attempts + 1 ELSE attempts END,
    transport_message_id = COALESCE(p_transport_message_id, transport_message_id),
    accepted_at = CASE WHEN p_status = 'accepted' THEN v_now ELSE accepted_at END,
    last_error = CASE WHEN p_status = 'accepted' THEN NULL ELSE p_last_error END,
    next_retry_at = CASE
      WHEN p_status = 'failed' THEN v_now + make_interval(secs => GREATEST(30, LEAST(p_retry_delay_seconds, 86400)))
      ELSE next_retry_at
    END,
    lease_expires_at = NULL,
    fencing_token = NULL,
    updated_at = v_now
  WHERE id = p_outbox_id
    AND fencing_token = p_fencing_token
    AND status = 'processing';

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.lease_receipt_issuance_jobs_batch(INTEGER, INTEGER) FROM anon, public, authenticated;
REVOKE ALL ON FUNCTION public.lease_receipt_email_outbox_batch(INTEGER, INTEGER) FROM anon, public, authenticated;
REVOKE ALL ON FUNCTION public.finalize_receipt_email_outbox(UUID, UUID, TEXT, TEXT, TEXT, INTEGER) FROM anon, public, authenticated;

COMMIT;
