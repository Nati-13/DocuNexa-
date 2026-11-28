-- ==============================================================================
-- DocuNexa Migration: Atomic Rate Limiting & Concurrency Race Elimination
-- Migration: 20261121000000_atomic_rate_limits.sql
-- ==============================================================================

-- Replace check_rate_limit with a single atomic INSERT ... ON CONFLICT DO UPDATE
-- that prevents race conditions for concurrent unseen keys and active windows.
create or replace function public.check_rate_limit(
  p_key text,
  p_max_requests integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_now timestamptz := timezone('utc'::text, now());
  v_count integer;
begin
  insert into public.rate_limits as rl (key, count, reset_at)
  values (p_key, 1, v_now + (p_window_seconds || ' seconds')::interval)
  on conflict (key) do update
  set count = case
                when rl.reset_at < v_now then 1
                else rl.count + 1
              end,
      reset_at = case
                   when rl.reset_at < v_now then excluded.reset_at
                   else rl.reset_at
                 end
  returning rl.count into v_count;

  return v_count <= p_max_requests;
end;
$$;

-- Revoke all permissions and re-grant strictly to service_role
revoke all on function public.check_rate_limit(text, integer, integer) from public;
revoke all on function public.check_rate_limit(text, integer, integer) from anon;
revoke all on function public.check_rate_limit(text, integer, integer) from authenticated;
grant execute on function public.check_rate_limit(text, integer, integer) to service_role;
