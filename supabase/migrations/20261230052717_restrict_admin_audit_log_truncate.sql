-- Prevent client roles from modifying or truncating the shared administrative audit log.
-- The application reads and writes this table only through server-side service_role code.
BEGIN;

REVOKE ALL PRIVILEGES ON TABLE public.admin_audit_logs
  FROM PUBLIC, anon, authenticated;

-- Service-role application code needs normal row operations, but never TRUNCATE.
REVOKE TRUNCATE ON TABLE public.admin_audit_logs FROM service_role;

CREATE OR REPLACE FUNCTION public.prevent_admin_audit_logs_truncate()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  RAISE EXCEPTION USING
    ERRCODE = '42501',
    MESSAGE = 'Administrative audit logs cannot be truncated.';
END;
$function$;

REVOKE ALL ON FUNCTION public.prevent_admin_audit_logs_truncate()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prevent_admin_audit_logs_truncate()
  TO service_role;

DROP TRIGGER IF EXISTS trg_admin_audit_logs_block_truncate
  ON public.admin_audit_logs;

CREATE TRIGGER trg_admin_audit_logs_block_truncate
  BEFORE TRUNCATE ON public.admin_audit_logs
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.prevent_admin_audit_logs_truncate();

COMMENT ON FUNCTION public.prevent_admin_audit_logs_truncate() IS
  'Rejects TRUNCATE statements so the administrative audit log cannot be erased wholesale.';

COMMENT ON TRIGGER trg_admin_audit_logs_block_truncate
  ON public.admin_audit_logs IS
  'Defense-in-depth: blocks TRUNCATE independently of RLS and table ACLs.';

COMMIT;
