-- DocuNexa durable AI usage accounting v2.
-- The legacy Phase 2 RPCs used aggregate checks without serialization and are
-- intentionally disabled below. This ledger uses row locks and atomic counters.
-- AI remains disabled in Production until the commercial/privacy release gates pass.

CREATE TABLE IF NOT EXISTS public.ai_usage_monthly_counters_v2 (
  usage_month date PRIMARY KEY,
  spent_usd numeric(18, 8) NOT NULL DEFAULT 0 CHECK (spent_usd >= 0),
  reserved_usd numeric(18, 8) NOT NULL DEFAULT 0 CHECK (reserved_usd >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (usage_month = date_trunc('month', usage_month::timestamp)::date)
);

CREATE TABLE IF NOT EXISTS public.ai_usage_daily_counters_v2 (
  actor_id text NOT NULL,
  usage_date date NOT NULL,
  consumed_tokens bigint NOT NULL DEFAULT 0 CHECK (consumed_tokens >= 0),
  reserved_tokens bigint NOT NULL DEFAULT 0 CHECK (reserved_tokens >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (actor_id, usage_date)
);

CREATE TABLE IF NOT EXISTS public.ai_usage_reservations_v2 (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id text NOT NULL UNIQUE,
  actor_id text NOT NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  tier text NOT NULL,
  usage_date date NOT NULL,
  usage_month date NOT NULL,
  provider text NOT NULL DEFAULT 'pending',
  model text NOT NULL DEFAULT 'pending',
  reserved_tokens integer NOT NULL CHECK (reserved_tokens > 0),
  reserved_cost_usd numeric(18, 8) NOT NULL CHECK (reserved_cost_usd >= 0),
  actual_tokens integer NOT NULL DEFAULT 0 CHECK (actual_tokens >= 0),
  actual_cost_usd numeric(18, 8) NOT NULL DEFAULT 0 CHECK (actual_cost_usd >= 0),
  status text NOT NULL CHECK (status IN ('reserved', 'settled', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  settled_at timestamptz,
  CHECK (usage_month = date_trunc('month', usage_date::timestamp)::date)
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_reservations_v2_actor_date
  ON public.ai_usage_reservations_v2 (actor_id, usage_date, status);
CREATE INDEX IF NOT EXISTS idx_ai_usage_reservations_v2_month_status
  ON public.ai_usage_reservations_v2 (usage_month, status, expires_at);

ALTER TABLE public.ai_usage_monthly_counters_v2 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_daily_counters_v2 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_reservations_v2 ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_usage_monthly_service_role_only_v2 ON public.ai_usage_monthly_counters_v2;
CREATE POLICY ai_usage_monthly_service_role_only_v2
  ON public.ai_usage_monthly_counters_v2 FOR ALL TO service_role
  USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS ai_usage_daily_service_role_only_v2 ON public.ai_usage_daily_counters_v2;
CREATE POLICY ai_usage_daily_service_role_only_v2
  ON public.ai_usage_daily_counters_v2 FOR ALL TO service_role
  USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS ai_usage_reservations_service_role_only_v2 ON public.ai_usage_reservations_v2;
CREATE POLICY ai_usage_reservations_service_role_only_v2
  ON public.ai_usage_reservations_v2 FOR ALL TO service_role
  USING (true) WITH CHECK (true);

REVOKE ALL ON TABLE public.ai_usage_monthly_counters_v2 FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.ai_usage_daily_counters_v2 FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.ai_usage_reservations_v2 FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ai_usage_monthly_counters_v2 TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ai_usage_daily_counters_v2 TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ai_usage_reservations_v2 TO service_role;

-- Disable the older Phase 2 aggregate-based RPCs. They are not safe for concurrent
-- reservations and must not remain callable as SECURITY DEFINER API endpoints.
DO $legacy_rpc_lockdown$
BEGIN
  IF to_regprocedure('public.reserve_ai_tokens(text,uuid,text,integer,integer,numeric,numeric)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.reserve_ai_tokens(text, uuid, text, integer, integer, numeric, numeric) FROM PUBLIC, anon, authenticated, service_role';
  END IF;
  IF to_regprocedure('public.settle_ai_tokens(text,text,text,integer,integer,numeric)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.settle_ai_tokens(text, text, text, integer, integer, numeric) FROM PUBLIC, anon, authenticated, service_role';
  END IF;
  IF to_regprocedure('public.cancel_ai_tokens(text)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.cancel_ai_tokens(text) FROM PUBLIC, anon, authenticated, service_role';
  END IF;
  IF to_regprocedure('public.increase_ai_reservation(text,numeric,numeric)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.increase_ai_reservation(text, numeric, numeric) FROM PUBLIC, anon, authenticated, service_role';
  END IF;
END;
$legacy_rpc_lockdown$;

CREATE OR REPLACE FUNCTION public.reserve_ai_usage_v2(
  p_request_id text,
  p_actor_id text,
  p_user_id uuid,
  p_tier text,
  p_estimated_tokens integer,
  p_daily_limit integer,
  p_monthly_spend_limit numeric,
  p_estimated_cost_usd numeric,
  p_provider text DEFAULT 'pending',
  p_model text DEFAULT 'pending'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_today date := (v_now AT TIME ZONE 'UTC')::date;
  v_month date := date_trunc('month', (v_now AT TIME ZONE 'UTC'))::date;
  v_month_row public.ai_usage_monthly_counters_v2%ROWTYPE;
  v_daily_row public.ai_usage_daily_counters_v2%ROWTYPE;
  v_existing public.ai_usage_reservations_v2%ROWTYPE;
  v_expired record;
  v_expired_cost numeric(18, 8) := 0;
  v_id uuid;
BEGIN
  IF nullif(trim(p_request_id), '') IS NULL OR nullif(trim(p_actor_id), '') IS NULL
     OR nullif(trim(p_tier), '') IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'INVALID_INPUT', 'message', 'Request, actor, and tier are required');
  END IF;
  IF p_estimated_tokens IS NULL OR p_estimated_tokens <= 0 OR p_estimated_tokens > 10000000 THEN
    RETURN jsonb_build_object('success', false, 'error', 'INVALID_INPUT', 'message', 'Estimated tokens must be between 1 and 10000000');
  END IF;
  IF p_daily_limit IS NULL OR p_daily_limit <= 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'QUOTA_NOT_CONFIGURED', 'message', 'A positive daily token quota is required');
  END IF;
  IF p_monthly_spend_limit IS NULL OR p_monthly_spend_limit <= 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'MONTHLY_BUDGET_NOT_CONFIGURED', 'message', 'A positive monthly AI budget is required');
  END IF;
  IF p_estimated_cost_usd IS NULL OR p_estimated_cost_usd < 0 OR p_estimated_cost_usd > 1000000 THEN
    RETURN jsonb_build_object('success', false, 'error', 'INVALID_INPUT', 'message', 'Estimated cost must be non-negative and bounded');
  END IF;

  -- This monthly row is the global serialization point for every AI reservation,
  -- settlement, cancellation, and fallback price adjustment in the UTC month.
  INSERT INTO public.ai_usage_monthly_counters_v2 (usage_month)
  VALUES (v_month) ON CONFLICT (usage_month) DO NOTHING;
  SELECT * INTO v_month_row
  FROM public.ai_usage_monthly_counters_v2
  WHERE usage_month = v_month
  FOR UPDATE;

  -- Expire abandoned in-flight requests so a crashed serverless instance cannot
  -- hold quota or spend reservations indefinitely. Monthly lock is already held.
  FOR v_expired IN
    UPDATE public.ai_usage_reservations_v2
    SET status = 'cancelled', settled_at = v_now
    WHERE usage_month = v_month
      AND status = 'reserved'
      AND expires_at <= v_now
    RETURNING actor_id, usage_date, reserved_tokens, reserved_cost_usd
  LOOP
    INSERT INTO public.ai_usage_daily_counters_v2 (actor_id, usage_date)
    VALUES (v_expired.actor_id, v_expired.usage_date)
    ON CONFLICT (actor_id, usage_date) DO NOTHING;
    UPDATE public.ai_usage_daily_counters_v2
    SET reserved_tokens = GREATEST(0, reserved_tokens - v_expired.reserved_tokens),
        updated_at = v_now
    WHERE actor_id = v_expired.actor_id AND usage_date = v_expired.usage_date;
    v_expired_cost := v_expired_cost + v_expired.reserved_cost_usd;
  END LOOP;

  IF v_expired_cost > 0 THEN
    UPDATE public.ai_usage_monthly_counters_v2
    SET reserved_usd = GREATEST(0, reserved_usd - v_expired_cost), updated_at = v_now
    WHERE usage_month = v_month;
    SELECT * INTO v_month_row
    FROM public.ai_usage_monthly_counters_v2
    WHERE usage_month = v_month
    FOR UPDATE;
  END IF;

  -- Recheck idempotency after acquiring the global lock. Active duplicates are
  -- rejected rather than sending a second paid provider request for one request ID.
  SELECT * INTO v_existing
  FROM public.ai_usage_reservations_v2
  WHERE request_id = p_request_id
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing.actor_id <> p_actor_id THEN
      RETURN jsonb_build_object('success', false, 'error', 'IDEMPOTENCY_CONFLICT', 'message', 'Request ID belongs to a different actor');
    END IF;
    IF v_existing.status = 'reserved' AND v_existing.expires_at > v_now THEN
      RETURN jsonb_build_object('success', false, 'error', 'REQUEST_IN_PROGRESS', 'message', 'A reservation already exists for this request ID');
    END IF;
    RETURN jsonb_build_object('success', false, 'error', 'REQUEST_ALREADY_RESOLVED', 'message', 'Request ID has already been settled or cancelled');
  END IF;

  INSERT INTO public.ai_usage_daily_counters_v2 (actor_id, usage_date)
  VALUES (p_actor_id, v_today)
  ON CONFLICT (actor_id, usage_date) DO NOTHING;
  SELECT * INTO v_daily_row
  FROM public.ai_usage_daily_counters_v2
  WHERE actor_id = p_actor_id AND usage_date = v_today
  FOR UPDATE;

  IF v_daily_row.consumed_tokens + v_daily_row.reserved_tokens + p_estimated_tokens > p_daily_limit THEN
    RETURN jsonb_build_object(
      'success', false, 'error', 'QUOTA_EXCEEDED',
      'message', 'Daily AI token quota exceeded',
      'consumed', v_daily_row.consumed_tokens,
      'reserved', v_daily_row.reserved_tokens,
      'limit', p_daily_limit
    );
  END IF;

  IF v_month_row.spent_usd + v_month_row.reserved_usd + p_estimated_cost_usd > p_monthly_spend_limit THEN
    RETURN jsonb_build_object('success', false, 'error', 'MONTHLY_BUDGET_EXCEEDED', 'message', 'Monthly platform AI budget ceiling reached');
  END IF;

  v_id := gen_random_uuid();
  INSERT INTO public.ai_usage_reservations_v2 (
    id, request_id, actor_id, user_id, tier, usage_date, usage_month,
    provider, model, reserved_tokens, reserved_cost_usd, status, created_at, expires_at
  ) VALUES (
    v_id, p_request_id, p_actor_id, p_user_id, p_tier, v_today, v_month,
    COALESCE(nullif(trim(p_provider), ''), 'pending'),
    COALESCE(nullif(trim(p_model), ''), 'pending'),
    p_estimated_tokens, p_estimated_cost_usd, 'reserved', v_now, v_now + interval '30 minutes'
  );

  UPDATE public.ai_usage_daily_counters_v2
  SET reserved_tokens = reserved_tokens + p_estimated_tokens, updated_at = v_now
  WHERE actor_id = p_actor_id AND usage_date = v_today;
  UPDATE public.ai_usage_monthly_counters_v2
  SET reserved_usd = reserved_usd + p_estimated_cost_usd, updated_at = v_now
  WHERE usage_month = v_month;

  RETURN jsonb_build_object('success', true, 'reservation_id', v_id, 'allowed', true, 'expires_at', v_now + interval '30 minutes');
END;
$function$;

CREATE OR REPLACE FUNCTION public.settle_ai_usage_v2(
  p_reservation_id uuid,
  p_provider text,
  p_model text,
  p_prompt_tokens integer,
  p_completion_tokens integer,
  p_total_tokens integer,
  p_actual_cost_usd numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_reservation public.ai_usage_reservations_v2%ROWTYPE;
  v_month_row public.ai_usage_monthly_counters_v2%ROWTYPE;
  v_daily_row public.ai_usage_daily_counters_v2%ROWTYPE;
  v_actual_tokens integer;
BEGIN
  IF p_reservation_id IS NULL OR COALESCE(p_prompt_tokens, -1) < 0
     OR COALESCE(p_completion_tokens, -1) < 0 OR COALESCE(p_total_tokens, -1) < 0
     OR p_actual_cost_usd IS NULL OR p_actual_cost_usd < 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'INVALID_INPUT', 'message', 'Usage settlement values are invalid');
  END IF;

  SELECT * INTO v_reservation
  FROM public.ai_usage_reservations_v2
  WHERE id = p_reservation_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'RESERVATION_NOT_FOUND', 'message', 'Usage reservation was not found');
  END IF;

  INSERT INTO public.ai_usage_monthly_counters_v2 (usage_month)
  VALUES (v_reservation.usage_month) ON CONFLICT (usage_month) DO NOTHING;
  SELECT * INTO v_month_row FROM public.ai_usage_monthly_counters_v2
  WHERE usage_month = v_reservation.usage_month FOR UPDATE;

  INSERT INTO public.ai_usage_daily_counters_v2 (actor_id, usage_date)
  VALUES (v_reservation.actor_id, v_reservation.usage_date)
  ON CONFLICT (actor_id, usage_date) DO NOTHING;
  SELECT * INTO v_daily_row FROM public.ai_usage_daily_counters_v2
  WHERE actor_id = v_reservation.actor_id AND usage_date = v_reservation.usage_date FOR UPDATE;

  SELECT * INTO v_reservation
  FROM public.ai_usage_reservations_v2
  WHERE id = p_reservation_id
  FOR UPDATE;

  IF v_reservation.status = 'settled' THEN
    RETURN jsonb_build_object('success', true, 'idempotent', true, 'reservation_id', p_reservation_id);
  END IF;
  IF v_reservation.status <> 'reserved' THEN
    RETURN jsonb_build_object('success', false, 'error', 'RESERVATION_NOT_ACTIVE', 'message', 'Reservation is not active');
  END IF;
  IF v_reservation.expires_at <= v_now THEN
    UPDATE public.ai_usage_reservations_v2 SET status = 'cancelled', settled_at = v_now WHERE id = p_reservation_id;
    UPDATE public.ai_usage_daily_counters_v2
    SET reserved_tokens = GREATEST(0, reserved_tokens - v_reservation.reserved_tokens), updated_at = v_now
    WHERE actor_id = v_reservation.actor_id AND usage_date = v_reservation.usage_date;
    UPDATE public.ai_usage_monthly_counters_v2
    SET reserved_usd = GREATEST(0, reserved_usd - v_reservation.reserved_cost_usd), updated_at = v_now
    WHERE usage_month = v_reservation.usage_month;
    RETURN jsonb_build_object('success', false, 'error', 'RESERVATION_EXPIRED', 'message', 'Usage reservation expired before settlement');
  END IF;

  v_actual_tokens := GREATEST(p_total_tokens, p_prompt_tokens + p_completion_tokens);
  UPDATE public.ai_usage_daily_counters_v2
  SET reserved_tokens = GREATEST(0, reserved_tokens - v_reservation.reserved_tokens),
      consumed_tokens = consumed_tokens + v_actual_tokens,
      updated_at = v_now
  WHERE actor_id = v_reservation.actor_id AND usage_date = v_reservation.usage_date;
  UPDATE public.ai_usage_monthly_counters_v2
  SET reserved_usd = GREATEST(0, reserved_usd - v_reservation.reserved_cost_usd),
      spent_usd = spent_usd + p_actual_cost_usd,
      updated_at = v_now
  WHERE usage_month = v_reservation.usage_month;
  UPDATE public.ai_usage_reservations_v2
  SET provider = COALESCE(nullif(trim(p_provider), ''), provider),
      model = COALESCE(nullif(trim(p_model), ''), model),
      actual_tokens = v_actual_tokens,
      actual_cost_usd = p_actual_cost_usd,
      status = 'settled',
      settled_at = v_now
  WHERE id = p_reservation_id;

  RETURN jsonb_build_object('success', true, 'reservation_id', p_reservation_id, 'actual_tokens', v_actual_tokens, 'actual_cost_usd', p_actual_cost_usd);
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_ai_usage_v2(p_reservation_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_reservation public.ai_usage_reservations_v2%ROWTYPE;
  v_month_row public.ai_usage_monthly_counters_v2%ROWTYPE;
  v_daily_row public.ai_usage_daily_counters_v2%ROWTYPE;
  v_now timestamptz := clock_timestamp();
BEGIN
  SELECT * INTO v_reservation FROM public.ai_usage_reservations_v2 WHERE id = p_reservation_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'RESERVATION_NOT_FOUND', 'message', 'Usage reservation was not found');
  END IF;

  INSERT INTO public.ai_usage_monthly_counters_v2 (usage_month)
  VALUES (v_reservation.usage_month) ON CONFLICT (usage_month) DO NOTHING;
  SELECT * INTO v_month_row FROM public.ai_usage_monthly_counters_v2
  WHERE usage_month = v_reservation.usage_month FOR UPDATE;

  INSERT INTO public.ai_usage_daily_counters_v2 (actor_id, usage_date)
  VALUES (v_reservation.actor_id, v_reservation.usage_date)
  ON CONFLICT (actor_id, usage_date) DO NOTHING;
  SELECT * INTO v_daily_row FROM public.ai_usage_daily_counters_v2
  WHERE actor_id = v_reservation.actor_id AND usage_date = v_reservation.usage_date FOR UPDATE;

  SELECT * INTO v_reservation FROM public.ai_usage_reservations_v2 WHERE id = p_reservation_id FOR UPDATE;
  IF v_reservation.status = 'reserved' THEN
    UPDATE public.ai_usage_daily_counters_v2
    SET reserved_tokens = GREATEST(0, reserved_tokens - v_reservation.reserved_tokens), updated_at = v_now
    WHERE actor_id = v_reservation.actor_id AND usage_date = v_reservation.usage_date;
    UPDATE public.ai_usage_monthly_counters_v2
    SET reserved_usd = GREATEST(0, reserved_usd - v_reservation.reserved_cost_usd), updated_at = v_now
    WHERE usage_month = v_reservation.usage_month;
    UPDATE public.ai_usage_reservations_v2 SET status = 'cancelled', settled_at = v_now WHERE id = p_reservation_id;
    v_reservation.status := 'cancelled';
  END IF;

  RETURN jsonb_build_object('success', true, 'status', v_reservation.status);
END;
$function$;

CREATE OR REPLACE FUNCTION public.increase_ai_usage_reservation_v2(
  p_reservation_id uuid,
  p_additional_cost_usd numeric,
  p_monthly_spend_limit numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_reservation public.ai_usage_reservations_v2%ROWTYPE;
  v_month_row public.ai_usage_monthly_counters_v2%ROWTYPE;
BEGIN
  IF p_reservation_id IS NULL OR p_additional_cost_usd IS NULL OR p_additional_cost_usd < 0
     OR p_monthly_spend_limit IS NULL OR p_monthly_spend_limit <= 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'INVALID_INPUT', 'message', 'Reservation cost adjustment is invalid');
  END IF;

  SELECT * INTO v_reservation FROM public.ai_usage_reservations_v2 WHERE id = p_reservation_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'RESERVATION_NOT_FOUND', 'message', 'Usage reservation was not found');
  END IF;

  INSERT INTO public.ai_usage_monthly_counters_v2 (usage_month)
  VALUES (v_reservation.usage_month) ON CONFLICT (usage_month) DO NOTHING;
  SELECT * INTO v_month_row FROM public.ai_usage_monthly_counters_v2
  WHERE usage_month = v_reservation.usage_month FOR UPDATE;

  SELECT * INTO v_reservation FROM public.ai_usage_reservations_v2 WHERE id = p_reservation_id FOR UPDATE;
  IF v_reservation.status <> 'reserved' OR v_reservation.expires_at <= clock_timestamp() THEN
    RETURN jsonb_build_object('success', false, 'error', 'RESERVATION_NOT_ACTIVE', 'message', 'Active reservation not found for cost adjustment');
  END IF;

  IF v_month_row.spent_usd + v_month_row.reserved_usd + p_additional_cost_usd > p_monthly_spend_limit THEN
    RETURN jsonb_build_object('success', false, 'error', 'MONTHLY_BUDGET_EXCEEDED', 'message', 'Monthly platform AI budget ceiling exceeded by fallback cost');
  END IF;

  UPDATE public.ai_usage_monthly_counters_v2
  SET reserved_usd = reserved_usd + p_additional_cost_usd, updated_at = clock_timestamp()
  WHERE usage_month = v_reservation.usage_month;
  UPDATE public.ai_usage_reservations_v2
  SET reserved_cost_usd = reserved_cost_usd + p_additional_cost_usd
  WHERE id = p_reservation_id;

  RETURN jsonb_build_object('success', true, 'reservation_id', p_reservation_id, 'additional_cost_usd', p_additional_cost_usd);
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_ai_usage_daily_summary_v2(
  p_actor_id text,
  p_usage_date date,
  p_quota_limit integer
)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT jsonb_build_object(
    'actor_id', p_actor_id,
    'usage_date', p_usage_date,
    'consumed_tokens', COALESCE(c.consumed_tokens, 0),
    'reserved_tokens', COALESCE(c.reserved_tokens, 0),
    'total_tokens', COALESCE(c.consumed_tokens, 0) + COALESCE(c.reserved_tokens, 0),
    'quota_limit', GREATEST(COALESCE(p_quota_limit, 0), 0),
    'remaining_tokens', GREATEST(COALESCE(p_quota_limit, 0) - COALESCE(c.consumed_tokens, 0) - COALESCE(c.reserved_tokens, 0), 0)
  )
  FROM (SELECT 1) seed
  LEFT JOIN public.ai_usage_daily_counters_v2 c
    ON c.actor_id = p_actor_id AND c.usage_date = p_usage_date;
$function$;

CREATE OR REPLACE FUNCTION public.get_ai_usage_monthly_summary_v2(
  p_usage_month date,
  p_budget_limit numeric
)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
  SELECT jsonb_build_object(
    'usage_month', p_usage_month,
    'spent_usd', COALESCE(c.spent_usd, 0),
    'reserved_usd', COALESCE(c.reserved_usd, 0),
    'budget_limit_usd', p_budget_limit,
    'is_budget_exceeded', p_budget_limit IS NOT NULL AND p_budget_limit > 0
      AND COALESCE(c.spent_usd, 0) + COALESCE(c.reserved_usd, 0) >= p_budget_limit
  )
  FROM (SELECT 1) seed
  LEFT JOIN public.ai_usage_monthly_counters_v2 c ON c.usage_month = p_usage_month;
$function$;

-- SECURITY DEFINER functions in public must never inherit the default PUBLIC execute grant.
REVOKE ALL ON FUNCTION public.reserve_ai_usage_v2(text, text, uuid, text, integer, integer, numeric, numeric, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.settle_ai_usage_v2(uuid, text, text, integer, integer, integer, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cancel_ai_usage_v2(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.increase_ai_usage_reservation_v2(uuid, numeric, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_ai_usage_daily_summary_v2(text, date, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_ai_usage_monthly_summary_v2(date, numeric) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.reserve_ai_usage_v2(text, text, uuid, text, integer, integer, numeric, numeric, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_ai_usage_v2(uuid, text, text, integer, integer, integer, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.cancel_ai_usage_v2(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.increase_ai_usage_reservation_v2(uuid, numeric, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_ai_usage_daily_summary_v2(text, date, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_ai_usage_monthly_summary_v2(date, numeric) TO service_role;
