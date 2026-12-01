-- DocuNexa admin IP access controls: dry-run only.
-- This migration defines private rule/event storage. It does NOT enable
-- request enforcement in middleware, route guards, or proxy configuration.

create table if not exists public.admin_ip_access_rules (
  id uuid primary key default gen_random_uuid(),
  rule_type text not null check (rule_type in ('allow', 'block')),
  network_cidr cidr not null,
  address_family smallint not null check (address_family in (4, 6)),
  prefix_length smallint not null check (prefix_length between 0 and 128),
  reason text not null check (char_length(reason) between 5 and 240),
  mode text not null default 'dry_run' check (mode = 'dry_run'),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc'::text, now()),
  expires_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  revocation_reason text,
  constraint admin_ip_access_family_matches check (family(network_cidr) = address_family),
  constraint admin_ip_access_prefix_matches check (masklen(network_cidr) = prefix_length),
  constraint admin_ip_access_expiry_after_creation check (expires_at is null or expires_at > created_at),
  constraint admin_ip_access_block_is_temporary check (rule_type <> 'block' or expires_at is not null),
  constraint admin_ip_access_revoke_fields_consistent check (
    (revoked_at is null and revoked_by is null and revocation_reason is null)
    or
    (revoked_at is not null and revoked_by is not null and revocation_reason is not null)
  ),
  constraint admin_ip_access_revocation_reason_length check (
    revocation_reason is null or char_length(revocation_reason) between 5 and 240
  )
);

create index if not exists idx_admin_ip_access_rules_active
  on public.admin_ip_access_rules (rule_type, expires_at, created_at desc)
  where revoked_at is null;

create index if not exists idx_admin_ip_access_rules_network
  on public.admin_ip_access_rules using gist (network_cidr inet_ops);

create table if not exists public.admin_ip_access_events (
  id uuid primary key default gen_random_uuid(),
  event_type text not null check (event_type in ('rule_created', 'rule_revoked')),
  rule_id uuid references public.admin_ip_access_rules(id) on delete restrict,
  rule_type text not null check (rule_type in ('allow', 'block')),
  network_cidr cidr not null,
  actor_user_id uuid references auth.users(id) on delete set null,
  reason text not null check (char_length(reason) between 5 and 240),
  occurred_at timestamptz not null default timezone('utc'::text, now())
);

create index if not exists idx_admin_ip_access_events_occurred_at
  on public.admin_ip_access_events (occurred_at desc);

create index if not exists idx_admin_ip_access_events_actor
  on public.admin_ip_access_events (actor_user_id, occurred_at desc);

alter table public.admin_ip_access_rules enable row level security;
alter table public.admin_ip_access_events enable row level security;

drop policy if exists "Service role manages admin IP access rules" on public.admin_ip_access_rules;
create policy "Service role manages admin IP access rules"
  on public.admin_ip_access_rules for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "Service role reads admin IP access events" on public.admin_ip_access_events;
create policy "Service role reads admin IP access events"
  on public.admin_ip_access_events for select
  to service_role
  using (true);

drop policy if exists "Service role appends admin IP access events" on public.admin_ip_access_events;
create policy "Service role appends admin IP access events"
  on public.admin_ip_access_events for insert
  to service_role
  with check (true);

revoke all on table public.admin_ip_access_rules from anon, authenticated;
revoke all on table public.admin_ip_access_events from anon, authenticated;
grant select, insert, update on table public.admin_ip_access_rules to service_role;
grant select, insert on table public.admin_ip_access_events to service_role;

create or replace function public.reject_admin_ip_access_event_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'admin_ip_access_events is append-only';
end;
$$;

drop trigger if exists admin_ip_access_events_no_update on public.admin_ip_access_events;
create trigger admin_ip_access_events_no_update
  before update or delete on public.admin_ip_access_events
  for each row execute function public.reject_admin_ip_access_event_mutation();

