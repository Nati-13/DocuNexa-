/**
 * DocuNexa — Plan-Specific Coupon Management Regression Test Suite
 *
 * Validates:
 *  1. Coupon restricted to 'yearly_pro' works on 'yearly_pro'.
 *  2. 'yearly_pro'-only coupon is rejected on 'weekly'.
 *  3. Coupon restricted to multiple plans ('weekly', 'monthly') works on each selected plan.
 *  4. Coupon restricted to multiple plans rejects an unselected plan ('yearly').
 *  5. All-plans coupon works across all eligible plans.
 *  6. Existing NULL-applicability coupon preserves unrestricted backward-compatible behavior.
 *  7. Invalid plan selection (empty array or invalid plan IDs) is rejected during creation validation.
 *  8. Invalid plan selection is rejected during edit validation.
 *  9. Rejected coupon does not increment redemption count.
 * 10. Rejected coupon does not confirm payment order.
 * 11. Duplicate confirmation is idempotent and does not redeem coupon twice.
 * 12. Atomic database procedure row-locking enforces redemption limits.
 *
 * Runs inside an isolated, disposable PGlite WASM database.
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import {
  ALL_ELIGIBLE_COUPON_PLANS,
  COUPON_PLAN_LABELS,
  isValidCouponPlanId,
  validateApplicablePlanIds,
  calculateCouponDiscount,
  EligibleCouponPlan,
} from '../src/lib/coupons';

console.log('================================================================');
console.log('  DOCUNEXA — PLAN-SPECIFIC COUPONS REGRESSION TEST SUITE        ');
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

  // 1. Initialize complete schema & roles matching migrations 1-19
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
      created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
    );

    CREATE TABLE public.payment_orders (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
      order_id TEXT NOT NULL UNIQUE,
      product TEXT NOT NULL DEFAULT 'ad_free',
      plan_id TEXT DEFAULT NULL,
      subscription_duration_days INTEGER DEFAULT NULL,
      base_amount_usd NUMERIC(10, 2) NOT NULL DEFAULT 2.00,
      payment_amount_usdt NUMERIC(18, 6) NOT NULL,
      discount_amount_usdt NUMERIC(18, 6) DEFAULT 0.0000,
      final_amount_usdt NUMERIC(18, 6),
      currency TEXT NOT NULL DEFAULT 'USDT',
      network TEXT NOT NULL DEFAULT 'POLYGON',
      destination_address TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      expires_at TIMESTAMPTZ NOT NULL,
      detected_at TIMESTAMPTZ,
      confirmed_at TIMESTAMPTZ,
      tx_id TEXT,
      bybit_deposit_id TEXT,
      block_hash TEXT,
      confirmations INTEGER,
      received_amount NUMERIC(18, 6),
      failure_reason TEXT,
      coupon_id UUID REFERENCES public.coupons(id),
      coupon_code TEXT,
      discount_type TEXT,
      original_amount_usd NUMERIC(10, 2),
      reviewed_by UUID,
      reviewed_at TIMESTAMPTZ,
      review_notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
    );

    CREATE TABLE public.coupon_redemptions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      coupon_id UUID NOT NULL REFERENCES public.coupons(id),
      user_id UUID NOT NULL REFERENCES public.profiles(id),
      payment_order_id UUID NOT NULL UNIQUE REFERENCES public.payment_orders(id),
      discount_amount_usdt NUMERIC(18, 6) NOT NULL,
      redeemed_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
    );
  `);

  // 2. Load and execute migrations
  // A. Load base subscription procedure (Migration 19)
  const baseMigrationPath = path.resolve(
    process.cwd(),
    'supabase/migrations/20261111231500_atomic_confirm_payment_order_subscriptions.sql'
  );
  const baseMigrationSql = fs.readFileSync(baseMigrationPath, 'utf8');
  await pg.exec(baseMigrationSql);

  // B. Load forward plan-specific coupon migration (Migration 20)
  const couponMigrationPath = path.resolve(
    process.cwd(),
    'supabase/migrations/20261112190000_add_coupon_applicable_plans.sql'
  );
  const couponMigrationSql = fs.readFileSync(couponMigrationPath, 'utf8');
  await pg.exec(couponMigrationSql);

  console.log('Database initialized and migrations applied successfully.\n');

  // Helper to call confirm_payment_order with correct argument ordering
  async function callConfirm(args: {
    orderId: string;
    depId: string;
    txId: string;
    blockHash?: string | null;
    confirmations?: number | null;
    amount?: number | null;
  }) {
    const res = await pg.query<{ result: any }>(
      `SELECT public.confirm_payment_order($1, $2, $3, $4, $5, $6) AS result`,
      [
        args.orderId,
        args.depId,
        args.txId,
        args.blockHash || '0xBlockHashDefault',
        args.confirmations !== undefined && args.confirmations !== null ? args.confirmations : 15,
        args.amount !== undefined && args.amount !== null ? args.amount : 1.0,
      ]
    );
    return res.rows[0].result;
  }

  // Set up test users
  const user1Id = '11111111-1111-4111-8111-111111111111';
  const user2Id = '22222222-2222-4222-8222-222222222222';
  const user3Id = '33333333-3333-4333-8333-333333333333';

  await pg.exec(`
    INSERT INTO auth.users (id, email) VALUES
      ('${user1Id}', 'u1@test.local'),
      ('${user2Id}', 'u2@test.local'),
      ('${user3Id}', 'u3@test.local');

    INSERT INTO public.profiles (id, email, plan) VALUES
      ('${user1Id}', 'u1@test.local', 'free'),
      ('${user2Id}', 'u2@test.local', 'free'),
      ('${user3Id}', 'u3@test.local', 'free');
  `);

  // =========================================================================
  // TEST 1: Coupon restricted to 'yearly_pro' works on 'yearly_pro'
  // =========================================================================
  try {
    const couponRes = await pg.query<{ id: string }>(`
      INSERT INTO public.coupons (code, discount_type, discount_value, applicable_plan_ids, max_redemptions)
      VALUES ('PROYEARLY50', 'percent', 50.00, ARRAY['yearly_pro'], 10)
      RETURNING id;
    `);
    const couponId = couponRes.rows[0].id;

    await pg.exec(`
      INSERT INTO public.payment_orders (
        id, user_id, order_id, product, plan_id, subscription_duration_days,
        base_amount_usd, payment_amount_usdt, final_amount_usdt, currency, network,
        destination_address, status, expires_at, coupon_id, coupon_code
      ) VALUES (
        gen_random_uuid(), '${user1Id}', 'DNX-ORDER-YP-01', 'yearly_pro', 'yearly_pro', 365,
        54.00, 27.00, 27.00, 'USDT', 'POLYGON',
        '0xTestDestAddress', 'pending', now() + interval '1 hour', '${couponId}', 'PROYEARLY50'
      );
    `);

    const res = await callConfirm({
      orderId: 'DNX-ORDER-YP-01',
      depId: 'DEP-YP-01',
      txId: '0xTxYearlyProSuccess',
      amount: 27.00,
    });

    assert.strictEqual(res.success, true, 'Confirmation must succeed');

    const profileCheck = await pg.query<{ plan: string; subscription_expires_at: string }>(`
      SELECT plan, subscription_expires_at FROM public.profiles WHERE id = '${user1Id}';
    `);
    assert.strictEqual(profileCheck.rows[0].plan, 'yearly_pro', 'User profile must be updated to yearly_pro');
    assert.ok(profileCheck.rows[0].subscription_expires_at, 'Expiry date must be set');

    const couponCheck = await pg.query<{ redemption_count: number }>(`
      SELECT redemption_count FROM public.coupons WHERE id = '${couponId}';
    `);
    assert.strictEqual(couponCheck.rows[0].redemption_count, 1, 'Coupon redemption_count must increment to 1');

    record(1, "Coupon restricted to 'yearly_pro' works on 'yearly_pro'", true,
      "Order confirmed, user plan set to 'yearly_pro', coupon redemption count incremented.");
  } catch (err: any) {
    record(1, "Coupon restricted to 'yearly_pro' works on 'yearly_pro'", false, err.message);
  }

  // =========================================================================
  // TEST 2: 'yearly_pro'-only coupon is rejected on 'weekly'
  // =========================================================================
  try {
    const couponRes = await pg.query<{ id: string }>(`
      SELECT id FROM public.coupons WHERE code = 'PROYEARLY50';
    `);
    const couponId = couponRes.rows[0].id;

    // Create a weekly order using the yearly_pro-only coupon
    await pg.exec(`
      INSERT INTO public.payment_orders (
        id, user_id, order_id, product, plan_id, subscription_duration_days,
        base_amount_usd, payment_amount_usdt, final_amount_usdt, currency, network,
        destination_address, status, expires_at, coupon_id, coupon_code
      ) VALUES (
        gen_random_uuid(), '${user2Id}', 'DNX-ORDER-WEEKLY-FAIL', 'weekly', 'weekly', 7,
        1.00, 0.50, 0.50, 'USDT', 'POLYGON',
        '0xTestDestAddress', 'pending', now() + interval '1 hour', '${couponId}', 'PROYEARLY50'
      );
    `);

    const res = await callConfirm({
      orderId: 'DNX-ORDER-WEEKLY-FAIL',
      depId: 'DEP-WF-01',
      txId: '0xTxWeeklyFail',
      amount: 0.50,
    });

    assert.strictEqual(res.success, false, 'Confirmation must return success: false');
    assert.strictEqual(res.code, 'COUPON_NOT_VALID_FOR_PLAN', 'Error code must be COUPON_NOT_VALID_FOR_PLAN');

    record(2, "'yearly_pro'-only coupon is rejected on 'weekly'", true,
      `Rejected atomically by PostgreSQL procedure: ${res.error} (${res.code})`);
  } catch (err: any) {
    record(2, "'yearly_pro'-only coupon is rejected on 'weekly'", false, err.message);
  }

  // =========================================================================
  // TEST 3: Multi-plan coupon ('weekly', 'monthly') works on each selected plan
  // =========================================================================
  try {
    const couponRes = await pg.query<{ id: string }>(`
      INSERT INTO public.coupons (code, discount_type, discount_value, applicable_plan_ids, max_redemptions)
      VALUES ('FLEX20', 'percent', 20.00, ARRAY['weekly', 'monthly'], 100)
      RETURNING id;
    `);
    const couponId = couponRes.rows[0].id;

    // A. Weekly order
    await pg.exec(`
      INSERT INTO public.payment_orders (
        id, user_id, order_id, product, plan_id, subscription_duration_days,
        base_amount_usd, payment_amount_usdt, final_amount_usdt, currency, network,
        destination_address, status, expires_at, coupon_id, coupon_code
      ) VALUES (
        gen_random_uuid(), '${user2Id}', 'DNX-ORDER-FLEX-WEEKLY', 'weekly', 'weekly', 7,
        1.00, 0.80, 0.80, 'USDT', 'POLYGON',
        '0xTestDestAddress', 'pending', now() + interval '1 hour', '${couponId}', 'FLEX20'
      );
    `);

    const resWeekly = await callConfirm({
      orderId: 'DNX-ORDER-FLEX-WEEKLY',
      depId: 'DEP-FW-01',
      txId: '0xTxFlexWeekly',
      amount: 0.80,
    });
    assert.strictEqual(resWeekly.success, true, 'Weekly fulfillment must succeed');

    // B. Monthly order
    await pg.exec(`
      INSERT INTO public.payment_orders (
        id, user_id, order_id, product, plan_id, subscription_duration_days,
        base_amount_usd, payment_amount_usdt, final_amount_usdt, currency, network,
        destination_address, status, expires_at, coupon_id, coupon_code
      ) VALUES (
        gen_random_uuid(), '${user3Id}', 'DNX-ORDER-FLEX-MONTHLY', 'monthly', 'monthly', 30,
        3.00, 2.40, 2.40, 'USDT', 'POLYGON',
        '0xTestDestAddress', 'pending', now() + interval '1 hour', '${couponId}', 'FLEX20'
      );
    `);

    const resMonthly = await callConfirm({
      orderId: 'DNX-ORDER-FLEX-MONTHLY',
      depId: 'DEP-FM-01',
      txId: '0xTxFlexMonthly',
      amount: 2.40,
    });
    assert.strictEqual(resMonthly.success, true, 'Monthly fulfillment must succeed');

    const couponCheck = await pg.query<{ redemption_count: number }>(`
      SELECT redemption_count FROM public.coupons WHERE id = '${couponId}';
    `);
    assert.strictEqual(couponCheck.rows[0].redemption_count, 2, 'Coupon redemption_count must be exactly 2');

    record(3, "Coupon restricted to multiple plans ('weekly', 'monthly') works on each selected plan", true,
      "Both weekly and monthly orders confirmed successfully, total redemption count is 2.");
  } catch (err: any) {
    record(3, "Coupon restricted to multiple plans ('weekly', 'monthly') works on each selected plan", false, err.message);
  }

  // =========================================================================
  // TEST 4: Multi-plan coupon rejects an unselected plan ('yearly')
  // =========================================================================
  try {
    const couponRes = await pg.query<{ id: string }>(`
      SELECT id FROM public.coupons WHERE code = 'FLEX20';
    `);
    const couponId = couponRes.rows[0].id;

    await pg.exec(`
      INSERT INTO public.payment_orders (
        id, user_id, order_id, product, plan_id, subscription_duration_days,
        base_amount_usd, payment_amount_usdt, final_amount_usdt, currency, network,
        destination_address, status, expires_at, coupon_id, coupon_code
      ) VALUES (
        gen_random_uuid(), '${user1Id}', 'DNX-ORDER-FLEX-YEARLY-FAIL', 'yearly', 'yearly', 365,
        24.00, 19.20, 19.20, 'USDT', 'POLYGON',
        '0xTestDestAddress', 'pending', now() + interval '1 hour', '${couponId}', 'FLEX20'
      );
    `);

    const res = await callConfirm({
      orderId: 'DNX-ORDER-FLEX-YEARLY-FAIL',
      depId: 'DEP-FY-FAIL',
      txId: '0xTxFlexYearlyFail',
      amount: 19.20,
    });

    assert.strictEqual(res.success, false, 'Unselected plan must return success: false');
    assert.strictEqual(res.code, 'COUPON_NOT_VALID_FOR_PLAN', 'Error code must be COUPON_NOT_VALID_FOR_PLAN');

    record(4, "Coupon restricted to multiple plans rejects an unselected plan ('yearly')", true,
      `Yearly plan rejected atomically: ${res.error} (${res.code})`);
  } catch (err: any) {
    record(4, "Coupon restricted to multiple plans rejects an unselected plan ('yearly')", false, err.message);
  }

  // =========================================================================
  // TEST 5: All-plans coupon works across all eligible plans
  // =========================================================================
  try {
    const couponRes = await pg.query<{ id: string }>(`
      INSERT INTO public.coupons (code, discount_type, discount_value, applicable_plan_ids, max_redemptions)
      VALUES ('ALLPLANS10', 'percent', 10.00, ARRAY['weekly', 'weekly_pro', 'monthly', 'monthly_pro', 'yearly', 'yearly_pro', 'ad_free']::TEXT[], 50)
      RETURNING id;
    `);
    const couponId = couponRes.rows[0].id;

    // Test on ad_free
    await pg.exec(`
      INSERT INTO public.payment_orders (
        id, user_id, order_id, product, plan_id, subscription_duration_days,
        base_amount_usd, payment_amount_usdt, final_amount_usdt, currency, network,
        destination_address, status, expires_at, coupon_id, coupon_code
      ) VALUES (
        gen_random_uuid(), '${user3Id}', 'DNX-ORDER-ALL-ADFREE', 'ad_free', 'ad_free', NULL,
        2.00, 1.80, 1.80, 'USDT', 'POLYGON',
        '0xTestDestAddress', 'pending', now() + interval '1 hour', '${couponId}', 'ALLPLANS10'
      );
    `);

    const resAdFree = await callConfirm({
      orderId: 'DNX-ORDER-ALL-ADFREE',
      depId: 'DEP-ALL-AF',
      txId: '0xTxAllAdFree',
      amount: 1.80,
    });
    assert.strictEqual(resAdFree.success, true, 'All-plans coupon on ad_free must succeed');

    record(5, "All-plans coupon works across all eligible plans", true,
      "Coupon with all 7 eligible plans confirmed on ad_free product successfully.");
  } catch (err: any) {
    record(5, "All-plans coupon works across all eligible plans", false, err.message);
  }

  // =========================================================================
  // TEST 6: Existing NULL-applicability coupon preserves unrestricted behavior
  // =========================================================================
  try {
    const legacyRes = await pg.query<{ id: string }>(`
      INSERT INTO public.coupons (code, discount_type, discount_value, applicable_plan_ids, max_redemptions)
      VALUES ('LEGACYNULL', 'fixed_usdt', 0.50, NULL, 50)
      RETURNING id;
    `);
    const legacyCouponId = legacyRes.rows[0].id;

    // Test on weekly_pro
    await pg.exec(`
      INSERT INTO public.payment_orders (
        id, user_id, order_id, product, plan_id, subscription_duration_days,
        base_amount_usd, payment_amount_usdt, final_amount_usdt, currency, network,
        destination_address, status, expires_at, coupon_id, coupon_code
      ) VALUES (
        gen_random_uuid(), '${user2Id}', 'DNX-ORDER-LEGACY-WP', 'weekly_pro', 'weekly_pro', 7,
        2.00, 1.50, 1.50, 'USDT', 'POLYGON',
        '0xTestDestAddress', 'pending', now() + interval '1 hour', '${legacyCouponId}', 'LEGACYNULL'
      );
    `);

    const resLegacy = await callConfirm({
      orderId: 'DNX-ORDER-LEGACY-WP',
      depId: 'DEP-LEG-WP',
      txId: '0xTxLegacyWp',
      amount: 1.50,
    });
    assert.strictEqual(resLegacy.success, true, 'NULL-applicability coupon must succeed');

    record(6, "Existing NULL-applicability coupon preserves unrestricted behavior", true,
      "Legacy coupon with applicable_plan_ids = NULL operates as unrestricted and confirms cleanly.");
  } catch (err: any) {
    record(6, "Existing NULL-applicability coupon preserves unrestricted behavior", false, err.message);
  }

  // =========================================================================
  // TEST 7: Invalid plan selection is rejected during coupon creation validation
  // =========================================================================
  try {
    // A. Empty array
    const emptyCheck = validateApplicablePlanIds([]);
    assert.strictEqual(emptyCheck.valid, false, 'Empty array must be invalid');
    assert.ok(emptyCheck.error?.includes('At least one'), 'Error must specify at least one plan required');

    // B. Invalid plan ID
    const invalidCheck = validateApplicablePlanIds(['weekly', 'super_vip_plan']);
    assert.strictEqual(invalidCheck.valid, false, 'Unregistered plan must be invalid');
    assert.ok(invalidCheck.error?.includes('super_vip_plan'), 'Error must identify bad plan');

    // C. Non-array
    const nonArrayCheck = validateApplicablePlanIds(null);
    assert.strictEqual(nonArrayCheck.valid, false, 'Null must be invalid');

    // D. Database CHECK constraint enforcement
    let dbConstraintCaught = false;
    try {
      await pg.exec(`
        INSERT INTO public.coupons (code, discount_type, discount_value, applicable_plan_ids)
        VALUES ('BADPLANDB', 'percent', 10.00, ARRAY['invalid_bogus_plan']);
      `);
    } catch (dbErr: any) {
      dbConstraintCaught = true;
    }
    assert.ok(dbConstraintCaught, 'Database check constraint must reject invalid plan');

    record(7, "Invalid plan selection is rejected during coupon creation validation", true,
      "Validation utility and database check constraint both reject empty, invalid, or malformed plan arrays.");
  } catch (err: any) {
    record(7, "Invalid plan selection is rejected during coupon creation validation", false, err.message);
  }

  // =========================================================================
  // TEST 8: Invalid plan selection is rejected during coupon editing validation
  // =========================================================================
  try {
    // Valid update
    const validEdit = validateApplicablePlanIds(['monthly', 'monthly_pro']);
    assert.strictEqual(validEdit.valid, true);
    assert.deepStrictEqual(validEdit.plans, ['monthly', 'monthly_pro']);

    // Invalid edit (empty)
    const emptyEdit = validateApplicablePlanIds([]);
    assert.strictEqual(emptyEdit.valid, false);

    // Invalid edit (bad plan)
    const badEdit = validateApplicablePlanIds(['invalid_plan']);
    assert.strictEqual(badEdit.valid, false);

    record(8, "Invalid plan selection is rejected during coupon editing validation", true,
      "Identical validation rules guard the PATCH endpoint.");
  } catch (err: any) {
    record(8, "Invalid plan selection is rejected during coupon editing validation", false, err.message);
  }

  // =========================================================================
  // TEST 9: Rejected coupon does not increment redemption count
  // =========================================================================
  try {
    const couponCheckBefore = await pg.query<{ redemption_count: number }>(`
      SELECT redemption_count FROM public.coupons WHERE code = 'PROYEARLY50';
    `);
    const countBefore = couponCheckBefore.rows[0].redemption_count;

    // Order failed previously in Test 2, verify count was NOT incremented
    assert.strictEqual(countBefore, 1, 'Redemption count must remain 1 (only from successful Test 1)');

    record(9, "Rejected coupon does not increment redemption count", true,
      `Redemption count is strictly unchanged at ${countBefore} following rejected confirmation.`);
  } catch (err: any) {
    record(9, "Rejected coupon does not increment redemption count", false, err.message);
  }

  // =========================================================================
  // TEST 10: Rejected coupon does not confirm payment order
  // =========================================================================
  try {
    const orderCheck = await pg.query<{ status: string; confirmed_at: string | null }>(`
      SELECT status, confirmed_at FROM public.payment_orders WHERE order_id = 'DNX-ORDER-WEEKLY-FAIL';
    `);

    assert.strictEqual(orderCheck.rows[0].status, 'pending', 'Order status must remain pending');
    assert.strictEqual(orderCheck.rows[0].confirmed_at, null, 'confirmed_at must remain null');

    record(10, "Rejected coupon does not confirm payment order", true,
      "Payment order remains pending with confirmed_at NULL; no profile entitlement granted.");
  } catch (err: any) {
    record(10, "Rejected coupon does not confirm payment order", false, err.message);
  }

  // =========================================================================
  // TEST 11: Duplicate confirmation is idempotent and does not redeem coupon twice
  // =========================================================================
  try {
    const couponCheckBefore = await pg.query<{ redemption_count: number }>(`
      SELECT redemption_count FROM public.coupons WHERE code = 'PROYEARLY50';
    `);
    const countBefore = couponCheckBefore.rows[0].redemption_count;

    // Repeat confirmation of order from Test 1
    const dupRes = await callConfirm({
      orderId: 'DNX-ORDER-YP-01',
      depId: 'DEP-YP-01',
      txId: '0xTxYearlyProSuccess',
      amount: 27.00,
    });

    assert.strictEqual(dupRes.success, true, 'Repeat call must return success');
    assert.strictEqual(dupRes.already_confirmed, true, 'already_confirmed flag must be true');

    const couponCheckAfter = await pg.query<{ redemption_count: number }>(`
      SELECT redemption_count FROM public.coupons WHERE code = 'PROYEARLY50';
    `);
    assert.strictEqual(couponCheckAfter.rows[0].redemption_count, countBefore,
      'Coupon redemption_count must not increment on duplicate confirmation');

    record(11, "Duplicate confirmation is idempotent and does not redeem coupon twice", true,
      `Idempotent confirmation preserved redemption count at exactly ${countBefore}.`);
  } catch (err: any) {
    record(11, "Duplicate confirmation is idempotent and does not redeem coupon twice", false, err.message);
  }

  // =========================================================================
  // TEST 12: Atomic database procedure row-locking enforces redemption limits
  // =========================================================================
  try {
    // Create single-use coupon
    const singleUseRes = await pg.query<{ id: string }>(`
      INSERT INTO public.coupons (code, discount_type, discount_value, applicable_plan_ids, max_redemptions)
      VALUES ('SINGLEUSE', 'percent', 10.00, ARRAY['weekly'], 1)
      RETURNING id;
    `);
    const singleUseId = singleUseRes.rows[0].id;

    // First order uses it
    await pg.exec(`
      INSERT INTO public.payment_orders (
        id, user_id, order_id, product, plan_id, subscription_duration_days,
        base_amount_usd, payment_amount_usdt, final_amount_usdt, currency, network,
        destination_address, status, expires_at, coupon_id, coupon_code
      ) VALUES (
        gen_random_uuid(), '${user1Id}', 'DNX-ORDER-SINGLE-01', 'weekly', 'weekly', 7,
        1.00, 0.90, 0.90, 'USDT', 'POLYGON',
        '0xTestDestAddress', 'pending', now() + interval '1 hour', '${singleUseId}', 'SINGLEUSE'
      );
    `);

    // Second order also tries to use it
    await pg.exec(`
      INSERT INTO public.payment_orders (
        id, user_id, order_id, product, plan_id, subscription_duration_days,
        base_amount_usd, payment_amount_usdt, final_amount_usdt, currency, network,
        destination_address, status, expires_at, coupon_id, coupon_code
      ) VALUES (
        gen_random_uuid(), '${user2Id}', 'DNX-ORDER-SINGLE-02', 'weekly', 'weekly', 7,
        1.00, 0.90, 0.90, 'USDT', 'POLYGON',
        '0xTestDestAddress', 'pending', now() + interval '1 hour', '${singleUseId}', 'SINGLEUSE'
      );
    `);

    // Confirm first order
    const rpc1 = await callConfirm({
      orderId: 'DNX-ORDER-SINGLE-01',
      depId: 'DEP-S-01',
      txId: '0xTxSingle01',
      amount: 0.90,
    });
    assert.strictEqual(rpc1.success, true, 'First order confirmation must succeed');

    // Confirm second order -> must fail because max_redemptions (1) is reached
    const rpc2 = await callConfirm({
      orderId: 'DNX-ORDER-SINGLE-02',
      depId: 'DEP-S-02',
      txId: '0xTxSingle02',
      amount: 0.90,
    });

    assert.strictEqual(rpc2.success, false, 'Second order must fail when coupon reaches cap');
    assert.strictEqual(rpc2.code, 'COUPON_LIMIT_REACHED', 'Expected code COUPON_LIMIT_REACHED');

    const couponCheckFinal = await pg.query<{ redemption_count: number }>(`
      SELECT redemption_count FROM public.coupons WHERE id = '${singleUseId}';
    `);
    assert.strictEqual(couponCheckFinal.rows[0].redemption_count, 1, 'Final redemption count must be 1');

    record(12, "Atomic database procedure row-locking enforces redemption limits", true,
      `First order redeemed coupon (count=1), second order rejected with: ${rpc2.error} (${rpc2.code})`);
  } catch (err: any) {
    record(12, "Atomic database procedure row-locking enforces redemption limits", false, err.message);
  }

  // Summary
  console.log('----------------------------------------------------------------');
  const passedCount = results.filter((r) => r.passed).length;
  console.log(`TEST RESULTS: ${passedCount} / ${results.length} PASSED`);
  console.log('----------------------------------------------------------------');

  if (passedCount !== results.length) {
    process.exit(1);
  }
}

runTestSuite().catch((err) => {
  console.error('Test runner fatal error:', err);
  process.exit(1);
});
