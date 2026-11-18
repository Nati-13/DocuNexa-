-- ==============================================================================
-- DocuNexa 2.0: Targeted Security Hardening (Revision 2.6.24)
-- Objectives:
-- 1. Administrative RPC privilege hardening: Revoke public/authenticated execute
--    on admin_update_tool_access_atomic and restrict exclusively to service_role.
-- 2. Telegram administrative tables RLS hardening: Enable Row Level Security on
--    admin_telegram_identities and admin_telegram_enrollment_challenges.
-- ==============================================================================

BEGIN;

-- 1. Administrative RPC Privilege Hardening
-- Revoke execution from all untrusted roles; restrict exclusively to service_role
REVOKE ALL ON FUNCTION public.admin_update_tool_access_atomic(TEXT, TEXT, UUID, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_update_tool_access_atomic(TEXT, TEXT, UUID, TEXT) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_update_tool_access_atomic(TEXT, TEXT, UUID, TEXT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_tool_access_atomic(TEXT, TEXT, UUID, TEXT) TO service_role;

-- 2. Telegram Administrative Tables RLS Hardening
-- Close defense-in-depth gap by enforcing Row Level Security (fail-closed for non-service_role)
ALTER TABLE public.admin_telegram_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_telegram_enrollment_challenges ENABLE ROW LEVEL SECURITY;

COMMIT;

