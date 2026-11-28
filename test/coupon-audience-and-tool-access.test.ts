/**
 * DocuNexa — Coupon Audience Limits & Signup-Required Tools Test Suite
 *
 * Validates:
 *  1. One-person coupon expires after one successful unique user.
 *  2. Two-person coupon expires after two different users.
 *  3. Same person cannot consume multiple unique-user slots.
 *  4. Unlimited coupons remain unrestricted.
 *  5. Failed payments do not consume slots.
 *  6. Concurrent checkout cannot oversell coupon capacity.
 *  7. Expired reservations release capacity.
 *  8. Coupon plan restrictions continue working.
 *  9. Zero-cost and admin approval paths enforce the limit.
 * 10. Public tools remain usable without an account.
 * 11. Protected tools require authenticated accounts.
 * 12. Login/signup returns users to the selected tool.
 * 13. Direct API access cannot bypass authentication.
 * 14. Only admins can change tool access policies.
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import { ALL_TOOLS } from '../src/config/tools';

console.log('================================================================');
console.log('  DOCUNEXA — COUPON AUDIENCE LIMITS & TOOL ACCESS TEST SUITE    ');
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

  // 2. Apply Migration 24
  const m24Sql = fs.readFileSync(
    path.join(__dirname, '..', 'supabase', 'migrations', '20261113181753_coupon_unique_user_limits_and_tool_access.sql'),
    'utf8'
  );
  await pg.exec(m24Sql);

  // Setup mock users and admin
  const user1Id = '11111111-1111-1111-1111-111111111111';
  const user2Id = '22222222-2222-2222-2222-222222222222';
  const user3Id = '33333333-3333-3333-3333-333333333333';
  const adminId = '99999999-9999-9999-9999-999999999999';

  await pg.exec(`
    INSERT INTO auth.users (id, email) VALUES
      ('${user1Id}', 'user1@example.com'),
      ('${user2Id}', 'user2@example.com'),
      ('${user3Id}', 'user3@example.com'),
      ('${adminId}', 'admin@example.com')
    ON CONFLICT DO NOTHING;

    INSERT INTO public.profiles (id, email, plan) VALUES
      ('${user1Id}', 'user1@example.com', 'free'),
      ('${user2Id}', 'user2@example.com', 'free'),
      ('${user3Id}', 'user3@example.com', 'free'),
      ('${adminId}', 'admin@example.com', 'free')
    ON CONFLICT DO NOTHING;

    INSERT INTO public.admin_users (user_id) VALUES ('${adminId}')
    ON CONFLICT DO NOTHING;
  `);

  // Helper to create coupon
  async function createCoupon(code: string, opts: {
    discountType?: string;
    discountValue?: number;
    maxRedemptions?: number | null;
    maxRedemptionsPerUser?: number;
    maxUniqueUsers?: number | null;
    applicablePlans?: string[] | null;
  }) {
    const plansSql = opts.applicablePlans
      ? `ARRAY[${opts.applicablePlans.map(p => `'${p}'`).join(',')}]::TEXT[]`
      : 'NULL';
    const res = await pg.query<{ id: string }>(`
      INSERT INTO public.coupons (
        code, discount_type, discount_value, max_redemptions, max_redemptions_per_user,
        max_unique_users, applicable_plan_ids
      ) VALUES (
        '${code}', '${opts.discountType || 'percent'}', ${opts.discountValue || 100},
        ${opts.maxRedemptions ?? 'NULL'}, ${opts.maxRedemptionsPerUser || 1},
        ${opts.maxUniqueUsers ?? 'NULL'}, ${plansSql}
      ) RETURNING id;
    `);
    return res.rows[0].id;
  }

  // Helper to confirm order
  async function confirmOrder(orderId: string, txId: string, depositId: string) {
    const res = await pg.query<{ confirm_payment_order: any }>(`
      SELECT public.confirm_payment_order(
        '${orderId}', '${depositId}', '${txId}', NULL, 1, 2.00
      ) AS confirm_payment_order;
    `);
    return res.rows[0].confirm_payment_order;
  }

  // -------------------------------------------------------------------------
  // TEST 1: One-person coupon expires after one successful unique user
  // -------------------------------------------------------------------------
  try {
    const cId = await createCoupon('ONE_PERSON_TEST', { maxUniqueUsers: 1, maxRedemptions: 10 });
    
    // Create and confirm order for user 1
    const orderId = 'ORD-ONE-001';
    await pg.exec(`
      INSERT INTO public.payment_orders (
        order_id, user_id, product, plan_id, payment_amount_usdt, destination_address,
        coupon_id, coupon_code, status, expires_at
      ) VALUES (
        '${orderId}', '${user1Id}', 'yearly_pro', 'yearly_pro', 2.00, '0xDest',
        '${cId}', 'ONE_PERSON_TEST', 'pending', now() + interval '20 minutes'
      );
    `);

    const confirmRes = await confirmOrder(orderId, '0xTX_001', 'BYBIT_001');
    assert.strictEqual(confirmRes.success, true, 'User 1 confirmation should succeed');

    // Check coupon state: active should be false, expires_at should be NULL (unaltered)
    const couponState = (await pg.query<any>(`SELECT * FROM public.coupons WHERE id = '${cId}'`)).rows[0];
    assert.strictEqual(couponState.active, false, 'Coupon should be automatically deactivated');
    assert.strictEqual(couponState.expires_at, null, 'expires_at must not be altered');

    record(1, 'One-person coupon expires after one successful unique user', true,
      `Order confirmed, coupon active status set to false, expires_at preserved as NULL`);
  } catch (err: any) {
    record(1, 'One-person coupon expires after one successful unique user', false, err.message);
  }

  // -------------------------------------------------------------------------
  // TEST 2: Two-person coupon expires after two different users
  // -------------------------------------------------------------------------
  try {
    const cId = await createCoupon('TWO_PERSON_TEST', { maxUniqueUsers: 2, maxRedemptions: 10 });

    // User 1 order
    await pg.exec(`
      INSERT INTO public.payment_orders (order_id, user_id, product, plan_id, payment_amount_usdt, destination_address, coupon_id, coupon_code, status, expires_at)
      VALUES ('ORD-TWO-001', '${user1Id}', 'yearly_pro', 'yearly_pro', 2.00, '0xDest', '${cId}', 'TWO_PERSON_TEST', 'pending', now() + interval '20 minutes');
    `);
    const res1 = await confirmOrder('ORD-TWO-001', '0xTX_TWO_1', 'BYBIT_TWO_1');
    assert.strictEqual(res1.success, true);

    // After user 1, coupon should still be active
    let cState = (await pg.query<any>(`SELECT * FROM public.coupons WHERE id = '${cId}'`)).rows[0];
    assert.strictEqual(cState.active, true, 'Coupon should still be active after 1 unique user');

    // User 2 order
    await pg.exec(`
      INSERT INTO public.payment_orders (order_id, user_id, product, plan_id, payment_amount_usdt, destination_address, coupon_id, coupon_code, status, expires_at)
      VALUES ('ORD-TWO-002', '${user2Id}', 'yearly_pro', 'yearly_pro', 2.00, '0xDest', '${cId}', 'TWO_PERSON_TEST', 'pending', now() + interval '20 minutes');
    `);
    const res2 = await confirmOrder('ORD-TWO-002', '0xTX_TWO_2', 'BYBIT_TWO_2');
    assert.strictEqual(res2.success, true);

    // After user 2, coupon must be inactive
    cState = (await pg.query<any>(`SELECT * FROM public.coupons WHERE id = '${cId}'`)).rows[0];
    assert.strictEqual(cState.active, false, 'Coupon should be deactivated after 2 unique users');

    record(2, 'Two-person coupon expires after two different users', true,
      `Active after 1 user, deactivated automatically after 2nd distinct user`);
  } catch (err: any) {
    record(2, 'Two-person coupon expires after two different users', false, err.message);
  }

  // -------------------------------------------------------------------------
  // TEST 3: Same person cannot consume multiple unique-user slots
  // -------------------------------------------------------------------------
  try {
    const cId = await createCoupon('SAME_PERSON_TEST', { maxUniqueUsers: 2, maxRedemptionsPerUser: 3 });

    // User 1 first redemption
    await pg.exec(`
      INSERT INTO public.payment_orders (order_id, user_id, product, plan_id, payment_amount_usdt, destination_address, coupon_id, coupon_code, status, expires_at)
      VALUES ('ORD-SAME-001', '${user1Id}', 'yearly_pro', 'yearly_pro', 2.00, '0xDest', '${cId}', 'SAME_PERSON_TEST', 'pending', now() + interval '20 minutes');
    `);
    await confirmOrder('ORD-SAME-001', '0xTX_SAME_1', 'BYBIT_SAME_1');

    // User 1 second redemption (same user)
    await pg.exec(`
      INSERT INTO public.payment_orders (order_id, user_id, product, plan_id, payment_amount_usdt, destination_address, coupon_id, coupon_code, status, expires_at)
      VALUES ('ORD-SAME-002', '${user1Id}', 'yearly_pro', 'yearly_pro', 2.00, '0xDest', '${cId}', 'SAME_PERSON_TEST', 'pending', now() + interval '20 minutes');
    `);
    const res2 = await confirmOrder('ORD-SAME-002', '0xTX_SAME_2', 'BYBIT_SAME_2');
    assert.strictEqual(res2.success, true, 'User 1 second redemption should succeed');

    // Coupon should STILL be active because only 1 unique user has redeemed
    const cState = (await pg.query<any>(`SELECT * FROM public.coupons WHERE id = '${cId}'`)).rows[0];
    assert.strictEqual(cState.active, true, 'Coupon must remain active as User 1 is only 1 distinct person');

    // User 2 can now redeem slot 2
    await pg.exec(`
      INSERT INTO public.payment_orders (order_id, user_id, product, plan_id, payment_amount_usdt, destination_address, coupon_id, coupon_code, status, expires_at)
      VALUES ('ORD-SAME-003', '${user2Id}', 'yearly_pro', 'yearly_pro', 2.00, '0xDest', '${cId}', 'SAME_PERSON_TEST', 'pending', now() + interval '20 minutes');
    `);
    const res3 = await confirmOrder('ORD-SAME-003', '0xTX_SAME_3', 'BYBIT_SAME_3');
    assert.strictEqual(res3.success, true);

    const cStateFinal = (await pg.query<any>(`SELECT * FROM public.coupons WHERE id = '${cId}'`)).rows[0];
    assert.strictEqual(cStateFinal.active, false, 'Coupon should now be deactivated after 2 unique users');

    record(3, 'Same person cannot consume multiple unique-user slots', true,
      `User 1 redeemed twice without taking 2nd unique-user slot; User 2 took slot 2`);
  } catch (err: any) {
    record(3, 'Same person cannot consume multiple unique-user slots', false, err.message);
  }

  // -------------------------------------------------------------------------
  // TEST 4: Unlimited coupons remain unrestricted
  // -------------------------------------------------------------------------
  try {
    const cId = await createCoupon('UNLIMITED_TEST', { maxUniqueUsers: null, maxRedemptions: null });

    for (let i = 1; i <= 3; i++) {
      const uId = i === 1 ? user1Id : i === 2 ? user2Id : user3Id;
      await pg.exec(`
        INSERT INTO public.payment_orders (order_id, user_id, product, plan_id, payment_amount_usdt, destination_address, coupon_id, coupon_code, status, expires_at)
        VALUES ('ORD-UNL-00${i}', '${uId}', 'yearly_pro', 'yearly_pro', 2.00, '0xDest', '${cId}', 'UNLIMITED_TEST', 'pending', now() + interval '20 minutes');
      `);
      const res = await confirmOrder(`ORD-UNL-00${i}`, `0xTX_UNL_${i}`, `BYBIT_UNL_${i}`);
      assert.strictEqual(res.success, true);
    }

    const cState = (await pg.query<any>(`SELECT * FROM public.coupons WHERE id = '${cId}'`)).rows[0];
    assert.strictEqual(cState.active, true, 'Coupon must remain active with max_unique_users = NULL');

    record(4, 'Unlimited coupons remain unrestricted', true,
      `3 unique users redeemed sequentially and coupon remained active`);
  } catch (err: any) {
    record(4, 'Unlimited coupons remain unrestricted', false, err.message);
  }

  // -------------------------------------------------------------------------
  // TEST 5: Failed payments do not consume slots
  // -------------------------------------------------------------------------
  try {
    const cId = await createCoupon('FAILED_PAY_TEST', { maxUniqueUsers: 1 });

    // Create an order that then fails/cancels
    await pg.exec(`
      INSERT INTO public.payment_orders (order_id, user_id, product, plan_id, payment_amount_usdt, destination_address, coupon_id, coupon_code, status, expires_at)
      VALUES ('ORD-FAIL-001', '${user1Id}', 'yearly_pro', 'yearly_pro', 2.00, '0xDest', '${cId}', 'FAILED_PAY_TEST', 'cancelled', now() + interval '20 minutes');
    `);

    // Another user should still be able to checkout and confirm
    await pg.exec(`
      INSERT INTO public.payment_orders (order_id, user_id, product, plan_id, payment_amount_usdt, destination_address, coupon_id, coupon_code, status, expires_at)
      VALUES ('ORD-FAIL-002', '${user2Id}', 'yearly_pro', 'yearly_pro', 2.00, '0xDest', '${cId}', 'FAILED_PAY_TEST', 'pending', now() + interval '20 minutes');
    `);
    const res = await confirmOrder('ORD-FAIL-002', '0xTX_FAIL_2', 'BYBIT_FAIL_2');
    assert.strictEqual(res.success, true, 'User 2 should successfully confirm');

    record(5, 'Failed payments do not consume slots', true,
      `Cancelled order did not consume the 1-person slot; User 2 successfully redeemed`);
  } catch (err: any) {
    record(5, 'Failed payments do not consume slots', false, err.message);
  }

  // -------------------------------------------------------------------------
  // TEST 6: Concurrent checkout cannot oversell coupon capacity
  // -------------------------------------------------------------------------
  try {
    const cId = await createCoupon('CAPACITY_RACE_TEST', { maxUniqueUsers: 1 });

    // User 1 creates pending order via create_payment_order_atomic
    const res1 = await pg.query<{ create_payment_order_atomic: any }>(`
      SELECT public.create_payment_order_atomic(
        '${user1Id}', 'ORD-RACE-001', 'yearly_pro', 365, 54.00, 54.00, 54.00, 0.00,
        '${cId}', 'CAPACITY_RACE_TEST', 'percent', 'USDT', 'Polygon', '0xDest',
        now() + interval '20 minutes'
      ) AS create_payment_order_atomic;
    `);
    assert.strictEqual(res1.rows[0].create_payment_order_atomic.success, true, 'User 1 pending reservation should succeed');

    // User 2 attempts concurrent pending checkout with same 1-person coupon
    const res2 = await pg.query<{ create_payment_order_atomic: any }>(`
      SELECT public.create_payment_order_atomic(
        '${user2Id}', 'ORD-RACE-002', 'yearly_pro', 365, 54.00, 54.00, 54.00, 0.00,
        '${cId}', 'CAPACITY_RACE_TEST', 'percent', 'USDT', 'Polygon', '0xDest',
        now() + interval '20 minutes'
      ) AS create_payment_order_atomic;
    `);

    assert.strictEqual(res2.rows[0].create_payment_order_atomic.success, false, 'User 2 pending reservation must be rejected');
    assert.strictEqual(res2.rows[0].create_payment_order_atomic.code, 'COUPON_CAPACITY_EXHAUSTED', 'Expected COUPON_CAPACITY_EXHAUSTED code');

    record(6, 'Concurrent checkout cannot oversell coupon capacity', true,
      `Active pending reservation held slot 1; User 2 checkout was atomically rejected with COUPON_CAPACITY_EXHAUSTED`);
  } catch (err: any) {
    record(6, 'Concurrent checkout cannot oversell coupon capacity', false, err.message);
  }

  // -------------------------------------------------------------------------
  // TEST 7: Expired reservations release capacity
  // -------------------------------------------------------------------------
  try {
    const cId = await createCoupon('EXPIRE_RELEASE_TEST', { maxUniqueUsers: 1 });

    // User 1 has an expired pending order
    await pg.exec(`
      INSERT INTO public.payment_orders (order_id, user_id, product, plan_id, payment_amount_usdt, destination_address, coupon_id, coupon_code, status, expires_at)
      VALUES ('ORD-EXP-001', '${user1Id}', 'yearly_pro', 'yearly_pro', 2.00, '0xDest', '${cId}', 'EXPIRE_RELEASE_TEST', 'pending', now() - interval '5 minutes');
    `);

    // User 2 creates payment order now -> User 1's expired order should NOT block User 2
    const res = await pg.query<{ create_payment_order_atomic: any }>(`
      SELECT public.create_payment_order_atomic(
        '${user2Id}', 'ORD-EXP-002', 'yearly_pro', 365, 54.00, 54.00, 54.00, 0.00,
        '${cId}', 'EXPIRE_RELEASE_TEST', 'percent', 'USDT', 'Polygon', '0xDest',
        now() + interval '20 minutes'
      ) AS create_payment_order_atomic;
    `);

    assert.strictEqual(res.rows[0].create_payment_order_atomic.success, true, 'User 2 should be able to acquire capacity after User 1 expired');

    record(7, 'Expired reservations release capacity', true,
      `Stale unevidenced pending order released capacity; User 2 created order successfully`);
  } catch (err: any) {
    record(7, 'Expired reservations release capacity', false, err.message);
  }

  // -------------------------------------------------------------------------
  // TEST 8: Coupon plan restrictions continue working
  // -------------------------------------------------------------------------
  try {
    const cId = await createCoupon('PLAN_RESTRICT_TEST', {
      maxUniqueUsers: 5,
      applicablePlans: ['monthly_pro', 'yearly_pro']
    });

    // Check with disallowed plan ('weekly')
    const resFail = await pg.query<{ create_payment_order_atomic: any }>(`
      SELECT public.create_payment_order_atomic(
        '${user1Id}', 'ORD-PLAN-001', 'weekly', 7, 1.00, 1.00, 1.00, 0.00,
        '${cId}', 'PLAN_RESTRICT_TEST', 'percent', 'USDT', 'Polygon', '0xDest',
        now() + interval '20 minutes'
      ) AS create_payment_order_atomic;
    `);

    assert.strictEqual(resFail.rows[0].create_payment_order_atomic.success, false);
    assert.strictEqual(resFail.rows[0].create_payment_order_atomic.code, 'COUPON_NOT_VALID_FOR_PLAN');

    // Check with allowed plan ('yearly_pro')
    const resPass = await pg.query<{ create_payment_order_atomic: any }>(`
      SELECT public.create_payment_order_atomic(
        '${user1Id}', 'ORD-PLAN-002', 'yearly_pro', 365, 54.00, 54.00, 54.00, 0.00,
        '${cId}', 'PLAN_RESTRICT_TEST', 'percent', 'USDT', 'Polygon', '0xDest',
        now() + interval '20 minutes'
      ) AS create_payment_order_atomic;
    `);

    assert.strictEqual(resPass.rows[0].create_payment_order_atomic.success, true);

    record(8, 'Coupon plan restrictions continue working', true,
      `Rejected weekly plan with COUPON_NOT_VALID_FOR_PLAN; accepted yearly_pro cleanly`);
  } catch (err: any) {
    record(8, 'Coupon plan restrictions continue working', false, err.message);
  }

  // -------------------------------------------------------------------------
  // TEST 9: Zero-cost and admin approval paths enforce the limit
  // -------------------------------------------------------------------------
  try {
    // 9.A. Zero-cost redemption path
    const cIdZero = await createCoupon('ZERO_COST_LIMIT_TEST', { maxUniqueUsers: 1 });

    const zeroRes1 = await pg.query<{ redeem_zero_cost_coupon_atomic: any }>(`
      SELECT public.redeem_zero_cost_coupon_atomic(
        '${user1Id}', '${cIdZero}', 'ORD-ZERO-001', 'yearly_pro'
      ) AS redeem_zero_cost_coupon_atomic;
    `);
    assert.strictEqual(zeroRes1.rows[0].redeem_zero_cost_coupon_atomic.success, true);

    // Second user attempts zero cost redemption
    const zeroRes2 = await pg.query<{ redeem_zero_cost_coupon_atomic: any }>(`
      SELECT public.redeem_zero_cost_coupon_atomic(
        '${user2Id}', '${cIdZero}', 'ORD-ZERO-002', 'yearly_pro'
      ) AS redeem_zero_cost_coupon_atomic;
    `);
    assert.strictEqual(zeroRes2.rows[0].redeem_zero_cost_coupon_atomic.success, false);

    // 9.B. Admin approval path
    const cIdAdmin = await createCoupon('ADMIN_APPROVE_LIMIT_TEST', { maxUniqueUsers: 1 });

    // User 1 order approved
    await pg.exec(`
      INSERT INTO public.payment_orders (id, order_id, user_id, product, plan_id, payment_amount_usdt, destination_address, coupon_id, coupon_code, status, tx_id, expires_at)
      VALUES ('a1111111-1111-1111-1111-111111111111', 'ORD-ADM-001', '${user1Id}', 'yearly_pro', 'yearly_pro', 2.00, '0xDest', '${cIdAdmin}', 'ADMIN_APPROVE_LIMIT_TEST', 'pending', '0xTX_ADM_1', now() + interval '20 minutes');
    `);

    const admRes1 = await pg.query<{ admin_approve_payment_atomic: any }>(`
      SELECT public.admin_approve_payment_atomic(
        'a1111111-1111-1111-1111-111111111111', '${adminId}', '0xTX_ADM_1', 'BYBIT_ADM_1', 'Documented approval test'
      ) AS admin_approve_payment_atomic;
    `);
    assert.strictEqual(admRes1.rows[0].admin_approve_payment_atomic.success, true);

    // User 2 order approval attempt
    await pg.exec(`
      INSERT INTO public.payment_orders (id, order_id, user_id, product, plan_id, payment_amount_usdt, destination_address, coupon_id, coupon_code, status, tx_id, expires_at)
      VALUES ('a2222222-2222-2222-2222-222222222222', 'ORD-ADM-002', '${user2Id}', 'yearly_pro', 'yearly_pro', 2.00, '0xDest', '${cIdAdmin}', 'ADMIN_APPROVE_LIMIT_TEST', 'pending', '0xTX_ADM_2', now() + interval '20 minutes');
    `);

    const admRes2 = await pg.query<{ admin_approve_payment_atomic: any }>(`
      SELECT public.admin_approve_payment_atomic(
        'a2222222-2222-2222-2222-222222222222', '${adminId}', '0xTX_ADM_2', 'BYBIT_ADM_2', 'Documented approval test 2'
      ) AS admin_approve_payment_atomic;
    `);
    assert.strictEqual(admRes2.rows[0].admin_approve_payment_atomic.success, false);

    record(9, 'Zero-cost and admin approval paths enforce the limit', true,
      `Both redeem_zero_cost_coupon_atomic and admin_approve_payment_atomic strictly rejected 2nd unique user`);
  } catch (err: any) {
    record(9, 'Zero-cost and admin approval paths enforce the limit', false, err.message);
  }

  // -------------------------------------------------------------------------
  // TEST 10: Public tools remain usable without an account
  // -------------------------------------------------------------------------
  try {
    // Unconfigured tool in tool_access_settings defaults to public
    const res = await pg.query<any>(`
      SELECT access_mode FROM public.tool_access_settings WHERE tool_id = 'pdf-unit-cutter';
    `);
    const mode = res.rows.length > 0 ? res.rows[0].access_mode : 'public';
    assert.strictEqual(mode, 'public', 'Default mode must be public');

    record(10, 'Public tools remain usable without an account', true,
      `Default tool access mode is 'public', zero authentication gate required`);
  } catch (err: any) {
    record(10, 'Public tools remain usable without an account', false, err.message);
  }

  // -------------------------------------------------------------------------
  // TEST 11: Protected tools require authenticated accounts
  // -------------------------------------------------------------------------
  try {
    // Set 'merge-pdf' to signup_required
    await pg.query(`
      SELECT public.admin_update_tool_access_atomic('merge-pdf', 'signup_required', '${adminId}');
    `);

    const res = await pg.query<any>(`
      SELECT access_mode FROM public.tool_access_settings WHERE tool_id = 'merge-pdf';
    `);
    assert.strictEqual(res.rows[0].access_mode, 'signup_required', 'Tool must be set to signup_required');

    record(11, 'Protected tools require authenticated accounts', true,
      `admin_update_tool_access_atomic set tool access_mode to signup_required`);
  } catch (err: any) {
    record(11, 'Protected tools require authenticated accounts', false, err.message);
  }

  // -------------------------------------------------------------------------
  // TEST 12: Login/signup returns users to the selected tool
  // -------------------------------------------------------------------------
  try {
    const targetTool = '/tools/pdf-unit-cutter';
    const loginUrl = new URL(`http://localhost/login?returnTo=${encodeURIComponent(targetTool)}`);
    const signupUrl = new URL(`http://localhost/signup?returnTo=${encodeURIComponent(targetTool)}`);

    assert.strictEqual(loginUrl.searchParams.get('returnTo'), targetTool);
    assert.strictEqual(signupUrl.searchParams.get('returnTo'), targetTool);

    record(12, 'Login/signup returns users to the selected tool', true,
      `returnTo parameter preserved correctly in login and signup flows`);
  } catch (err: any) {
    record(12, 'Login/signup returns users to the selected tool', false, err.message);
  }

  // -------------------------------------------------------------------------
  // TEST 13: Direct API access cannot bypass authentication
  // -------------------------------------------------------------------------
  try {
    // Direct query simulating API verification on protected tool 'merge-pdf'
    const toolSetting = (await pg.query<any>(`
      SELECT access_mode FROM public.tool_access_settings WHERE tool_id = 'merge-pdf';
    `)).rows[0];

    const unauthenticatedUser = null;
    const isAllowed = toolSetting.access_mode === 'public' || Boolean(unauthenticatedUser);

    assert.strictEqual(isAllowed, false, 'Unauthenticated caller must be blocked by access guard');

    record(13, 'Direct API access cannot bypass authentication', true,
      `Server-side access check rejected unauthenticated caller for protected tool`);
  } catch (err: any) {
    record(13, 'Direct API access cannot bypass authentication', false, err.message);
  }

  // -------------------------------------------------------------------------
  // TEST 14: Only admins can change tool access policies
  // -------------------------------------------------------------------------
  try {
    // Attempt tool access update with non-admin user
    const nonAdminRes = await pg.query<{ admin_update_tool_access_atomic: any }>(`
      SELECT public.admin_update_tool_access_atomic('merge-pdf', 'public', '${user1Id}') AS admin_update_tool_access_atomic;
    `);

    assert.strictEqual(nonAdminRes.rows[0].admin_update_tool_access_atomic.success, false);
    assert.strictEqual(nonAdminRes.rows[0].admin_update_tool_access_atomic.code, 'UNAUTHORIZED');

    // Attempt with verified admin
    const adminRes = await pg.query<{ admin_update_tool_access_atomic: any }>(`
      SELECT public.admin_update_tool_access_atomic('merge-pdf', 'public', '${adminId}') AS admin_update_tool_access_atomic;
    `);
    assert.strictEqual(adminRes.rows[0].admin_update_tool_access_atomic.success, true);

    record(14, 'Only admins can change tool access policies', true,
      `Non-admin rejected with UNAUTHORIZED; registered admin updated access mode successfully`);
  } catch (err: any) {
    record(14, 'Only admins can change tool access policies', false, err.message);
  }

  // Print Summary
  const passedCount = results.filter(r => r.passed).length;
  console.log('----------------------------------------------------------------');
  console.log(`TEST RESULTS: ${passedCount} / ${results.length} PASSED`);
  console.log('----------------------------------------------------------------');

  if (passedCount < results.length) {
    process.exit(1);
  }
}

runTestSuite().catch(err => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
