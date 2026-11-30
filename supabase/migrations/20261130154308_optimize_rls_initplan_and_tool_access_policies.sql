-- ============================================================================
-- DocuNexa 2.0 — Optimize RLS auth_rls_initplan & tool_access_settings Policies
-- Migration: 20261130154308_optimize_rls_initplan_and_tool_access_policies.sql
--
-- Target: Staging (geohojaknkovgecxgroa) only.
-- 1. Wraps auth.uid() in (select auth.uid()) on the 4 flagged RLS policies.
-- 2. Splits "Admins can update tool access settings" (FOR ALL) into write-only
--    policies (INSERT, UPDATE, DELETE) so authenticated SELECT has only 1
--    permissive policy ("Public can view tool access settings").
-- ============================================================================

-- 1. public.legal_acceptances
DROP POLICY IF EXISTS "Users can view own legal acceptances" ON public.legal_acceptances;
CREATE POLICY "Users can view own legal acceptances"
  ON public.legal_acceptances
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

-- 2. public.ai_usage_ledger
DROP POLICY IF EXISTS "Users can view own ai usage ledger" ON public.ai_usage_ledger;
CREATE POLICY "Users can view own ai usage ledger"
  ON public.ai_usage_ledger
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

-- 3. public.payment_receipts
DROP POLICY IF EXISTS "Users can view own payment receipts" ON public.payment_receipts;
CREATE POLICY "Users can view own payment receipts"
  ON public.payment_receipts
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

-- 4. public.tool_access_settings (fix initplan + eliminate redundant SELECT permissive policy)
DROP POLICY IF EXISTS "Admins can update tool access settings" ON public.tool_access_settings;
DROP POLICY IF EXISTS "Admins can insert tool access settings" ON public.tool_access_settings;
DROP POLICY IF EXISTS "Admins can delete tool access settings" ON public.tool_access_settings;

CREATE POLICY "Admins can insert tool access settings"
  ON public.tool_access_settings
  FOR INSERT
  TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = (select auth.uid())));

CREATE POLICY "Admins can update tool access settings"
  ON public.tool_access_settings
  FOR UPDATE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = (select auth.uid())))
  WITH CHECK (EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = (select auth.uid())));

CREATE POLICY "Admins can delete tool access settings"
  ON public.tool_access_settings
  FOR DELETE
  TO authenticated
  USING (EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = (select auth.uid())));
