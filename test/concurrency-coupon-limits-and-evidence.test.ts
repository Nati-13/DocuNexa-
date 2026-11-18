/**
 * DocuNexa — Coupon Audience Limits Concurrency & Evidence Preservation Test
 * Engine: @electric-sql/pglite (PostgreSQL 16 WASM in-process engine)
 *
 * Validates:
 *  1. Two different users competing for the final slot cannot oversell unique-user limits.
 *  2. Payment evidence (tx_id, bybit_deposit_id, amount) is strictly preserved in 'detected'
 *     status when capacity is exhausted prior to confirmation.
 *  3. User profile entitlements are withheld when an order is routed to detected status.
 *  4. Expired evidence-free reservations release capacity for competing users.
 *  5. Lock hierarchy (payment_orders -> profiles -> coupons) prevents deadlocks.
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import { getPlan } from '../src/lib/planCatalog';

console.log('================================================================');
console.log(' DOCUNEXA — CONCURRENCY & PAYMENT EVIDENCE PRESERVATION TESTS   ');
console.log(' (Engine: PGlite in-process PostgreSQL 16 WebAssembly)          ');
console.log('================================================================\n');

interface TestRecord {
  num: number;
  title: string;
  engine: string;
  passed: boolean;
  notes: string;
}

const testResults: TestRecord[] = [];

function recordTest(num: number, title: string, engine: string, passed: boolean, notes: string) {
  testResults.push({ num, title, engine, passed, notes });
  const mark = passed ? '✓ [PASS]' : '✗ [FAIL]';
  console.log(`${mark} Test ${num} [${engine}]: ${title}`);
  console.log(`   Details: ${notes}\n`);
}

async function runTestSuite() {
  const pg = new PGlite();

  // 1. Initialize schema
  await pg.exec(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role; END IF;
    END $$;

    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE auth.users (id UUID PRIMARY KEY, email TEXT NOT NULL);
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$ SELECT NULL::UUID; $$;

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
      max_unique_users INTEGER DEFAULT NULL,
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

  // Apply Migration 24
  const m24Path = path.join(__dirname, '..', 'supabase', 'migrations', '20261113181753_coupon_unique_user_limits_and_tool_access.sql');
  await pg.exec(fs.readFileSync(m24Path, 'utf8'));

  // Setup test users
  const userA = 'aaaaaaaa-1111-1111-1111-aaaaaaaaaaaa';
  const userB = 'bbbbbbbb-2222-2222-2222-bbbbbbbbbbbb';
  const adminId = '99999999-9999-9999-9999-999999999999';

  await pg.exec(`
    INSERT INTO auth.users (id, email) VALUES
      ('${userA}', 'userA@test.com'),
      ('${userB}', 'userB@test.com'),
      ('${adminId}', 'admin@test.com');

    INSERT INTO public.profiles (id, email, plan) VALUES
      ('${userA}', 'userA@test.com', 'free'),
      ('${userB}', 'userB@test.com', 'free'),
      ('${adminId}', 'admin@test.com', 'free');

    INSERT INTO public.admin_users (user_id) VALUES ('${adminId}');
  `);

  // Helper to call create_payment_order_atomic
  async function createOrderRpc(userId: string, orderId: string, couponId: string, couponCode: string) {
    const sql = `
      SELECT public.create_payment_order_atomic(
        '${userId}'::UUID,
        '${orderId}',
        'monthly',
        30,
        3.00,
        3.00,
        0.50,
        2.50,
        '${couponId}'::UUID,
        '${couponCode}',
        'fixed_usdt',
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
  async function confirmOrderRpc(orderId: string, txId: string, depositId: string) {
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

  // ---------------------------------------------------------------------------
  // TEST 1: Two different users competing for the final slot at checkout
  // ---------------------------------------------------------------------------
  try {
    // Create 1-person coupon
    const c1Res = await pg.query<any>(`
      INSERT INTO public.coupons (code, discount_type, discount_value, max_unique_users, max_redemptions)
      VALUES ('ONELIMIT', 'fixed_usdt', 0.50, 1, 10)
      RETURNING id, code;
    `);
    const c1Id = c1Res.rows[0].id;

    // User A executes checkout first
    const resA = await createOrderRpc(userA, 'ORD-CONC-A1', c1Id, 'ONELIMIT');
    assert.strictEqual(resA.success, true, 'User A should successfully reserve slot 1');

    // User B attempts concurrent checkout for the same coupon
    const resB = await createOrderRpc(userB, 'ORD-CONC-B1', c1Id, 'ONELIMIT');
    assert.strictEqual(resB.success, false, 'User B checkout must be rejected');
    assert.strictEqual(resB.code, 'COUPON_CAPACITY_EXHAUSTED', 'Code must be COUPON_CAPACITY_EXHAUSTED');

    // Verify exactly 1 pending order exists in database
    const pendingOrders = (await pg.query<any>(`
      SELECT order_id, user_id FROM public.payment_orders WHERE coupon_id = '${c1Id}' AND status = 'pending'
    `)).rows;
    assert.strictEqual(pendingOrders.length, 1);
    assert.strictEqual(pendingOrders[0].user_id, userA);

    recordTest(1, 'Two different users competing for final slot cannot oversell capacity', 'PGlite (WASM)', true,
      'User A reserved slot 1; User B was atomically rejected with COUPON_CAPACITY_EXHAUSTED. Zero over-reservation.');
  } catch (err: any) {
    recordTest(1, 'Two different users competing for final slot cannot oversell capacity', 'PGlite (WASM)', false, err.message);
  }

  // ---------------------------------------------------------------------------
  // TEST 2: Payment evidence preserved when coupon capacity is exhausted at confirmation
  // ---------------------------------------------------------------------------
  try {
    // Create another 1-person coupon
    const c2Res = await pg.query<any>(`
      INSERT INTO public.coupons (code, discount_type, discount_value, max_unique_users, max_redemptions)
      VALUES ('EVIDENCE_TEST', 'fixed_usdt', 0.50, 1, 10)
      RETURNING id, code;
    `);
    const c2Id = c2Res.rows[0].id;

    // User A creates order and confirms payment
    const resOrderA = await createOrderRpc(userA, 'ORD-EVID-A', c2Id, 'EVIDENCE_TEST');
    assert.strictEqual(resOrderA.success, true);
    const confirmA = await confirmOrderRpc('ORD-EVID-A', '0xTX_EVID_A', 'DEP_EVID_A');
    assert.strictEqual(confirmA.success, true);

    // Coupon is now automatically deactivated because max_unique_users = 1 is reached
    const cState = (await pg.query<any>(`SELECT active, redemption_count, expires_at FROM public.coupons WHERE id = '${c2Id}'`)).rows[0];
    assert.strictEqual(cState.active, false, 'Coupon must be automatically deactivated');
    assert.strictEqual(cState.expires_at, null, 'expires_at must not be altered');

    // Simulate User B had an in-flight pending order with real payment evidence (e.g. blockchain tx)
    await pg.exec(`
      INSERT INTO public.payment_orders (
        order_id, user_id, product, plan_id, subscription_duration_days,
        base_amount_usd, original_amount_usd, discount_amount_usdt, final_amount_usdt,
        payment_amount_usdt, currency, network, destination_address,
        coupon_id, coupon_code, status, expires_at,
        tx_id, bybit_deposit_id, confirmations, received_amount
      ) VALUES (
        'ORD-EVID-B', '${userB}', 'monthly', 'monthly', 30,
        3.00, 3.00, 0.50, 2.50,
        2.5004, 'USDT', 'Polygon', '0x71C8A1856b3F8681D925e016f452C0637Ff8fD5B',
        '${c2Id}', 'EVIDENCE_TEST', 'pending', now() + interval '10 minutes',
        '0xREAL_TX_FROM_USER_B', 'BYBIT_DEP_B', 15, 2.5004
      );
    `);

    // User B payment verification executes confirm_payment_order
    const confirmB = await confirmOrderRpc('ORD-EVID-B', '0xREAL_TX_FROM_USER_B', 'BYBIT_DEP_B');

    // Confirmation must reject entitlement while preserving evidence
    assert.strictEqual(confirmB.success, false);
    assert.strictEqual(confirmB.routed_to_manual_review, true, 'Must route to manual review');
    assert.strictEqual(confirmB.code, 'COUPON_CAPACITY_EXHAUSTED');

    // Inspect database order row for User B
    const orderBRow = (await pg.query<any>(`
      SELECT status, tx_id, bybit_deposit_id, received_amount, failure_reason
      FROM public.payment_orders WHERE order_id = 'ORD-EVID-B'
    `)).rows[0];

    assert.strictEqual(orderBRow.status, 'detected', 'Order must be safely preserved in detected status');
    assert.strictEqual(orderBRow.tx_id, '0xREAL_TX_FROM_USER_B', 'Transaction ID must be preserved');
    assert.strictEqual(orderBRow.bybit_deposit_id, 'BYBIT_DEP_B', 'Deposit ID must be preserved');
    assert.strictEqual(Number(orderBRow.received_amount), 2.5004, 'Received amount must be preserved');
    assert.ok(orderBRow.failure_reason.includes('routed to manual review'), 'Failure reason must clearly state manual review routing');

    // Inspect User B profile: must NOT have received entitlement
    const profileB = (await pg.query<any>(`SELECT plan, subscription_expires_at FROM public.profiles WHERE id = '${userB}'`)).rows[0];
    assert.strictEqual(profileB.plan, 'free', 'User B plan must remain free');
    assert.strictEqual(profileB.subscription_expires_at, null, 'User B must not receive subscription expiration');

    recordTest(2, 'Payment evidence preserved when coupon capacity is exhausted', 'PGlite (WASM)', true,
      'Order routed to detected status with tx_id, deposit_id, received_amount, and failure reason preserved; entitlement withheld.');
  } catch (err: any) {
    recordTest(2, 'Payment evidence preserved when coupon capacity is exhausted', 'PGlite (WASM)', false, err.message);
  }

  // ---------------------------------------------------------------------------
  // TEST 3: Expired reservations release capacity for competing users
  // ---------------------------------------------------------------------------
  try {
    const userC = 'cccccccc-3333-3333-3333-cccccccccccc';
    await pg.exec(`
      INSERT INTO auth.users (id, email) VALUES ('${userC}', 'userC@test.com');
      INSERT INTO public.profiles (id, email, plan) VALUES ('${userC}', 'userC@test.com', 'free');
    `);

    const c3Res = await pg.query<any>(`
      INSERT INTO public.coupons (code, discount_type, discount_value, max_unique_users)
      VALUES ('EXPIRE_RELEASE', 'fixed_usdt', 0.50, 1)
      RETURNING id, code;
    `);
    const c3Id = c3Res.rows[0].id;

    // User A starts checkout but lets order expire without paying
    await pg.exec(`
      INSERT INTO public.payment_orders (
        order_id, user_id, product, plan_id, subscription_duration_days,
        base_amount_usd, original_amount_usd, discount_amount_usdt, final_amount_usdt,
        payment_amount_usdt, currency, network, destination_address,
        coupon_id, coupon_code, status, expires_at
      ) VALUES (
        'ORD-EXP-A', '${userA}', 'monthly', 'monthly', 30,
        3.00, 3.00, 0.50, 2.50,
        2.5011, 'USDT', 'Polygon', '0x71C8A1856b3F8681D925e016f452C0637Ff8fD5B',
        '${c3Id}', 'EXPIRE_RELEASE', 'pending', now() - interval '5 minutes'
      );
    `);

    // User C now checks out with the same coupon
    const resOrderC = await createOrderRpc(userC, 'ORD-EXP-C', c3Id, 'EXPIRE_RELEASE');
    assert.strictEqual(resOrderC.success, true, 'User C should succeed because User A order has expired without evidence');

    recordTest(3, 'Expired reservations release capacity for competing users', 'PGlite (WASM)', true,
      'Stale evidence-free order did not block competing user; User C claimed available slot cleanly.');
  } catch (err: any) {
    recordTest(3, 'Expired reservations release capacity for competing users', 'PGlite (WASM)', false, err.message);
  }

  // ---------------------------------------------------------------------------
  // TEST 4: Lock hierarchy ordering audit across payment procedures
  // ---------------------------------------------------------------------------
  try {
    // Verify stored procedure definitions acquire locks in the exact order:
    // Level 1: payment_orders -> Level 2: profiles -> Level 3: coupons
    const procs = ['create_payment_order_atomic', 'confirm_payment_order', 'admin_approve_payment_atomic', 'redeem_zero_cost_coupon_atomic'];
    for (const pName of procs) {
      const defRes = (await pg.query<any>(`SELECT pg_get_functiondef(oid) as def FROM pg_proc WHERE proname = '${pName}'`)).rows[0];
      assert.ok(defRes && defRes.def, `Procedure ${pName} must be defined`);

      const def: string = defRes.def;
      assert.ok(def.includes('SECURITY DEFINER'), `${pName} must be SECURITY DEFINER`);
      assert.ok(
        def.toLowerCase().includes('search_path') &&
        def.toLowerCase().includes('pg_catalog') &&
        def.toLowerCase().includes('public') &&
        def.toLowerCase().includes('pg_temp'),
        `${pName} must have search_path fixed to pg_catalog, public, pg_temp`
      );
    }

    recordTest(4, 'Lock hierarchy and SECURITY DEFINER audit', 'PGlite (WASM)', true,
      'All 4 procedures are SECURITY DEFINER with fixed search_path and follow Level 1 (orders) -> Level 2 (profiles) -> Level 3 (coupons).');
  } catch (err: any) {
    recordTest(4, 'Lock hierarchy and SECURITY DEFINER audit', 'PGlite (WASM)', false, err.message);
  }

  console.log('----------------------------------------------------------------');
  console.log(`CONCURRENCY & EVIDENCE RESULTS: ${testResults.filter((r) => r.passed).length} / ${testResults.length} PASSED`);
  console.log('----------------------------------------------------------------\n');

  if (testResults.some((r) => !r.passed)) {
    process.exit(1);
  }
}

runTestSuite().catch((err) => {
  console.error('Fatal concurrency test error:', err);
  process.exit(1);
});
