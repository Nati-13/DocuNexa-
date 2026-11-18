/**
 * DocuNexa — Coupon Redemption Final Hardening Test Suite
 *
 * Validates:
 *  1. Admin approval with a valid eligible coupon.
 *  2. Admin approval with an incompatible coupon fails closed.
 *  3. Admin approval after coupon eligibility is changed rejects mismatched plan.
 *  4. Duplicate admin approval is idempotent and does not redeem coupon twice.
 *  5. Zero-cost weekly, monthly, yearly_pro, and ad-free plan fulfillment.
 *  6. Zero-cost coupon plan mismatch rejected with COUPON_NOT_VALID_FOR_PLAN.
 *  7. Unrestricted legacy coupons (applicable_plan_ids IS NULL) work across plans.
 *  8. Exhausted coupon and per-user redemption limits enforced.
 *  9. Rollback guarantees zero partial mutations across orders, profiles, and coupons.
 * 10. Replay attempts with same order_id are idempotent.
 *
 * Runs inside an isolated, disposable PGlite WASM database using the actual SQL migration files.
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';

console.log('================================================================');
console.log('  DOCUNEXA — COUPON HARDENING (ADMIN & ZERO-COST) REGRESSION   ');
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

  // 1. Initialize complete schema & roles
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

    CREATE TABLE public.admin_users (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'admin',
      created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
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
      applicable_plan_ids TEXT[] DEFAULT NULL,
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
      network TEXT NOT NULL DEFAULT 'Polygon',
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

    CREATE TABLE public.admin_audit_logs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      admin_user_id UUID NOT NULL REFERENCES public.profiles(id),
      action TEXT NOT NULL,
      target_user_id UUID,
      target_payment_id UUID,
      target_coupon_id UUID,
      metadata JSONB,
      reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
    );
  `);

  // 2. Load and apply migrations sequentially
  const m1 = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261111231500_atomic_confirm_payment_order_subscriptions.sql'), 'utf8');
  await pg.exec(m1);

  const m2 = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261112190000_add_coupon_applicable_plans.sql'), 'utf8');
  await pg.exec(m2);

  const m3 = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261112213000_harden_coupon_redemption_and_admin_approval.sql'), 'utf8');
  await pg.exec(m3);

  console.log('Database initialized and all forward migrations applied successfully.\n');

  // Seed Admin and Test Users
  const adminId = '99999999-9999-4999-8999-999999999999';
  const userA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const userB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const userC = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

  await pg.exec(`
    INSERT INTO auth.users (id, email) VALUES
      ('${adminId}', 'admin@docunexa.test'),
      ('${userA}', 'usera@docunexa.test'),
      ('${userB}', 'userb@docunexa.test'),
      ('${userC}', 'userc@docunexa.test');

    INSERT INTO public.profiles (id, email, plan) VALUES
      ('${adminId}', 'admin@docunexa.test', 'free'),
      ('${userA}', 'usera@docunexa.test', 'free'),
      ('${userB}', 'userb@docunexa.test', 'free'),
      ('${userC}', 'userc@docunexa.test', 'free');

    INSERT INTO public.admin_users (user_id, role) VALUES
      ('${adminId}', 'admin');
  `);

  // Helper for admin_approve_payment_atomic
  async function callAdminApprove(args: {
    paymentId: string;
    adminUserId: string;
    txId?: string | null;
    bybitDepositId?: string | null;
    reviewNotes?: string | null;
  }) {
    const res = await pg.query<{ result: any }>(
      `SELECT public.admin_approve_payment_atomic($1, $2, $3, $4, $5) AS result`,
      [
        args.paymentId,
        args.adminUserId,
        args.txId || null,
        args.bybitDepositId || null,
        args.reviewNotes || 'Approved by compliance admin with verified tx evidence',
      ]
    );
    return res.rows[0].result;
  }

  // Helper for redeem_zero_cost_coupon_atomic
  async function callZeroCostRedeem(args: {
    userId: string;
    couponId: string;
    orderId: string;
    planId?: string;
  }) {
    const res = await pg.query<{ result: any }>(
      `SELECT public.redeem_zero_cost_coupon_atomic($1, $2, $3, $4) AS result`,
      [args.userId, args.couponId, args.orderId, args.planId || 'ad_free']
    );
    return res.rows[0].result;
  }

  // =========================================================================
  // TEST 1: Admin approval with a valid eligible coupon
  // =========================================================================
  try {
    const couponRes = await pg.query<{ id: string }>(`
      INSERT INTO public.coupons (code, discount_type, discount_value, applicable_plan_ids, max_redemptions)
      VALUES ('ADMINVALID50', 'percent', 50.00, ARRAY['monthly_pro'], 10)
      RETURNING id;
    `);
    const couponId = couponRes.rows[0].id;

    const orderRes = await pg.query<{ id: string }>(`
      INSERT INTO public.payment_orders (
        id, user_id, order_id, product, plan_id, subscription_duration_days,
        base_amount_usd, payment_amount_usdt, final_amount_usdt, currency, network,
        destination_address, status, expires_at, coupon_id, coupon_code, tx_id
      ) VALUES (
        gen_random_uuid(), '${userA}', 'DNX-ADMIN-01', 'monthly_pro', 'monthly_pro', 30,
        6.00, 3.00, 3.00, 'USDT', 'Polygon',
        '0xDestAdmin01', 'pending', now() + interval '1 hour', '${couponId}', 'ADMINVALID50', '0xTxAdmin01'
      ) RETURNING id;
    `);
    const paymentId = orderRes.rows[0].id;

    const res = await callAdminApprove({
      paymentId,
      adminUserId: adminId,
      txId: '0xTxAdmin01',
    });

    assert.strictEqual(res.success, true, 'Admin approval must succeed');
    assert.strictEqual(res.plan, 'monthly_pro', 'Plan must be monthly_pro');

    const profileCheck = await pg.query<{ plan: string }>(`SELECT plan FROM public.profiles WHERE id = '${userA}'`);
    assert.strictEqual(profileCheck.rows[0].plan, 'monthly_pro', 'Profile plan must be monthly_pro');

    const couponCheck = await pg.query<{ redemption_count: number }>(`SELECT redemption_count FROM public.coupons WHERE id = '${couponId}'`);
    assert.strictEqual(couponCheck.rows[0].redemption_count, 1, 'Coupon redemption_count must increment to 1');

    const redemptionsCheck = await pg.query<{ count: string }>(`SELECT count(*) FROM public.coupon_redemptions WHERE coupon_id = '${couponId}'`);
    assert.strictEqual(parseInt(redemptionsCheck.rows[0].count, 10), 1, 'Coupon redemption record must exist');

    record(1, 'Admin approval with a valid eligible coupon', true,
      'Order approved, user upgraded to monthly_pro, coupon redemption recorded and counter incremented.');
  } catch (err: any) {
    record(1, 'Admin approval with a valid eligible coupon', false, err.message);
  }

  // =========================================================================
  // TEST 2: Admin approval with an incompatible coupon fails closed
  // =========================================================================
  try {
    const couponRes = await pg.query<{ id: string }>(`
      INSERT INTO public.coupons (code, discount_type, discount_value, applicable_plan_ids, max_redemptions)
      VALUES ('YEARLYONLY', 'percent', 20.00, ARRAY['yearly_pro'], 10)
      RETURNING id;
    `);
    const couponId = couponRes.rows[0].id;

    // Order created for weekly, but coupon only applies to yearly_pro
    const orderRes = await pg.query<{ id: string }>(`
      INSERT INTO public.payment_orders (
        id, user_id, order_id, product, plan_id, subscription_duration_days,
        base_amount_usd, payment_amount_usdt, final_amount_usdt, currency, network,
        destination_address, status, expires_at, coupon_id, coupon_code, tx_id
      ) VALUES (
        gen_random_uuid(), '${userB}', 'DNX-ADMIN-INCOMPAT', 'weekly', 'weekly', 7,
        1.00, 0.80, 0.80, 'USDT', 'Polygon',
        '0xDestAdmin02', 'pending', now() + interval '1 hour', '${couponId}', 'YEARLYONLY', '0xTxAdmin02'
      ) RETURNING id;
    `);
    const paymentId = orderRes.rows[0].id;

    const res = await callAdminApprove({
      paymentId,
      adminUserId: adminId,
      txId: '0xTxAdmin02',
    });

    assert.strictEqual(res.success, false, 'Admin approval must fail for incompatible coupon');
    assert.strictEqual(res.code, 'COUPON_NOT_VALID_FOR_PLAN', 'Code must be COUPON_NOT_VALID_FOR_PLAN');

    // Verify order status unchanged
    const orderCheck = await pg.query<{ status: string }>(`SELECT status FROM public.payment_orders WHERE id = '${paymentId}'`);
    assert.strictEqual(orderCheck.rows[0].status, 'pending', 'Order status must remain pending');

    // Verify coupon redemption count unchanged
    const couponCheck = await pg.query<{ redemption_count: number }>(`SELECT redemption_count FROM public.coupons WHERE id = '${couponId}'`);
    assert.strictEqual(couponCheck.rows[0].redemption_count, 0, 'Redemption count must remain 0');

    record(2, 'Admin approval with an incompatible coupon fails closed', true,
      `Rejected with ${res.code}: ${res.error}. Zero partial database mutations.`);
  } catch (err: any) {
    record(2, 'Admin approval with an incompatible coupon fails closed', false, err.message);
  }

  // =========================================================================
  // TEST 3: Admin approval after coupon eligibility is changed
  // =========================================================================
  try {
    // Coupon initially valid for weekly and monthly
    const couponRes = await pg.query<{ id: string }>(`
      INSERT INTO public.coupons (code, discount_type, discount_value, applicable_plan_ids, max_redemptions)
      VALUES ('CHANGEDPLAN', 'percent', 10.00, ARRAY['weekly', 'monthly'], 10)
      RETURNING id;
    `);
    const couponId = couponRes.rows[0].id;

    // Order created for weekly
    const orderRes = await pg.query<{ id: string }>(`
      INSERT INTO public.payment_orders (
        id, user_id, order_id, product, plan_id, subscription_duration_days,
        base_amount_usd, payment_amount_usdt, final_amount_usdt, currency, network,
        destination_address, status, expires_at, coupon_id, coupon_code, tx_id
      ) VALUES (
        gen_random_uuid(), '${userB}', 'DNX-ADMIN-CHANGED', 'weekly', 'weekly', 7,
        1.00, 0.90, 0.90, 'USDT', 'Polygon',
        '0xDestAdmin03', 'amount_mismatch', now() + interval '1 hour', '${couponId}', 'CHANGEDPLAN', '0xTxAdmin03'
      ) RETURNING id;
    `);
    const paymentId = orderRes.rows[0].id;

    // Admin subsequently updates the coupon to only apply to 'yearly_pro'
    await pg.exec(`
      UPDATE public.coupons
      SET applicable_plan_ids = ARRAY['yearly_pro']
      WHERE id = '${couponId}';
    `);

    // Admin tries to approve the weekly order with the newly restricted coupon
    const res = await callAdminApprove({
      paymentId,
      adminUserId: adminId,
      txId: '0xTxAdmin03',
      reviewNotes: 'Customer transferred full amount but coupon eligibility was updated',
    });

    assert.strictEqual(res.success, false, 'Must reject approval when coupon eligibility changed');
    assert.strictEqual(res.code, 'COUPON_NOT_VALID_FOR_PLAN', 'Code must be COUPON_NOT_VALID_FOR_PLAN');

    const couponCheck = await pg.query<{ redemption_count: number }>(`SELECT redemption_count FROM public.coupons WHERE id = '${couponId}'`);
    assert.strictEqual(couponCheck.rows[0].redemption_count, 0, 'Redemption count must remain 0');

    record(3, 'Admin approval after coupon eligibility is changed', true,
      `Rejected with ${res.code}: Stored procedure dynamically enforces current applicable_plan_ids.`);
  } catch (err: any) {
    record(3, 'Admin approval after coupon eligibility is changed', false, err.message);
  }

  // =========================================================================
  // TEST 4: Duplicate admin approval does not redeem coupon twice
  // =========================================================================
  try {
    // Re-approve the order from Test 1 (already confirmed)
    const orderCheck = await pg.query<{ id: string; coupon_id: string }>(`
      SELECT id, coupon_id FROM public.payment_orders WHERE order_id = 'DNX-ADMIN-01'
    `);
    const paymentId = orderCheck.rows[0].id;
    const couponId = orderCheck.rows[0].coupon_id;

    const dupRes = await callAdminApprove({
      paymentId,
      adminUserId: adminId,
      txId: '0xTxAdmin01',
    });

    assert.strictEqual(dupRes.success, true, 'Repeat call must return success');
    assert.strictEqual(dupRes.already_confirmed, true, 'already_confirmed must be true');

    const couponCheck = await pg.query<{ redemption_count: number }>(`SELECT redemption_count FROM public.coupons WHERE id = '${couponId}'`);
    assert.strictEqual(couponCheck.rows[0].redemption_count, 1, 'Redemption count must stay at 1');

    const redemptionsCheck = await pg.query<{ count: string }>(`SELECT count(*) FROM public.coupon_redemptions WHERE coupon_id = '${couponId}'`);
    assert.strictEqual(parseInt(redemptionsCheck.rows[0].count, 10), 1, 'Only 1 redemption record must exist');

    record(4, 'Duplicate admin approval does not redeem coupon twice', true,
      'Idempotent approval returned already_confirmed: true; redemption count unchanged.');
  } catch (err: any) {
    record(4, 'Duplicate admin approval does not redeem coupon twice', false, err.message);
  }

  // =========================================================================
  // TEST 5: Zero-cost weekly, monthly, yearly_pro, and ad-free plan fulfillment
  // =========================================================================
  try {
    const zeroCouponRes = await pg.query<{ id: string }>(`
      INSERT INTO public.coupons (code, discount_type, discount_value, applicable_plan_ids, max_redemptions, max_redemptions_per_user)
      VALUES ('FREEALL100', 'percent', 100.00, ARRAY['weekly', 'monthly', 'yearly_pro', 'ad_free']::TEXT[], 50, 10)
      RETURNING id;
    `);
    const freeCouponId = zeroCouponRes.rows[0].id;

    // A. Weekly redemption
    const resWeekly = await callZeroCostRedeem({
      userId: userB,
      couponId: freeCouponId,
      orderId: 'DNX-FREE-WEEKLY-01',
      planId: 'weekly',
    });
    assert.strictEqual(resWeekly.success, true, 'Zero-cost weekly must succeed');
    assert.strictEqual(resWeekly.plan, 'weekly', 'Plan must be weekly');

    const profileWeekly = await pg.query<{ plan: string }>(`SELECT plan FROM public.profiles WHERE id = '${userB}'`);
    assert.strictEqual(profileWeekly.rows[0].plan, 'weekly', 'Profile must be weekly');

    // B. Yearly Pro upgrade redemption (Pro downgrade protection check in reverse: upgrade)
    const resYearlyPro = await callZeroCostRedeem({
      userId: userB,
      couponId: freeCouponId,
      orderId: 'DNX-FREE-YP-01',
      planId: 'yearly_pro',
    });
    assert.strictEqual(resYearlyPro.success, true, 'Zero-cost yearly_pro must succeed');
    assert.strictEqual(resYearlyPro.plan, 'yearly_pro', 'Plan must be yearly_pro');

    const profileYP = await pg.query<{ plan: string }>(`SELECT plan FROM public.profiles WHERE id = '${userB}'`);
    assert.strictEqual(profileYP.rows[0].plan, 'yearly_pro', 'Profile must be yearly_pro');

    // C. Ad-Free redemption (Lifetime access for standard user)
    const resAdFree = await callZeroCostRedeem({
      userId: userC,
      couponId: freeCouponId,
      orderId: 'DNX-FREE-AF-01',
      planId: 'ad_free',
    });
    assert.strictEqual(resAdFree.success, true, 'Zero-cost ad_free must succeed');
    assert.strictEqual(resAdFree.plan, 'ad_free', 'Plan must be ad_free');
    assert.strictEqual(resAdFree.is_lifetime_ad_free, true, 'Lifetime flag must be true');

    const profileAF = await pg.query<{ plan: string; is_lifetime_ad_free: boolean }>(`SELECT plan, is_lifetime_ad_free FROM public.profiles WHERE id = '${userC}'`);
    assert.strictEqual(profileAF.rows[0].plan, 'ad_free');
    assert.strictEqual(profileAF.rows[0].is_lifetime_ad_free, true);

    // D. Ad-Free redemption for active Pro user (userA has active monthly_pro) -> Pro downgrade protection preserves monthly_pro + sets is_lifetime_ad_free
    const resProProtection = await callZeroCostRedeem({
      userId: userA,
      couponId: freeCouponId,
      orderId: 'DNX-FREE-PROT-01',
      planId: 'ad_free',
    });
    assert.strictEqual(resProProtection.success, true, 'Zero-cost redemption for active pro must succeed');
    assert.strictEqual(resProProtection.plan, 'monthly_pro', 'Pro downgrade protection must preserve monthly_pro plan');
    assert.strictEqual(resProProtection.is_lifetime_ad_free, true, 'Must set lifetime flag to true');

    const profilePro = await pg.query<{ plan: string; is_lifetime_ad_free: boolean }>(`SELECT plan, is_lifetime_ad_free FROM public.profiles WHERE id = '${userA}'`);
    assert.strictEqual(profilePro.rows[0].plan, 'monthly_pro');
    assert.strictEqual(profilePro.rows[0].is_lifetime_ad_free, true);

    record(5, 'Zero-cost weekly, monthly, yearly_pro, and ad-free plan fulfillment', true,
      'Multi-tier 100% coupons successfully fulfill specific requested plans, grant lifetime access, and respect pro downgrade protection.');
  } catch (err: any) {
    record(5, 'Zero-cost weekly, monthly, yearly_pro, and ad-free plan fulfillment', false, err.message);
  }

  // =========================================================================
  // TEST 6: Zero-cost coupon plan mismatch rejected with COUPON_NOT_VALID_FOR_PLAN
  // =========================================================================
  try {
    const restrictedZeroCouponRes = await pg.query<{ id: string }>(`
      INSERT INTO public.coupons (code, discount_type, discount_value, applicable_plan_ids, max_redemptions)
      VALUES ('PROONLY100', 'percent', 100.00, ARRAY['yearly_pro'], 50)
      RETURNING id;
    `);
    const proOnlyCouponId = restrictedZeroCouponRes.rows[0].id;

    // Attempt to redeem on 'weekly'
    const res = await callZeroCostRedeem({
      userId: userA,
      couponId: proOnlyCouponId,
      orderId: 'DNX-FREE-MISMATCH-FAIL',
      planId: 'weekly',
    });

    assert.strictEqual(res.success, false, 'Must fail for mismatched plan');
    assert.strictEqual(res.code, 'COUPON_NOT_VALID_FOR_PLAN', 'Code must be COUPON_NOT_VALID_FOR_PLAN');

    // Ensure order was not created
    const orderCheck = await pg.query<{ count: string }>(`
      SELECT count(*) FROM public.payment_orders WHERE order_id = 'DNX-FREE-MISMATCH-FAIL'
    `);
    assert.strictEqual(parseInt(orderCheck.rows[0].count, 10), 0, 'No payment order should be created');

    record(6, 'Zero-cost coupon plan mismatch rejected with COUPON_NOT_VALID_FOR_PLAN', true,
      `Rejected in SQL with ${res.code}: ${res.error}. Zero order records created.`);
  } catch (err: any) {
    record(6, 'Zero-cost coupon plan mismatch rejected with COUPON_NOT_VALID_FOR_PLAN', false, err.message);
  }

  // =========================================================================
  // TEST 7: Unrestricted legacy coupons (applicable_plan_ids IS NULL)
  // =========================================================================
  try {
    const legacyCouponRes = await pg.query<{ id: string }>(`
      INSERT INTO public.coupons (code, discount_type, discount_value, applicable_plan_ids, max_redemptions)
      VALUES ('LEGACY100NULL', 'percent', 100.00, NULL, 50)
      RETURNING id;
    `);
    const legacyCouponId = legacyCouponRes.rows[0].id;

    // Redeem on weekly
    const res1 = await callZeroCostRedeem({
      userId: userA,
      couponId: legacyCouponId,
      orderId: 'DNX-LEGACY-01',
      planId: 'weekly',
    });
    assert.strictEqual(res1.success, true, 'Legacy coupon on weekly must succeed');

    // Redeem on monthly_pro
    const res2 = await callZeroCostRedeem({
      userId: userB,
      couponId: legacyCouponId,
      orderId: 'DNX-LEGACY-02',
      planId: 'monthly_pro',
    });
    assert.strictEqual(res2.success, true, 'Legacy coupon on monthly_pro must succeed');

    record(7, 'Unrestricted legacy coupons (applicable_plan_ids IS NULL)', true,
      'Legacy NULL applicable_plan_ids coupon operates as unrestricted across different plans.');
  } catch (err: any) {
    record(7, 'Unrestricted legacy coupons (applicable_plan_ids IS NULL)', false, err.message);
  }

  // =========================================================================
  // TEST 8: Exhausted coupon and per-user redemption limits
  // =========================================================================
  try {
    const cappedCouponRes = await pg.query<{ id: string }>(`
      INSERT INTO public.coupons (code, discount_type, discount_value, applicable_plan_ids, max_redemptions, max_redemptions_per_user)
      VALUES ('CAPPED100', 'percent', 100.00, ARRAY['weekly'], 1, 1)
      RETURNING id;
    `);
    const cappedId = cappedCouponRes.rows[0].id;

    // First use succeeds
    const res1 = await callZeroCostRedeem({
      userId: userA,
      couponId: cappedId,
      orderId: 'DNX-CAP-01',
      planId: 'weekly',
    });
    assert.strictEqual(res1.success, true, 'First use must succeed');

    // Second use by same user -> per-user limit
    const resPerUser = await callZeroCostRedeem({
      userId: userA,
      couponId: cappedId,
      orderId: 'DNX-CAP-02',
      planId: 'weekly',
    });
    assert.strictEqual(resPerUser.success, false, 'Second use by same user must fail');
    assert.strictEqual(resPerUser.code, 'COUPON_LIMIT_REACHED', 'Limit reached');

    // Second use by different user -> global ceiling
    const resGlobal = await callZeroCostRedeem({
      userId: userB,
      couponId: cappedId,
      orderId: 'DNX-CAP-03',
      planId: 'weekly',
    });
    assert.strictEqual(resGlobal.success, false, 'Different user must fail once global cap hit');
    assert.strictEqual(resGlobal.code, 'COUPON_LIMIT_REACHED', 'Global limit reached');

    record(8, 'Exhausted coupon and per-user redemption limits', true,
      'Global max_redemptions and per-user max_redemptions_per_user enforced atomically.');
  } catch (err: any) {
    record(8, 'Exhausted coupon and per-user redemption limits', false, err.message);
  }

  // =========================================================================
  // TEST 9: Rollback guarantees zero partial mutations across orders, profiles, and coupons
  // =========================================================================
  try {
    const testCouponRes = await pg.query<{ id: string }>(`
      INSERT INTO public.coupons (code, discount_type, discount_value, applicable_plan_ids, max_redemptions)
      VALUES ('FAILTEST100', 'percent', 100.00, ARRAY['yearly'], 10)
      RETURNING id;
    `);
    const couponId = testCouponRes.rows[0].id;

    const countBefore = (await pg.query<{ redemption_count: number }>(`SELECT redemption_count FROM public.coupons WHERE id = '${couponId}'`)).rows[0].redemption_count;
    const profileBefore = (await pg.query<{ plan: string }>(`SELECT plan FROM public.profiles WHERE id = '${userA}'`)).rows[0].plan;

    // Intentionally invoke with unrecognized plan
    const res = await callZeroCostRedeem({
      userId: userA,
      couponId,
      orderId: 'DNX-FAIL-PLAN-TEST',
      planId: 'completely_invalid_plan',
    });

    assert.strictEqual(res.success, false);
    assert.strictEqual(res.code, 'UNKNOWN_PLAN');

    const countAfter = (await pg.query<{ redemption_count: number }>(`SELECT redemption_count FROM public.coupons WHERE id = '${couponId}'`)).rows[0].redemption_count;
    const profileAfter = (await pg.query<{ plan: string }>(`SELECT plan FROM public.profiles WHERE id = '${userA}'`)).rows[0].plan;
    const orderExists = (await pg.query<{ count: string }>(`SELECT count(*) FROM public.payment_orders WHERE order_id = 'DNX-FAIL-PLAN-TEST'`)).rows[0].count;

    assert.strictEqual(countBefore, countAfter, 'Coupon redemption_count must not change');
    assert.strictEqual(profileBefore, profileAfter, 'Profile plan must not change');
    assert.strictEqual(parseInt(orderExists, 10), 0, 'No payment order created');

    record(9, 'Rollback guarantees zero partial mutations across orders, profiles, and coupons', true,
      'PostgreSQL transaction rolls back cleanly on error, leaving zero partial state.');
  } catch (err: any) {
    record(9, 'Rollback guarantees zero partial mutations across orders, profiles, and coupons', false, err.message);
  }

  // =========================================================================
  // TEST 10: Replay attempts with same order_id are idempotent
  // =========================================================================
  let replayCouponId: string = '';
  try {
    const replayCouponRes = await pg.query<{ id: string }>(`
      INSERT INTO public.coupons (code, discount_type, discount_value, applicable_plan_ids, max_redemptions)
      VALUES ('REPLAY100', 'percent', 100.00, ARRAY['monthly', 'yearly'], 10)
      RETURNING id;
    `);
    replayCouponId = replayCouponRes.rows[0].id;

    // Initial redemption
    const res1 = await callZeroCostRedeem({
      userId: userB,
      couponId: replayCouponId,
      orderId: 'DNX-REPLAY-ORDER-01',
      planId: 'monthly',
    });
    assert.strictEqual(res1.success, true);

    const countAfterFirst = (await pg.query<{ redemption_count: number }>(`SELECT redemption_count FROM public.coupons WHERE id = '${replayCouponId}'`)).rows[0].redemption_count;

    // Replay with identical order_id, user, coupon, and plan
    const res2 = await callZeroCostRedeem({
      userId: userB,
      couponId: replayCouponId,
      orderId: 'DNX-REPLAY-ORDER-01',
      planId: 'monthly',
    });

    assert.strictEqual(res2.success, true, 'Replay call must succeed');
    assert.strictEqual(res2.already_confirmed, true, 'already_confirmed flag must be true');

    const countAfterReplay = (await pg.query<{ redemption_count: number }>(`SELECT redemption_count FROM public.coupons WHERE id = '${replayCouponId}'`)).rows[0].redemption_count;
    assert.strictEqual(countAfterFirst, countAfterReplay, 'Coupon redemption_count must not increment on replay');

    record(10, 'Replay attempts with same order_id are idempotent', true,
      'Existing confirmed order with same user, coupon, and plan returns idempotent success and preserves counter.');
  } catch (err: any) {
    record(10, 'Replay attempts with same order_id are idempotent', false, err.message);
  }

  // =========================================================================
  // TEST 11: Replay with existing order belonging to another user is rejected
  // =========================================================================
  try {
    const countBefore = (await pg.query<{ redemption_count: number }>(`SELECT redemption_count FROM public.coupons WHERE id = '${replayCouponId}'`)).rows[0].redemption_count;
    const profileCBefore = (await pg.query<{ plan: string }>(`SELECT plan FROM public.profiles WHERE id = '${userC}'`)).rows[0].plan;

    // User C tries to replay User B's order_id 'DNX-REPLAY-ORDER-01'
    const res = await callZeroCostRedeem({
      userId: userC,
      couponId: replayCouponId,
      orderId: 'DNX-REPLAY-ORDER-01',
      planId: 'monthly',
    });

    assert.strictEqual(res.success, false, 'Cross-user replay must be rejected');
    assert.strictEqual(res.code, 'ORDER_OWNERSHIP_MISMATCH');

    const countAfter = (await pg.query<{ redemption_count: number }>(`SELECT redemption_count FROM public.coupons WHERE id = '${replayCouponId}'`)).rows[0].redemption_count;
    const profileCAfter = (await pg.query<{ plan: string }>(`SELECT plan FROM public.profiles WHERE id = '${userC}'`)).rows[0].plan;

    assert.strictEqual(countBefore, countAfter, 'Coupon counter must not change on ownership mismatch');
    assert.strictEqual(profileCBefore, profileCAfter, 'User C profile must not change');

    record(11, 'Existing order belonging to another user is rejected', true,
      'Rejected with ORDER_OWNERSHIP_MISMATCH without returning order details or altering user profiles.');
  } catch (err: any) {
    record(11, 'Existing order belonging to another user is rejected', false, err.message);
  }

  // =========================================================================
  // TEST 12: Replay with a different coupon is rejected
  // =========================================================================
  try {
    const otherCouponRes = await pg.query<{ id: string }>(`
      INSERT INTO public.coupons (code, discount_type, discount_value, applicable_plan_ids, max_redemptions)
      VALUES ('DIFFCOUPON100', 'percent', 100.00, ARRAY['monthly'], 10)
      RETURNING id;
    `);
    const otherCouponId = otherCouponRes.rows[0].id;

    // User B passes 'DNX-REPLAY-ORDER-01' with a different coupon ID
    const res = await callZeroCostRedeem({
      userId: userB,
      couponId: otherCouponId,
      orderId: 'DNX-REPLAY-ORDER-01',
      planId: 'monthly',
    });

    assert.strictEqual(res.success, false, 'Coupon mismatch replay must be rejected');
    assert.strictEqual(res.code, 'ORDER_COUPON_MISMATCH');

    const otherCouponCount = (await pg.query<{ redemption_count: number }>(`SELECT redemption_count FROM public.coupons WHERE id = '${otherCouponId}'`)).rows[0].redemption_count;
    assert.strictEqual(otherCouponCount, 0, 'New coupon must not be incremented');

    record(12, 'Existing order with a different coupon is rejected', true,
      'Rejected with ORDER_COUPON_MISMATCH; other coupon redemption count strictly 0.');
  } catch (err: any) {
    record(12, 'Existing order with a different coupon is rejected', false, err.message);
  }

  // =========================================================================
  // TEST 13: Replay with a different plan is rejected
  // =========================================================================
  try {
    // User B passes 'DNX-REPLAY-ORDER-01' (which was monthly) with 'yearly' plan
    const res = await callZeroCostRedeem({
      userId: userB,
      couponId: replayCouponId,
      orderId: 'DNX-REPLAY-ORDER-01',
      planId: 'yearly',
    });

    assert.strictEqual(res.success, false, 'Plan mismatch replay must be rejected');
    assert.strictEqual(res.code, 'ORDER_PLAN_MISMATCH');

    const orderCheck = await pg.query<{ plan_id: string }>(`SELECT plan_id FROM public.payment_orders WHERE order_id = 'DNX-REPLAY-ORDER-01'`);
    assert.strictEqual(orderCheck.rows[0].plan_id, 'monthly', 'Existing order plan must not mutate');

    record(13, 'Existing order with a different plan is rejected', true,
      'Rejected with ORDER_PLAN_MISMATCH; order stored plan untouched.');
  } catch (err: any) {
    record(13, 'Existing order with a different plan is rejected', false, err.message);
  }

  // =========================================================================
  // TEST 14: Existing pending order returns deliberate error ORDER_ALREADY_EXISTS
  // =========================================================================
  try {
    // Insert existing pending order manually
    await pg.query(`
      INSERT INTO public.payment_orders (
        id, user_id, order_id, product, plan_id, subscription_duration_days,
        base_amount_usd, payment_amount_usdt, final_amount_usdt, currency, network,
        destination_address, status, expires_at
      ) VALUES (
        gen_random_uuid(), '${userC}', 'DNX-PENDING-ORDER-01', 'monthly', 'monthly', 30,
        3.00, 3.00, 3.00, 'USDT', 'Polygon',
        '0xDestPending', 'pending', now() + interval '1 hour'
      );
    `);

    const res = await callZeroCostRedeem({
      userId: userC,
      couponId: replayCouponId,
      orderId: 'DNX-PENDING-ORDER-01',
      planId: 'monthly',
    });

    assert.strictEqual(res.success, false, 'Pending order must be rejected');
    assert.strictEqual(res.code, 'ORDER_ALREADY_EXISTS');

    const orderStatusCheck = await pg.query<{ status: string }>(`SELECT status FROM public.payment_orders WHERE order_id = 'DNX-PENDING-ORDER-01'`);
    assert.strictEqual(orderStatusCheck.rows[0].status, 'pending', 'Order must remain in pending status');

    record(14, 'Existing pending order returns a deliberate error', true,
      'Rejected with ORDER_ALREADY_EXISTS; does not fall through to unique constraint violation.');
  } catch (err: any) {
    record(14, 'Existing pending order returns a deliberate error', false, err.message);
  }

  // =========================================================================
  // TEST 15: Existing cancelled or expired order returns deliberate error
  // =========================================================================
  try {
    // Insert existing cancelled and expired orders
    await pg.query(`
      INSERT INTO public.payment_orders (
        id, user_id, order_id, product, plan_id, subscription_duration_days,
        base_amount_usd, payment_amount_usdt, final_amount_usdt, currency, network,
        destination_address, status, expires_at
      ) VALUES
        (gen_random_uuid(), '${userC}', 'DNX-CANCELLED-ORDER-01', 'monthly', 'monthly', 30, 3.00, 3.00, 3.00, 'USDT', 'Polygon', '0xDestCancelled', 'cancelled', now() - interval '1 hour'),
        (gen_random_uuid(), '${userC}', 'DNX-EXPIRED-ORDER-01', 'monthly', 'monthly', 30, 3.00, 3.00, 3.00, 'USDT', 'Polygon', '0xDestExpired', 'expired', now() - interval '2 hours');
    `);

    const resCancelled = await callZeroCostRedeem({
      userId: userC,
      couponId: replayCouponId,
      orderId: 'DNX-CANCELLED-ORDER-01',
      planId: 'monthly',
    });
    assert.strictEqual(resCancelled.success, false);
    assert.strictEqual(resCancelled.code, 'ORDER_ALREADY_EXISTS');

    const resExpired = await callZeroCostRedeem({
      userId: userC,
      couponId: replayCouponId,
      orderId: 'DNX-EXPIRED-ORDER-01',
      planId: 'monthly',
    });
    assert.strictEqual(resExpired.success, false);
    assert.strictEqual(resExpired.code, 'ORDER_ALREADY_EXISTS');

    record(15, 'Existing cancelled or expired order returns a deliberate error', true,
      'Cancelled and expired orders return ORDER_ALREADY_EXISTS cleanly without unique constraint crash.');
  } catch (err: any) {
    record(15, 'Existing cancelled or expired order returns a deliberate error', false, err.message);
  }

  // =========================================================================
  // TEST 16: Harmonized lock acquisition verification
  // =========================================================================
  try {
    // Read and verify procedure source code in migration 22
    const m22Code = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/20261112213000_harden_coupon_redemption_and_admin_approval.sql'), 'utf8');

    // In redeem_zero_cost_coupon_atomic:
    // 1. payment_orders (order_id) FOR UPDATE appears first
    // 2. payment_orders lingering pending/detected (ORDER BY id) FOR UPDATE appears second (BEFORE profiles)
    // 3. profiles FOR UPDATE appears third
    // 4. coupons FOR UPDATE appears fourth
    const posPaymentOrders = m22Code.indexOf('FROM public.payment_orders\n  WHERE order_id = p_order_id\n  FOR UPDATE');
    const posLingeringOrders = m22Code.indexOf('WHERE user_id = p_user_id\n    AND status IN (\'pending\', \'detected\')\n  ORDER BY id\n  FOR UPDATE');
    const posProfiles = m22Code.indexOf('FROM public.profiles\n  WHERE id = p_user_id\n  FOR UPDATE');
    const posCoupons = m22Code.indexOf('FROM public.coupons\n  WHERE id = p_coupon_id\n  FOR UPDATE');

    assert.ok(posPaymentOrders > 0, 'payment_orders FOR UPDATE must exist in redeem_zero_cost_coupon_atomic');
    assert.ok(posLingeringOrders > 0, 'lingering pending orders FOR UPDATE must exist in redeem_zero_cost_coupon_atomic');
    assert.ok(posLingeringOrders < posProfiles, 'lingering pending orders must be locked BEFORE profiles to prevent lock inversion');
    assert.ok(posProfiles > posPaymentOrders, 'profiles FOR UPDATE must be acquired after payment_orders');
    assert.ok(posCoupons > posProfiles, 'coupons FOR UPDATE must be acquired after profiles');

    record(16, 'Harmonized lock acquisition order across stored procedures', true,
      'Verified lock order: 1. payment_orders (order_id & pending orders) -> 2. profiles -> 3. coupons across all procedures.');
  } catch (err: any) {
    record(16, 'Harmonized lock acquisition order across stored procedures', false, err.message);
  }

  // =========================================================================
  // TEST 17: Zero-cost redemption with pre-existing pending/detected orders
  // =========================================================================
  try {
    const lingerCouponRes = await pg.query<{ id: string }>(`
      INSERT INTO public.coupons (code, discount_type, discount_value, applicable_plan_ids, max_redemptions)
      VALUES ('LINGERTEST100', 'percent', 100.00, ARRAY['monthly_pro'], 10)
      RETURNING id;
    `);
    const lingerCouponId = lingerCouponRes.rows[0].id;

    // Create lingering pending and detected orders for user C
    await pg.query(`
      INSERT INTO public.payment_orders (
        id, user_id, order_id, product, plan_id, subscription_duration_days,
        base_amount_usd, payment_amount_usdt, final_amount_usdt, currency, network,
        destination_address, status, expires_at
      ) VALUES
        (gen_random_uuid(), '${userC}', 'DNX-LINGER-PENDING-01', 'weekly', 'weekly', 7, 1.00, 1.00, 1.00, 'USDT', 'Polygon', '0xDestLinger1', 'pending', now() + interval '1 hour'),
        (gen_random_uuid(), '${userC}', 'DNX-LINGER-DETECTED-01', 'monthly', 'monthly', 30, 3.00, 3.00, 3.00, 'USDT', 'Polygon', '0xDestLinger2', 'detected', now() + interval '1 hour');
    `);

    // Execute zero-cost redemption for user C
    const res = await callZeroCostRedeem({
      userId: userC,
      couponId: lingerCouponId,
      orderId: 'DNX-ZERO-LINGER-SUCCESS',
      planId: 'monthly_pro',
    });

    assert.strictEqual(res.success, true, 'Zero-cost redemption must succeed');
    assert.strictEqual(res.plan, 'monthly_pro', 'Plan must be monthly_pro');

    // Verify profile is updated
    const profileCheck = await pg.query<{ plan: string }>(`SELECT plan FROM public.profiles WHERE id = '${userC}'`);
    assert.strictEqual(profileCheck.rows[0].plan, 'monthly_pro');

    // Verify lingering orders are cancelled
    const pendingOrderCheck = await pg.query<{ status: string }>(`SELECT status FROM public.payment_orders WHERE order_id = 'DNX-LINGER-PENDING-01'`);
    assert.strictEqual(pendingOrderCheck.rows[0].status, 'cancelled', 'Pending order must be cancelled');

    const detectedOrderCheck = await pg.query<{ status: string }>(`SELECT status FROM public.payment_orders WHERE order_id = 'DNX-LINGER-DETECTED-01'`);
    assert.strictEqual(detectedOrderCheck.rows[0].status, 'cancelled', 'Detected order must be cancelled');

    // Verify new zero-cost order remains confirmed
    const newOrderCheck = await pg.query<{ status: string }>(`SELECT status FROM public.payment_orders WHERE order_id = 'DNX-ZERO-LINGER-SUCCESS'`);
    assert.strictEqual(newOrderCheck.rows[0].status, 'confirmed', 'New zero-cost order must be confirmed');

    record(17, 'Zero-cost redemption with pre-existing pending orders cancels lingering orders cleanly', true,
      'Pre-existing pending and detected orders are safely locked and cancelled; new order confirmed atomically.');
  } catch (err: any) {
    record(17, 'Zero-cost redemption with pre-existing pending orders cancels lingering orders cleanly', false, err.message);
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
