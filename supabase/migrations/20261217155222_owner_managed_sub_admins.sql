begin;

alter table public.admin_users
  add column if not exists role text not null default 'owner',
  add column if not exists permissions jsonb not null default '[]'::jsonb,
  add column if not exists is_active boolean not null default true,
  add column if not exists created_by uuid references auth.users(id) on delete set null,
  add column if not exists updated_at timestamptz not null default timezone('utc'::text, now());

-- The existing admin_users table is the original Owner allowlist. Preserve every
-- existing confirmed administrator as Owner; new memberships are explicitly
-- created as sub_admin by the Owner-only management API.
update public.admin_users as membership
set role = 'owner',
    permissions = '[]'::jsonb,
    is_active = true,
    updated_at = timezone('utc'::text, now())
where role is null or role not in ('owner', 'sub_admin');

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.admin_users'::regclass
      and conname = 'admin_users_role_check'
  ) then
    alter table public.admin_users
      add constraint admin_users_role_check check (role in ('owner', 'sub_admin'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.admin_users'::regclass
      and conname = 'admin_users_permissions_array_check'
  ) then
    alter table public.admin_users
      add constraint admin_users_permissions_array_check check (jsonb_typeof(permissions) = 'array');
  end if;
end;
$$;

create index if not exists idx_admin_users_role_active
  on public.admin_users(role, is_active);

create index if not exists idx_admin_users_created_by
  on public.admin_users(created_by);

-- The admin membership table remains service-role-only under its existing RLS
-- policy. Never grant authenticated users direct role or permission writes.
alter table public.admin_users enable row level security;
revoke all on table public.admin_users from anon, authenticated;
grant select, insert, update, delete on table public.admin_users to service_role;

commit;
