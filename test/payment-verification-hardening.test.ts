/**
 * DocuNexa — Payment Verification Hardening Regression Test Suite
 *
 * Validates the four critical payment verification defects:
 *  FIX 1: Polygon USDC: Fail closed on missing/malformed block timestamps & exact boundaries.
 *  FIX 2: Preserve grandfathered Lifetime Ad-Free accounts across Pro subscriptions & expirations.
 *  FIX 3: Atomic coupon redemption inside PostgreSQL stored procedure.
 *  FIX 4: Pro downgrade protection (higher tier never downgraded by lower tier purchase).
 *
 * Runs inside an isolated, disposable PGlite WASM database and direct unit tests.
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import {
  matchPolygonUsdcTransferToOrder,
  PolygonUsdcTransfer,
  isValidBlockTimestamp,
  POLYGON_GENESIS_TIMESTAMP_MS,
} from '../src/lib/payments/polygonUsdc';
import { isUserAdFree, isUserPro } from '../src/lib/planCatalog';

console.log('================================================================');
console.log('  DOCUNEXA — PAYMENT VERIFICATION HARDENING REGRESSION TESTS   ');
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

  // 1. Initialize complete schema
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
      coupon_id UUID REFERENCES public.coupons(id),
      currency TEXT NOT NULL DEFAULT 'USDT',
      network TEXT NOT NULL DEFAULT 'Polygon',
      destination_address TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
      confirmed_at TIMESTAMPTZ,
      bybit_deposit_id TEXT UNIQUE,
      tx_id TEXT,
      block_hash TEXT,
      confirmations INTEGER,
      received_amount NUMERIC(18, 6),
      failure_reason TEXT,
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

  // Seed existing grandfathered user before applying migration to test backfill
  const grandfatheredId = '00000000-0000-0000-0000-000000000001';
  await pg.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${grandfatheredId}', 'grandfathered@docunexa.com');
    INSERT INTO public.profiles (id, email, plan) VALUES ('${grandfatheredId}', 'grandfathered@docunexa.com', 'ad_free');
  `);

  // Load and apply forward migration in PGlite
  const migrationPath = path.join(
    process.cwd(),
    'supabase',
    'migrations',
    '20261111231500_atomic_confirm_payment_order_subscriptions.sql'
  );
  const migrationSql = fs.readFileSync(migrationPath, 'utf8');
  await pg.exec(migrationSql);

  // Helper to query confirm RPC
  async function callConfirmRpc(args: {
    orderId: string;
    depId: string;
    txId: string;
    confirmations?: number;
    amount?: number;
    blockHash?: string;
  }) {
    const res = await pg.query(
      `SELECT public.confirm_payment_order($1, $2, $3, $4, $5, $6) AS result`,
      [args.orderId, args.depId, args.txId, args.blockHash || null, args.confirmations || 1, args.amount || 12.0]
    );
    return (res.rows[0] as any).result;
  }

  // ===========================================================================
  // SECTION 1: POLYGON USDC TIMESTAMP VALIDATION & BOUNDARY TESTS (FIX 1)
  // ===========================================================================
  const testOrderUsdc = {
    order_id: 'DNX-USDC-WINDOW-TEST',
    payment_amount_usdt: 2.000412,
    destination_address: '0x8888888888888888888888888888888888888888',
    created_at: new Date('2026-11-12T10:00:00Z').toISOString(),
    expires_at: new Date('2026-11-12T10:20:00Z').toISOString(),
  };
  const orderCreatedMs = new Date(testOrderUsdc.created_at).getTime();
  const orderExpiresMs = new Date(testOrderUsdc.expires_at).getTime();
  const allowedStartMs = orderCreatedMs - 60000;

  // Test 1: Missing timestamp -> must return detected (not confirmed, not late, not pending)
  const transferMissingTs: PolygonUsdcTransfer = {
    txHash: '0x_missing_ts_usdc',
    blockNumber: 1000100,
    blockTimestampMs: undefined, // Missing timestamp (RPC failed)
    from: '0xsender111111111111111111111111111111111111',
    to: '0x8888888888888888888888888888888888888888',
    value: '2000412',
    contractAddress: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
    confirmations: 64,
  };
  const matchMissing = await matchPolygonUsdcTransferToOrder(testOrderUsdc, [transferMissingTs], new Set());
  const passed1 = matchMissing.matched === true && matchMissing.status === 'detected' && matchMissing.txHash === '0x_missing_ts_usdc';
  record(1, 'Polygon USDC missing block timestamp fails closed to detected', passed1, `Status: ${matchMissing.status}, reason: "${matchMissing.reason}"`);

  // Test 2: Malformed / impossible timestamps (negative, NaN, pre-genesis, far future)
  assert.strictEqual(isValidBlockTimestamp(-1), false);
  assert.strictEqual(isValidBlockTimestamp(NaN), false);
  assert.strictEqual(isValidBlockTimestamp(POLYGON_GENESIS_TIMESTAMP_MS - 1000), false);
  assert.strictEqual(isValidBlockTimestamp(Date.now() + 10000000), false);

  const transferMalformedTs: PolygonUsdcTransfer = {
    ...transferMissingTs,
    txHash: '0x_malformed_ts_usdc',
    blockTimestampMs: -12345,
  };
  const matchMalformed = await matchPolygonUsdcTransferToOrder(testOrderUsdc, [transferMalformedTs], new Set());
  const passed2 = matchMalformed.matched === true && matchMalformed.status === 'detected';
  record(2, 'Polygon USDC malformed block timestamp fails closed to detected', passed2, `Status: ${matchMalformed.status}`);

  // Test 3: Valid timestamp inside window with sufficient confirmations -> confirmed
  const transferValid: PolygonUsdcTransfer = {
    ...transferMissingTs,
    txHash: '0x_valid_ts_usdc',
    blockTimestampMs: orderCreatedMs + 5 * 60000, // 5 min into order window
    confirmations: 32,
  };
  const matchValid = await matchPolygonUsdcTransferToOrder(testOrderUsdc, [transferValid], new Set());
  const passed3 = matchValid.matched === true && matchValid.status === 'confirmed';
  record(3, 'Polygon USDC valid block timestamp inside window confirms', passed3, `Status: ${matchValid.status}`);

  // Test 4: Pre-order transfer (before allowedStartMs) is strictly rejected
  const transferPreOrder: PolygonUsdcTransfer = {
    ...transferMissingTs,
    txHash: '0x_pre_order_ts_usdc',
    blockTimestampMs: allowedStartMs - 1, // 1 ms before allowed clock-skew window
    confirmations: 64,
  };
  const matchPre = await matchPolygonUsdcTransferToOrder(testOrderUsdc, [transferPreOrder], new Set());
  const passed4 = matchPre.matched === false && matchPre.status === 'pending';
  record(4, 'Polygon USDC pre-order transfer is rejected', passed4, `Matched: ${matchPre.matched}, status: ${matchPre.status}`);

  // Test 5: Clock-skew boundary test: exactly at allowedStartMs is accepted
  const transferSkewBoundary: PolygonUsdcTransfer = {
    ...transferMissingTs,
    txHash: '0x_skew_boundary_usdc',
    blockTimestampMs: allowedStartMs,
    confirmations: 32,
  };
  const matchSkew = await matchPolygonUsdcTransferToOrder(testOrderUsdc, [transferSkewBoundary], new Set());
  const passed5 = matchSkew.matched === true && matchSkew.status === 'confirmed';
  record(5, 'Polygon USDC exact clock skew boundary (created_at - 60s) accepted', passed5, `Status: ${matchSkew.status}`);

  // Test 6: Expiry boundary: orderExpiresMs + 60s is on-time (confirmed); orderExpiresMs + 60001ms is late_payment
  const transferExpiryBoundaryOnTime: PolygonUsdcTransfer = {
    ...transferMissingTs,
    txHash: '0x_expiry_ontime_usdc',
    blockTimestampMs: orderExpiresMs + 60000,
    confirmations: 32,
  };
  const matchBoundaryOnTime = await matchPolygonUsdcTransferToOrder(testOrderUsdc, [transferExpiryBoundaryOnTime], new Set());

  const transferExpiryBoundaryLate: PolygonUsdcTransfer = {
    ...transferMissingTs,
    txHash: '0x_expiry_late_usdc',
    blockTimestampMs: orderExpiresMs + 60001,
    confirmations: 32,
  };
  const matchBoundaryLate = await matchPolygonUsdcTransferToOrder(testOrderUsdc, [transferExpiryBoundaryLate], new Set());

  const passed6 = matchBoundaryOnTime.status === 'confirmed' && matchBoundaryLate.status === 'late_payment';
  record(6, 'Polygon USDC exact expiry boundaries (orderExpiresMs + 60s on-time vs +60001ms late)', passed6, `On-time: ${matchBoundaryOnTime.status}, Late: ${matchBoundaryLate.status}`);

  // ===========================================================================
  // SECTION 2: GRANDFATHERED LIFETIME AD-FREE PRESERVATION (FIX 2)
  // ===========================================================================
  // Test 7: Verify backfill of existing grandfathered customer
  const gfProfileBefore = (
    await pg.query(`SELECT plan, is_lifetime_ad_free FROM public.profiles WHERE id = '${grandfatheredId}'`)
  ).rows[0] as any;
  const passed7 = gfProfileBefore.plan === 'ad_free' && gfProfileBefore.is_lifetime_ad_free === true;
  record(7, 'Existing grandfathered lifetime account backfilled to is_lifetime_ad_free = true', passed7, `is_lifetime_ad_free: ${gfProfileBefore.is_lifetime_ad_free}`);

  // Test 8: Grandfathered lifetime customer purchases weekly_pro
  const orderGfPro = 'DNX-GF-WEEKLY-PRO-01';
  await pg.exec(`
    INSERT INTO public.payment_orders (
      id, user_id, order_id, product, plan_id, subscription_duration_days,
      base_amount_usd, payment_amount_usdt, currency, network, destination_address,
      status, expires_at
    ) VALUES (
      gen_random_uuid(), '${grandfatheredId}', '${orderGfPro}', 'weekly_pro', 'weekly_pro', 7,
      2.00, 2.0000, 'USDT', 'Polygon', '0x123', 'pending', now() + interval '20 minutes'
    );
  `);

  const rpcGfPro = await callConfirmRpc({
    orderId: orderGfPro,
    depId: 'dep_gf_pro_01',
    txId: '0x_tx_gf_pro_01',
    amount: 2.0,
  });

  const gfProfileAfterPro = (
    await pg.query(`SELECT plan, is_lifetime_ad_free, subscription_expires_at FROM public.profiles WHERE id = '${grandfatheredId}'`)
  ).rows[0] as any;

  const passed8 =
    rpcGfPro.success === true &&
    rpcGfPro.plan === 'weekly_pro' &&
    gfProfileAfterPro.plan === 'weekly_pro' &&
    gfProfileAfterPro.is_lifetime_ad_free === true &&
    gfProfileAfterPro.subscription_expires_at !== null;
  record(8, 'Lifetime customer purchases weekly Pro -> plan upgraded to weekly_pro and is_lifetime_ad_free preserved', passed8, `Plan: ${gfProfileAfterPro.plan}, is_lifetime_ad_free: ${gfProfileAfterPro.is_lifetime_ad_free}`);

  // Test 9: When Pro expires, lifetime customer remains ad-free
  const expiredTimeIso = new Date(Date.now() - 3600000).toISOString();
  // isUserPro must be false for expired Pro
  const isProActive = isUserPro({ plan: 'weekly_pro', subscription_expires_at: expiredTimeIso });
  // isUserAdFree must be true because is_lifetime_ad_free is true!
  const isAdFreeActive = isUserAdFree({ plan: 'weekly_pro', subscription_expires_at: expiredTimeIso, is_lifetime_ad_free: true });

  const passed9 = !isProActive && isAdFreeActive;
  record(9, 'Pro subscription expires: Pro entitlement ends but lifetime ad-free access remains active', passed9, `isUserPro: ${isProActive}, isUserAdFree: ${isAdFreeActive}`);

  // Test 10: Ordinary expired Pro customer does NOT receive lifetime access
  const ordinaryExpiredAdFree = isUserAdFree({ plan: 'weekly_pro', subscription_expires_at: expiredTimeIso, is_lifetime_ad_free: false });
  const passed10 = ordinaryExpiredAdFree === false;
  record(10, 'Ordinary expired Pro customer does NOT receive lifetime access', passed10, `isUserAdFree: ${ordinaryExpiredAdFree}`);

  // ===========================================================================
  // SECTION 3: ATOMIC COUPON REDEMPTION (FIX 3)
  // ===========================================================================
  const userCouponId = '33333333-3333-3333-3333-333333333333';
  await pg.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${userCouponId}', 'coupon_user@test.local');
    INSERT INTO public.profiles (id, email, plan) VALUES ('${userCouponId}', 'coupon_user@test.local', 'free');
  `);

  const couponId = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  await pg.exec(`
    INSERT INTO public.coupons (id, code, discount_type, discount_value, max_redemptions, max_redemptions_per_user, redemption_count)
    VALUES ('${couponId}', 'PROMO50', 'percent', 50.00, 1, 1, 0);
  `);

  // Test 11: Successful payment order confirmation atomically redempts coupon and increments count
  const orderCoupon1 = 'DNX-COUPON-ORDER-01';
  await pg.exec(`
    INSERT INTO public.payment_orders (
      id, user_id, order_id, product, plan_id, subscription_duration_days,
      base_amount_usd, payment_amount_usdt, discount_amount_usdt, coupon_id,
      currency, network, destination_address, status, expires_at
    ) VALUES (
      gen_random_uuid(), '${userCouponId}', '${orderCoupon1}', 'monthly', 'monthly', 30,
      3.00, 1.5000, 1.5000, '${couponId}',
      'USDT', 'Polygon', '0x123', 'pending', now() + interval '20 minutes'
    );
  `);

  const rpcCoupon1 = await callConfirmRpc({
    orderId: orderCoupon1,
    depId: 'dep_coupon_01',
    txId: '0x_tx_coupon_01',
    amount: 1.5,
  });

  const couponCheck1 = (await pg.query(`SELECT redemption_count FROM public.coupons WHERE id = '${couponId}'`)).rows[0] as any;
  const redemptionsCheck1 = (await pg.query(`SELECT count(*) FROM public.coupon_redemptions WHERE coupon_id = '${couponId}'`)).rows[0] as any;

  const passed11 = rpcCoupon1.success === true && couponCheck1.redemption_count === 1 && parseInt(redemptionsCheck1.count, 10) === 1;
  record(11, 'Successful payment confirmation atomically redempts coupon & increments count', passed11, `Redemption count: ${couponCheck1.redemption_count}`);

  // Test 12: Duplicate confirmation of order with coupon does NOT increment count twice
  const rpcCouponDup = await callConfirmRpc({
    orderId: orderCoupon1,
    depId: 'dep_coupon_01',
    txId: '0x_tx_coupon_01',
    amount: 1.5,
  });
  const couponCheckDup = (await pg.query(`SELECT redemption_count FROM public.coupons WHERE id = '${couponId}'`)).rows[0] as any;
  const passed12 = rpcCouponDup.already_confirmed === true && couponCheckDup.redemption_count === 1;
  record(12, 'Duplicate confirmation does not increment coupon redemption count twice', passed12, `already_confirmed: ${rpcCouponDup.already_confirmed}, count: ${couponCheckDup.redemption_count}`);

  // Test 13: Order confirmation with exhausted coupon fails atomically and does NOT confirm order
  const userCouponId2 = '44444444-4444-4444-4444-444444444444';
  await pg.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${userCouponId2}', 'coupon_user2@test.local');
    INSERT INTO public.profiles (id, email, plan) VALUES ('${userCouponId2}', 'coupon_user2@test.local', 'free');
  `);

  const orderCoupon2 = 'DNX-COUPON-ORDER-02';
  await pg.exec(`
    INSERT INTO public.payment_orders (
      id, user_id, order_id, product, plan_id, subscription_duration_days,
      base_amount_usd, payment_amount_usdt, discount_amount_usdt, coupon_id,
      currency, network, destination_address, status, expires_at
    ) VALUES (
      gen_random_uuid(), '${userCouponId2}', '${orderCoupon2}', 'monthly', 'monthly', 30,
      3.00, 1.5000, 1.5000, '${couponId}',
      'USDT', 'Polygon', '0x123', 'pending', now() + interval '20 minutes'
    );
  `);

  const rpcCouponExhausted = await callConfirmRpc({
    orderId: orderCoupon2,
    depId: 'dep_coupon_02',
    txId: '0x_tx_coupon_02',
    amount: 1.5,
  });

  const order2Check = (await pg.query(`SELECT status FROM public.payment_orders WHERE order_id = '${orderCoupon2}'`)).rows[0] as any;
  const profile2Check = (await pg.query(`SELECT plan FROM public.profiles WHERE id = '${userCouponId2}'`)).rows[0] as any;

  const passed13 =
    rpcCouponExhausted.success === false &&
    rpcCouponExhausted.code === 'COUPON_LIMIT_REACHED' &&
    order2Check.status === 'pending' &&
    profile2Check.plan === 'free';
  record(13, 'Exhausted coupon rejects confirmation atomically (order remains pending, profile remains free)', passed13, `RPC code: ${rpcCouponExhausted.code}, Order status: ${order2Check.status}`);

  // ===========================================================================
  // SECTION 4: PRO DOWNGRADE PROTECTION & UPGRADE HIERARCHY (FIX 4)
  // ===========================================================================
  const proUserId = '55555555-5555-5555-5555-555555555555';
  await pg.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${proUserId}', 'pro_user@test.local');
    INSERT INTO public.profiles (id, email, plan, subscription_started_at, subscription_expires_at)
    VALUES ('${proUserId}', 'pro_user@test.local', 'yearly_pro', now(), now() + interval '300 days');
  `);

  // Test 14: Active yearly Pro purchases standard weekly -> plan remains yearly_pro, expiry extended by 7 days
  const expiryBeforeDowngrade = (
    await pg.query<{ subscription_expires_at: string }>(`SELECT subscription_expires_at FROM public.profiles WHERE id = '${proUserId}'`)
  ).rows[0].subscription_expires_at;

  const orderWeeklyStandard = 'DNX-PRO-BUY-WEEKLY-01';
  await pg.exec(`
    INSERT INTO public.payment_orders (
      id, user_id, order_id, product, plan_id, subscription_duration_days,
      base_amount_usd, payment_amount_usdt, currency, network, destination_address,
      status, expires_at
    ) VALUES (
      gen_random_uuid(), '${proUserId}', '${orderWeeklyStandard}', 'weekly', 'weekly', 7,
      1.00, 1.0000, 'USDT', 'Polygon', '0x123', 'pending', now() + interval '20 minutes'
    );
  `);

  const rpcDowngradeTest = await callConfirmRpc({
    orderId: orderWeeklyStandard,
    depId: 'dep_down_01',
    txId: '0x_tx_down_01',
    amount: 1.0,
  });

  const proProfileAfter = (
    await pg.query(`SELECT plan, subscription_expires_at FROM public.profiles WHERE id = '${proUserId}'`)
  ).rows[0] as any;

  const diffMs = new Date(proProfileAfter.subscription_expires_at).getTime() - new Date(expiryBeforeDowngrade).getTime();
  const addedDays = Math.round(diffMs / (1000 * 60 * 60 * 24));

  const passed14 =
    rpcDowngradeTest.success === true &&
    proProfileAfter.plan === 'yearly_pro' &&
    addedDays === 7;
  record(14, 'Active yearly Pro purchases weekly -> plan remains yearly_pro, duration extended by 7 days', passed14, `Plan: ${proProfileAfter.plan}, Added days: ${addedDays}`);

  // Test 15: Active weekly Pro purchases yearly Pro -> plan upgraded to yearly_pro and duration extended
  const weeklyProUserId = '66666666-6666-6666-6666-666666666666';
  await pg.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${weeklyProUserId}', 'weekly_pro@test.local');
    INSERT INTO public.profiles (id, email, plan, subscription_started_at, subscription_expires_at)
    VALUES ('${weeklyProUserId}', 'weekly_pro@test.local', 'weekly_pro', now(), now() + interval '5 days');
  `);

  const orderYearlyPro = 'DNX-UPGRADE-YEARLY-PRO-01';
  await pg.exec(`
    INSERT INTO public.payment_orders (
      id, user_id, order_id, product, plan_id, subscription_duration_days,
      base_amount_usd, payment_amount_usdt, currency, network, destination_address,
      status, expires_at
    ) VALUES (
      gen_random_uuid(), '${weeklyProUserId}', '${orderYearlyPro}', 'yearly_pro', 'yearly_pro', 365,
      54.00, 54.0000, 'USDT', 'Polygon', '0x123', 'pending', now() + interval '20 minutes'
    );
  `);

  const rpcUpgradeTest = await callConfirmRpc({
    orderId: orderYearlyPro,
    depId: 'dep_up_01',
    txId: '0x_tx_up_01',
    amount: 54.0,
  });

  const weeklyProProfileAfter = (
    await pg.query(`SELECT plan, subscription_expires_at FROM public.profiles WHERE id = '${weeklyProUserId}'`)
  ).rows[0] as any;

  const passed15 = rpcUpgradeTest.success === true && weeklyProProfileAfter.plan === 'yearly_pro';
  record(15, 'Active weekly Pro purchases yearly Pro -> plan upgraded to yearly_pro', passed15, `Plan: ${weeklyProProfileAfter.plan}`);

  // Test 16: Active standard yearly purchases weekly Pro -> plan upgraded immediately to weekly_pro
  const standardYearlyUserId = '77777777-7777-7777-7777-777777777777';
  await pg.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${standardYearlyUserId}', 'standard_yearly@test.local');
    INSERT INTO public.profiles (id, email, plan, subscription_started_at, subscription_expires_at)
    VALUES ('${standardYearlyUserId}', 'standard_yearly@test.local', 'yearly', now(), now() + interval '100 days');
  `);

  const orderWeeklyProFromStd = 'DNX-UP-TO-PRO-01';
  await pg.exec(`
    INSERT INTO public.payment_orders (
      id, user_id, order_id, product, plan_id, subscription_duration_days,
      base_amount_usd, payment_amount_usdt, currency, network, destination_address,
      status, expires_at
    ) VALUES (
      gen_random_uuid(), '${standardYearlyUserId}', '${orderWeeklyProFromStd}', 'weekly_pro', 'weekly_pro', 7,
      2.00, 2.0000, 'USDT', 'Polygon', '0x123', 'pending', now() + interval '20 minutes'
    );
  `);

  const rpcStdToPro = await callConfirmRpc({
    orderId: orderWeeklyProFromStd,
    depId: 'dep_std_pro_01',
    txId: '0x_tx_std_pro_01',
    amount: 2.0,
  });

  const stdProfileAfter = (
    await pg.query(`SELECT plan FROM public.profiles WHERE id = '${standardYearlyUserId}'`)
  ).rows[0] as any;

  const passed16 = rpcStdToPro.success === true && stdProfileAfter.plan === 'weekly_pro';
  record(16, 'Active standard yearly purchases weekly Pro -> plan upgraded immediately to weekly_pro', passed16, `Plan: ${stdProfileAfter.plan}`);

  // Test 17: Expired Pro purchases standard weekly -> restarts cleanly from now and plan becomes weekly
  const expiredProUserId = '88888888-8888-8888-8888-888888888888';
  await pg.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${expiredProUserId}', 'expired_pro@test.local');
    INSERT INTO public.profiles (id, email, plan, subscription_started_at, subscription_expires_at)
    VALUES ('${expiredProUserId}', 'expired_pro@test.local', 'yearly_pro', now() - interval '400 days', now() - interval '35 days');
  `);

  const orderExpiredBuyWeekly = 'DNX-EXPIRED-BUY-WEEKLY-01';
  await pg.exec(`
    INSERT INTO public.payment_orders (
      id, user_id, order_id, product, plan_id, subscription_duration_days,
      base_amount_usd, payment_amount_usdt, currency, network, destination_address,
      status, expires_at
    ) VALUES (
      gen_random_uuid(), '${expiredProUserId}', '${orderExpiredBuyWeekly}', 'weekly', 'weekly', 7,
      1.00, 1.0000, 'USDT', 'Polygon', '0x123', 'pending', now() + interval '20 minutes'
    );
  `);

  const rpcExpiredBuyWeekly = await callConfirmRpc({
    orderId: orderExpiredBuyWeekly,
    depId: 'dep_exp_buy_01',
    txId: '0x_tx_exp_buy_01',
    amount: 1.0,
  });

  const expiredProfileAfter = (
    await pg.query(`SELECT plan, subscription_expires_at FROM public.profiles WHERE id = '${expiredProUserId}'`)
  ).rows[0] as any;

  const expMs = new Date(expiredProfileAfter.subscription_expires_at).getTime();
  const daysFromNow = Math.round((expMs - Date.now()) / (1000 * 60 * 60 * 24));

  const passed17 =
    rpcExpiredBuyWeekly.success === true &&
    expiredProfileAfter.plan === 'weekly' &&
    daysFromNow >= 6 &&
    daysFromNow <= 8;
  record(17, 'Expired Pro customer purchases standard weekly -> plan becomes weekly, starts cleanly from now (~7 days)', passed17, `Plan: ${expiredProfileAfter.plan}, Days from now: ${daysFromNow}`);

  // ===========================================================================
  // SECTION 5: REPLAY AND TRANSACTION ISOLATION INVARIANTS
  // ===========================================================================
  // Test 18: Replay of an existing transaction hash is rejected
  const replayUserId = '99999999-9999-9999-9999-999999999999';
  await pg.exec(`
    INSERT INTO auth.users (id, email) VALUES ('${replayUserId}', 'replay_user@test.local');
    INSERT INTO public.profiles (id, email, plan) VALUES ('${replayUserId}', 'replay_user@test.local', 'free');
  `);

  const orderReplayTx = 'DNX-REPLAY-TX-ORDER-01';
  await pg.exec(`
    INSERT INTO public.payment_orders (
      id, user_id, order_id, product, plan_id, subscription_duration_days,
      base_amount_usd, payment_amount_usdt, currency, network, destination_address,
      status, expires_at
    ) VALUES (
      gen_random_uuid(), '${replayUserId}', '${orderReplayTx}', 'monthly', 'monthly', 30,
      3.00, 3.0000, 'USDT', 'Polygon', '0x123', 'pending', now() + interval '20 minutes'
    );
  `);

  const rpcReplayTx = await callConfirmRpc({
    orderId: orderReplayTx,
    depId: 'new_unique_dep_for_replay',
    txId: '0x_tx_gf_pro_01', // REPLAY of Test 8 tx_id!
    amount: 3.0,
  });

  const replayProfile = (await pg.query(`SELECT plan FROM public.profiles WHERE id = '${replayUserId}'`)).rows[0] as any;
  const replayOrder = (await pg.query(`SELECT status FROM public.payment_orders WHERE order_id = '${orderReplayTx}'`)).rows[0] as any;

  const passed18 =
    rpcReplayTx.success === false &&
    rpcReplayTx.code === 'TRANSACTION_ALREADY_CONSUMED' &&
    replayProfile.plan === 'free' &&
    replayOrder.status === 'pending';
  record(18, 'Replay of an existing transaction hash is strictly rejected', passed18, `Code: ${rpcReplayTx.code}, Order: ${replayOrder.status}, Profile: ${replayProfile.plan}`);

  console.log('================================================================');
  console.log(` SUMMARY: ${results.filter((r) => r.passed).length}/${results.length} TESTS PASSED`);
  console.log('================================================================\n');

  if (results.some((r) => !r.passed)) {
    process.exit(1);
  }
}

runTestSuite().catch((err) => {
  console.error('[FATAL TEST ERROR]:', err);
  process.exit(1);
});
