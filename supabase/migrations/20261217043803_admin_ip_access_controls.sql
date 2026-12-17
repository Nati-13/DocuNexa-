-- DocuNexa administrator IP access controls.
-- Default mode is OFF: this migration never blocks an administrator automatically.

create table if not exists public.ip_access_rules (
  id uuid primary key default gen_random_uuid(),
  network text not null check (char_length(network) between 3 and 64),
  address_family smallint not null check (address_family in (4, 6)),
  prefix_length smallint not null,
  effect text not null check (effect in ('allow', 'deny')),
  reason text not null check (char_length(reason) between 5 and 240),
  notes text check (notes is null or char_length(notes) <= 500),
  enabled boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc'::text, now()),
  expires_at timestamptz,
  disabled_by uuid references auth.users(id) on delete set null,
  disabled_at timestamptz,
  updated_at timestamptz not null default timezone('utc'::text, now()),
  constraint ip_access_rules_prefix_family_check check (
    (address_family = 4 and prefix_length between 16 and 32) or
    (address_family = 6 and prefix_length between 32 and 128)
  ),
  constraint ip_access_rules_deny_requires_expiry check (effect <> 'deny' or expires_at is not null),
  constraint ip_access_rules_expiry_after_creation check (expires_at is null or expires_at > created_at),
  constraint ip_access_rules_expiry_max_366_days check (expires_at is null or expires_at <= created_at + interval '366 days')
);

create table if not exists public.ip_access_settings (
  singleton boolean primary key default true check (singleton = true),
  mode text not null default 'off' check (mode in ('off', 'dry_run', 'enforce')),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default timezone('utc'::text, now())
);

create table if not exists public.ip_access_match_observations (
  rule_id uuid not null references public.ip_access_rules(id) on delete cascade,
  client_ip_hash text not null check (client_ip_hash ~ '^[0-9a-f]{32}$'),
  surface text not null check (surface in ('public_page', 'public_api')),
  observation_day date not null default (timezone('utc'::text, now()))::date,
  match_count bigint not null default 1 check (match_count > 0),
  first_seen_at timestamptz not null default timezone('utc'::text, now()),
  last_seen_at timestamptz not null default timezone('utc'::text, now()),
  primary key (rule_id, client_ip_hash, surface, observation_day)
);

create index if not exists idx_ip_access_rules_active_network_effect
  on public.ip_access_rules(network, effect) where enabled = true;
create index if not exists idx_ip_access_rules_enabled_expiry
  on public.ip_access_rules(enabled, expires_at);
create index if not exists idx_ip_access_observations_day
  on public.ip_access_match_observations(observation_day desc);

alter table public.ip_access_rules enable row level security;
alter table public.ip_access_settings enable row level security;
alter table public.ip_access_match_observations enable row level security;

revoke all on public.ip_access_rules from public, anon, authenticated;
revoke all on public.ip_access_settings from public, anon, authenticated;
revoke all on public.ip_access_match_observations from public, anon, authenticated;
grant all on public.ip_access_rules to service_role;
grant all on public.ip_access_settings to service_role;
grant all on public.ip_access_match_observations to service_role;

drop policy if exists "Service role manages IP access rules" on public.ip_access_rules;
create policy "Service role manages IP access rules"
  on public.ip_access_rules for all to service_role using (true) with check (true);
drop policy if exists "Service role manages IP access settings" on public.ip_access_settings;
create policy "Service role manages IP access settings"
  on public.ip_access_settings for all to service_role using (true) with check (true);
drop policy if exists "Service role manages IP access observations" on public.ip_access_match_observations;
create policy "Service role manages IP access observations"
  on public.ip_access_match_observations for all to service_role using (true) with check (true);

insert into public.ip_access_settings(singleton, mode)
values (true, 'off')
on conflict (singleton) do nothing;

create or replace function public.record_ip_access_observation(
  p_rule_id uuid,
  p_client_ip_hash text,
  p_surface text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1 from public.ip_access_settings
    where singleton = true and mode = 'dry_run'
  ) then
    raise exception 'IP access monitoring is not in dry-run mode';
  end if;

  if p_client_ip_hash !~ '^[0-9a-f]{32}$' then
    raise exception 'Invalid client hash';
  end if;
  if p_surface not in ('public_page', 'public_api') then
    raise exception 'Invalid observation surface';
  end if;
  if not exists (
    select 1 from public.ip_access_rules
    where id = p_rule_id and enabled = true and effect = 'deny'
      and (expires_at is null or expires_at > timezone('utc'::text, now()))
  ) then
    raise exception 'IP access rule is not active for dry-run observation';
  end if;

  insert into public.ip_access_match_observations as existing (
    rule_id, client_ip_hash, surface, observation_day, match_count, first_seen_at, last_seen_at
  )
  values (
    p_rule_id, p_client_ip_hash, p_surface,
    (timezone('utc'::text, now()))::date, 1,
    timezone('utc'::text, now()), timezone('utc'::text, now())
  )
  on conflict (rule_id, client_ip_hash, surface, observation_day)
  do update set
    match_count = existing.match_count + 1,
    last_seen_at = timezone('utc'::text, now());
end;
$$;

revoke all on function public.record_ip_access_observation(uuid, text, text) from public, anon, authenticated;
grant execute on function public.record_ip_access_observation(uuid, text, text) to service_role;

create or replace function public.prevent_ip_access_audit_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if (tg_op = 'DELETE' and old.action like 'ip_access_%') or
     (tg_op = 'UPDATE' and (old.action like 'ip_access_%' or new.action like 'ip_access_%')) then
    raise exception using
      errcode = '42501',
      message = 'IP access audit entries are append-only';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function public.prevent_ip_access_audit_mutation() from public, anon, authenticated;
grant execute on function public.prevent_ip_access_audit_mutation() to service_role;

drop trigger if exists trg_ip_access_audit_append_only on public.admin_audit_logs;
create trigger trg_ip_access_audit_append_only
before delete or update on public.admin_audit_logs
for each row execute function public.prevent_ip_access_audit_mutation();
