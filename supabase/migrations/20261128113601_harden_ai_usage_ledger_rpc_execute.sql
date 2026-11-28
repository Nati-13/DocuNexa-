-- ============================================================================
-- DocuNexa 2.0 — Harden AI Usage Ledger RPC Execution Privileges
--
-- These functions are SECURITY DEFINER and accept quota / spend inputs.
-- They must be callable only by the trusted server-side service role.
-- The public API roles must never be allowed to forge reservations, settle
-- usage, cancel another user's reservation, or raise spend ceilings.
-- ============================================================================

REVOKE ALL ON FUNCTION public.reserve_ai_tokens(
  text, uuid, text, integer, integer, numeric, numeric
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_ai_tokens(
  text, uuid, text, integer, integer, numeric, numeric
) TO service_role;

REVOKE ALL ON FUNCTION public.settle_ai_tokens(
  text, text, text, integer, integer, numeric
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_ai_tokens(
  text, text, text, integer, integer, numeric
) TO service_role;

REVOKE ALL ON FUNCTION public.cancel_ai_tokens(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_ai_tokens(text)
  TO service_role;

REVOKE ALL ON FUNCTION public.increase_ai_reservation(
  text, numeric, numeric
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increase_ai_reservation(
  text, numeric, numeric
) TO service_role;

NOTIFY pgrst, 'reload schema';
