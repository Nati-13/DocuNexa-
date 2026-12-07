-- ============================================================================
-- DocuNexa Phase 8 — Explicit completion marker for email-keyed data cleanup
-- ============================================================================
-- Existing current_stage labels predate email-keyed login/password-reset cleanup
-- and cannot prove those rows were removed before the Auth user disappeared.
-- Existing requests default false; the worker sets true only after the verified
-- email-keyed cleanup stage succeeds.
-- ============================================================================
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE public.account_deletion_requests
  ADD COLUMN IF NOT EXISTS email_keyed_cleanup_completed boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.account_deletion_requests.email_keyed_cleanup_completed IS
  'True only after login-attempt and password-reset rows keyed by the verified account email have been removed before Auth deletion.';

COMMIT;
