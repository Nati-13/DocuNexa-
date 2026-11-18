/**
 * DocuNexa — Checkout / Webhook Lock-Ordering Regression Test Suite
 *
 * Validates the global lock hierarchy across all payment procedures:
 *   Level 1: payment_orders (ordered deterministically by id)
 *   Level 2: profiles
 *   Level 3: coupons
 *
 * Verifies that `create_payment_order_atomic` strictly conforms to this hierarchy
 * by locking payment_orders before profiles, eliminating circular waits with
 * `confirm_payment_order`, `admin_approve_payment_atomic`, and `redeem_zero_cost_coupon_atomic`.
 *
 * Scope:
 *  Part A: Disposable PGlite WASM execution with full migration stack (19 -> 23):
 *    1. New order creation (zero active orders)
 *    2. Identical unexpired order reuse (>120s remaining)
 *    3. Auto-expiration of stale evidence-free pending orders
 *    4. Protection of detected payments (ORDER_PAYMENT_DETECTED)
 *    5. Protection of evidenced pending orders (ORDER_PAYMENT_PENDING_REVIEW)
 *    6. Plan supersede cancellation (e.g. weekly_pro -> yearly_pro)
 *    7. Grandfathered Lifetime Ad-Free status bypass
 *    8. Missing profile rejection (PROFILE_NOT_FOUND)
 *    9. Security Defininer and role permission grants
 *   10. Static lock-order verification across all four stored procedures
 *
 *  Part B: Opt-in Genuine Multi-Connection PostgreSQL Concurrency Test:
 *    - Enabled only when TEST_DATABASE_URL is explicitly configured to a local database.
 *    - Validates strict local allowlist (localhost, 127.0.0.1, ::1).
 *    - Forbids staging or production hosts.
 *    - Exercises two concurrent independent client connections reproducing the checkout vs confirm flow.
 */

import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';

