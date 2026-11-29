-- Fix PL/pgSQL variable/column collision in the failed-login lockout upsert.
-- Use the verified primary-key constraint name rather than ON CONFLICT (email),
-- because email is also a RETURNS TABLE output variable.
-- Keep the same signature, return shape, atomic counter, 5-attempt lockout,
-- SECURITY DEFINER status, and service_role-only execution.

create or replace function public.record_failed_login_attempt(
  p_email text,
  p_ip text default '127.0.0.1',
  p_max_attempts integer default 5
)
returns table (
  email text,
  failed_attempts integer,
  is_locked boolean,
  locked_at timestamptz,
  locked_reason text
)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_clean_email text;
  v_now timestamptz;
  v_reason text := 'Exceeded maximum 5 consecutive failed login attempts';
begin
  v_clean_email := lower(trim(p_email));
  if v_clean_email is null or v_clean_email = '' then
    raise exception 'Invalid customer email';
  end if;

  v_now := timezone('utc'::text, now());

  return query
  insert into public.account_login_attempts (
    email,
    failed_attempts,
    last_failed_at,
    is_locked,
    locked_at,
    locked_reason,
    last_ip,
    updated_at
  )
  values (
    v_clean_email,
    1,
    v_now,
    (1 >= p_max_attempts),
    case when 1 >= p_max_attempts then v_now else null end,
    case when 1 >= p_max_attempts then v_reason else null end,
    p_ip,
    v_now
  )
  on conflict on constraint account_login_attempts_pkey do update set
    failed_attempts = public.account_login_attempts.failed_attempts + 1,
    last_failed_at = v_now,
    is_locked = (public.account_login_attempts.failed_attempts + 1 >= p_max_attempts) or public.account_login_attempts.is_locked,
    locked_at = case
      when (public.account_login_attempts.failed_attempts + 1 >= p_max_attempts) and public.account_login_attempts.locked_at is null
      then v_now
      else public.account_login_attempts.locked_at
    end,
    locked_reason = case
      when (public.account_login_attempts.failed_attempts + 1 >= p_max_attempts)
      then v_reason
      else public.account_login_attempts.locked_reason
    end,
    last_ip = p_ip,
    updated_at = v_now
  returning
    public.account_login_attempts.email,
    public.account_login_attempts.failed_attempts,
    public.account_login_attempts.is_locked,
    public.account_login_attempts.locked_at,
    public.account_login_attempts.locked_reason;
end;
$function$;

revoke all on function public.record_failed_login_attempt(text, text, integer) from public, anon, authenticated;
grant execute on function public.record_failed_login_attempt(text, text, integer) to service_role;
