-- ==============================================================================
-- DocuNexa Migration: Database-Level Idempotency for Telegram Support Tickets
-- Migration: 20261110010000_telegram_ticket_update_id_idempotency.sql
-- ==============================================================================

-- 1. Safe duplicate-detection preflight (never auto-deletes or discards tickets)
DO $$
DECLARE
  v_dup_summary TEXT;
BEGIN
  IF to_regclass('public.telegram_support_tickets') IS NULL THEN
    RAISE EXCEPTION 'Required table public.telegram_support_tickets does not exist.';
  END IF;

  SELECT string_agg(
    format('update_id=%s (count=%s, refs=%s)', update_id, cnt, refs),
    '; '
  )
  INTO v_dup_summary
  FROM (
    SELECT
      update_id,
      COUNT(*) AS cnt,
      string_agg(ticket_ref, ',' ORDER BY created_at ASC) AS refs
    FROM public.telegram_support_tickets
    WHERE update_id IS NOT NULL
    GROUP BY update_id
    HAVING COUNT(*) > 1
    ORDER BY update_id
    LIMIT 10
  ) dups;

  IF v_dup_summary IS NOT NULL THEN
    RAISE EXCEPTION 'MIGRATION BLOCKED — Manual duplicate reconciliation required in public.telegram_support_tickets for non-null update_id(s): %', v_dup_summary
      USING ERRCODE = '23505',
            HINT = 'Inspect and manually reconcile duplicate update_id rows without discarding customer data before installing idx_tg_tickets_update_id_unique.';
  END IF;
END $$;

-- 2. Partial unique index guaranteeing at most one ticket row per non-null update_id
-- Nullable update_id entries (e.g., manual or non-webhook rows) remain permitted.
CREATE UNIQUE INDEX IF NOT EXISTS idx_tg_tickets_update_id_unique
  ON public.telegram_support_tickets (update_id)
  WHERE update_id IS NOT NULL;

