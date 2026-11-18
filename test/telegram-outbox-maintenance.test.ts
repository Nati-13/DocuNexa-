/**
 * DocuNexa 2.0 — Revision 2.6.12 Phase 2A Acceptance Test Suite
 * Telegram Outbox Queue, Fenced Leaser, and Maintenance Cron Worker
 *
 * Verifies:
 * 1. Successful outbox enqueue
 * 2. Successful lease acquisition
 * 3. Concurrent worker protection
 * 4. Lease expiry and recovery
 * 5. Successful Telegram delivery
 * 6. Telegram API failure and retry
 * 7. Retry limit enforcement
 * 8. Duplicate webhook prevention
 * 9. Invalid cron authentication
 * 10. Valid cron authentication
 * 11. Partial batch failure
 * 12. Maintenance execution idempotency
 */

import assert from 'assert';
import crypto from 'crypto';
import { NextRequest } from 'next/server';

process.env.DOCUNEXA_TEST_ENV = 'true';
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://geohojaknkovgecxgroa.supabase.co';
process.env.TELEGRAM_BOT_USERNAME = 'DocuNexa_Staging_Support_bot';
process.env.TELEGRAM_BOT_TOKEN = '123456789:synthetic-offline-telegram-token';

import {
  setMockAdminSupabaseClient,
  setMockServerSupabaseClient,
} from '../src/lib/supabase/server';

import {
  enqueueTelegramOutboxMessage,
  processTelegramOutboxBatch,
} from '../src/lib/telegram/outbox';

import {
  assertTelegramEnvironmentMatch,
  verifyTelegramBotIdentity,
  setMockTelegramBotIdentity,
  resetTelegramBotVerificationCache,
  sendTelegramMessage,
  sendTelegramPhoto,
  copyTelegramMessage,
  editTelegramMessageText,
  answerTelegramCallbackQuery,
  handleTelegramWebhookUpdate,
  assertTelegramDispatchAuthorized,
} from '../src/lib/telegram/bot';

import {
  PRODUCTION_SUPABASE_PROJECT_REF,
  STAGING_SUPABASE_PROJECT_REF,
} from '../src/lib/supabase/envGuard';

import { GET as cronGet, POST as cronPost } from '../src/app/api/cron/maintenance/route';

interface MockOutboxRow {
  id: string;
  idempotency_key: string;
  update_id: string | null;
  chat_id: number;
  ticket_id: string | null;
  action_type: string;
  payload: any;
  status: 'pending' | 'leased' | 'sent' | 'failed' | 'dead_letter';
  delivery_fencing_token: string | null;
  attempt_count: number;
  last_error: string | null;
  lease_expires_at: string | null;
  next_attempt_at: string;
  created_at: string;
  sent_at: string | null;
}

interface MockDbState {
  telegram_outbox: MockOutboxRow[];
  provisional_payment_observations: Array<{
    id: string;
    status: string;
    expires_at: string;
    updated_at: string;
  }>;
  payment_orders: Array<{
    id: string;
    status: string;
    expires_at: string;
    updated_at: string;
  }>;
  admin_telegram_enrollment_challenges: Array<{
    id: string;
    status: string;
    expires_at: string;
  }>;
}

let dbState: MockDbState;
let seq = 1;

