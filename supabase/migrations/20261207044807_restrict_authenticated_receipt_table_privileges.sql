-- ============================================================================
-- DocuNexa Phase 8 — Least-privilege grants for customer-readable receipts
-- ============================================================================
-- The original receipt migration granted SELECT to authenticated but did not
-- first revoke Supabase's default table grants. RLS currently blocks writes,
-- but the table ACL should still grant only the operation the API requires.
-- Keep the existing owner-only SELECT policy; this migration narrows grants.
-- ============================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

REVOKE ALL PRIVILEGES ON TABLE public.payment_receipts
  FROM anon, public, authenticated;

GRANT SELECT ON TABLE public.payment_receipts TO authenticated;

COMMIT;
