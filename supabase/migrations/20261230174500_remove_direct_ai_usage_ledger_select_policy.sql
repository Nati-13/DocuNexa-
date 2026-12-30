-- The AI usage ledger is accessed only by server-side RPC calls.
-- Remove the legacy authenticated SELECT policy so the table remains server-managed.
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

DROP POLICY IF EXISTS "Users can view own ai usage ledger"
  ON public.ai_usage_ledger;

REVOKE TRUNCATE ON TABLE public.ai_usage_ledger FROM service_role;

COMMIT;
