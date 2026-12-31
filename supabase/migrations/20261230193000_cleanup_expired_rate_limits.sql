-- Retain active rate-limit windows while bounding long-term identifier-table growth.
-- Expired keys are retained for an additional 24-hour grace period, then deleted
-- in bounded batches by a PostgreSQL cron job.
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE OR REPLACE FUNCTION private.cleanup_expired_rate_limits()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  deleted_rows bigint := 0;
BEGIN
  WITH expired_rows AS (
    SELECT rl.ctid
    FROM public.rate_limits AS rl
    WHERE rl.reset_at < pg_catalog.clock_timestamp() - INTERVAL '1 day'
    ORDER BY rl.reset_at
    LIMIT 5000
    FOR UPDATE SKIP LOCKED
  )
  DELETE FROM public.rate_limits AS rl
  USING expired_rows
  WHERE rl.ctid = expired_rows.ctid;

  GET DIAGNOSTICS deleted_rows = ROW_COUNT;
  RETURN deleted_rows;
END;
$function$;

REVOKE ALL ON FUNCTION private.cleanup_expired_rate_limits()
  FROM PUBLIC, anon, authenticated;

DO $schedule$
DECLARE
  existing_job_id bigint;
BEGIN
  FOR existing_job_id IN
    SELECT jobid
    FROM cron.job
    WHERE jobname = 'docunexa-expired-rate-limits'
  LOOP
    PERFORM cron.unschedule(existing_job_id);
  END LOOP;

  PERFORM cron.schedule(
    'docunexa-expired-rate-limits',
    '*/15 * * * *',
    'SELECT private.cleanup_expired_rate_limits();'
  );
END
$schedule$;

COMMIT;
