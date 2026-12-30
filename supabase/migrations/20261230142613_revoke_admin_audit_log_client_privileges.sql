-- Remove unnecessary direct client table grants from immutable admin audit logs.
-- Application audit reads/writes run only through server-side service_role code.
-- Preserve the service_role grants and existing service-role-only RLS policy.
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

REVOKE ALL PRIVILEGES ON TABLE public.admin_audit_logs
  FROM PUBLIC, anon, authenticated;

COMMIT;
