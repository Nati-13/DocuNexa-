-- ============================================================================
-- DocuNexa Phase 8 — Retain coupon and AI usage audit evidence without user links
-- ============================================================================
-- Migration: 20261207044900_phase8_account_deletion_coupon_and_ai_usage_retention.sql
--
-- Purpose:
-- 1. Preserve coupon-redemption evidence (coupon, payment order, discount, time)
--    while replacing the Auth user FK cascade with nullable ON DELETE SET NULL.
-- 2. Replace the legacy account-deletion table update with a service-role RPC
--    that supports the durable v2 usage ledger used by Production. Historical
--    usage/cost rows remain, but direct user_id and actor_id links are removed.
-- 3. Cancel in-flight reservations and release reserved quota/spend before
--    pseudonymizing them, so a late provider response cannot settle after deletion.
--
-- The monthly platform spend aggregates remain untouched. A random actor ID is
-- generated with no mapping stored. This is pseudonymization, not a claim that
-- all historical usage information has been erased or that a statutory period
-- has been legally approved.
-- ============================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE public.coupon_redemptions
  ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE public.coupon_redemptions
  DROP CONSTRAINT IF EXISTS coupon_redemptions_user_id_fkey;

ALTER TABLE public.coupon_redemptions
  ADD CONSTRAINT coupon_redemptions_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.unlink_account_ai_usage_v2(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_actor_id text := 'deleted:' || gen_random_uuid()::text;
  v_old_actor_ids text[];
  v_cancelled_count integer := 0;
  v_reservation_count integer := 0;
  v_daily_counter_count integer := 0;
  v_legacy_count integer := 0;
  v_daily_row record;
  v_month_row record;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'User ID is required for AI usage unlinking';
  END IF;

  -- Follow the same month -> daily -> reservation lock order used by the
  -- reserve/settle/cancel functions. This serializes with concurrent AI work.
  PERFORM 1
  FROM public.ai_usage_monthly_counters_v2 m
  WHERE m.usage_month IN (
    SELECT DISTINCT r.usage_month
    FROM public.ai_usage_reservations_v2 r
    WHERE r.user_id = p_user_id OR r.actor_id = p_user_id::text
  )
  ORDER BY m.usage_month
  FOR UPDATE;

  PERFORM 1
  FROM public.ai_usage_daily_counters_v2 d
  WHERE d.actor_id IN (
    SELECT DISTINCT r.actor_id
    FROM public.ai_usage_reservations_v2 r
    WHERE r.user_id = p_user_id OR r.actor_id = p_user_id::text
    UNION
    SELECT p_user_id::text
  )
  ORDER BY d.actor_id, d.usage_date
  FOR UPDATE;

  PERFORM 1
  FROM public.ai_usage_reservations_v2 r
  WHERE r.user_id = p_user_id OR r.actor_id = p_user_id::text
  ORDER BY r.usage_month, r.id
  FOR UPDATE;

  SELECT COALESCE(array_agg(DISTINCT r.actor_id), ARRAY[]::text[])
  INTO v_old_actor_ids
  FROM public.ai_usage_reservations_v2 r
  WHERE r.user_id = p_user_id OR r.actor_id = p_user_id::text;

  v_old_actor_ids := array_append(v_old_actor_ids, p_user_id::text);

  -- Cancel pending work and release reserved counters before removing the
  -- user's actor ID. Settled historical token/cost evidence is retained.
  FOR v_daily_row IN
    SELECT r.actor_id, r.usage_date, SUM(r.reserved_tokens)::bigint AS reserved_tokens
    FROM public.ai_usage_reservations_v2 r
    WHERE (r.user_id = p_user_id OR r.actor_id = p_user_id::text)
      AND r.status = 'reserved'
    GROUP BY r.actor_id, r.usage_date
    ORDER BY r.actor_id, r.usage_date
  LOOP
    UPDATE public.ai_usage_daily_counters_v2
    SET reserved_tokens = GREATEST(0, reserved_tokens - v_daily_row.reserved_tokens),
        updated_at = v_now
    WHERE actor_id = v_daily_row.actor_id
      AND usage_date = v_daily_row.usage_date;
  END LOOP;

  FOR v_month_row IN
    SELECT r.usage_month, SUM(r.reserved_cost_usd) AS reserved_cost_usd
    FROM public.ai_usage_reservations_v2 r
    WHERE (r.user_id = p_user_id OR r.actor_id = p_user_id::text)
      AND r.status = 'reserved'
    GROUP BY r.usage_month
    ORDER BY r.usage_month
  LOOP
    UPDATE public.ai_usage_monthly_counters_v2
    SET reserved_usd = GREATEST(0, reserved_usd - v_month_row.reserved_cost_usd),
        updated_at = v_now
    WHERE usage_month = v_month_row.usage_month;
  END LOOP;

  UPDATE public.ai_usage_reservations_v2
  SET status = CASE WHEN status = 'reserved' THEN 'cancelled' ELSE status END,
      settled_at = CASE WHEN status = 'reserved' THEN v_now ELSE settled_at END,
      actor_id = v_actor_id,
      user_id = NULL
  WHERE user_id = p_user_id OR actor_id = p_user_id::text;

  GET DIAGNOSTICS v_reservation_count = ROW_COUNT;
  v_cancelled_count := (
    SELECT COUNT(*)::integer
    FROM public.ai_usage_reservations_v2
    WHERE actor_id = v_actor_id AND status = 'cancelled' AND settled_at = v_now
  );

  -- Merge all daily quota rows belonging to the user's historical actor IDs
  -- into one fresh, non-resolvable pseudonym, preserving token totals.
  INSERT INTO public.ai_usage_daily_counters_v2 (
    actor_id, usage_date, consumed_tokens, reserved_tokens, updated_at
  )
  SELECT
    v_actor_id,
    d.usage_date,
    SUM(d.consumed_tokens)::bigint,
    SUM(d.reserved_tokens)::bigint,
    v_now
  FROM public.ai_usage_daily_counters_v2 d
  WHERE d.actor_id = ANY(v_old_actor_ids)
  GROUP BY d.usage_date
  ON CONFLICT (actor_id, usage_date) DO UPDATE
  SET consumed_tokens = public.ai_usage_daily_counters_v2.consumed_tokens + EXCLUDED.consumed_tokens,
      reserved_tokens = public.ai_usage_daily_counters_v2.reserved_tokens + EXCLUDED.reserved_tokens,
      updated_at = EXCLUDED.updated_at;

  GET DIAGNOSTICS v_daily_counter_count = ROW_COUNT;

  DELETE FROM public.ai_usage_daily_counters_v2
  WHERE actor_id = ANY(v_old_actor_ids);

  -- Older Staging environments can still contain the pre-v2 ledger. Production
  -- does not have it, so reference it dynamically and only when it exists.
  IF to_regclass('public.ai_usage_ledger') IS NOT NULL THEN
    EXECUTE 'UPDATE public.ai_usage_ledger SET user_id = NULL WHERE user_id = $1'
      USING p_user_id;
    GET DIAGNOSTICS v_legacy_count = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'legacy_rows_unlinked', v_legacy_count,
    'reservations_pseudonymized', v_reservation_count,
    'daily_counters_pseudonymized', v_daily_counter_count,
    'pending_reservations_cancelled', v_cancelled_count
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.unlink_account_ai_usage_v2(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.unlink_account_ai_usage_v2(uuid) TO service_role;

COMMIT;
