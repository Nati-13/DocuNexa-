-- DocuNexa email verification codes: existing application SMTP, no Auth confirmation links.
-- Codes are HMAC-hashed, single-use, expire after 10 minutes, and allow at most 5 attempts.

create table if not exists public.email_verification_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 5 check (max_attempts between 1 and 5),
  used_at timestamptz,
  created_at timestamptz not null default timezone('utc'::text, now()),
  request_ip_hash text
);

create index if not exists idx_email_verification_codes_email_created
  on public.email_verification_codes (email, created_at desc);
create index if not exists idx_email_verification_codes_expiry
  on public.email_verification_codes (expires_at);

alter table public.email_verification_codes enable row level security;
revoke all on public.email_verification_codes from PUBLIC, anon, authenticated;
grant all on public.email_verification_codes to service_role;

drop policy if exists "Service role manages email verification codes" on public.email_verification_codes;
create policy "Service role manages email verification codes"
  on public.email_verification_codes
  for all
  to service_role
  using (true)
  with check (true);

-- Serializes code issuance per normalized email, retires older codes, and inserts
-- only the HMAC digest. The raw code never reaches the database.
create or replace function public.issue_email_verification_code(
  p_user_id uuid,
  p_email text,
  p_code_hash text,
  p_expires_at timestamptz,
  p_request_ip_hash text default null
)
returns uuid
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_record_id uuid;
  v_email text := lower(trim(p_email));
  v_now timestamptz := timezone('utc'::text, now());
begin
  if p_user_id is null
    or v_email is null
    or v_email = ''
    or p_code_hash !~ '^[0-9a-f]{64}$'
    or p_expires_at <= v_now
    or p_expires_at > v_now + interval '15 minutes'
  then
    raise exception 'Invalid email verification issuance request';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_email, 0));

  update public.email_verification_codes
  set used_at = v_now
  where email = v_email
    and used_at is null;

  delete from public.email_verification_codes
  where created_at < v_now - interval '30 days';

  insert into public.email_verification_codes (
    user_id, email, code_hash, expires_at, attempts, max_attempts, request_ip_hash
  )
  values (
    p_user_id, v_email, p_code_hash, p_expires_at, 0, 5, p_request_ip_hash
  )
  returning id into v_record_id;

  return v_record_id;
end;
$$;

-- The row lock and attempt-counter update happen in one transaction, so parallel
-- guesses cannot bypass the five-attempt limit or reuse a successful code.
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
  if p_email is null or trim(p_email) = '' or p_code_hash !~ '^[0-9a-f]{64}$' then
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

revoke all on function public.issue_email_verification_code(uuid, text, text, timestamptz, text) from PUBLIC, anon, authenticated;
revoke all on function public.verify_email_verification_code(text, text) from PUBLIC, anon, authenticated;
grant execute on function public.issue_email_verification_code(uuid, text, text, timestamptz, text) to service_role;
grant execute on function public.verify_email_verification_code(text, text) to service_role;
