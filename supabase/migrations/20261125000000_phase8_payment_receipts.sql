-- ==============================================================================
-- DocuNexa 2.0 — Phase 8 Group 6: Official Payment Receipts & Authenticity
-- Additive Migration ONLY (Not applied to staging or production)
-- ==============================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- 1. Authoritative Payment Receipts Table (1:1 with eligible confirmed payment_orders)
CREATE TABLE IF NOT EXISTS public.payment_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number TEXT NOT NULL UNIQUE,
  order_id TEXT NOT NULL UNIQUE REFERENCES public.payment_orders(order_id) ON DELETE RESTRICT,
  user_id UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  verification_token_hash TEXT NOT NULL,
  receipt_status TEXT NOT NULL DEFAULT 'issued'
    CHECK (receipt_status IN ('issued', 'refunded', 'reversed', 'voided')),
  currency TEXT NOT NULL,
  amount_exact TEXT NOT NULL,
  payment_method TEXT NOT NULL,
  network TEXT NULL,
  canonical_snapshot JSONB NOT NULL,
  canonical_hash TEXT NOT NULL,
  record_sig_alg TEXT NOT NULL,
  record_key_id TEXT NOT NULL,
  record_signature TEXT NOT NULL,
  pdf_storage_path TEXT NOT NULL,
  pdf_sha256 TEXT NOT NULL,
  pdf_sig_alg TEXT NOT NULL,
  pdf_cert_thumbprint TEXT NOT NULL,
  pdf_cert_is_self_signed BOOLEAN NOT NULL DEFAULT TRUE,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  refunded_at TIMESTAMPTZ NULL,
  reversed_at TIMESTAMPTZ NULL,
  voided_at TIMESTAMPTZ NULL,
  lifecycle_reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_receipts_user_id_issued
  ON public.payment_receipts (user_id, issued_at DESC)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payment_receipts_verification_hash
  ON public.payment_receipts (receipt_number, verification_token_hash);

-- 2. Append-Only Receipt Lifecycle Events Ledger
CREATE TABLE IF NOT EXISTS public.payment_receipt_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_id UUID NOT NULL REFERENCES public.payment_receipts(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL
    CHECK (event_type IN (
      'issued',
      'pdf_signed',
      'email_queued',
      'email_accepted',
      'email_delivered',
      'email_failed',
      'refunded',
      'reversed',
      'voided'
    )),
  actor_type TEXT NOT NULL DEFAULT 'system' CHECK (actor_type IN ('system', 'admin', 'webhook')),
  actor_id TEXT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_receipt_events_receipt_id
  ON public.payment_receipt_events (receipt_id, created_at ASC);

-- 3. Durable Receipt Email Outbox
CREATE TABLE IF NOT EXISTS public.receipt_email_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_id UUID NOT NULL UNIQUE REFERENCES public.payment_receipts(id) ON DELETE RESTRICT,
  recipient_email TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'delivered', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  next_retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_error TEXT NULL,
  transport_message_id TEXT NULL,
  accepted_at TIMESTAMPTZ NULL,
  delivered_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_receipt_email_outbox_pending
  ON public.receipt_email_outbox (status, next_retry_at)
  WHERE status IN ('pending', 'failed');

-- 4. Row-Level Security & Least-Privilege Grants
ALTER TABLE public.payment_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_receipt_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receipt_email_outbox ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.payment_receipts FROM anon, public;
REVOKE ALL ON public.payment_receipt_events FROM anon, public, authenticated;
REVOKE ALL ON public.receipt_email_outbox FROM anon, public, authenticated;

GRANT SELECT ON public.payment_receipts TO authenticated;

DROP POLICY IF EXISTS "Users can view their own payment receipts" ON public.payment_receipts;
CREATE POLICY "Users can view their own payment receipts"
  ON public.payment_receipts
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- 5. Private Storage Bucket for Receipt PDFs (No public access)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('payment-receipts', 'payment-receipts', false, 5242880, ARRAY['application/pdf'])
ON CONFLICT (id) DO NOTHING;

COMMIT;