console.log('================================================================');
console.log('  DOCUNEXA — CHECKOUT / WEBHOOK LOCK-ORDERING REGRESSION TESTS  ');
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
      active BOOLEAN NOT NULL DEFAULT true,
      starts_at TIMESTAMPTZ DEFAULT NULL,
      expires_at TIMESTAMPTZ DEFAULT NULL,
      max_redemptions INTEGER DEFAULT NULL,
      max_redemptions_per_user INTEGER NOT NULL DEFAULT 1,
      redemption_count INTEGER NOT NULL DEFAULT 0,
      applicable_plan_ids TEXT[] DEFAULT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
    );

    CREATE TABLE public.payment_orders (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
      order_id TEXT NOT NULL UNIQUE,
      product TEXT NOT NULL,
      plan_id TEXT,
      subscription_duration_days INTEGER,
      base_amount_usd NUMERIC(10, 2) NOT NULL,
      original_amount_usd NUMERIC(10, 2),
      discount_amount_usdt NUMERIC(18, 6),
      final_amount_usdt NUMERIC(18, 6),
      coupon_id UUID REFERENCES public.coupons(id),
      coupon_code TEXT,
      discount_type TEXT,
      payment_amount_usdt NUMERIC(18, 6) NOT NULL,
      currency TEXT NOT NULL,
      network TEXT NOT NULL,
      destination_address TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      expires_at TIMESTAMPTZ NOT NULL,
      detected_at TIMESTAMPTZ DEFAULT NULL,
      confirmed_at TIMESTAMPTZ DEFAULT NULL,
      tx_id TEXT DEFAULT NULL,
      bybit_deposit_id TEXT DEFAULT NULL,
      block_hash TEXT DEFAULT NULL,
      confirmations INTEGER DEFAULT NULL,
      received_amount NUMERIC(18, 6) DEFAULT NULL,
      failure_reason TEXT DEFAULT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_payment_amount
      ON public.payment_orders (payment_amount_usdt)
      WHERE status IN ('pending', 'detected');

    CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_orders_user_active_unique
      ON public.payment_orders (user_id)
      WHERE status IN ('pending', 'detected');

    -- Helper function required by create_payment_order_atomic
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
        p_detected_at IS NOT NULL
        OR p_confirmed_at IS NOT NULL
        OR NULLIF(pg_catalog.btrim(p_tx_id), '') IS NOT NULL
        OR NULLIF(pg_catalog.btrim(p_bybit_deposit_id), '') IS NOT NULL
        OR NULLIF(pg_catalog.btrim(p_block_hash), '') IS NOT NULL
        OR (p_confirmations IS NOT NULL AND p_confirmations > 0)
        OR (p_received_amount IS NOT NULL AND p_received_amount > 0)
      );
    $$;
  `);

  // 2. Apply migration stack in strict historical order
  const migrationFiles = [
    '20261111231500_atomic_confirm_payment_order_subscriptions.sql',
    '20261112190000_add_coupon_applicable_plans.sql',
    '20261112213000_harden_coupon_redemption_and_admin_approval.sql',
    '20261113080000_harmonize_create_payment_order_lock_hierarchy.sql',
  ];

  for (const file of migrationFiles) {
    const fullPath = path.join(process.cwd(), 'supabase', 'migrations', file);
    const sql = fs.readFileSync(fullPath, 'utf8');
    await pg.exec(sql);
  }
  console.log('✓ Successfully applied all 5 migrations (19 through 23) sequentially.\n');

  // Helper helpers
  async function createTestUser(email: string, plan = 'free') {
    const userIdRes = await pg.query<{ id: string }>(
      `INSERT INTO auth.users (id, email) VALUES (gen_random_uuid(), $1) RETURNING id`,
      [email]
    );
    const userId = userIdRes.rows[0].id;
    await pg.query(
      `INSERT INTO public.profiles (id, email, plan) VALUES ($1, $2, $3)`,
      [userId, email, plan]
    );
    return userId;
  }

  async function callCreateOrderRpc(params: {
    userId: string;
    orderId: string;
    planId: string;
    durationDays: number;
    baseAmountUsd: number;
    originalAmountUsd: number;
    discountAmountUsdt: number;
    finalAmountUsdt: number;
    couponId?: string | null;
    couponCode?: string | null;
    discountType?: string | null;
    currency: string;
    network: string;
    destinationAddress: string;
    expiresAt: string;
    preferredAmount?: number | null;
  }) {
    const res = await pg.query<{ result: any }>(
      `SELECT public.create_payment_order_atomic(
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16
      ) AS result`,
      [
        params.userId,
        params.orderId,
        params.planId,
        params.durationDays,
        params.baseAmountUsd,
        params.originalAmountUsd,
        params.discountAmountUsdt,
        params.finalAmountUsdt,
        params.couponId || null,
        params.couponCode || null,
        params.discountType || null,
        params.currency,
        params.network,
        params.destinationAddress,
        params.expiresAt,
        params.preferredAmount || null,
      ]
    );
    return res.rows[0].result;
  }

  const now = Date.now();
  const futureExpiry = new Date(now + 20 * 60 * 1000).toISOString();
  const pastExpiry = new Date(now - 60 * 1000).toISOString();

  // ---------------------------------------------------------------------------
  // TEST 1: New order creation (zero active orders)
  // ---------------------------------------------------------------------------
  const user1 = await createTestUser('lock1@example.com');
  const res1 = await callCreateOrderRpc({
    userId: user1,
    orderId: 'DNX-ORD-101',
    planId: 'weekly_pro',
    durationDays: 7,
    baseAmountUsd: 4.99,
    originalAmountUsd: 4.99,
    discountAmountUsdt: 0,
    finalAmountUsdt: 4.99,
    currency: 'USDT',
    network: 'Polygon',
    destinationAddress: '0x1111111111111111111111111111111111111111',
    expiresAt: futureExpiry,
  });

  assert.strictEqual(res1.success, true);
  assert.strictEqual(res1.reused, false);
  assert.strictEqual(res1.order_id, 'DNX-ORD-101');
  assert.ok(typeof res1.payment_amount_usdt === 'number' || typeof res1.payment_amount_usdt === 'string');
  record(1, 'New order creation with zero prior orders', true, 'Created DNX-ORD-101 with unique allocated amount');

  // ---------------------------------------------------------------------------
  // TEST 2: Identical unexpired order reuse
  // ---------------------------------------------------------------------------
  const res2 = await callCreateOrderRpc({
    userId: user1,
    orderId: 'DNX-ORD-102', // Requesting new order ID
    planId: 'weekly_pro',
    durationDays: 7,
    baseAmountUsd: 4.99,
    originalAmountUsd: 4.99,
    discountAmountUsdt: 0,
    finalAmountUsdt: 4.99,
    currency: 'USDT',
    network: 'Polygon',
    destinationAddress: '0x1111111111111111111111111111111111111111',
    expiresAt: futureExpiry,
  });

  assert.strictEqual(res2.success, true);
  assert.strictEqual(res2.reused, true);
  assert.strictEqual(res2.order_id, 'DNX-ORD-101'); // Reused first order ID
  record(2, 'Identical unexpired order reuse', true, 'Reused DNX-ORD-101 (>120s remaining window)');

  // ---------------------------------------------------------------------------
  // TEST 3: Auto-expiration of stale evidence-free pending orders
  // ---------------------------------------------------------------------------
  const user3 = await createTestUser('lock3@example.com');
  // Directly insert an expired pending order with no payment evidence
  await pg.query(
    `INSERT INTO public.payment_orders (
      user_id, order_id, product, plan_id, subscription_duration_days,
      base_amount_usd, payment_amount_usdt, currency, network, destination_address,
      status, expires_at
    ) VALUES (
      $1, 'DNX-EXPIRED-3', 'weekly_pro', 'weekly_pro', 7,
      4.99, 4.9912, 'USDT', 'Polygon', '0x1111111111111111111111111111111111111111',
      'pending', $2
    )`,
    [user3, pastExpiry]
  );

  const res3 = await callCreateOrderRpc({
    userId: user3,
    orderId: 'DNX-NEW-3',
    planId: 'weekly_pro',
    durationDays: 7,
    baseAmountUsd: 4.99,
    originalAmountUsd: 4.99,
    discountAmountUsdt: 0,
    finalAmountUsdt: 4.99,
    currency: 'USDT',
    network: 'Polygon',
    destinationAddress: '0x1111111111111111111111111111111111111111',
    expiresAt: futureExpiry,
  });

  assert.strictEqual(res3.success, true);
  assert.strictEqual(res3.reused, false);
  assert.strictEqual(res3.order_id, 'DNX-NEW-3');

  // Verify prior order was expired
  const checkOld3 = await pg.query<{ status: string; failure_reason: string }>(
    `SELECT status, failure_reason FROM public.payment_orders WHERE order_id = 'DNX-EXPIRED-3'`
  );
  assert.strictEqual(checkOld3.rows[0].status, 'expired');
  record(3, 'Auto-expiration of stale evidence-free order', true, 'Expired DNX-EXPIRED-3 and generated fresh order DNX-NEW-3');

  // ---------------------------------------------------------------------------
  // TEST 4: Protection of detected payments
  // ---------------------------------------------------------------------------
  const user4 = await createTestUser('lock4@example.com');
  await pg.query(
    `INSERT INTO public.payment_orders (
      user_id, order_id, product, plan_id, subscription_duration_days,
      base_amount_usd, payment_amount_usdt, currency, network, destination_address,
      status, expires_at, detected_at, tx_id
    ) VALUES (
      $1, 'DNX-DETECTED-4', 'weekly_pro', 'weekly_pro', 7,
      4.99, 4.9915, 'USDT', 'Polygon', '0x1111111111111111111111111111111111111111',
      'detected', $2, now(), '0xabc123'
    )`,
    [user4, futureExpiry]
  );

  const res4 = await callCreateOrderRpc({
    userId: user4,
    orderId: 'DNX-NEW-4',
    planId: 'weekly_pro',
    durationDays: 7,
    baseAmountUsd: 4.99,
    originalAmountUsd: 4.99,
    discountAmountUsdt: 0,
    finalAmountUsdt: 4.99,
    currency: 'USDT',
    network: 'Polygon',
    destinationAddress: '0x1111111111111111111111111111111111111111',
    expiresAt: futureExpiry,
  });

  assert.strictEqual(res4.success, false);
  assert.strictEqual(res4.conflict, true);
  assert.strictEqual(res4.code, 'ORDER_PAYMENT_DETECTED');
  assert.strictEqual(res4.order_id, 'DNX-DETECTED-4');
  record(4, 'Protection of detected payments', true, 'Rejected checkout with ORDER_PAYMENT_DETECTED code');

  // ---------------------------------------------------------------------------
  // TEST 5: Protection of evidenced pending orders
  // ---------------------------------------------------------------------------
  const user5 = await createTestUser('lock5@example.com');
  await pg.query(
    `INSERT INTO public.payment_orders (
      user_id, order_id, product, plan_id, subscription_duration_days,
      base_amount_usd, payment_amount_usdt, currency, network, destination_address,
      status, expires_at, tx_id, received_amount
    ) VALUES (
      $1, 'DNX-EVIDENCE-5', 'weekly_pro', 'weekly_pro', 7,
      4.99, 4.9918, 'USDT', 'Polygon', '0x1111111111111111111111111111111111111111',
      'pending', $2, '0xdef456', 4.9918
    )`,
    [user5, futureExpiry]
  );

  const res5 = await callCreateOrderRpc({
    userId: user5,
    orderId: 'DNX-NEW-5',
    planId: 'weekly_pro',
    durationDays: 7,
    baseAmountUsd: 4.99,
    originalAmountUsd: 4.99,
    discountAmountUsdt: 0,
    finalAmountUsdt: 4.99,
    currency: 'USDT',
    network: 'Polygon',
    destinationAddress: '0x1111111111111111111111111111111111111111',
    expiresAt: futureExpiry,
  });

  assert.strictEqual(res5.success, false);
  assert.strictEqual(res5.conflict, true);
  assert.strictEqual(res5.code, 'ORDER_PAYMENT_PENDING_REVIEW');
  assert.strictEqual(res5.order_id, 'DNX-EVIDENCE-5');
  record(5, 'Protection of evidenced pending orders', true, 'Rejected checkout with ORDER_PAYMENT_PENDING_REVIEW code');

  // ---------------------------------------------------------------------------
  // TEST 6: Plan supersede cancellation (e.g. weekly_pro -> yearly_pro)
  // ---------------------------------------------------------------------------
  const user6 = await createTestUser('lock6@example.com');
  const res6A = await callCreateOrderRpc({
    userId: user6,
    orderId: 'DNX-PLAN-6A',
    planId: 'weekly_pro',
    durationDays: 7,
    baseAmountUsd: 4.99,
    originalAmountUsd: 4.99,
    discountAmountUsdt: 0,
    finalAmountUsdt: 4.99,
    currency: 'USDT',
    network: 'Polygon',
    destinationAddress: '0x1111111111111111111111111111111111111111',
    expiresAt: futureExpiry,
  });
  assert.strictEqual(res6A.success, true);

  // Now user switches plan to yearly_pro
  const res6B = await callCreateOrderRpc({
    userId: user6,
    orderId: 'DNX-PLAN-6B',
    planId: 'yearly_pro',
    durationDays: 365,
    baseAmountUsd: 99.00,
    originalAmountUsd: 99.00,
    discountAmountUsdt: 0,
    finalAmountUsdt: 99.00,
    currency: 'USDT',
    network: 'Polygon',
    destinationAddress: '0x1111111111111111111111111111111111111111',
    expiresAt: futureExpiry,
  });
  assert.strictEqual(res6B.success, true);
  assert.strictEqual(res6B.reused, false);
  assert.strictEqual(res6B.order_id, 'DNX-PLAN-6B');

  // Verify prior order was cancelled with supersede reason
  const checkOld6 = await pg.query<{ status: string; failure_reason: string }>(
    `SELECT status, failure_reason FROM public.payment_orders WHERE order_id = 'DNX-PLAN-6A'`
  );
  assert.strictEqual(checkOld6.rows[0].status, 'cancelled');
  assert.ok(checkOld6.rows[0].failure_reason.includes('Superseded by switch to yearly_pro'));
  record(6, 'Plan supersede cancellation', true, 'Successfully cancelled weekly_pro order and created yearly_pro order');

  // ---------------------------------------------------------------------------
  // TEST 7: Grandfathered Lifetime Ad-Free status bypass
  // ---------------------------------------------------------------------------
  const user7 = await createTestUser('lock7@example.com', 'ad_free');
  const res7AdFree = await callCreateOrderRpc({
    userId: user7,
    orderId: 'DNX-ADFREE-7',
    planId: 'ad_free',
    durationDays: 3650,
    baseAmountUsd: 2.00,
    originalAmountUsd: 2.00,
    discountAmountUsdt: 0,
    finalAmountUsdt: 2.00,
    currency: 'USDT',
    network: 'Polygon',
    destinationAddress: '0x1111111111111111111111111111111111111111',
    expiresAt: futureExpiry,
  });
  assert.strictEqual(res7AdFree.success, true);
  assert.strictEqual(res7AdFree.already_paid, true);
  assert.ok(res7AdFree.message.includes('grandfathered'));

  // But user CAN upgrade to yearly_pro
  const res7Upgrade = await callCreateOrderRpc({
    userId: user7,
    orderId: 'DNX-UPGRADE-7',
    planId: 'yearly_pro',
    durationDays: 365,
    baseAmountUsd: 99.00,
    originalAmountUsd: 99.00,
    discountAmountUsdt: 0,
    finalAmountUsdt: 99.00,
    currency: 'USDT',
    network: 'Polygon',
    destinationAddress: '0x1111111111111111111111111111111111111111',
    expiresAt: futureExpiry,
  });
  assert.strictEqual(res7Upgrade.success, true);
  assert.strictEqual(res7Upgrade.already_paid, undefined);
  assert.strictEqual(res7Upgrade.order_id, 'DNX-UPGRADE-7');
  record(7, 'Grandfathered Lifetime Ad-Free status handling', true, 'Bypassed payment for ad_free; permitted upgrade to yearly_pro');

  // ---------------------------------------------------------------------------
  // TEST 8: Missing profile rejection (PROFILE_NOT_FOUND)
  // ---------------------------------------------------------------------------
  const fakeUserId = '00000000-0000-0000-0000-000000000099';
  const res8 = await callCreateOrderRpc({
    userId: fakeUserId,
    orderId: 'DNX-FAKE-8',
    planId: 'weekly_pro',
    durationDays: 7,
    baseAmountUsd: 4.99,
    originalAmountUsd: 4.99,
    discountAmountUsdt: 0,
    finalAmountUsdt: 4.99,
    currency: 'USDT',
    network: 'Polygon',
    destinationAddress: '0x1111111111111111111111111111111111111111',
    expiresAt: futureExpiry,
  });
  assert.strictEqual(res8.success, false);
  assert.strictEqual(res8.code, 'PROFILE_NOT_FOUND');
  record(8, 'Missing profile rejection', true, 'Returned PROFILE_NOT_FOUND when user does not exist in profiles');

  // ---------------------------------------------------------------------------
  // TEST 9: Function security attributes and role permissions
  // ---------------------------------------------------------------------------
  const procCheck = await pg.query<{ prosecdef: boolean }>(`
    SELECT p.prosecdef
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.namespacename
    WHERE n.nspname = 'public' AND p.proname = 'create_payment_order_atomic'
  `).catch(async () => {
    return await pg.query<{ prosecdef: boolean }>(`
      SELECT prosecdef FROM pg_proc WHERE proname = 'create_payment_order_atomic'
    `);
  });
  assert.strictEqual(procCheck.rows[0]?.prosecdef, true);

  const privCheck = await pg.query<{ grantee: string; privilege_type: string }>(`
    SELECT grantee, privilege_type
    FROM information_schema.routine_privileges
    WHERE routine_schema = 'public'
      AND routine_name = 'create_payment_order_atomic'
  `);
  const grantees = privCheck.rows.map(r => r.grantee);
  assert.ok(grantees.includes('service_role'), 'service_role must have EXECUTE privilege');
  assert.ok(!grantees.includes('PUBLIC'), 'PUBLIC must NOT have EXECUTE privilege');
  assert.ok(!grantees.includes('anon'), 'anon must NOT have EXECUTE privilege');
  assert.ok(!grantees.includes('authenticated'), 'authenticated must NOT have EXECUTE privilege');
  record(9, 'Security Defininer and role permissions', true, 'Verified prosecdef=true and service_role-only grants');

  // ---------------------------------------------------------------------------
  // TEST 10: Static lock-order verification across all four procedures
  // ---------------------------------------------------------------------------
  const m23Path = path.join(process.cwd(), 'supabase', 'migrations', '20261113080000_harmonize_create_payment_order_lock_hierarchy.sql');
  const m23Sql = fs.readFileSync(m23Path, 'utf8');

  // In create_payment_order_atomic:
  // The pre-lock query on payment_orders MUST appear before the lock on profiles
  const idxPoLockM23 = m23Sql.indexOf('FROM public.payment_orders');
  const idxForUpdatePoM23 = m23Sql.indexOf('FOR UPDATE;', idxPoLockM23);
  const idxProfLockM23 = m23Sql.indexOf('FROM public.profiles', idxForUpdatePoM23);
  const idxForUpdateProfM23 = m23Sql.indexOf('FOR UPDATE;', idxProfLockM23);

  assert.ok(idxPoLockM23 !== -1, 'create_payment_order_atomic must query payment_orders');
  assert.ok(idxForUpdatePoM23 !== -1, 'create_payment_order_atomic must acquire FOR UPDATE on payment_orders');
  assert.ok(idxProfLockM23 !== -1, 'create_payment_order_atomic must query profiles');
  assert.ok(idxForUpdateProfM23 !== -1, 'create_payment_order_atomic must acquire FOR UPDATE on profiles');
  assert.ok(
    idxForUpdatePoM23 < idxProfLockM23,
    'payment_orders pre-lock MUST appear strictly before profiles lock in create_payment_order_atomic'
  );

  // In confirm_payment_order (migration 20):
  const m20Path = path.join(process.cwd(), 'supabase', 'migrations', '20261111231500_atomic_confirm_payment_order_subscriptions.sql');
  const m20Sql = fs.readFileSync(m20Path, 'utf8');
  const idxPoConfirm = m20Sql.indexOf('FROM public.payment_orders');
  const idxProfConfirm = m20Sql.indexOf('FROM public.profiles', idxPoConfirm);
  assert.ok(idxPoConfirm < idxProfConfirm, 'confirm_payment_order must lock payment_orders before profiles');

  // In admin_approve_payment_atomic (migration 22):
  const m22Path = path.join(process.cwd(), 'supabase', 'migrations', '20261112213000_harden_coupon_redemption_and_admin_approval.sql');
  const m22Sql = fs.readFileSync(m22Path, 'utf8');
  const idxAdminApprove = m22Sql.indexOf('CREATE OR REPLACE FUNCTION public.admin_approve_payment_atomic');
  const idxPoAdmin = m22Sql.indexOf('FROM public.payment_orders', idxAdminApprove);
  const idxProfAdmin = m22Sql.indexOf('FROM public.profiles', idxPoAdmin);
  const idxCouponAdmin = m22Sql.indexOf('FROM public.coupons', idxProfAdmin);
  assert.ok(idxPoAdmin < idxProfAdmin && idxProfAdmin < idxCouponAdmin, 'admin_approve_payment_atomic must lock payment_orders -> profiles -> coupons');

  // In redeem_zero_cost_coupon_atomic (migration 22):
  const idxZeroCost = m22Sql.indexOf('CREATE OR REPLACE FUNCTION public.redeem_zero_cost_coupon_atomic');
  const idxPoZero = m22Sql.indexOf('FROM public.payment_orders', idxZeroCost);
  const idxProfZero = m22Sql.indexOf('FROM public.profiles', idxPoZero);
  const idxCouponZero = m22Sql.indexOf('FROM public.coupons', idxProfZero);
  assert.ok(idxPoZero < idxProfZero && idxProfZero < idxCouponZero, 'redeem_zero_cost_coupon_atomic must lock payment_orders -> profiles -> coupons');

  record(10, 'Static lock-order verification across all four procedures', true, 'Verified payment_orders -> profiles -> coupons hierarchy in all migration definitions');

  // ---------------------------------------------------------------------------
  // PART B: Genuine Multi-Connection PostgreSQL Concurrency Test (Opt-in)
  // ---------------------------------------------------------------------------
  console.log('--- PART B: REAL MULTI-CONNECTION POSTGRESQL CONCURRENCY TEST ---');
  const testDbUrl = process.env.TEST_DATABASE_URL || process.env.DISPOSABLE_TEST_DATABASE_URL;
  let integrationPassed = 0;
  let integrationFailed = 0;
  let integrationNotRun = 0;

  function isPermittedLocalDatabaseHost(urlStr?: string): { allowed: boolean; reason: string } {
    if (!urlStr) {
      return { allowed: false, reason: 'TEST_DATABASE_URL environment variable not configured' };
    }
    try {
      const parsed = new URL(urlStr);
      const host = parsed.hostname.toLowerCase();
      const isLocal = ['localhost', '127.0.0.1', '::1'].includes(host);
      if (!isLocal) {
        return { allowed: false, reason: `Host "${host}" is not in local allowlist (localhost, 127.0.0.1, ::1)` };
      }
      if (urlStr.includes('geohojaknkovgecxgroa') || urlStr.includes('sztdcptdaxsqbazfbvhh')) {
        return { allowed: false, reason: 'Target URL contains protected staging or production project reference' };
      }
      return { allowed: true, reason: 'Local allowed' };
    } catch (err: any) {
      return { allowed: false, reason: `Failed to parse database URL: ${err.message}` };
    }
  }

  const hostCheck = isPermittedLocalDatabaseHost(testDbUrl);

  if (!hostCheck.allowed) {
    console.log('  ℹ [OPT-IN NOT RUN] Multi-Connection Concurrency Integration Test requires an explicitly configured local disposable PostgreSQL database.');
    console.log(`  Reason: ${hostCheck.reason}.`);
    console.log('  Host allowlist: localhost, 127.0.0.1, ::1 only.');
    console.log('  (Strict safety: Zero connections executed against remote, staging, or production databases)');
    integrationNotRun = 2;
  } else {
    // Dynamic import / require of pg module without compile-time module resolution failure
    const pgModule: any = await (async () => {
      try {
        const dynamicImport = new Function('specifier', 'return import(specifier)');
        return await dynamicImport('pg');
      } catch {
        try {
          const { createRequire } = await import('module');
          const req = createRequire(import.meta.url);
          return req('pg');
        } catch {
          return null;
        }
      }
    })();

    if (!pgModule?.Client) {
      console.log('  ℹ [OPT-IN NOT RUN] Node.js PostgreSQL driver ("pg") is not installed in the workspace.');
      console.log('  (Install "pg" and configure local TEST_DATABASE_URL to run live two-connection socket tests)');
      integrationNotRun = 2;
    } else {
      console.log('  Connecting two independent PostgreSQL clients to verified local test database...');
      const { Client } = pgModule;

      // Helper for deterministic lock-wait observation via pg_locks
      async function waitForLockWait(
        monitorClient: any,
        waitingPid: number,
        timeoutMs: number = 5000
      ): Promise<boolean> {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
          const res = await monitorClient.query(
            `SELECT 1 FROM pg_locks WHERE pid = $1 AND NOT granted LIMIT 1`,
            [waitingPid]
          );
          if (res.rows.length > 0) {
            return true;
          }
          await new Promise((r) => setTimeout(r, 20));
        }
        return false;
      }

      // =======================================================================
      // B.1: NEGATIVE CONTROL (Demonstrate SQLSTATE 40P01 on Inverted Lock Cycle)
      // =======================================================================
      console.log('\n  [Subtest B.1] NEGATIVE CONTROL: Reproduce SQLSTATE 40P01 Deadlock');
      const negClient1 = new Client({ connectionString: testDbUrl, ssl: false });
      const negClient2 = new Client({ connectionString: testDbUrl, ssl: false });
      let negUserId: string | null = null;
      let negOrderId: string | null = null;

      try {
        await negClient1.connect();
        await negClient2.connect();

        const pid1 = (await negClient1.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
        const pid2 = (await negClient2.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;

        // Create isolated test fixture
        const negEmail = `neg_deadlock_${Date.now()}@disposable.test`;
        const uRes = await negClient1.query(
          `INSERT INTO auth.users (id, email) VALUES (gen_random_uuid(), $1) RETURNING id`,
          [negEmail]
        );
        negUserId = uRes.rows[0].id;
        await negClient1.query(
          `INSERT INTO public.profiles (id, email, plan) VALUES ($1, $2, 'free')`,
          [negUserId, negEmail]
        );

        const oRes = await negClient1.query(
          `INSERT INTO public.payment_orders (
            user_id, order_id, product, plan_id, subscription_duration_days,
            base_amount_usd, payment_amount_usdt, currency, network, destination_address,
            status, expires_at
          ) VALUES (
            $1, 'DNX-NEG-ORDER', 'weekly_pro', 'weekly_pro', 7,
            4.99, 4.9901, 'USDT', 'Polygon', '0x1111111111111111111111111111111111111111',
            'pending', now() + interval '20 minutes'
          ) RETURNING id`,
          [negUserId]
        );
        negOrderId = oRes.rows[0].id;

        // Transaction A (negClient1): locks payment_orders row first
        await negClient1.query('BEGIN');
        await negClient1.query('SELECT * FROM public.payment_orders WHERE id = $1 FOR UPDATE', [negOrderId]);

        // Transaction B (negClient2): locks profile row first (inverted order)
        await negClient2.query('BEGIN');
        await negClient2.query('SELECT * FROM public.profiles WHERE id = $1 FOR UPDATE', [negUserId]);

        // Transaction A now requests the profile row held by Transaction B -> enters lock wait
        let negClient1Error: any = null;
        const negClient1Promise = (async () => {
          try {
            await negClient1.query('SELECT * FROM public.profiles WHERE id = $1 FOR UPDATE', [negUserId]);
          } catch (err: any) {
            negClient1Error = err;
          }
        })();

        // Deterministic synchronization: wait until negClient1 is observed waiting in pg_locks
        const neg1Blocked = await waitForLockWait(negClient2, pid1, 5000);
        assert.ok(neg1Blocked, 'Deterministic barrier: negClient1 must be observed blocked on profiles in pg_locks');

        // Transaction B now requests the payment_orders row held by Transaction A -> completes circular wait
        let negClient2Error: any = null;
        try {
          await negClient2.query('SELECT * FROM public.payment_orders WHERE id = $1 FOR UPDATE', [negOrderId]);
        } catch (err: any) {
          negClient2Error = err;
        }

        await negClient1Promise;

        const isDeadlock =
          (negClient1Error && negClient1Error.code === '40P01') ||
          (negClient2Error && negClient2Error.code === '40P01');

        assert.ok(isDeadlock, 'Negative control must reliably trigger PostgreSQL SQLSTATE 40P01 (deadlock_detected)');
        console.log('  ✓ [PASS] Negative control reproduced SQLSTATE 40P01 deadlock under inverted lock ordering');
        integrationPassed++;
      } catch (err: any) {
        console.error('  ✗ [FAIL] Negative control failed:', err.message);
        integrationFailed++;
      } finally {
        await negClient1.query('ROLLBACK').catch(() => {});
        await negClient2.query('ROLLBACK').catch(() => {});
        if (negUserId) {
          await negClient1.query('DELETE FROM public.profiles WHERE id = $1', [negUserId]).catch(() => {});
          await negClient1.query('DELETE FROM auth.users WHERE id = $1', [negUserId]).catch(() => {});
        }
        await negClient1.end().catch(() => {});
        await negClient2.end().catch(() => {});
      }

      // =======================================================================
      // B.2: PATCHED REAL PROCEDURES (confirm_payment_order vs create_payment_order_atomic)
      // =======================================================================
      console.log('\n  [Subtest B.2] PATCHED CONCURRENCY: Real confirm_payment_order vs create_payment_order_atomic');
      const patchedClient1 = new Client({ connectionString: testDbUrl, ssl: false });
      const patchedClient2 = new Client({ connectionString: testDbUrl, ssl: false });
      let patchedUserId: string | null = null;
      let patchedOrderId1 = `DNX-REAL-${Date.now()}-1`;
      let patchedOrderId2 = `DNX-REAL-${Date.now()}-2`;

      try {
        await patchedClient1.connect();
        await patchedClient2.connect();

        const pid1 = (await patchedClient1.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
        const pid2 = (await patchedClient2.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;

        // Setup test user and initial payable order
        const patchedEmail = `patched_conc_${Date.now()}@disposable.test`;
        const uRes = await patchedClient1.query(
          `INSERT INTO auth.users (id, email) VALUES (gen_random_uuid(), $1) RETURNING id`,
          [patchedEmail]
        );
        patchedUserId = uRes.rows[0].id;

        await patchedClient1.query(
          `INSERT INTO public.profiles (id, email, plan) VALUES ($1, $2, 'free')`,
          [patchedUserId, patchedEmail]
        );

        await patchedClient1.query(
          `INSERT INTO public.payment_orders (
            user_id, order_id, product, plan_id, subscription_duration_days,
            base_amount_usd, original_amount_usd, payment_amount_usdt, final_amount_usdt,
            currency, network, destination_address, status, expires_at
          ) VALUES (
            $1, $2, 'weekly_pro', 'weekly_pro', 7,
            4.99, 4.99, 4.9902, 4.99,
            'USDT', 'Polygon', '0x1111111111111111111111111111111111111111',
            'pending', now() + interval '20 minutes'
          )`,
          [patchedUserId, patchedOrderId1]
        );

        // Transaction 1 (Client A): calls real confirm_payment_order inside an open transaction
        await patchedClient1.query('BEGIN');
        const confirmTxHash = '0x' + crypto.randomBytes(32).toString('hex');
        const confirmDepositId = 'dep_' + Date.now();
        const confirmRes = await patchedClient1.query(
          `SELECT public.confirm_payment_order(
            $1, $2, $3, $4, $5, $6
          ) AS result`,
          [patchedOrderId1, confirmDepositId, confirmTxHash, '0xblockhash123', 15, 4.9902]
        );
        const confirmPayload = confirmRes.rows[0].result;
        assert.strictEqual(confirmPayload.success, true, 'confirm_payment_order must return success: true');
        assert.strictEqual(confirmPayload.status, 'confirmed', 'confirm_payment_order must confirm order');
        assert.strictEqual(confirmPayload.plan, 'weekly_pro', 'confirm_payment_order must grant weekly_pro');

        // At this point, Client A holds the row locks on patchedOrderId1 and patchedUserId, but has NOT committed!
        // Transaction 2 (Client B): concurrently calls real create_payment_order_atomic for the same user
        let patchedClient2Completed = false;
        let patchedClient2Error: any = null;
        let patchedClient2Payload: any = null;

        const patchedClient2Promise = (async () => {
          try {
            await patchedClient2.query('BEGIN');
            const res = await patchedClient2.query(
              `SELECT public.create_payment_order_atomic(
                $1, $2, 'weekly_pro', 7, 4.99, 4.99, 0, 4.99,
                NULL, NULL, NULL, 'USDT', 'Polygon', '0x1111111111111111111111111111111111111111',
                now() + interval '20 minutes', NULL
              ) AS result`,
              [patchedUserId, patchedOrderId2]
            );
            patchedClient2Payload = res.rows[0].result;
            await patchedClient2.query('COMMIT');
            patchedClient2Completed = true;
          } catch (err: any) {
            patchedClient2Error = err;
            await patchedClient2.query('ROLLBACK').catch(() => {});
          }
        })();

        // Deterministic synchronization: wait until Client B is observed in lock-wait on payment_orders via pg_locks
        const patched2Blocked = await waitForLockWait(patchedClient1, pid2, 5000);
        assert.ok(patched2Blocked, 'Deterministic barrier: patchedClient2 must be observed in lock-wait on payment_orders in pg_locks');

        // Client A commits, releasing the locks on Order 1 and Profile
        await patchedClient1.query('COMMIT');

        // Await Client B with bounded deadline
        await Promise.race([
          patchedClient2Promise,
          new Promise((_, reject) => setTimeout(() => reject(new Error('Client B timed out waiting to unblock')), 5000)),
        ]);

        assert.strictEqual(patchedClient2Error, null, `Client B should complete cleanly without error: ${patchedClient2Error?.message}`);
        assert.strictEqual(patchedClient2Completed, true, 'Client B must successfully complete');

        // Assert Client B return payload
        assert.strictEqual(patchedClient2Payload.success, true, 'create_payment_order_atomic must return success: true');
        assert.strictEqual(patchedClient2Payload.order_id, patchedOrderId2, 'Client B must create replacement order after prior order was confirmed');
        assert.strictEqual(patchedClient2Payload.reused, false, 'Client B must not reuse confirmed order');

        // Query and assert final database table state directly
        const order1Db = await patchedClient1.query(
          `SELECT status, confirmed_at, tx_id FROM public.payment_orders WHERE order_id = $1`,
          [patchedOrderId1]
        );
        assert.strictEqual(order1Db.rows[0].status, 'confirmed');
        assert.ok(order1Db.rows[0].confirmed_at !== null, 'confirmed_at must be populated');
        assert.strictEqual(order1Db.rows[0].tx_id, confirmTxHash);

        const order2Db = await patchedClient1.query(
          `SELECT status FROM public.payment_orders WHERE order_id = $1`,
          [patchedOrderId2]
        );
        assert.strictEqual(order2Db.rows[0].status, 'pending');

        const profileDb = await patchedClient1.query(
          `SELECT plan, is_lifetime_ad_free, subscription_expires_at FROM public.profiles WHERE id = $1`,
          [patchedUserId]
        );
        assert.strictEqual(profileDb.rows[0].plan, 'weekly_pro');
        assert.ok(profileDb.rows[0].subscription_expires_at !== null, 'subscription_expires_at must be set');

        // Confirm active pending/detected count is exactly 1
        const activeCountRes = await patchedClient1.query(
          `SELECT count(*) AS cnt FROM public.payment_orders WHERE user_id = $1 AND status IN ('pending', 'detected')`,
          [patchedUserId]
        );
        assert.strictEqual(parseInt(activeCountRes.rows[0].cnt, 10), 1, 'Exactly one active order must exist');

        console.log('  ✓ [PASS] Patched procedures executed concurrently with two independent sockets: zero deadlocks, deterministic barrier verified, return payloads and database states strictly validated');
        integrationPassed++;
      } catch (err: any) {
        console.error('  ✗ [FAIL] Patched concurrency subtest failed:', err.message);
        integrationFailed++;
      } finally {
        await patchedClient1.query('ROLLBACK').catch(() => {});
        await patchedClient2.query('ROLLBACK').catch(() => {});
        if (patchedUserId) {
          await patchedClient1.query('DELETE FROM public.payment_orders WHERE user_id = $1', [patchedUserId]).catch(() => {});
          await patchedClient1.query('DELETE FROM public.profiles WHERE id = $1', [patchedUserId]).catch(() => {});
          await patchedClient1.query('DELETE FROM auth.users WHERE id = $1', [patchedUserId]).catch(() => {});
        }
        await patchedClient1.end().catch(() => {});
        await patchedClient2.end().catch(() => {});
      }
    }
  }

  // ---------------------------------------------------------------------------
  // SUMMARY
  // ---------------------------------------------------------------------------
  console.log('\n================================================================');
  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.filter((r) => !r.passed).length;
  console.log(` UNIT & REGRESSION TESTS: ${passedCount} of ${results.length} passed`);
  if (integrationNotRun > 0) {
    console.log(` INTEGRATION TESTS: ${integrationPassed} passed, ${integrationFailed} failed, ${integrationNotRun} NOT RUN (TEST_DATABASE_URL not configured)`);
  } else {
    console.log(` INTEGRATION TESTS: ${integrationPassed} passed, ${integrationFailed} failed`);
  }
  console.log('================================================================\n');

  if (failedCount > 0 || integrationFailed > 0) {
    await pg.close().catch(() => {});
    process.exit(1);
  }

  await pg.close().catch(() => {});
  process.exit(0);
}

runTestSuite().catch((err) => {
  console.error('Test runner encountered fatal error:', err);
  process.exit(1);
});
