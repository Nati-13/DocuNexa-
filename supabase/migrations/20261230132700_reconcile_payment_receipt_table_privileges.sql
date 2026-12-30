-- Reconcile Production's missed receipt-table least-privilege migration.
-- Authenticated customers may read only their own receipts through the existing
-- RLS policy. All receipt writes and lifecycle changes are server-side service_role.
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

REVOKE ALL PRIVILEGES ON TABLE public.payment_receipts
  FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.payment_receipts TO authenticated;

COMMIT;
