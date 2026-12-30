-- Remove direct client access to tool_access_settings.
-- All current application access is through server-side service_role APIs.
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

REVOKE ALL PRIVILEGES ON TABLE public.tool_access_settings
  FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS "Public can view tool access settings"
  ON public.tool_access_settings;
DROP POLICY IF EXISTS "Admins can insert tool access settings"
  ON public.tool_access_settings;
DROP POLICY IF EXISTS "Admins can update tool access settings"
  ON public.tool_access_settings;
DROP POLICY IF EXISTS "Admins can delete tool access settings"
  ON public.tool_access_settings;

COMMIT;