function createMockSupabase(state: MockDbState) {
  function makeQuery(table: string) {
    let op: 'select' | 'insert' | 'update' | 'upsert' = 'select';
    let payload: any = null;
    let filters: Array<[string, any, string?]> = [];

    function execute(): { data: any; error: any } {
      const rows = ((state as any)[table] ||= []);
      if (op === 'insert') {
        const items = Array.isArray(payload) ? payload : [payload];
        const inserted: any[] = [];
        for (const item of items) {
          // Check unique idempotency_key for outbox
          if (table === 'telegram_outbox' && rows.some((r: any) => r.idempotency_key === item.idempotency_key)) {
            return {
              data: null,
              error: { code: '23505', message: 'duplicate key value violates unique constraint "telegram_outbox_idempotency_key_key"' },
            };
          }
          const copy = {
            id: `ob-mock-${seq++}`,
            attempt_count: 0,
            status: 'pending',
            created_at: new Date().toISOString(),
            next_attempt_at: new Date().toISOString(),
            delivery_fencing_token: null,
            lease_expires_at: null,
            sent_at: null,
            last_error: null,
            ...item,
          };
          rows.push(copy);
          inserted.push({ ...copy });
        }
        return { data: Array.isArray(payload) ? inserted : inserted[0], error: null };
      }

      const matching = rows.filter((r: any) =>
        filters.every(([col, val, op]) => {
          if (op === 'lt') return new Date(r[col]).getTime() < new Date(val).getTime();
          return String(r[col]) === String(val);
        })
      );

      if (op === 'update') {
        const updated: any[] = [];
        for (const r of matching) {
          Object.assign(r, payload);
          updated.push({ ...r });
        }
        return { data: updated, error: null };
      }

      return { data: matching.map((r: any) => ({ ...r })), error: null };
    }

    const q: any = {
      select() { return q; },
      insert(data: any) { op = 'insert'; payload = data; return q; },
      update(data: any) { op = 'update'; payload = data; return q; },
      eq(col: string, val: any) { filters.push([col, val]); return q; },
      lt(col: string, val: any) { filters.push([col, val, 'lt']); return q; },
      single() {
        const res = execute();
        const row = Array.isArray(res.data) ? (res.data[0] ?? null) : res.data;
        if (!res.error && !row) return Promise.resolve({ data: null, error: { code: 'PGRST116', message: 'No rows' } });
        return Promise.resolve({ data: row, error: res.error });
      },
      maybeSingle() {
        const res = execute();
        const row = Array.isArray(res.data) ? (res.data[0] ?? null) : res.data;
        return Promise.resolve({ data: row, error: null });
      },
      then(resolve: any) {
        return Promise.resolve(execute()).then(resolve);
      },
    };
    return q;
  }

  return {
    from: (table: string) => makeQuery(table),
    rpc: (fn: string, args: any) => {
      const now = Date.now();

      if (fn === 'lease_telegram_outbox_batch') {
        const batchSize = Math.min(Math.max(args?.p_batch_size ?? 10, 1), 100);
        const leaseSec = Math.min(Math.max(args?.p_lease_seconds ?? 30, 5), 300);

        // 1. Transition expired leases with >= 5 attempts to dead_letter
        for (const row of state.telegram_outbox) {
          if (
            row.status === 'leased' &&
            row.lease_expires_at &&
            new Date(row.lease_expires_at).getTime() < now &&
            row.attempt_count >= 5
          ) {
            row.status = 'dead_letter';
            row.delivery_fencing_token = null;
            row.lease_expires_at = null;
          }
        }

        // 2. Select available rows
        const available = state.telegram_outbox.filter((row) => {
          const isPendingReady =
            row.status === 'pending' &&
            new Date(row.next_attempt_at).getTime() <= now;
          const isLeaseExpired =
            row.status === 'leased' &&
            row.lease_expires_at &&
            new Date(row.lease_expires_at).getTime() < now;

          return (isPendingReady || isLeaseExpired) && row.attempt_count < 5;
        }).slice(0, batchSize);

        const leased: any[] = [];
        for (const row of available) {
          const fencingToken = crypto.randomUUID();
          row.status = 'leased';
          row.delivery_fencing_token = fencingToken;
          row.attempt_count += 1;
          row.lease_expires_at = new Date(now + leaseSec * 1000).toISOString();

          leased.push({
            id: row.id,
            chat_id: row.chat_id,
            action_type: row.action_type,
            payload: row.payload,
            delivery_fencing_token: fencingToken,
          });
        }

        return Promise.resolve({ data: leased, error: null });
      }

      if (fn === 'finalize_telegram_outbox_delivery') {
        const { p_outbox_id, p_delivery_token, p_status, p_last_error, p_retry_delay_seconds } = args;

        const row = state.telegram_outbox.find((r) => r.id === p_outbox_id);
        if (!row) {
          return Promise.resolve({ data: { success: false, error: 'Outbox row not found.', code: 'OUTBOX_NOT_FOUND' }, error: null });
        }

        if (row.status !== 'leased') {
          return Promise.resolve({
            data: { success: false, error: `Outbox row is not in active leased status: ${row.status}`, code: 'OUTBOX_NOT_IN_LEASED_STATE' },
            error: null,
          });
        }

        if (row.delivery_fencing_token !== p_delivery_token) {
          return Promise.resolve({
            data: { success: false, error: 'Stale delivery token.', code: 'STALE_DELIVERY_TOKEN' },
            error: null,
          });
        }

        if (row.lease_expires_at && new Date(row.lease_expires_at).getTime() <= now) {
          return Promise.resolve({
            data: { success: false, error: 'Delivery lease expired before completion.', code: 'LEASE_EXPIRED' },
            error: null,
          });
        }

        if (p_status === 'sent') {
          row.status = 'sent';
          row.sent_at = new Date().toISOString();
          row.delivery_fencing_token = null;
          row.lease_expires_at = null;
          row.last_error = null;
        } else if (p_status === 'failed') {
          if (row.attempt_count >= 5) {
            row.status = 'dead_letter';
            row.last_error = p_last_error || null;
            row.delivery_fencing_token = null;
            row.lease_expires_at = null;
          } else {
            const retrySec = p_retry_delay_seconds || 30;
            row.status = 'pending';
            row.last_error = p_last_error || null;
            row.next_attempt_at = new Date(now + retrySec * 1000).toISOString();
            row.delivery_fencing_token = null;
            row.lease_expires_at = null;
          }
        } else if (p_status === 'dead_letter') {
          row.status = 'dead_letter';
          row.last_error = p_last_error || null;
          row.delivery_fencing_token = null;
          row.lease_expires_at = null;
        }

        return Promise.resolve({
          data: { success: true, status: row.status, outbox_id: row.id },
          error: null,
        });
      }

      if (fn === 'reconcile_and_expire_payments') {
        let expiredObs = 0;
        let expiredOrders = 0;

        for (const obs of state.provisional_payment_observations) {
          if (obs.status === 'observed' && new Date(obs.expires_at).getTime() < now) {
            obs.status = 'expired';
            obs.updated_at = new Date().toISOString();
            expiredObs++;
          }
        }

        for (const ord of state.payment_orders) {
          if (ord.status === 'pending' && new Date(ord.expires_at).getTime() < now) {
            ord.status = 'expired';
            ord.updated_at = new Date().toISOString();
            expiredOrders++;
          }
        }

        return Promise.resolve({
          data: {
            success: true,
            expired_observations: expiredObs,
            expired_orders: expiredOrders,
            expired_pending_orders: expiredOrders,
            expired_detected_orders: 0,
            timestamp: new Date().toISOString(),
          },
          error: null,
        });
      }

      return Promise.resolve({ data: null, error: null });
    },
    auth: {
      getUser: () => Promise.resolve({ data: { user: null }, error: null }),
    },
  };
}

function resetDb() {
  dbState = {
    telegram_outbox: [],
    provisional_payment_observations: [],
    payment_orders: [],
    admin_telegram_enrollment_challenges: [],
  };

  const mockDb = createMockSupabase(dbState);
  setMockAdminSupabaseClient(mockDb);
  setMockServerSupabaseClient(mockDb);
}

// Intercept Telegram Bot API fetch calls
const outboundApiCalls: Array<{ method: string; body: any }> = [];
let mockApiShouldFail = false;
let mockApiErrorCode = 500;
let mockApiErrorDescription = 'Internal Telegram Server Error';

