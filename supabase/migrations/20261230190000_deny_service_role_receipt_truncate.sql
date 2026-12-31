-- Preserve the payment receipt ledger against accidental bulk truncation.
-- Receipt reads and writes continue through the existing server-side service_role.
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

REVOKE TRUNCATE ON TABLE public.payment_receipts FROM service_role;

COMMIT;
