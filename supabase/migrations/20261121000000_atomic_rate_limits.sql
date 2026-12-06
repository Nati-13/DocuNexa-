-- ==============================================================================
-- DocuNexa Migration: Atomic Rate Limiting & Concurrency Race Elimination
-- Migration: 20261121000000_atomic_rate_limits.sql
-- ==============================================================================
--
-- Replaces the initial SELECT ... FOR UPDATE implementation. A missing key
-- cannot be row-locked, so the initial version could lose increments when two
-- requests created the same key concurrently. INSERT ... ON CONFLICT serializes
-- that first-use path and keeps accepted/denied counts bounded.
--
-- The function is SECURITY DEFINER because the rate_limits table is service
-- role only. It uses an empty search_path and schema-qualified objects, then
-- explicitly grants EXECUTE only to service_role.

create or replace function public.check_rate_limit(
  p_key text,
  p_max_requests integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_count integer;
begin
  if p_key is null
     or p_key = ''
     or pg_catalog.length(p_key) > 512
     or p_max_requests is null
     or p_max_requests < 1
     or p_max_requests > 100000
     or p_window_seconds is null
     or p_window_seconds < 1
     or p_window_seconds > 604800 then
    raise exception 'Invalid rate-limit arguments'
      using errcode = '22023';
  end if;

  insert into public.rate_limits as rl (key, count, reset_at)
  values (
    p_key,
    1,
    v_now + pg_catalog.make_interval(secs => p_window_seconds)
  )
  on conflict (key) do update
  set count = case
                when rl.reset_at <= v_now then 1
                else case when rl.count >= p_max_requests then p_max_requests + 1 else rl.count + 1 end
              end,
      reset_at = case
                   when rl.reset_at <= v_now then excluded.reset_at
                   else rl.reset_at
                 end
  returning rl.count into v_count;

  return v_count <= p_max_requests;
end;
$$;

revoke all on function public.check_rate_limit(text, integer, integer) from public;
revoke all on function public.check_rate_limit(text, integer, integer) from anon;
revoke all on function public.check_rate_limit(text, integer, integer) from authenticated;
grant execute on function public.check_rate_limit(text, integer, integer) to service_role;

comment on function public.check_rate_limit(text, integer, integer) is
  'Atomic server-side rate-limit counter. Executable only by service_role; uses one upsert to serialize concurrent first requests.';
