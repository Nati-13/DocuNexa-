-- Defense-in-depth for the append-only payment receipt ledger.
-- Even if a future role grant reintroduces TRUNCATE, reject the statement.
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

REVOKE TRUNCATE ON TABLE public.payment_receipts
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.prevent_payment_receipts_truncate()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  RAISE EXCEPTION USING
    ERRCODE = '42501',
    MESSAGE = 'Payment receipt ledger cannot be truncated.';
END;
$function$;

REVOKE ALL ON FUNCTION public.prevent_payment_receipts_truncate()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prevent_payment_receipts_truncate()
  TO service_role;

DROP TRIGGER IF EXISTS trg_payment_receipts_block_truncate
  ON public.payment_receipts;

CREATE TRIGGER trg_payment_receipts_block_truncate
  BEFORE TRUNCATE ON public.payment_receipts
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.prevent_payment_receipts_truncate();

COMMENT ON FUNCTION public.prevent_payment_receipts_truncate() IS
  'Rejects TRUNCATE statements to preserve the payment receipt ledger.';

COMMENT ON TRIGGER trg_payment_receipts_block_truncate
  ON public.payment_receipts IS
  'Defense-in-depth: blocks TRUNCATE independently of RLS and table ACLs.';

COMMIT;
