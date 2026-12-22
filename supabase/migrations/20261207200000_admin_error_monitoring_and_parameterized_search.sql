-- Admin error tracker and console heartbeat.
-- All writes/reads are server-mediated through the service_role client.
CREATE TABLE IF NOT EXISTS public.system_error_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fingerprint text NOT NULL UNIQUE CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
  source text NOT NULL CHECK (source IN ('client', 'api', 'server', 'database')),
  severity text NOT NULL DEFAULT 'error' CHECK (severity IN ('warning', 'error', 'critical')),
  error_code text NOT NULL CHECK (char_length(error_code) BETWEEN 3 AND 80),
  message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 1000),
  route text,
  request_id text,
  environment text NOT NULL DEFAULT 'unknown',
  deployment_id text,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  occurrence_count bigint NOT NULL DEFAULT 1 CHECK (occurrence_count > 0),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'resolved')),
  resolved_at timestamptz,
  resolved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object')
);

CREATE INDEX IF NOT EXISTS system_error_events_status_last_seen_idx
  ON public.system_error_events (status, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS system_error_events_severity_last_seen_idx
  ON public.system_error_events (severity, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS public.system_heartbeats (
  component text PRIMARY KEY CHECK (char_length(component) BETWEEN 1 AND 80),
  status text NOT NULL CHECK (status IN ('healthy', 'degraded', 'unhealthy')),
  checked_at timestamptz NOT NULL DEFAULT now(),
  response_ms integer NOT NULL DEFAULT 0 CHECK (response_ms >= 0),
  environment text NOT NULL DEFAULT 'unknown',
  deployment_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object')
);

ALTER TABLE public.system_error_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_heartbeats ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service role manages system error events" ON public.system_error_events;
CREATE POLICY "service role manages system error events"
  ON public.system_error_events FOR ALL TO service_role
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "service role manages system heartbeats" ON public.system_heartbeats;
CREATE POLICY "service role manages system heartbeats"
  ON public.system_heartbeats FOR ALL TO service_role
  USING (true) WITH CHECK (true);

REVOKE ALL ON TABLE public.system_error_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.system_heartbeats FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.system_error_events TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.system_heartbeats TO service_role;

CREATE OR REPLACE FUNCTION public.record_system_error_event(
  p_fingerprint text,
  p_source text,
  p_severity text,
  p_error_code text,
  p_message text,
  p_route text DEFAULT NULL,
  p_request_id text DEFAULT NULL,
  p_environment text DEFAULT 'unknown',
  p_deployment_id text DEFAULT NULL,
  p_user_id uuid DEFAULT NULL,
  p_details jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF p_fingerprint !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Invalid error fingerprint';
  END IF;
  IF p_source NOT IN ('client', 'api', 'server', 'database') THEN
    RAISE EXCEPTION 'Invalid error source';
  END IF;
  IF p_severity NOT IN ('warning', 'error', 'critical') THEN
    RAISE EXCEPTION 'Invalid error severity';
  END IF;
  IF char_length(coalesce(p_error_code, '')) NOT BETWEEN 3 AND 80 THEN
    RAISE EXCEPTION 'Invalid error code';
  END IF;
  IF char_length(coalesce(p_message, '')) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'Invalid error message';
  END IF;

  INSERT INTO public.system_error_events (
    fingerprint, source, severity, error_code, message, route, request_id,
    environment, deployment_id, user_id, details
  ) VALUES (
    p_fingerprint, p_source, p_severity, p_error_code, p_message, p_route, p_request_id,
    coalesce(nullif(p_environment, ''), 'unknown'), p_deployment_id, p_user_id,
    CASE WHEN jsonb_typeof(p_details) = 'object' THEN coalesce(p_details, '{}'::jsonb) ELSE '{}'::jsonb END
  )
  ON CONFLICT (fingerprint) DO UPDATE SET
    occurrence_count = CASE
      WHEN public.system_error_events.status = 'resolved' THEN 1
      ELSE public.system_error_events.occurrence_count + 1
    END,
    first_seen_at = CASE
      WHEN public.system_error_events.status = 'resolved' THEN now()
      ELSE public.system_error_events.first_seen_at
    END,
    last_seen_at = now(),
    status = CASE
      WHEN public.system_error_events.status = 'resolved' THEN 'open'
      ELSE public.system_error_events.status
    END,
    severity = EXCLUDED.severity,
    message = EXCLUDED.message,
    route = coalesce(EXCLUDED.route, public.system_error_events.route),
    request_id = EXCLUDED.request_id,
    environment = EXCLUDED.environment,
    deployment_id = EXCLUDED.deployment_id,
    user_id = coalesce(EXCLUDED.user_id, public.system_error_events.user_id),
    resolved_at = CASE
      WHEN public.system_error_events.status = 'resolved' THEN NULL
      ELSE public.system_error_events.resolved_at
    END,
    resolved_by = CASE
      WHEN public.system_error_events.status = 'resolved' THEN NULL
      ELSE public.system_error_events.resolved_by
    END,
    details = EXCLUDED.details
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.record_system_error_event(
  text, text, text, text, text, text, text, text, text, uuid, jsonb
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_system_error_event(
  text, text, text, text, text, text, text, text, text, uuid, jsonb
) TO service_role;
