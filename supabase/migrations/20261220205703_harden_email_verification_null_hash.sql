-- Defense in depth: NULL must never satisfy a verification-code comparison.
-- The API validates the code format before calling this service-role-only RPC,
-- but the database function must reject a NULL hash independently as well.

create or replace function public.verify_email_verification_code(
  p_email text,
  p_code_hash text
)
returns table (
  verification_status text,
  verified_user_id uuid
)
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
  v_user_id uuid;
  v_stored_hash text;
  v_expires_at timestamptz;
  v_attempts integer;
  v_max_attempts integer;
  v_now timestamptz := timezone('utc'::text, now());
begin
  if p_email is null
    or trim(p_email) = ''
    or p_code_hash is null
    or p_code_hash !~ '^[0-9a-f]{64}$'
  then
    return query select 'invalid'::text, null::uuid;
    return;
  end if;

  select code_row.id, code_row.user_id, code_row.code_hash,
         code_row.expires_at, code_row.attempts, code_row.max_attempts
    into v_id, v_user_id, v_stored_hash, v_expires_at, v_attempts, v_max_attempts
  from public.email_verification_codes as code_row
  where code_row.email = lower(trim(p_email))
    and code_row.used_at is null
  order by code_row.created_at desc, code_row.id desc
  limit 1
  for update;

  if not found then
    return query select 'invalid'::text, null::uuid;
    return;
  end if;

  if v_expires_at <= v_now then
    update public.email_verification_codes set used_at = v_now where id = v_id;
    return query select 'expired'::text, null::uuid;
    return;
  end if;

  if v_attempts >= v_max_attempts then
    update public.email_verification_codes set used_at = v_now where id = v_id;
    return query select 'locked'::text, null::uuid;
    return;
  end if;

  if v_stored_hash <> p_code_hash then
    update public.email_verification_codes
    set attempts = v_attempts + 1,
        used_at = case when v_attempts + 1 >= v_max_attempts then v_now else null end
    where id = v_id;

    if v_attempts + 1 >= v_max_attempts then
      return query select 'locked'::text, null::uuid;
    else
      return query select 'invalid'::text, null::uuid;
    end if;
    return;
  end if;

  update public.email_verification_codes set used_at = v_now where id = v_id;
  return query select 'verified'::text, v_user_id;
end;
$$;

revoke all on function public.verify_email_verification_code(text, text) from PUBLIC, anon, authenticated;
grant execute on function public.verify_email_verification_code(text, text) to service_role;
