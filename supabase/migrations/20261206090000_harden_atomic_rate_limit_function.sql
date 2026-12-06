-- ==============================================================================
-- DocuNexa Migration: Harden the persistent per-tool daily quota counter
-- Migration: 20261206090000_harden_atomic_rate_limit_function.sql
-- ==============================================================================
--
-- This is additive. Do not edit the already-applied 20261121000000 migration.
-- Staging currently has the earlier INSERT ... ON CONFLICT implementation;
-- Production still has the older SELECT ... FOR UPDATE implementation.
-- This replacement hardens both without relying on historical migration edits.
--
-- Security and correctness:
--   * SECURITY DEFINER with an empty search_path and qualified object names.
--   * Service-role-only function execution.
--   * Bounded arguments and bounded counter growth.
--   * One INSERT ... ON CONFLICT statement serializes unseen keys and active
--     keys, avoiding the missing-row SELECT FOR UPDATE race.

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
     or p_window_seconds > 31536000 then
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
                when rl.count >= p_max_requests then p_max_requests + 1
                else rl.count + 1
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
  'Atomic server-side quota counter with bounded keys, a hardened search_path, and service_role-only execution.';
