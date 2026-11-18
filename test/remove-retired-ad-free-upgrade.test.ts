/**
 * DocuNexa — Remove the $2 Ad-Free Upgrade Test Suite
 *
 * Validates:
 *  1. All six subscription plans still work through checkout and confirmation:
 *     - weekly, weekly_pro, monthly, monthly_pro, yearly, yearly_pro
 *  2. Retired standalone $2 paid Ad-Free checkout is rejected server-side (PLAN_RETIRED).
 *  3. Invalid or unknown plans are rejected server-side (PLAN_RETIRED).
 *  4. Existing lifetime Ad-Free customers retain access (permanent ad suppression, pro upgrade path).
 *  5. Existing coupon functionality remains intact (percent, fixed, plan restrictions, zero-cost).
 *  6. Direct API checks: isPurchaseablePlan and isPaidPlan reject 'ad_free' and accept all six active subscriptions.
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import {
  ACTIVE_SUBSCRIPTION_PLANS,
  PLAN_CATALOG,
  getPlan,
  isPurchaseablePlan,
  isPaidPlan,
  isUserAdFree,
  isUserPro,
} from '../src/lib/planCatalog';
import {
  ACTIVE_SUBSCRIPTION_COUPON_PLANS,
  ALL_ELIGIBLE_COUPON_PLANS,
  COUPON_PLAN_LABELS,
  calculateCouponDiscount,
} from '../src/lib/coupons';

console.log('================================================================');
console.log('  DOCUNEXA — REMOVE $2 AD-FREE UPGRADE VERIFICATION TEST SUITE  ');
console.log('================================================================\n');

interface TestRecord {
  num: number;
  title: string;
  passed: boolean;
  notes: string;
}

const results: TestRecord[] = [];

function record(num: number, title: string, passed: boolean, notes: string) {
  results.push({ num, title, passed, notes });
  const mark = passed ? '✓ [PASS]' : '✗ [FAIL]';
  console.log(`${mark} Test ${num}: ${title}`);
  console.log(`   Details: ${notes}\n`);
}

async function runTestSuite() {
  const pg = new PGlite();

  // 1. Initialize schema matching migrations 1-23
  await pg.exec(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        CREATE ROLE anon;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        CREATE ROLE service_role;
      END IF;
    END $$;

    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE auth.users (
      id UUID PRIMARY KEY,
      email TEXT NOT NULL
    );
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$
      SELECT NULL::UUID;
    $$;

    CREATE TABLE public.profiles (
      id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
      email TEXT NOT NULL UNIQUE,
      plan TEXT NOT NULL DEFAULT 'free',
      is_lifetime_ad_free BOOLEAN NOT NULL DEFAULT false,
      subscription_started_at TIMESTAMPTZ DEFAULT NULL,
      subscription_expires_at TIMESTAMPTZ DEFAULT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
    );

    CREATE TABLE public.coupons (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      code TEXT NOT NULL UNIQUE,
      discount_type TEXT NOT NULL,
      discount_value NUMERIC(10, 2) NOT NULL,
      max_redemptions INTEGER,
      max_redemptions_per_user INTEGER NOT NULL DEFAULT 1,
      redemption_count INTEGER NOT NULL DEFAULT 0,
      active BOOLEAN NOT NULL DEFAULT true,
      starts_at TIMESTAMPTZ DEFAULT NULL,
      expires_at TIMESTAMPTZ DEFAULT NULL,
      created_by UUID DEFAULT NULL,
      applicable_plan_ids TEXT[] DEFAULT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
    );

    CREATE TABLE public.payment_orders (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      order_id TEXT NOT NULL UNIQUE,
      user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
      product TEXT NOT NULL,
      plan_id TEXT,
      subscription_duration_days INTEGER,
      base_amount_usd NUMERIC(10, 4),
      original_amount_usd NUMERIC(10, 4),
      discount_amount_usdt NUMERIC(10, 4) DEFAULT 0.0000,
      final_amount_usdt NUMERIC(10, 4),
      coupon_id UUID REFERENCES public.coupons(id) ON DELETE SET NULL,
      coupon_code TEXT,
      discount_type TEXT,
      payment_amount_usdt NUMERIC(18, 6) NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USDT',
      network TEXT NOT NULL DEFAULT 'Polygon',
      destination_address TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      tx_id TEXT,
      bybit_deposit_id TEXT,
      block_hash TEXT,
      confirmations INTEGER,
      received_amount NUMERIC(18, 6),
      failure_reason TEXT,
      detected_at TIMESTAMPTZ,
      confirmed_at TIMESTAMPTZ,
      reviewed_by UUID,
      reviewed_at TIMESTAMPTZ,
      review_notes TEXT,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
    );

    CREATE TABLE public.coupon_redemptions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      coupon_id UUID NOT NULL REFERENCES public.coupons(id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
      payment_order_id UUID NOT NULL REFERENCES public.payment_orders(id) ON DELETE CASCADE UNIQUE,
      discount_amount_usdt NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
      redeemed_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
    );

    CREATE TABLE public.admin_users (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
    );

    CREATE TABLE public.admin_audit_logs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      admin_user_id UUID NOT NULL REFERENCES auth.users(id),
      action TEXT NOT NULL,
      target_user_id UUID,
      target_payment_id UUID,
      target_coupon_id UUID,
      metadata JSONB,
      reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
    );

    CREATE OR REPLACE FUNCTION public.payment_order_has_evidence(
      p_detected_at TIMESTAMPTZ,
      p_confirmed_at TIMESTAMPTZ,
      p_tx_id TEXT,
      p_bybit_deposit_id TEXT,
      p_block_hash TEXT,
      p_confirmations INTEGER,
      p_received_amount NUMERIC
    )
    RETURNS BOOLEAN
    LANGUAGE sql
    IMMUTABLE
    AS $$
      SELECT (
        p_detected_at IS NOT NULL OR
        p_confirmed_at IS NOT NULL OR
        (p_tx_id IS NOT NULL AND pg_catalog.btrim(p_tx_id) <> '') OR
        (p_bybit_deposit_id IS NOT NULL AND pg_catalog.btrim(p_bybit_deposit_id) <> '') OR
        (p_block_hash IS NOT NULL AND pg_catalog.btrim(p_block_hash) <> '') OR
        (p_confirmations IS NOT NULL AND p_confirmations > 0) OR
        (p_received_amount IS NOT NULL AND p_received_amount > 0)
      );
    $$;
  `);

  // 2. Apply updated Migration 24
  const m24Sql = fs.readFileSync(
    path.join(__dirname, '..', 'supabase', 'migrations', '20261113181753_coupon_unique_user_limits_and_tool_access.sql'),
    'utf8'
  );
  await pg.exec(m24Sql);

  // Setup test user accounts
  const buyerId = '11111111-aaaa-1111-aaaa-111111111111';
  const grandfatheredId = '22222222-bbbb-2222-bbbb-222222222222';
  const adminId = '99999999-cccc-9999-cccc-999999999999';

  await pg.exec(`
    INSERT INTO auth.users (id, email) VALUES
      ('${buyerId}', 'buyer@example.com'),
      ('${grandfatheredId}', 'grandfathered@example.com'),
      ('${adminId}', 'admin@example.com')
    ON CONFLICT DO NOTHING;

    INSERT INTO public.profiles (id, email, plan, is_lifetime_ad_free) VALUES
      ('${buyerId}', 'buyer@example.com', 'free', false),
      ('${grandfatheredId}', 'grandfathered@example.com', 'ad_free', true),
      ('${adminId}', 'admin@example.com', 'free', false)
    ON CONFLICT DO NOTHING;

    INSERT INTO public.admin_users (user_id) VALUES ('${adminId}')
    ON CONFLICT DO NOTHING;
  `);

  // Helper to call create_payment_order_atomic
  async function callCreateOrder(
    userId: string,
    orderId: string,
    planId: string,
    couponId: string | null = null,
    couponCode: string | null = null
  ) {
    const plan = getPlan(planId);
    const sql = `
      SELECT public.create_payment_order_atomic(
        '${userId}'::UUID,
        '${orderId}',
        '${planId}',
        ${plan.durationDays},
        ${plan.priceUsd},
        ${plan.priceUsd},
        0.0000,
        ${plan.priceUsd},
        ${couponId ? `'${couponId}'::UUID` : 'NULL'},
        ${couponCode ? `'${couponCode}'` : 'NULL'},
        NULL,
        'USDT',
        'Polygon',
        '0x71C8A1856b3F8681D925e016f452C0637Ff8fD5B',
        now() + interval '20 minutes',
        NULL
      ) as res;
    `;
    const rows = (await pg.query<any>(sql)).rows;
    return rows[0].res;
  }

  // Helper to call confirm_payment_order
  async function callConfirmOrder(orderId: string, txId: string, depositId: string) {
    const sql = `
      SELECT public.confirm_payment_order(
        '${orderId}',
        '${depositId}',
        '${txId}',
        NULL,
        15,
        NULL
      ) as res;
    `;
    const rows = (await pg.query<any>(sql)).rows;
    return rows[0].res;
  }

  // -------------------------------------------------------------------------
  // TEST 1: All six subscription plans still work through checkout & confirmation
  // -------------------------------------------------------------------------
  try {
    const expectedDurations: Record<string, number> = {
      weekly: 7,
      weekly_pro: 7,
      monthly: 30,
      monthly_pro: 30,
      yearly: 365,
      yearly_pro: 365,
    };

    for (const planId of ACTIVE_SUBSCRIPTION_PLANS) {
      // Reset profile to free between plan checks so each plan is tested cleanly without triggering pro downgrade protection
      await pg.exec(`UPDATE public.profiles SET plan = 'free', subscription_expires_at = NULL, is_lifetime_ad_free = false WHERE id = '${buyerId}'`);

      const orderId = `ORD-SUB-${planId.toUpperCase()}-${Date.now()}`;
      const createRes = await callCreateOrder(buyerId, orderId, planId);
      assert.strictEqual(createRes.success, true, `Checkout for ${planId} must succeed`);
      assert.strictEqual(createRes.order_id, orderId);

      const confirmRes = await callConfirmOrder(orderId, `0xTX_${planId}`, `BYBIT_${planId}`);
      assert.strictEqual(confirmRes.success, true, `Confirmation for ${planId} must succeed`);
      assert.strictEqual(confirmRes.plan, planId, `Confirmed plan must equal ${planId}`);

      const profile = (await pg.query<any>(`SELECT * FROM public.profiles WHERE id = '${buyerId}'`)).rows[0];
      assert.strictEqual(profile.plan, planId);
      assert.ok(profile.subscription_expires_at, `Subscription expiry must be populated for ${planId}`);

      const planDef = getPlan(planId);
      assert.strictEqual(planDef.durationDays, expectedDurations[planId]);
      assert.strictEqual(isUserAdFree(profile), true, `User must have ad-free access on ${planId}`);
      assert.strictEqual(isUserPro(profile), planDef.isPro, `User Pro flag must match ${planId}`);
    }

    record(1, 'All six subscription plans still work', true,
      `Successfully checked out and confirmed all 6 subscription plans with exact durations and Pro entitlements.`);
  } catch (err: any) {
    record(1, 'All six subscription plans still work', false, err.message);
  }

  // -------------------------------------------------------------------------
  // TEST 2: Retired standalone $2 paid Ad-Free checkout is rejected server-side
  // -------------------------------------------------------------------------
  try {
    const orderId = `ORD-RETIRED-ADFREE-${Date.now()}`;
    const res = await callCreateOrder(buyerId, orderId, 'ad_free');

    assert.strictEqual(res.success, false, 'Paid checkout for ad_free must fail');
    assert.strictEqual(res.code, 'PLAN_RETIRED', 'Error code must be PLAN_RETIRED');
    assert.ok(
      res.error.includes('standalone Ad-Free upgrade is no longer available'),
      `Error message must explain standalone ad-free is retired: ${res.error}`
    );

    // Verify zero database order was inserted
    const countRes = await pg.query<any>(`SELECT count(*) as cnt FROM public.payment_orders WHERE order_id = '${orderId}'`);
    assert.strictEqual(Number(countRes.rows[0].cnt), 0, 'No payment order row must be created');

    record(2, 'The retired $2 paid Ad-Free checkout is rejected server-side', true,
      `Procedure rejected 'ad_free' with code PLAN_RETIRED and created zero order records.`);
  } catch (err: any) {
    record(2, 'The retired $2 paid Ad-Free checkout is rejected server-side', false, err.message);
  }

  // -------------------------------------------------------------------------
  // TEST 3: Invalid or unknown plan identifiers are rejected server-side
  // -------------------------------------------------------------------------
  try {
    for (const invalidPlan of ['lifetime', 'unlimited', 'gold', 'pro', '']) {
      const orderId = `ORD-INVALID-${invalidPlan || 'EMPTY'}-${Date.now()}`;
      const res = await callCreateOrder(buyerId, orderId, invalidPlan);
      assert.strictEqual(res.success, false, `Checkout for ${invalidPlan} must fail`);
      assert.strictEqual(res.code, 'PLAN_RETIRED', `Must return PLAN_RETIRED for ${invalidPlan}`);
    }

    record(3, 'Invalid or unrecognized plans rejected server-side', true,
      `All non-active plan identifiers strictly rejected with PLAN_RETIRED.`);
  } catch (err: any) {
    record(3, 'Invalid or unrecognized plans rejected server-side', false, err.message);
  }

  // -------------------------------------------------------------------------
  // TEST 4: Existing lifetime Ad-Free customers retain access and are protected
  // -------------------------------------------------------------------------
  try {
    const gfProfile = (await pg.query<any>(`SELECT * FROM public.profiles WHERE id = '${grandfatheredId}'`)).rows[0];
    assert.strictEqual(gfProfile.plan, 'ad_free');
    assert.strictEqual(gfProfile.is_lifetime_ad_free, true);

    // Evaluates to ad-free permanently
    assert.strictEqual(isUserAdFree(gfProfile), true, 'Grandfathered profile must be ad-free');
    assert.strictEqual(isUserPro(gfProfile), false, 'Grandfathered profile is not pro by default');

    // Attempting to checkout a standard plan (monthly, weekly, yearly) returns already_paid: true
    const attemptStandard = await callCreateOrder(grandfatheredId, `ORD-GF-STANDARD-${Date.now()}`, 'monthly');
    assert.strictEqual(attemptStandard.success, true);
    assert.strictEqual(attemptStandard.already_paid, true);
    assert.ok(attemptStandard.message.includes('already grandfathered with permanent Lifetime Ad-Free'));

    // Attempting to upgrade to a Pro plan (monthly_pro) is permitted
    const proOrderId = `ORD-GF-PRO-${Date.now()}`;
    const attemptPro = await callCreateOrder(grandfatheredId, proOrderId, 'monthly_pro');
    assert.strictEqual(attemptPro.success, true);
    assert.strictEqual(attemptPro.order_id, proOrderId);

    // Confirm the Pro plan upgrade
    const confirmPro = await callConfirmOrder(proOrderId, '0xTX_GF_PRO', 'BYBIT_GF_PRO');
    assert.strictEqual(confirmPro.success, true);

    const upgradedProfile = (await pg.query<any>(`SELECT * FROM public.profiles WHERE id = '${grandfatheredId}'`)).rows[0];
    assert.strictEqual(upgradedProfile.plan, 'monthly_pro');
    assert.strictEqual(upgradedProfile.is_lifetime_ad_free, true, 'is_lifetime_ad_free must be permanently preserved');
    assert.strictEqual(isUserPro(upgradedProfile), true, 'User is now Pro');
    assert.strictEqual(isUserAdFree(upgradedProfile), true, 'User is still Ad-Free');

    record(4, 'Existing lifetime Ad-Free customers retain access and are protected', true,
      `Grandfathered accounts retain permanent access, standard checkouts return already_paid, and Pro upgrade preserves lifetime flag.`);
  } catch (err: any) {
    record(4, 'Existing lifetime Ad-Free customers retain access and are protected', false, err.message);
  }

  // -------------------------------------------------------------------------
  // TEST 5: Existing coupon functionality remains intact across plans
  // -------------------------------------------------------------------------
  try {
    // 5.A. Percent discount coupon restricted to monthly and monthly_pro
    const c1Res = await pg.query<any>(`
      INSERT INTO public.coupons (code, discount_type, discount_value, applicable_plan_ids, max_redemptions, max_unique_users)
      VALUES ('SUB25OFF', 'percent', 25.00, ARRAY['monthly', 'monthly_pro']::TEXT[], 10, 5)
      RETURNING id, code;
    `);
    const c1Id = c1Res.rows[0].id;

    // Checkout with monthly plan using coupon
    const orderIdMonthly = `ORD-CPN-MONTHLY-${Date.now()}`;
    const cpnOrderRes = await callCreateOrder(buyerId, orderIdMonthly, 'monthly', c1Id, 'SUB25OFF');
    assert.strictEqual(cpnOrderRes.success, true);
    assert.strictEqual(cpnOrderRes.coupon_code, 'SUB25OFF');

    // Checkout with weekly plan using same coupon should be rejected by plan restriction
    const orderIdWeekly = `ORD-CPN-WEEKLY-${Date.now()}`;
    const rejectPlanRes = await callCreateOrder(buyerId, orderIdWeekly, 'weekly', c1Id, 'SUB25OFF');
    assert.strictEqual(rejectPlanRes.success, false);
    assert.strictEqual(rejectPlanRes.code, 'COUPON_NOT_VALID_FOR_PLAN');

    // 5.B. Zero-cost coupon redemption via redeem_zero_cost_coupon_atomic
    const cZeroRes = await pg.query<any>(`
      INSERT INTO public.coupons (code, discount_type, discount_value, max_redemptions)
      VALUES ('FREEPRO100', 'percent', 100.00, 5)
      RETURNING id, code;
    `);
    const cZeroId = cZeroRes.rows[0].id;

    const zeroSql = `
      SELECT public.redeem_zero_cost_coupon_atomic(
        '${buyerId}'::UUID,
        '${cZeroId}'::UUID,
        'DNX-FREE-TEST-${Date.now()}',
        'yearly_pro'
      ) as res;
    `;
    const zeroRes = (await pg.query<any>(zeroSql)).rows[0].res;
    assert.strictEqual(zeroRes.success, true);
    assert.strictEqual(zeroRes.plan, 'yearly_pro');

    // 5.C. Historical coupon targeting ad_free can still be redeemed via zero-cost procedure
    const cLegacyRes = await pg.query<any>(`
      INSERT INTO public.coupons (code, discount_type, discount_value, applicable_plan_ids)
      VALUES ('LEGACYFREE', 'percent', 100.00, ARRAY['ad_free']::TEXT[])
      RETURNING id, code;
    `);
    const cLegacyId = cLegacyRes.rows[0].id;

    const legacySql = `
      SELECT public.redeem_zero_cost_coupon_atomic(
        '${buyerId}'::UUID,
        '${cLegacyId}'::UUID,
        'DNX-LEGACY-TEST-${Date.now()}',
        'ad_free'
      ) as res;
    `;
    const legacyRes = (await pg.query<any>(legacySql)).rows[0].res;
    assert.strictEqual(legacyRes.success, true);

    record(5, 'Existing coupon functionality remains intact', true,
      `Percentage discounts, plan restrictions, zero-cost activations, and legacy historical coupons all work properly.`);
  } catch (err: any) {
    record(5, 'Existing coupon functionality remains intact', false, err.message);
  }

  // -------------------------------------------------------------------------
  // TEST 6: Direct API requests and catalog helper functions reject 'ad_free'
  // -------------------------------------------------------------------------
  try {
    // isPurchaseablePlan checks
    assert.strictEqual(isPurchaseablePlan('ad_free'), false, "isPurchaseablePlan('ad_free') must be false");
    assert.strictEqual(isPaidPlan('ad_free'), false, "isPaidPlan('ad_free') must be false");

    // All active subscription plans must be purchaseable
    for (const plan of ACTIVE_SUBSCRIPTION_PLANS) {
      assert.strictEqual(isPurchaseablePlan(plan), true, `isPurchaseablePlan(${plan}) must be true`);
      assert.strictEqual(isPaidPlan(plan), true, `isPaidPlan(${plan}) must be true`);
    }

    // New coupon active plans must not include 'ad_free'
    assert.strictEqual((ACTIVE_SUBSCRIPTION_COUPON_PLANS as readonly string[]).includes('ad_free'), false);
    assert.strictEqual(ACTIVE_SUBSCRIPTION_COUPON_PLANS.length, 6);

    // Historical coupon plans still includes 'ad_free' for backward compatibility
    assert.strictEqual((ALL_ELIGIBLE_COUPON_PLANS as readonly string[]).includes('ad_free'), true);
    assert.strictEqual(COUPON_PLAN_LABELS.ad_free, 'Ad-Free (Grandfathered)');

    // Calculation with Monthly $3 base price
    const calc = calculateCouponDiscount('fixed_usdt', '1.00', '3.00');
    assert.strictEqual(calc.valid, true);
    assert.strictEqual(calc.finalAmountUsdt, '2.000000');

    record(6, 'Direct API requests cannot bypass the retired product restriction', true,
      `isPurchaseablePlan, isPaidPlan, and coupon plan arrays strictly exclude 'ad_free' from purchases while preserving historical compatibility.`);
  } catch (err: any) {
    record(6, 'Direct API requests cannot bypass the retired product restriction', false, err.message);
  }

  // Print Summary
  const allPassed = results.every((r) => r.passed);
  console.log('----------------------------------------------------------------');
  console.log(`TEST RESULTS: ${results.filter((r) => r.passed).length} / ${results.length} PASSED`);
  console.log('----------------------------------------------------------------');

  if (!allPassed) {
    process.exit(1);
  }
}

runTestSuite().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
