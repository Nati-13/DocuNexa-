-- Reconcile broad default client ACLs with each table's existing RLS policy.
-- This migration changes grants only. It does not modify data or RLS policies.
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- These tables are managed only by server-side service_role operations.
REVOKE ALL PRIVILEGES ON TABLE
  public.account_login_attempts,
  public.analytics_events,
  public.coupons,
  public.password_resets,
  public.rate_limits,
  public.ai_usage_ledger,
  public.telegram_support_mappings,
  public.telegram_support_tickets
FROM PUBLIC, anon, authenticated;

-- These tables retain owner-scoped authenticated SELECT policies.
-- No client write operation is permitted by their existing RLS policies.
REVOKE ALL PRIVILEGES ON TABLE
  public.coupon_redemptions,
  public.payment_orders,
  public.profiles,
  public.support_tickets
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE
  public.coupon_redemptions,
  public.payment_orders,
  public.profiles,
  public.support_tickets
TO authenticated;

-- Tool-access settings intentionally expose SELECT publicly and allow
-- authenticated admins to perform row-level INSERT/UPDATE/DELETE under RLS.
-- Remove TRUNCATE and other unnecessary ACL entries while preserving those
-- exact row operations; the admin-only RLS policies remain the authority.
REVOKE ALL PRIVILEGES ON TABLE public.tool_access_settings
  FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.tool_access_settings TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public.tool_access_settings TO authenticated;

COMMIT;
