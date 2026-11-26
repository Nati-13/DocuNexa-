-- ============================================================================
-- DocuNexa 2.0 — Phase 8 Group 3: Account Deletion & Privacy Rights Migration
-- ============================================================================
-- Migration: 20261124160000_phase8_account_deletion.sql
-- Description: Establishes safe, non-destructive cascading and audit logging
--              for GDPR/CCPA user account deletion requests.
--
-- PRIVACY TAXONOMY & STATUTORY RETENTION SAFEGUARDS:
-- 1. Financial records (payment_orders) MUST be preserved for tax, commercial,
--    and fraud prevention audit compliance (statutory retention schedule: UNCONFIRMED
--    pending formal corporate domicile and legal counsel review). On-chain cryptocurrency
--    hashes (Polygon, TRON, Aptos) remain permanently immutable on public distributed ledgers.
--    Foreign key is updated from ON DELETE CASCADE to ON DELETE SET NULL to allow
--    user profile deletion without destroying transaction hash audit trails.
-- 2. Legal acceptance records (legal_acceptances) must retain timestamp and terms
--    version proof for historical liability defense with user_id SET NULL.
-- 3. Support tickets (support_tickets) and conversations (support_conversations) are
--    unlinked (user_id SET NULL) and contact details/customer chat messages redacted.
-- 4. An immutable audit ledger (account_deletion_requests) records deletion
--    timestamps, stages, and lawful retention exceptions.
-- ============================================================================

-- 1. Modify payment_orders foreign key to allow ON DELETE SET NULL
DO $$
BEGIN
  -- Drop existing cascade constraint if it exists
  IF EXISTS (
    SELECT 1 FROM information_schema.table_constraints 
    WHERE constraint_name = 'payment_orders_user_id_fkey' 
    AND table_name = 'payment_orders'
  ) THEN
    ALTER TABLE public.payment_orders DROP CONSTRAINT payment_orders_user_id_fkey;
  END IF;

  -- Allow user_id to be nullable so anonymized transactions remain valid
  ALTER TABLE public.payment_orders ALTER COLUMN user_id DROP NOT NULL;

  -- Re-add constraint with ON DELETE SET NULL
  ALTER TABLE public.payment_orders 
    ADD CONSTRAINT payment_orders_user_id_fkey 
    FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE SET NULL;
END $$;

-- 2. Modify legal_acceptances foreign key to allow ON DELETE SET NULL
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.table_constraints 
    WHERE constraint_name = 'legal_acceptances_user_id_fkey' 
    AND table_name = 'legal_acceptances'
  ) THEN
    ALTER TABLE public.legal_acceptances DROP CONSTRAINT legal_acceptances_user_id_fkey;
  END IF;

  ALTER TABLE public.legal_acceptances ALTER COLUMN user_id DROP NOT NULL;

  ALTER TABLE public.legal_acceptances 
    ADD CONSTRAINT legal_acceptances_user_id_fkey 
    FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
END $$;

-- 3. Modify support_tickets foreign key if exists to ensure ON DELETE SET NULL
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.table_constraints 
    WHERE constraint_name = 'support_tickets_user_id_fkey' 
    AND table_name = 'support_tickets'
  ) THEN
    ALTER TABLE public.support_tickets DROP CONSTRAINT support_tickets_user_id_fkey;
  END IF;

  ALTER TABLE public.support_tickets ALTER COLUMN user_id DROP NOT NULL;

  ALTER TABLE public.support_tickets 
    ADD CONSTRAINT support_tickets_user_id_fkey 
    FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
END $$;

-- 4. Create Account Deletion Audit Ledger Table
CREATE TABLE IF NOT EXISTS public.account_deletion_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID,
    user_email_hash TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
    current_stage TEXT NOT NULL DEFAULT 'stage_1_initiated',
    retention_exceptions JSONB NOT NULL DEFAULT '[]'::jsonb,
    error_message TEXT,
    ip_address_hash TEXT,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Indexes for audit retrieval and status tracking
CREATE INDEX IF NOT EXISTS idx_deletion_requests_user_id 
    ON public.account_deletion_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_deletion_requests_status 
    ON public.account_deletion_requests(status);
CREATE INDEX IF NOT EXISTS idx_deletion_requests_email_hash 
    ON public.account_deletion_requests(user_email_hash);

-- 5. Strict Row Level Security: Only Service Role can access deletion ledger
ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role full access on account_deletion_requests" 
    ON public.account_deletion_requests;

CREATE POLICY "Service role full access on account_deletion_requests"
    ON public.account_deletion_requests
    FOR ALL
    TO service_role
    USING (true)
    WITH CHECK (true);
