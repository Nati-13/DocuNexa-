-- Remove only signups whose latest email-verification code has expired.
-- Verified accounts and unverified legacy users without a matching code row are never candidates.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to postgres;

create or replace function private.cleanup_expired_unverified_signups()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, auth, storage
as $$
declare
  candidate record;
  deleted_count integer := 0;
begin
  for candidate in
    select u.id
    from auth.users as u
    join lateral (
      select c.email, c.expires_at, c.created_at
      from public.email_verification_codes as c
      where c.user_id = u.id
      order by c.created_at desc, c.id desc
      limit 1
    ) as latest on latest.email = lower(u.email)
    where u.email_confirmed_at is null
      and latest.created_at <= timezone('utc', now()) - interval '10 minutes'
      and latest.expires_at <= timezone('utc', now())
      -- A pending signup should never own files. Leave it untouched if it does.
      and not exists (
        select 1 from storage.objects as object
        where object.owner_id = u.id::text or object.owner = u.id
      )
      -- Preserve records that should not be removed as part of an incomplete signup.
      and not exists (select 1 from public.analytics_events x where x.user_id = u.id)
      and not exists (select 1 from public.system_error_events x where x.user_id = u.id)
      and not exists (select 1 from public.support_tickets x where x.user_id = u.id or x.assigned_to = u.id)
      and not exists (select 1 from public.payment_orders x where x.user_id = u.id or x.reviewed_by = u.id)
      and not exists (select 1 from public.payment_receipts x where x.user_id = u.id)
      and not exists (select 1 from public.receipt_issuance_jobs x where x.user_id = u.id)
      and not exists (select 1 from public.ai_usage_ledger x where x.user_id = u.id)
      and not exists (select 1 from public.ai_usage_reservations_v2 x where x.user_id = u.id)
      and not exists (select 1 from public.coupon_redemptions x where x.user_id = u.id)
      and not exists (select 1 from public.coupons x where x.created_by = u.id)
      and not exists (select 1 from public.admin_audit_logs x where x.admin_user_id = u.id or x.target_user_id = u.id)
      and not exists (select 1 from public.ip_access_rules x where x.created_by = u.id or x.disabled_by = u.id)
      and not exists (select 1 from public.ip_access_settings x where x.updated_by = u.id)
      and not exists (select 1 from public.tool_access_settings x where x.updated_by = u.id)
      and not exists (select 1 from auth.scim_users x where x.user_id = u.id)
    order by u.created_at
    limit 100
    for update of u skip locked
  loop
    -- In this schema legal_acceptances uses a restrictive FK in existing environments.
    -- Remove only this unverified signup's own consent row before deleting its Auth owner.
    delete from public.legal_acceptances where user_id = candidate.id;

    delete from auth.users
    where id = candidate.id
      and email_confirmed_at is null;

    if found then
      deleted_count := deleted_count + 1;
    end if;
  end loop;

  return deleted_count;
end;
$$;

revoke all on function private.cleanup_expired_unverified_signups() from public, anon, authenticated, service_role;
grant execute on function private.cleanup_expired_unverified_signups() to postgres;

-- Use Supabase's Postgres-native scheduler; Vercel Hobby cron cannot run every 10 minutes.
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

do $$
begin
  perform cron.unschedule(jobid)
  from cron.job
  where jobname = 'docunexa-expired-unverified-signups';

  perform cron.schedule(
    'docunexa-expired-unverified-signups',
    '* * * * *',
    'select private.cleanup_expired_unverified_signups();'
  );
end;
$$;
