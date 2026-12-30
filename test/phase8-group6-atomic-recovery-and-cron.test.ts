/**
 * DocuNexa 2.0 — Phase 8 Group 6: Atomic Receipt Outbox, Reconciliation & Cron Tests
 *
 * Uses disposable PGlite (PostgreSQL 16 WASM) executing the actual Group 6 SQL
 * migrations (20261125000000, 20261125010000, 20261125020000) + NextRequest route tests.
 * Zero real Supabase, payment provider, or SMTP network calls.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { NextRequest } from 'next/server';
import {
  GET as receiptCronGet,
  POST as receiptCronPost,
} from '../src/app/api/cron/receipts/route';
import { timingSafeSecretEquals } from '../src/lib/security/timingSafeSecret';
import { processReceiptEmailOutboxBatch } from '../src/lib/receipts/emailOutbox';
import { triggerReceiptIssuanceForConfirmedOrder } from '../src/lib/receipts/serverIntegration';
import { InMemoryReceiptStorageAdapter } from '../src/lib/receipts/storage';
import { generateEphemeralEd25519KeyPair } from '../src/lib/receipts/recordSigner';
import { generateEphemeralTestP12 } from '../src/lib/receipts/pdfSigner';

const ROOT = path.resolve(__dirname, '..');

function stripSupabaseStorageForPglite(sql: string): string {
  // PGlite does not ship Supabase's `storage.buckets` schema by default; stub minimal storage.buckets
  return sql;
}

async function setupPgliteWithMigrations(): Promise<PGlite> {
  const pg = new PGlite();

  // Minimal prerequisite roles, schemas & tables matching DocuNexa's production schema
  await pg.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN;
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID LANGUAGE SQL STABLE AS $$ SELECT NULL::uuid $$;
    CREATE TABLE auth.users (
      id UUID PRIMARY KEY,
      email TEXT
    );
    CREATE SCHEMA IF NOT EXISTS storage;
    CREATE TABLE storage.buckets (
      id TEXT PRIMARY KEY,
      name TEXT,
      public BOOLEAN,
      file_size_limit BIGINT,
      allowed_mime_types TEXT[]
    );

    CREATE TABLE public.profiles (
      id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
      email TEXT,
      plan TEXT NOT NULL DEFAULT 'free',
      is_lifetime_ad_free BOOLEAN NOT NULL DEFAULT false,
      subscription_started_at TIMESTAMPTZ NULL,
      subscription_expires_at TIMESTAMPTZ NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE public.coupons (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      code TEXT UNIQUE NOT NULL,
      active BOOLEAN NOT NULL DEFAULT true,
      starts_at TIMESTAMPTZ NULL,
      expires_at TIMESTAMPTZ NULL,
      max_redemptions INTEGER NULL,
      max_redemptions_per_user INTEGER NOT NULL DEFAULT 1,
      max_unique_users INTEGER NULL,
      redemption_count INTEGER NOT NULL DEFAULT 0,
      applicable_plan_ids TEXT[] NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE public.payment_orders (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES auth.users(id),
      order_id TEXT NOT NULL UNIQUE,
      product TEXT DEFAULT 'monthly',
      plan_id TEXT DEFAULT 'monthly',
      subscription_duration_days INTEGER DEFAULT 30,
      payment_amount_usdt NUMERIC(18, 6) NOT NULL,
      discount_amount_usdt NUMERIC(18, 6) DEFAULT 0,
      currency TEXT DEFAULT 'USDT',
      network TEXT DEFAULT 'Polygon',
      destination_address TEXT DEFAULT '0x1111111111111111111111111111111111111111',
      status TEXT NOT NULL DEFAULT 'pending',
      coupon_id UUID NULL REFERENCES public.coupons(id),
      coupon_code TEXT NULL,
      bybit_deposit_id TEXT NULL,
      tx_id TEXT NULL,
      block_hash TEXT NULL,
      confirmations INTEGER NULL,
      received_amount NUMERIC(18, 6) NULL,
      failure_reason TEXT NULL,
      reviewed_by UUID NULL,
      reviewed_at TIMESTAMPTZ NULL,
      review_notes TEXT NULL,
      detected_at TIMESTAMPTZ NULL,
      confirmed_at TIMESTAMPTZ NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE public.coupon_redemptions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      coupon_id UUID NOT NULL REFERENCES public.coupons(id),
      user_id UUID NOT NULL REFERENCES auth.users(id),
      payment_order_id UUID NOT NULL UNIQUE REFERENCES public.payment_orders(id),
      discount_amount_usdt NUMERIC(18, 6) NOT NULL DEFAULT 0,
      redeemed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE public.admin_users (
      user_id UUID PRIMARY KEY REFERENCES auth.users(id)
    );

    CREATE TABLE public.admin_audit_logs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      admin_user_id UUID NOT NULL,
      action TEXT NOT NULL,
      target_user_id UUID NULL,
      target_payment_id UUID NULL,
      target_coupon_id UUID NULL,
      metadata JSONB DEFAULT '{}'::jsonb,
      reason TEXT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const mig1 = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/20261125000000_phase8_payment_receipts.sql'),
    'utf8'
  );
  const mig2 = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/20261125010000_phase8_receipt_issuance_and_outbox_worker.sql'),
    'utf8'
  );
  const mig3 = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/20261125020000_phase8_atomic_receipt_outbox_and_reconciliation.sql'),
    'utf8'
  );

  await pg.exec(stripSupabaseStorageForPglite(mig1));
  await pg.exec(mig2);
  await pg.exec(mig3);
  return pg;
}

(async () => {
  console.log('--- RUNNING PHASE 8 GROUP 6: ATOMIC RECOVERY & CRON TESTS (PGlite) ---');
  const pg = await setupPgliteWithMigrations();

  const userId = '11111111-1111-4111-8111-111111111111';
  const adminId = '22222222-2222-4222-8222-222222222222';
  await pg.query(`INSERT INTO auth.users (id, email) VALUES ($1, 'buyer@example.com'), ($2, 'admin@example.com')`, [userId, adminId]);
  await pg.query(`INSERT INTO public.profiles (id, email, plan) VALUES ($1, 'buyer@example.com', 'free')`, [userId]);
  await pg.query(`INSERT INTO public.admin_users (user_id) VALUES ($1)`, [adminId]);

  // 1. Confirmation & receipt_issuance_jobs insertion are atomic + entitlement preserved
  await pg.query(
    `INSERT INTO public.payment_orders (user_id, order_id, plan_id, payment_amount_usdt, status)
     VALUES ($1, 'ORD-ATOMIC-1', 'monthly', 3.004200, 'pending')`,
    [userId]
  );
  const confRes = await pg.query<{ res: any }>(
    `SELECT public.confirm_payment_order('ORD-ATOMIC-1', 'dep-1', '0xtxatomic1', '0xblk1', 32, 3.004200) AS res`
  );
  assert.equal(confRes.rows[0].res.success, true);
  assert.equal(confRes.rows[0].res.plan, 'monthly');

  const profileAfter = await pg.query<{ plan: string; subscription_expires_at: string | null }>(
    `SELECT plan, subscription_expires_at FROM public.profiles WHERE id = $1`,
    [userId]
  );
  assert.equal(profileAfter.rows[0].plan, 'monthly');
  assert.ok(profileAfter.rows[0].subscription_expires_at, 'Subscription expiration must be granted');

  const job1 = await pg.query<{ status: string }>(`SELECT status FROM public.receipt_issuance_jobs WHERE order_id = 'ORD-ATOMIC-1'`);
  assert.equal(job1.rows.length, 1);
  assert.equal(job1.rows[0].status, 'pending');
  console.log('✓ Test 1 & 13 Passed: confirm_payment_order atomically enqueues receipt job & preserves entitlements.');

  // 2. Database rollback leaves neither confirmed payment nor receipt job
  await pg.query(
    `INSERT INTO public.payment_orders (user_id, order_id, plan_id, payment_amount_usdt, status)
     VALUES ($1, 'ORD-ROLLBACK-1', 'monthly', 3.005500, 'pending')`,
    [userId]
  );
  await pg.exec('BEGIN');
  await pg.query(`SELECT public.confirm_payment_order('ORD-ROLLBACK-1', 'dep-rb', '0xtxrb', '0xblkrb', 32, 3.005500)`);
  await pg.exec('ROLLBACK');

  const rbOrder = await pg.query<{ status: string }>(`SELECT status FROM public.payment_orders WHERE order_id = 'ORD-ROLLBACK-1'`);
  const rbJob = await pg.query(`SELECT 1 FROM public.receipt_issuance_jobs WHERE order_id = 'ORD-ROLLBACK-1'`);
  assert.equal(rbOrder.rows[0].status, 'pending');
  assert.equal(rbJob.rows.length, 0);
  console.log('✓ Test 2 Passed: Database rollback leaves neither confirmed order nor receipt job.');

  // 3. admin_approve_payment_atomic also atomically enqueues receipt job
  const admOrderIns = await pg.query<{ id: string }>(
    `INSERT INTO public.payment_orders (user_id, order_id, plan_id, payment_amount_usdt, status)
     VALUES ($1, 'ORD-ADMIN-1', 'ad_free', 2.001100, 'detected') RETURNING id`,
    [userId]
  );
  const admRes = await pg.query<{ res: any }>(
    `SELECT public.admin_approve_payment_atomic($1, $2, '0xtxadm1', 'dep-adm1', 'Verified manually by admin') AS res`,
    [admOrderIns.rows[0].id, adminId]
  );
  assert.equal(admRes.rows[0].res.success, true);
  const admJob = await pg.query(`SELECT status FROM public.receipt_issuance_jobs WHERE order_id = 'ORD-ADMIN-1'`);
  assert.equal(admJob.rows.length, 1);
  console.log('✓ Test 3 Passed: admin_approve_payment_atomic atomically enqueues receipt job.');

  // 4, 5, 6, 9. Simulated crash/legacy confirmed order missing job -> reconciliation recovers idempotently & concurrency-safe; zero-cash excluded
  await pg.query(
    `INSERT INTO public.payment_orders (user_id, order_id, plan_id, payment_amount_usdt, status, confirmed_at)
     VALUES
       ($1, 'ORD-CRASH-GAP', 'monthly', 3.009900, 'confirmed', NOW()),
       ($1, 'ORD-COUPON-ZERO', 'ad_free', 0.000000, 'confirmed', NOW())`,
    [userId]
  );

  // Concurrent reconciliation calls
  const [recA, recB] = await Promise.all([
    pg.query<{ res: any }>(`SELECT public.reconcile_missing_receipt_issuance_jobs(168, 50) AS res`),
    pg.query<{ res: any }>(`SELECT public.reconcile_missing_receipt_issuance_jobs(168, 50) AS res`),
  ]);
  const totalRecovered = recA.rows[0].res.recovered_count + recB.rows[0].res.recovered_count;
  assert.equal(totalRecovered, 1, 'Concurrent reconciliation must recover ORD-CRASH-GAP exactly once');

  const crashJob = await pg.query(`SELECT 1 FROM public.receipt_issuance_jobs WHERE order_id = 'ORD-CRASH-GAP'`);
  const zeroJob = await pg.query(`SELECT 1 FROM public.receipt_issuance_jobs WHERE order_id = 'ORD-COUPON-ZERO'`);
  assert.equal(crashJob.rows.length, 1);
  assert.equal(zeroJob.rows.length, 0, 'Zero-cash coupon order must be excluded from receipt jobs');

  // Repeat idempotency check
  const recRepeat = await pg.query<{ res: any }>(`SELECT public.reconcile_missing_receipt_issuance_jobs(168, 50) AS res`);
  assert.equal(recRepeat.rows[0].res.recovered_count, 0);
  console.log('✓ Tests 4-6 & 9 Passed: Crash-gap reconciliation, idempotency, concurrency safety & zero-cash exclusion verified.');

  // 11. Cron overlap / concurrent leasing in PostgreSQL (FOR UPDATE SKIP LOCKED + fencing token)
  const [lease1, lease2] = await Promise.all([
    pg.query<{ order_id: string; fencing_token: string }>(`SELECT order_id, fencing_token FROM public.lease_receipt_issuance_jobs_batch(10, 30)`),
    pg.query<{ order_id: string; fencing_token: string }>(`SELECT order_id, fencing_token FROM public.lease_receipt_issuance_jobs_batch(10, 30)`),
  ]);
  const leasedOrders1 = lease1.rows.map((r) => r.order_id);
  const leasedOrders2 = lease2.rows.map((r) => r.order_id);
  const overlap = leasedOrders1.filter((id) => leasedOrders2.includes(id));
  assert.equal(overlap.length, 0, 'Concurrent cron batch leases must never claim the same job');
  assert.equal(leasedOrders1.length + leasedOrders2.length, 3, 'All 3 pending jobs claimed exactly once across overlapping runs');
  console.log('✓ Test 11 Passed: Concurrent cron overlap does not corrupt or double-lease jobs.');

  // 7 & 8. Empty eligible allowlist & ineligible payment method exclusion
  delete process.env.DOCUNEXA_RECEIPT_ELIGIBLE_METHODS;
  const kp = generateEphemeralEd25519KeyPair('k1');
  const cert = generateEphemeralTestP12();
  const storage = new InMemoryReceiptStorageAdapter();
  const mockSupabaseForOrder: any = {
    from() {
      return {
        select() {
          return {
            eq() {
              return {
                maybeSingle: async () => ({
                  data: {
                    order_id: 'ORD-ATOMIC-1',
                    user_id: userId,
                    status: 'confirmed',
                    network: 'Polygon',
                    currency: 'USDT',
                    payment_amount_usdt: '3.004200',
                    plan_id: 'monthly',
                    confirmed_at: new Date().toISOString(),
                  },
                  error: null,
                }),
              };
            },
          };
        },
      };
    },
  };
  const exclRes = await triggerReceiptIssuanceForConfirmedOrder(mockSupabaseForOrder, 'ORD-ATOMIC-1', {
    storage,
    recordKeyRing: { activeKeyId: 'k1', privateKeyPem: kp.privateKeyPem, publicKeysById: { k1: kp.publicKeyPem } },
    pdfCert: cert,
    bypassFeatureFlagForTest: true,
  });
  assert.equal(exclRes.triggered, false);
  assert.match(exclRes.reason || '', /PAYMENT_METHOD_NOT_ELIGIBLE/);
  console.log('✓ Tests 7-8 Passed: Empty eligible-method allowlist and ineligible method exclusion verified.');

  // Constant-time fixed-size digest comparison covers equal, unequal-length and Unicode inputs.
  assert.equal(timingSafeSecretEquals('valid-secret', 'valid-secret'), true);
  assert.equal(timingSafeSecretEquals('valid-secret', 'wrong-secret'), false);
  assert.equal(timingSafeSecretEquals('short', 'a-much-longer-secret'), false);
  assert.equal(timingSafeSecretEquals('crøn-secret-🔐', 'crøn-secret-🔐'), true);
  assert.equal(timingSafeSecretEquals('crøn-secret-🔐', 'crøn-secret-🔑'), false);
  console.log('✓ Cron auth helper uses fixed-size digest comparison for equal, unequal-length and Unicode values.');

  // 10. Worker authorization (/api/cron/receipts) rejects missing or incorrect secrets
  const prevCron = process.env.CRON_SECRET;
  const prevAdminKey = process.env.ADMIN_SETUP_KEY;
  try {
    delete process.env.CRON_SECRET;
    process.env.ADMIN_SETUP_KEY = 'forbidden-fallback-key';
    const unconfRes = await receiptCronGet(new NextRequest('http://localhost:3000/api/cron/receipts'));
    assert.equal(unconfRes.status, 500, 'Missing CRON_SECRET must fail closed with 500');

    process.env.CRON_SECRET = 'valid-receipt-cron-secret-xyz';
    const noAuthRes = await receiptCronPost(new NextRequest('http://localhost:3000/api/cron/receipts', { method: 'POST' }));
    assert.equal(noAuthRes.status, 401);

    const wrongAuthRes = await receiptCronPost(
      new NextRequest('http://localhost:3000/api/cron/receipts', {
        method: 'POST',
        headers: { authorization: 'Bearer wrong-secret' },
      })
    );
    assert.equal(wrongAuthRes.status, 401);

    const adminKeyAuthRes = await receiptCronPost(
      new NextRequest('http://localhost:3000/api/cron/receipts', {
        method: 'POST',
        headers: { 'x-cron-secret': 'forbidden-fallback-key' },
      })
    );
    assert.equal(adminKeyAuthRes.status, 401, 'ADMIN_SETUP_KEY must never authorize receipt cron');
  } finally {
    if (prevCron === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prevCron;
    if (prevAdminKey === undefined) delete process.env.ADMIN_SETUP_KEY;
    else process.env.ADMIN_SETUP_KEY = prevAdminKey;
  }
  console.log('✓ Test 10 Passed: /api/cron/receipts rejects missing, wrong, and ADMIN_SETUP_KEY credentials.');

  // 12. Email-disabled configuration never sends
  const emailRes = await processReceiptEmailOutboxBatch();
  assert.equal(emailRes.disabled, true);
  assert.equal(emailRes.leased, 0);
  console.log('✓ Test 12 Passed: Email-disabled configuration never leases or sends.');

  console.log('--- ALL GROUP 6 ATOMIC RECOVERY & CRON TESTS PASSED ---');
})();
