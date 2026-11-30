-- ============================================================================
-- DocuNexa 2.0 — Drop Duplicate Unoptimized payment_receipts SELECT Policy
-- Migration: 20261130165721_fix_payment_receipts_duplicate_select_policy.sql
--
-- Drops the legacy unoptimized policy "Users can view their own payment receipts"
-- (auth.uid() = user_id) while preserving the optimized policy
-- "Users can view own payment receipts" ((select auth.uid()) = user_id).
-- ============================================================================

DROP POLICY IF EXISTS "Users can view their own payment receipts" ON public.payment_receipts;
