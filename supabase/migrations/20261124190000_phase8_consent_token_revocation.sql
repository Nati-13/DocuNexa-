-- ============================================================================
-- DocuNexa 2.0 — Phase 8 Group 2: Consent Token Revocation Ledger Migration
-- ============================================================================
-- Migration: 20261124190000_phase8_consent_token_revocation.sql
-- Description: Establishes a minimal, privacy-preserving server-side revocation
--              ledger for server-issued cookie consent tokens.
--
-- PRIVACY TAXONOMY & ARCHITECTURAL SAFEGUARDS:
-- 1. Minimal Data Collection: Stores ONLY a cryptographic SHA-256 hash of the
--    token's random identifier (token_hash), consent categories, and lifecycle
--    timestamps (created_at, expires_at, revoked_at).
-- 2. Zero PII: Does NOT store user IDs, IP addresses, user agents, or device
--    fingerprints. Consent state is strictly decoupled from personal identities.
-- 3. Row-Level Security: Strictly restricted to service_role (backend server
--    API execution only). Direct client access (anon/authenticated) is forbidden.
-- 4. Status: DRAFT & UNAPPLIED. Do not apply directly to production database
--    without formal operator change review.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.consent_tokens (
  token_hash TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  categories JSONB NOT NULL DEFAULT '{"necessary": true, "analytics": false, "advertising": false}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ
);

-- Fast lookup index for active non-expired tokens during telemetry verification
CREATE INDEX IF NOT EXISTS idx_consent_tokens_status_exp 
  ON public.consent_tokens (status, expires_at);

-- Enable Row-Level Security
ALTER TABLE public.consent_tokens ENABLE ROW LEVEL SECURITY;

-- Restrict all access exclusively to the backend service role
DROP POLICY IF EXISTS "Service role manages consent tokens" ON public.consent_tokens;
CREATE POLICY "Service role manages consent tokens"
  ON public.consent_tokens
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

COMMENT ON TABLE public.consent_tokens IS 'Stores hashed consent token identifiers to enforce immediate server-side revocation without collecting PII.';