create or replace function public.admin_ip_access_create_rule(
  p_admin_user_id uuid,
  p_rule_type text,
  p_network_cidr text,
  p_address_family smallint,
  p_prefix_length smallint,
  p_reason text,
  p_expires_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rule public.admin_ip_access_rules%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service_role is required';
  end if;

  if p_admin_user_id is null or not exists (
    select 1 from public.admin_users where user_id = p_admin_user_id
  ) then
    raise exception 'Authorized administrator is required';
  end if;

  if p_rule_type not in ('allow', 'block') then
    raise exception 'Unsupported IP rule type';
  end if;

  if p_reason is null or char_length(btrim(p_reason)) < 5 or char_length(btrim(p_reason)) > 240 then
    raise exception 'A reason between 5 and 240 characters is required';
  end if;

  if p_rule_type = 'block' and (p_expires_at is null or p_expires_at <= now()) then
    raise exception 'Block rules must have a future expiry';
  end if;

  if p_expires_at is not null and p_expires_at > now() + interval '90 days' then
    raise exception 'IP dry-run rules may not exceed 90 days';
  end if;

  insert into public.admin_ip_access_rules (
    rule_type,
    network_cidr,
    address_family,
    prefix_length,
    reason,
    mode,
    created_by,
    expires_at
  ) values (
    p_rule_type,
    p_network_cidr::cidr,
    p_address_family,
    p_prefix_length,
    btrim(p_reason),
    'dry_run',
    p_admin_user_id,
    p_expires_at
  )
  returning * into v_rule;

  insert into public.admin_ip_access_events (
    event_type,
    rule_id,
    rule_type,
    network_cidr,
    actor_user_id,
    reason
  ) values (
    'rule_created',
    v_rule.id,
    v_rule.rule_type,
    v_rule.network_cidr,
    p_admin_user_id,
    v_rule.reason
  );

  return to_jsonb(v_rule);
end;
$$;

create or replace function public.admin_ip_access_revoke_rule(
  p_admin_user_id uuid,
  p_rule_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rule public.admin_ip_access_rules%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service_role is required';
  end if;

  if p_admin_user_id is null or not exists (
    select 1 from public.admin_users where user_id = p_admin_user_id
  ) then
    raise exception 'Authorized administrator is required';
  end if;

  if p_reason is null or char_length(btrim(p_reason)) < 5 or char_length(btrim(p_reason)) > 240 then
    raise exception 'A reason between 5 and 240 characters is required';
  end if;

  update public.admin_ip_access_rules
  set revoked_by = p_admin_user_id,
      revoked_at = timezone('utc'::text, now()),
      revocation_reason = btrim(p_reason)
  where id = p_rule_id
    and revoked_at is null
  returning * into v_rule;

  if not found then
    raise exception 'Active IP access rule was not found';
  end if;

  insert into public.admin_ip_access_events (
    event_type,
    rule_id,
    rule_type,
    network_cidr,
    actor_user_id,
    reason
  ) values (
    'rule_revoked',
    v_rule.id,
    v_rule.rule_type,
    v_rule.network_cidr,
    p_admin_user_id,
    btrim(p_reason)
  );

  return to_jsonb(v_rule);
end;
$$;

revoke all on function public.reject_admin_ip_access_event_mutation() from public, anon, authenticated;
revoke all on function public.admin_ip_access_create_rule(uuid, text, text, smallint, smallint, text, timestamptz) from public, anon, authenticated;
revoke all on function public.admin_ip_access_revoke_rule(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_ip_access_create_rule(uuid, text, text, smallint, smallint, text, timestamptz) to service_role;
grant execute on function public.admin_ip_access_revoke_rule(uuid, uuid, text) to service_role;

comment on table public.admin_ip_access_rules is
  'Private administrator-managed IP allow/block rules. mode is constrained to dry_run; no request enforcement is enabled.';
comment on table public.admin_ip_access_events is
  'Append-only administrator IP rule audit events. Does not store requester source IP addresses.';