const originalFetch = global.fetch;
global.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const urlStr = String(input);
  if (urlStr.includes('api.telegram.org')) {
    const method = urlStr.split('/').pop() || 'unknown';
    let body: any = null;
    if (init?.body && typeof init.body === 'string') {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    }
    outboundApiCalls.push({ method, body });

    if (mockApiShouldFail) {
      return new Response(
        JSON.stringify({
          ok: false,
          error_code: mockApiErrorCode,
          description: mockApiErrorDescription,
        }),
        { status: mockApiErrorCode, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({ ok: true, result: { message_id: Math.floor(Math.random() * 90000) + 1000 } }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }
  return originalFetch(input, init);
};

let passedCount = 0;
let failedCount = 0;

async function test(name: string, fn: () => Promise<void>) {
  try {
    resetDb();
    outboundApiCalls.length = 0;
    mockApiShouldFail = false;
    mockApiErrorCode = 500;
    mockApiErrorDescription = 'Internal Telegram Server Error';
    await fn();
    console.log(`✓ [PASS] ${name}`);
    passedCount++;
  } catch (err: any) {
    console.error(`✗ [FAIL] ${name}:`, err.message);
    if (err.stack) console.error(err.stack);
    failedCount++;
  }
}

async function runAllTests() {
  console.log('\n================================================================');
  console.log('   DOCUNEXA 2.0 — PHASE 2A: OUTBOX & MAINTENANCE WORKER AUDIT');
  console.log('================================================================\n');

  process.env.TELEGRAM_BOT_TOKEN = 'mock_bot_token_1234567890';
  process.env.CRON_SECRET = 'test_cron_secret_secure_999';

  // 1. Successful outbox enqueue
  await test('1. Successful outbox enqueue inserts pending row with idempotency key', async () => {
    const res = await enqueueTelegramOutboxMessage({
      idempotencyKey: 'msg_test_001',
      chatId: 12345678,
      actionType: 'send_message',
      payload: { text: 'Hello customer from outbox' },
    });

    assert.strictEqual(res.success, true);
    assert.strictEqual(res.deduplicated, false);
    assert.ok(res.outboxId);

    const stored = dbState.telegram_outbox.find((r) => r.id === res.outboxId);
    assert.ok(stored);
    assert.strictEqual(stored?.status, 'pending');
    assert.strictEqual(stored?.chat_id, 12345678);
    assert.strictEqual(stored?.attempt_count, 0);
  });

  // 2. Successful lease acquisition
  await test('2. Successful lease acquisition locks row and issues delivery fencing token', async () => {
    await enqueueTelegramOutboxMessage({
      idempotencyKey: 'msg_test_002',
      chatId: 22334455,
      actionType: 'send_message',
      payload: { text: 'Testing lease' },
    });

    const mockAdmin = createMockSupabase(dbState);
    const leaseRes = await mockAdmin.rpc('lease_telegram_outbox_batch', {
      p_batch_size: 10,
      p_lease_seconds: 30,
    });

    const leasedBatch = leaseRes.data as any[];
    assert.strictEqual(leasedBatch.length, 1);
    const leased = leasedBatch[0];
    assert.strictEqual(leased.chat_id, 22334455);
    assert.ok(leased.delivery_fencing_token);

    const stored = dbState.telegram_outbox.find((r) => r.id === leased.id);
    assert.strictEqual(stored?.status, 'leased');
    assert.strictEqual(stored?.attempt_count, 1);
    assert.strictEqual(stored?.delivery_fencing_token, leased.delivery_fencing_token);
  });

  // 3. Concurrent worker protection
  await test('3. Concurrent worker protection: active leased rows are skipped by second worker', async () => {
    await enqueueTelegramOutboxMessage({
      idempotencyKey: 'msg_test_003',
      chatId: 33445566,
      actionType: 'send_message',
      payload: { text: 'Concurrent test' },
    });

    const worker1 = createMockSupabase(dbState);
    const worker2 = createMockSupabase(dbState);

    // Worker 1 leases the batch
    const batch1 = await worker1.rpc('lease_telegram_outbox_batch', { p_batch_size: 10, p_lease_seconds: 30 });
    const b1Data = batch1.data as any[];
    assert.strictEqual(b1Data.length, 1);

    // Worker 2 attempts to lease simultaneously
    const batch2 = await worker2.rpc('lease_telegram_outbox_batch', { p_batch_size: 10, p_lease_seconds: 30 });
    const b2Data = batch2.data as any[];
    assert.strictEqual(b2Data.length, 0, 'Active lease must be skipped (SKIP LOCKED)');
  });

  // 4. Lease expiry and recovery
  await test('4. Lease expiry and recovery: expired lease is reclaimed by next worker with fresh fencing token', async () => {
    await enqueueTelegramOutboxMessage({
      idempotencyKey: 'msg_test_004',
      chatId: 44556677,
      actionType: 'send_message',
      payload: { text: 'Expired lease test' },
    });

    const worker1 = createMockSupabase(dbState);
    const batch1 = await worker1.rpc('lease_telegram_outbox_batch', { p_batch_size: 10, p_lease_seconds: 5 });
    const b1Data = batch1.data as any[];
    const firstFencingToken = b1Data[0].delivery_fencing_token;

    // Simulate worker 1 crashing and lease expiring (expire 10 seconds ago)
    const stored = dbState.telegram_outbox[0];
    stored.lease_expires_at = new Date(Date.now() - 10_000).toISOString();

    // Worker 2 leases
    const worker2 = createMockSupabase(dbState);
    const batch2 = await worker2.rpc('lease_telegram_outbox_batch', { p_batch_size: 10, p_lease_seconds: 30 });
    const b2Data = batch2.data as any[];
    assert.strictEqual(b2Data.length, 1);
    assert.notStrictEqual(b2Data[0].delivery_fencing_token, firstFencingToken, 'New fencing token issued');
    assert.strictEqual(stored.attempt_count, 2, 'Attempt count incremented upon reclaim');
  });

  // 5. Successful Telegram delivery
  await test('5. Successful Telegram delivery sends API request and finalizes row as sent', async () => {
    await enqueueTelegramOutboxMessage({
      idempotencyKey: 'msg_test_005',
      chatId: 55667788,
      actionType: 'send_message',
      payload: { text: 'Delivery success test' },
    });

    const summary = await processTelegramOutboxBatch({ batchSize: 10 });
    assert.strictEqual(summary.leased, 1);
    assert.strictEqual(summary.sent, 1);
    assert.strictEqual(summary.failed, 0);

    const stored = dbState.telegram_outbox[0];
    assert.strictEqual(stored.status, 'sent');
    assert.ok(stored.sent_at);
    assert.strictEqual(stored.delivery_fencing_token, null);

    assert.ok(outboundApiCalls.some((c) => c.method === 'sendMessage' && c.body.chat_id === 55667788));
  });

  // 6. Telegram API failure and retry
  await test('6. Telegram API failure transitions row to pending with retry backoff', async () => {
    mockApiShouldFail = true;
    mockApiErrorCode = 500;
    mockApiErrorDescription = 'Internal Telegram Server Error';

    await enqueueTelegramOutboxMessage({
      idempotencyKey: 'msg_test_006',
      chatId: 66778899,
      actionType: 'send_message',
      payload: { text: 'Retry test' },
    });

    const summary = await processTelegramOutboxBatch({ batchSize: 10 });
    assert.strictEqual(summary.leased, 1);
    assert.strictEqual(summary.sent, 0);
    assert.strictEqual(summary.failed, 1);

    const stored = dbState.telegram_outbox[0];
    assert.strictEqual(stored.status, 'pending');
    assert.strictEqual(stored.attempt_count, 1);
    assert.ok(stored.last_error?.includes('Internal Telegram Server Error'));
    assert.strictEqual(stored.delivery_fencing_token, null);
  });

  // 7. Retry limit enforcement
  await test('7. Retry limit enforcement: 5th failure transitions message to dead_letter', async () => {
    mockApiShouldFail = true;
    mockApiErrorCode = 500;

    await enqueueTelegramOutboxMessage({
      idempotencyKey: 'msg_test_007',
      chatId: 77889900,
      actionType: 'send_message',
      payload: { text: 'Dead letter test' },
    });

    // Manually set attempt count to 4 (so next failure is attempt 5)
    dbState.telegram_outbox[0].attempt_count = 4;

    const summary = await processTelegramOutboxBatch({ batchSize: 10 });
    assert.strictEqual(summary.leased, 1);
    assert.strictEqual(summary.deadLettered, 1);

    const stored = dbState.telegram_outbox[0];
    assert.strictEqual(stored.status, 'dead_letter');
    assert.strictEqual(stored.attempt_count, 5);
  });

  // 8. Duplicate webhook prevention
  await test('8. Duplicate webhook prevention: duplicate idempotency key is deduplicated', async () => {
    const res1 = await enqueueTelegramOutboxMessage({
      idempotencyKey: 'webhook_update_998877',
      chatId: 123456,
      actionType: 'send_message',
      payload: { text: 'Original message' },
    });
    assert.strictEqual(res1.success, true);
    assert.strictEqual(res1.deduplicated, false);

    // Duplicate submission
    const res2 = await enqueueTelegramOutboxMessage({
      idempotencyKey: 'webhook_update_998877',
      chatId: 123456,
      actionType: 'send_message',
      payload: { text: 'Duplicate message' },
    });
    assert.strictEqual(res2.success, true);
    assert.strictEqual(res2.deduplicated, true);
    assert.strictEqual(res2.outboxId, res1.outboxId);

    // Only one row exists in database
    assert.strictEqual(dbState.telegram_outbox.length, 1);
  });

  // 9. Invalid cron authentication
  await test('9. Invalid cron authentication returns 401 Unauthorized', async () => {
    const req = new NextRequest('http://localhost:3000/api/cron/maintenance', {
      headers: {
        authorization: 'Bearer bad_secret_token_123',
      },
    });

    const res = await cronGet(req);
    assert.strictEqual(res.status, 401);
    const body = await res.json();
    assert.ok(body.error?.includes('Unauthorized'));
  });

  // 9b. ADMIN_SETUP_KEY is strictly rejected as cron credentials
  await test('9b. ADMIN_SETUP_KEY fallback removal: cannot authenticate cron requests', async () => {
    process.env.ADMIN_SETUP_KEY = 'super_secret_admin_setup_key_999';
    const req = new NextRequest('http://localhost:3000/api/cron/maintenance', {
      headers: {
        authorization: `Bearer ${process.env.ADMIN_SETUP_KEY}`,
      },
    });

    const res = await cronGet(req);
    assert.strictEqual(res.status, 401, 'ADMIN_SETUP_KEY must not authorize cron maintenance');
    const body = await res.json();
    assert.ok(body.error?.includes('Unauthorized'));
  });

  // 9c. Missing CRON_SECRET on server fails closed with 500
  await test('9c. Missing CRON_SECRET on server fails closed with 500', async () => {
    const savedCronSecret = process.env.CRON_SECRET;
    delete process.env.CRON_SECRET;

    try {
      const req = new NextRequest('http://localhost:3000/api/cron/maintenance', {
        headers: {
          authorization: 'Bearer any_secret',
        },
      });

      const res = await cronGet(req);
      assert.strictEqual(res.status, 500, 'Unconfigured CRON_SECRET must fail closed with 500');
      const body = await res.json();
      assert.ok(body.error?.includes('not configured'));
    } finally {
      process.env.CRON_SECRET = savedCronSecret;
    }
  });

  // 9d. Missing auth header returns 401
  await test('9d. Missing auth header returns 401 Unauthorized', async () => {
    const req = new NextRequest('http://localhost:3000/api/cron/maintenance');
    const res = await cronGet(req);
    assert.strictEqual(res.status, 401);
  });

  // 9e. Valid x-cron-secret header succeeds
  await test('9e. Valid x-cron-secret header executes maintenance', async () => {
    const req = new NextRequest('http://localhost:3000/api/cron/maintenance', {
      headers: {
        'x-cron-secret': process.env.CRON_SECRET || 'test_cron_secret',
      },
    });

    const res = await cronGet(req);
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.success, true);
  });

  // 10. Valid cron authentication
  await test('10. Valid cron authentication executes maintenance and returns sanitized summary', async () => {
    // Seed outbox message
    await enqueueTelegramOutboxMessage({
      idempotencyKey: 'cron_test_001',
      chatId: 99887766,
      actionType: 'send_message',
      payload: { text: 'Cron batch message' },
    });

    // Seed expired provisional observation & order
    dbState.provisional_payment_observations.push({
      id: 'obs-expired',
      status: 'observed',
      expires_at: new Date(Date.now() - 60_000).toISOString(),
      updated_at: new Date().toISOString(),
    });
    dbState.payment_orders.push({
      id: 'ord-expired',
      status: 'pending',
      expires_at: new Date(Date.now() - 60_000).toISOString(),
      updated_at: new Date().toISOString(),
    });

    const req = new NextRequest('http://localhost:3000/api/cron/maintenance', {
      headers: {
        authorization: `Bearer ${process.env.CRON_SECRET}`,
      },
    });

    const res = await cronGet(req);
    assert.strictEqual(res.status, 200);
    const body = await res.json();

    assert.strictEqual(body.success, true);
    assert.strictEqual(body.outbox.sent, 1);
    assert.strictEqual(body.payments.expired_observations, 1);
    assert.strictEqual(body.payments.expired_orders, 1);
    assert.ok(body.executionTimeMs >= 0);

    // Assert zero tokens or secrets in JSON response
    const jsonStr = JSON.stringify(body);
    assert.ok(!jsonStr.includes('mock_bot_token'));
    assert.ok(!jsonStr.includes('test_cron_secret'));
  });

  // 11. Partial batch failure
  await test('11. Partial batch failure: individual errors do not drop or fail valid messages', async () => {
    // Message 1: valid chat
    await enqueueTelegramOutboxMessage({
      idempotencyKey: 'batch_item_1',
      chatId: 111111,
      actionType: 'send_message',
      payload: { text: 'Item 1 should succeed' },
    });

    // Message 2: will trigger 403 blocked error
    await enqueueTelegramOutboxMessage({
      idempotencyKey: 'batch_item_2',
      chatId: 222222,
      actionType: 'send_message',
      payload: { text: 'Item 2 will fail' },
    });

    // Custom fetch mock to fail only chat 222222
    const prevFetch = global.fetch;
    global.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const body = JSON.parse(String(init?.body || '{}'));
      if (body.chat_id === 222222) {
        return new Response(
          JSON.stringify({ ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({ ok: true, result: { message_id: 8881 } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    try {
      const summary = await processTelegramOutboxBatch({ batchSize: 10 });
      assert.strictEqual(summary.leased, 2);
      assert.strictEqual(summary.sent, 1);
      assert.strictEqual(summary.deadLettered, 1, 'Blocked user message transitions to dead_letter');

      const item1 = dbState.telegram_outbox.find((r) => r.chat_id === 111111);
      const item2 = dbState.telegram_outbox.find((r) => r.chat_id === 222222);

      assert.strictEqual(item1?.status, 'sent');
      assert.strictEqual(item2?.status, 'dead_letter');
    } finally {
      global.fetch = prevFetch;
    }
  });

  // 12. Maintenance execution idempotency
  await test('12. Maintenance execution idempotency: repeated cron triggers produce safe no-op runs', async () => {
    const req1 = new NextRequest('http://localhost:3000/api/cron/maintenance', {
      headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
    });
    const res1 = await cronGet(req1);
    assert.strictEqual(res1.status, 200);
    const body1 = await res1.json();
    assert.strictEqual(body1.outbox.leased, 0);

    const req2 = new NextRequest('http://localhost:3000/api/cron/maintenance', {
      headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
    });
    const res2 = await cronGet(req2);
    assert.strictEqual(res2.status, 200);
    const body2 = await res2.json();
    assert.strictEqual(body2.outbox.leased, 0);
  });

  // 13. Production database and production bot pairing
  await test('13. Production database and production bot pairing validates successfully', async () => {
    const res = assertTelegramEnvironmentMatch('docunexa_bot', `https://${PRODUCTION_SUPABASE_PROJECT_REF}.supabase.co`);
    assert.strictEqual(res.valid, true);
    assert.strictEqual(res.environment, 'production');
    assert.strictEqual(res.projectRef, PRODUCTION_SUPABASE_PROJECT_REF);
  });

  // 14. Staging database and staging bot pairing
  await test('14. Staging database and staging bot pairing validates successfully', async () => {
    const res = assertTelegramEnvironmentMatch('DocuNexa_Staging_Support_bot', `https://${STAGING_SUPABASE_PROJECT_REF}.supabase.co`);
    assert.strictEqual(res.valid, true);
    assert.strictEqual(res.environment, 'staging');
    assert.strictEqual(res.projectRef, STAGING_SUPABASE_PROJECT_REF);
  });

  // 15. Staging database rejects production bot
  await test('15. Staging database rejects production bot (@docunexa_bot) fail-closed', async () => {
    const res = assertTelegramEnvironmentMatch('docunexa_bot', `https://${STAGING_SUPABASE_PROJECT_REF}.supabase.co`);
    assert.strictEqual(res.valid, false);
    assert.ok(res.error?.includes('Cross-environment mismatch'));
  });

  // 16. Production database rejects staging bot
  await test('16. Production database rejects staging bot (@DocuNexa_Staging_Support_bot) fail-closed', async () => {
    const res = assertTelegramEnvironmentMatch('DocuNexa_Staging_Support_bot', `https://${PRODUCTION_SUPABASE_PROJECT_REF}.supabase.co`);
    assert.strictEqual(res.valid, false);
    assert.ok(res.error?.includes('Cross-environment mismatch'));
  });

  // 17. Unknown or missing bot identity rejected
  await test('17. Unknown or missing bot identity is rejected fail-closed', async () => {
    const res1 = assertTelegramEnvironmentMatch('unrecognized_rogue_bot', `https://${STAGING_SUPABASE_PROJECT_REF}.supabase.co`);
    assert.strictEqual(res1.valid, false);
    assert.ok(res1.error?.includes('unrecognized bot'));

    const res2 = assertTelegramEnvironmentMatch('', `https://${STAGING_SUPABASE_PROJECT_REF}.supabase.co`);
    assert.strictEqual(res2.valid, false);
    assert.ok(res2.error?.includes('empty or missing'));
  });

  // 18. Legacy unstamped messages quarantined
  await test('18. Legacy unstamped messages without origin metadata are quarantined to dead_letter', async () => {
    // Insert a legacy outbox message with NO _origin metadata
    dbState.telegram_outbox.push({
      id: 'legacy-outbox-001',
      idempotency_key: 'legacy_key_001',
      update_id: null,
      chat_id: 99887766,
      ticket_id: null,
      action_type: 'send_message',
      payload: { text: 'Legacy message lacking origin metadata' }, // NO _origin
      status: 'pending',
      delivery_fencing_token: null,
      attempt_count: 0,
      last_error: null,
      lease_expires_at: null,
      next_attempt_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
      sent_at: null,
    });

    const summary = await processTelegramOutboxBatch({ batchSize: 10 });
    assert.strictEqual(summary.leased, 1);
    assert.strictEqual(summary.sent, 0);
    assert.strictEqual(summary.deadLettered, 1);
    assert.strictEqual(summary.details[0].status, 'dead_letter');
    assert.ok(summary.details[0].error?.includes('Quarantined: legacy outbox message lacks verifiable environment origin metadata'));

    const stored = dbState.telegram_outbox.find((r) => r.id === 'legacy-outbox-001');
    assert.strictEqual(stored?.status, 'dead_letter');
    assert.ok(stored?.last_error?.includes('Quarantined: legacy outbox message'));
  });

  // 19. Payment reconciliation failure returns HTTP 500
  await test('19. Maintenance route returns HTTP 500 when payment reconciliation fails', async () => {
    const failingSupabase = {
      ...createMockSupabase(dbState),
      rpc: (fn: string, args: any) => {
        if (fn === 'reconcile_and_expire_payments') {
          return Promise.resolve({
            data: { success: false, error: 'Payment reconciliation deadlock' },
            error: null,
          });
        }
        return createMockSupabase(dbState).rpc(fn, args);
      },
    };

    setMockAdminSupabaseClient(failingSupabase);

    try {
      const req = new NextRequest('http://localhost:3000/api/cron/maintenance', {
        headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
      });
      const res = await cronGet(req);
      assert.strictEqual(res.status, 500, 'Must return HTTP 500 on payment reconciliation failure');
      const body = await res.json();
      assert.strictEqual(body.success, false);
      assert.ok(body.error?.includes('Payment reconciliation failure'));
      assert.strictEqual(body.payments.success, false);
    } finally {
      setMockAdminSupabaseClient(createMockSupabase(dbState));
    }
  });

  // 20. Outbox processing exception returns HTTP 500
  await test('20. Maintenance route returns HTTP 500 when outbox worker encounters an error', async () => {
    const failingSupabase = {
      ...createMockSupabase(dbState),
      rpc: (fn: string, args: any) => {
        if (fn === 'lease_telegram_outbox_batch') {
          return Promise.resolve({
            data: null,
            error: { code: 'PGRST500', message: 'Outbox lease lock acquisition timeout' },
          });
        }
        return createMockSupabase(dbState).rpc(fn, args);
      },
    };

    setMockAdminSupabaseClient(failingSupabase);

    try {
      const req = new NextRequest('http://localhost:3000/api/cron/maintenance', {
        headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
      });
      const res = await cronGet(req);
      assert.strictEqual(res.status, 500, 'Must return HTTP 500 on outbox worker error');
      const body = await res.json();
      assert.strictEqual(body.success, false);
      assert.ok(body.error?.includes('Outbox worker error'));
      assert.ok(body.outbox.workerError?.includes('Outbox lease lock acquisition timeout'));
    } finally {
      setMockAdminSupabaseClient(createMockSupabase(dbState));
    }
  });

  // 21. Direct Telegram text dispatch with correct bot identity
  await test('21. Direct Telegram text dispatch with correct bot identity succeeds', async () => {
    setMockTelegramBotIdentity({
      id: 999111,
      isBot: true,
      username: 'DocuNexa_Staging_Support_bot',
      firstName: 'Staging Support Bot',
    });

    const prevFetch = global.fetch;
    let dispatchedBody: any = null;
    global.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      dispatchedBody = JSON.parse(String(init?.body || '{}'));
      return new Response(
        JSON.stringify({ ok: true, result: { message_id: 991 } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    try {
      const res = await sendTelegramMessage(555111, 'Direct text dispatch test');
      assert.strictEqual(res.ok, true);
      assert.strictEqual(res.messageId, 991);
      assert.strictEqual(dispatchedBody?.chat_id, 555111);
      assert.strictEqual(dispatchedBody?.text, 'Direct text dispatch test');
    } finally {
      global.fetch = prevFetch;
      setMockTelegramBotIdentity(null);
    }
  });

  // 22. Direct Telegram photo dispatch with correct bot identity
  await test('22. Direct Telegram photo dispatch with correct bot identity succeeds', async () => {
    setMockTelegramBotIdentity({
      id: 999111,
      isBot: true,
      username: 'DocuNexa_Staging_Support_bot',
      firstName: 'Staging Support Bot',
    });

    const prevFetch = global.fetch;
    let dispatchedBody: any = null;
    global.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      dispatchedBody = JSON.parse(String(init?.body || '{}'));
      return new Response(
        JSON.stringify({ ok: true, result: { message_id: 992 } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    try {
      const res = await sendTelegramPhoto(555111, 'https://example.com/welcome.png', {
        caption: 'Direct photo test',
      });
      assert.strictEqual(res.ok, true);
      assert.strictEqual(res.messageId, 992);
      assert.strictEqual(dispatchedBody?.chat_id, 555111);
      assert.strictEqual(dispatchedBody?.photo, 'https://example.com/welcome.png');
      assert.strictEqual(dispatchedBody?.caption, 'Direct photo test');
    } finally {
      global.fetch = prevFetch;
      setMockTelegramBotIdentity(null);
    }
  });

  // 23. Webhook reply using an incorrect bot identity
  await test('23. Webhook reply using an incorrect bot identity is rejected fail-closed', async () => {
    setMockTelegramBotIdentity({
      id: 999999,
      isBot: true,
      username: 'unrecognized_rogue_bot',
      firstName: 'Rogue Bot',
    });

    try {
      process.env.TELEGRAM_WEBHOOK_SECRET = 'valid_test_webhook_secret';
      const update = { update_id: 991, message: { chat: { id: 555111 }, text: '/start' } };
      const res = await handleTelegramWebhookUpdate(update, 'valid_test_webhook_secret');
      assert.strictEqual(res.ok, false);
      assert.strictEqual(res.handled, 'rejected');
      assert.ok(res.error?.includes('TELEGRAM_ISOLATION_VIOLATION'));
    } finally {
      setMockTelegramBotIdentity(null);
    }
  });

  // 24. Staging webhook cannot use production bot
  await test('24. Staging webhook cannot use production bot (@docunexa_bot)', async () => {
    setMockTelegramBotIdentity({
      id: 777777,
      isBot: true,
      username: 'docunexa_bot', // Production bot on Staging DB!
      firstName: 'DocuNexa Production Bot',
    });

    try {
      process.env.TELEGRAM_WEBHOOK_SECRET = 'valid_test_webhook_secret';
      const update = { update_id: 992, message: { chat: { id: 555111 }, text: '/start' } };
      const res = await handleTelegramWebhookUpdate(update, 'valid_test_webhook_secret');
      assert.strictEqual(res.ok, false);
      assert.strictEqual(res.handled, 'rejected');
      assert.ok(res.error?.includes('Cross-environment mismatch'));
      assert.ok(res.error?.includes('cannot dispatch via PRODUCTION bot'));
    } finally {
      setMockTelegramBotIdentity(null);
    }
  });

  // 25. Every Telegram dispatch path invokes the guard
  await test('25. Every Telegram dispatch path invokes the guard and fails closed', async () => {
    setMockTelegramBotIdentity({
      id: 777777,
      isBot: true,
      username: 'docunexa_bot', // Mismatched on Staging DB
      firstName: 'DocuNexa Production Bot',
    });

    const prevFetch = global.fetch;
    let fetchCalled = false;
    global.fetch = async (): Promise<Response> => {
      fetchCalled = true;
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    try {
      // 1. sendTelegramMessage
      const resMsg = await sendTelegramMessage(111, 'Blocked text');
      assert.strictEqual(resMsg.ok, false);
      assert.strictEqual(resMsg.errorCode, 403);
      assert.ok(resMsg.description?.includes('TELEGRAM_ISOLATION_VIOLATION'));

      // 2. sendTelegramPhoto
      const resPhoto = await sendTelegramPhoto(111, 'https://example.com/blocked.jpg');
      assert.strictEqual(resPhoto.ok, false);
      assert.strictEqual(resPhoto.errorCode, 403);
      assert.ok(resPhoto.description?.includes('TELEGRAM_ISOLATION_VIOLATION'));

      // 3. copyTelegramMessage
      const resCopy = await copyTelegramMessage(111, 222, 333);
      assert.strictEqual(resCopy.ok, false);
      assert.ok(resCopy.description?.includes('TELEGRAM_ISOLATION_VIOLATION'));

      // 4. editTelegramMessageText
      const resEdit = await editTelegramMessageText(111, 222, 'Blocked edit');
      assert.strictEqual(resEdit.ok, false);
      assert.strictEqual(resEdit.errorCode, 403);
      assert.ok(resEdit.description?.includes('TELEGRAM_ISOLATION_VIOLATION'));

      // 5. answerTelegramCallbackQuery
      const resAnswer = await answerTelegramCallbackQuery('cb_blocked');
      assert.strictEqual(resAnswer.ok, false);
      assert.ok(resAnswer.description?.includes('TELEGRAM_ISOLATION_VIOLATION'));

      // Crucial: Zero HTTP calls reached api.telegram.org
      assert.strictEqual(fetchCalled, false, 'No outbound HTTP request may be attempted when guard fails');
    } finally {
      global.fetch = prevFetch;
      setMockTelegramBotIdentity(null);
    }
  });

  // 26 & 27. Telegram send succeeds but finalization RPC fails, then recovery succeeds
  await test('26 & 27. Telegram send succeeds, finalization recovers on retry, and row is marked sent', async () => {
    let finalizeCallCount = 0;
    const recoveringDbState = {
      ...createMockSupabase(dbState),
      rpc: (fn: string, args: any) => {
        if (fn === 'finalize_telegram_outbox_delivery' && args.p_status === 'sent') {
          finalizeCallCount++;
          if (finalizeCallCount === 1) {
            // First attempt fails with transient DB lock timeout
            return Promise.resolve({ data: null, error: { message: 'Transient DB lock acquisition error' } });
          }
          // Second attempt succeeds
          return createMockSupabase(dbState).rpc(fn, args);
        }
        return createMockSupabase(dbState).rpc(fn, args);
      },
    };

    setMockAdminSupabaseClient(recoveringDbState);

    await enqueueTelegramOutboxMessage({
      idempotencyKey: 'msg_fin_recovery_001',
      chatId: 889911,
      actionType: 'send_message',
      payload: { text: 'Finalization recovery test' },
    });

    const prevFetch = global.fetch;
    global.fetch = async (): Promise<Response> => {
      return new Response(
        JSON.stringify({ ok: true, result: { message_id: 88991 } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    try {
      const summary = await processTelegramOutboxBatch({ batchSize: 1 });
      assert.strictEqual(finalizeCallCount, 2, 'Finalize must retry and succeed on attempt 2');
      assert.strictEqual(summary.sent, 1);
      assert.strictEqual(summary.failed, 0);
      assert.strictEqual(summary.uncertainDeliveries, 0);
      assert.strictEqual(summary.details[0].status, 'sent');

      const row = dbState.telegram_outbox.find((r) => r.idempotency_key === 'msg_fin_recovery_001');
      assert.strictEqual(row?.status, 'sent');
    } finally {
      global.fetch = prevFetch;
      setMockAdminSupabaseClient(createMockSupabase(dbState));
    }
  });

  // 28. Finalization recovery fails after max attempts and marks uncertain delivery
  await test('28. Finalization recovery fails after max attempts, marking uncertain delivery and worker error', async () => {
    let finalizeCallCount = 0;
    const persistentlyFailingDb = {
      ...createMockSupabase(dbState),
      rpc: (fn: string, args: any) => {
        if (fn === 'finalize_telegram_outbox_delivery' && args.p_status === 'sent') {
          finalizeCallCount++;
          return Promise.resolve({ data: null, error: { message: 'Persistent database connection terminated' } });
        }
        return createMockSupabase(dbState).rpc(fn, args);
      },
    };

    setMockAdminSupabaseClient(persistentlyFailingDb);

    await enqueueTelegramOutboxMessage({
      idempotencyKey: 'msg_fin_fail_002',
      chatId: 889922,
      actionType: 'send_message',
      payload: { text: 'Persistent finalization failure test' },
    });

    const prevFetch = global.fetch;
    let telegramDispatchCount = 0;
    global.fetch = async (): Promise<Response> => {
      telegramDispatchCount++;
      return new Response(
        JSON.stringify({ ok: true, result: { message_id: 88992 } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    try {
      const summary = await processTelegramOutboxBatch({ batchSize: 1 });
      assert.strictEqual(finalizeCallCount, 3, 'Must attempt finalization exactly 3 times before giving up');
      assert.strictEqual(summary.sent, 0);
      assert.strictEqual(summary.failed, 1);
      assert.strictEqual(summary.uncertainDeliveries, 1);
      assert.ok(summary.workerError?.includes('CRITICAL: Telegram dispatch succeeded'));
      assert.strictEqual(summary.details[0].status, 'uncertain');

      // 29. Uncertain delivery is not immediately blindly resent
      assert.strictEqual(telegramDispatchCount, 1, 'Message must not be blindly resent to Telegram when DB finalization fails');
    } finally {
      global.fetch = prevFetch;
      setMockAdminSupabaseClient(createMockSupabase(dbState));
    }
  });

  // 30. Maintenance returns HTTP 500 for failed finalization
  await test('30. Maintenance route returns HTTP 500 when delivery finalization fails', async () => {
    const persistentlyFailingDb = {
      ...createMockSupabase(dbState),
      rpc: (fn: string, args: any) => {
        if (fn === 'finalize_telegram_outbox_delivery' && args.p_status === 'sent') {
          return Promise.resolve({ data: null, error: { message: 'Database connection dropped post-send' } });
        }
        return createMockSupabase(dbState).rpc(fn, args);
      },
    };

    setMockAdminSupabaseClient(persistentlyFailingDb);

    await enqueueTelegramOutboxMessage({
      idempotencyKey: 'msg_cron_fin_fail_003',
      chatId: 889933,
      actionType: 'send_message',
      payload: { text: 'Cron finalization failure test' },
    });

    const prevFetch = global.fetch;
    global.fetch = async (): Promise<Response> => {
      return new Response(
        JSON.stringify({ ok: true, result: { message_id: 88993 } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    try {
      const req = new NextRequest('http://localhost:3000/api/cron/maintenance', {
        headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
      });
      const res = await cronGet(req);
      assert.strictEqual(res.status, 500, 'Must return HTTP 500 on finalization failure');
      const body = await res.json();
      assert.strictEqual(body.success, false);
      assert.strictEqual(body.outbox.uncertainDeliveries, 1);
      assert.ok(body.error?.includes('Outbox finalization failure') || body.error?.includes('Outbox worker error'));
    } finally {
      global.fetch = prevFetch;
      setMockAdminSupabaseClient(createMockSupabase(dbState));
    }
  });

  // 31. Newly dead-lettered messages produce a detectable operational failure (HTTP 500)
  await test('31. Newly dead-lettered messages produce a detectable operational failure (HTTP 500)', async () => {
    await enqueueTelegramOutboxMessage({
      idempotencyKey: 'msg_deadletter_004',
      chatId: 777666,
      actionType: 'send_message',
      payload: { text: 'Will be blocked by user' },
    });

    const prevFetch = global.fetch;
    global.fetch = async (): Promise<Response> => {
      return new Response(
        JSON.stringify({ ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    };

    try {
      const req = new NextRequest('http://localhost:3000/api/cron/maintenance', {
        headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
      });
      const res = await cronGet(req);
      assert.strictEqual(res.status, 500, 'Must return HTTP 500 when newly dead-lettered messages occur');
      const body = await res.json();
      assert.strictEqual(body.success, false);
      assert.strictEqual(body.outbox.deadLettered, 1);
      assert.ok(body.error?.includes('Dead-letter alert'));
    } finally {
      global.fetch = prevFetch;
    }
  });

  // 32. Normal successful maintenance returns HTTP 200
  await test('32. Normal successful maintenance returns HTTP 200 with success: true', async () => {
    // Clear outbox to ensure clean state
    dbState.telegram_outbox = [];

    const req = new NextRequest('http://localhost:3000/api/cron/maintenance', {
      headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
    });
    const res = await cronGet(req);
    assert.strictEqual(res.status, 200, 'Normal maintenance must return HTTP 200');
    const body = await res.json();
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.outbox.deadLettered, 0);
    assert.strictEqual(body.outbox.uncertainDeliveries, 0);
  });

  // Summary
  console.log('\n================================================================');
  console.log(`OUTBOX & MAINTENANCE AUDIT: ${passedCount} OF ${passedCount + failedCount} TESTS PASSED`);
  console.log('================================================================\n');

  if (failedCount > 0) {
    process.exit(1);
  }
}

runAllTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});

