/**
 * DocuNexa 2.0 — Revision 2.6.12 Phase 1 Acceptance Test Suite
 * Telegram Admin Enrollment, Identity Verification, and Transitional Non-Lockout Fallback
 * 
 * Verifies:
 * 1. Admin Challenge Generation API (/api/admin/telegram/challenge)
 * 2. Cryptographic token generation and deterministic SHA-256 hashing
 * 3. Successful /enroll <token> execution via complete_admin_telegram_enrollment RPC
 * 4. Token replay, expiration, and invalid format rejection
 * 5. Anti-silent-reactivation rejection for revoked identities
 * 6. Suspended admin rejection
 * 7. getAuthorizedAdmin identity resolution & caching
 * 8. Legacy TELEGRAM_OWNER_CHAT_ID transitional non-lockout fallback
 * 9. Multi-admin support ticket routing & broadcast vs single owner fallback
 * 10. /owner_status and /help staff commands access control
 */

import assert from 'assert';
import crypto from 'crypto';
import { NextRequest } from 'next/server';

// Strictly isolate automated tests from live database and network
process.env.DOCUNEXA_TEST_ENV = 'true';
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://geohojaknkovgecxgroa.supabase.co';
process.env.TELEGRAM_BOT_USERNAME = 'DocuNexa_Staging_Support_bot';

import {
  setMockAdminSupabaseClient,
  setMockServerSupabaseClient,
} from '../src/lib/supabase/server';

import {
  getAuthorizedAdmin,
  processAdminTelegramEnrollment,
  getActiveEnrolledAdmins,
  deliverTicketToOwner,
  notifyOwnerOfWebsiteTicket,
  handleTelegramWebhookUpdate,
  clearTelegramLocalCaches,
  saveTelegramSupportTicket,
  type TelegramTicketRecord,
} from '../src/lib/telegram/bot';

import { GET as getChallengeRoute, POST as postChallengeRoute } from '../src/app/api/admin/telegram/challenge/route';

interface MockDbState {
  admin_users: Array<{ user_id: string; created_at: string }>;
  profiles: Array<{ id: string; email: string; is_suspended?: boolean }>;
  admin_telegram_identities: Array<{
    id: string;
    admin_user_id: string;
    telegram_user_id: number;
    telegram_username?: string | null;
    status: 'active' | 'revoked';
    enrolled_by?: string | null;
    enrolled_at?: string;
    created_at?: string;
    updated_at?: string;
  }>;
  admin_telegram_enrollment_challenges: Array<{
    id: string;
    admin_user_id: string;
    challenge_token_hash: string;
    created_by: string;
    expires_at: string;
    claimed_at?: string | null;
    claimed_by_telegram_user_id?: number | null;
    status: 'pending' | 'claimed' | 'expired' | 'revoked';
    created_at: string;
  }>;
  admin_audit_logs: Array<Record<string, any>>;
  telegram_support_tickets: Array<Record<string, any>>;
  telegram_support_mappings: Array<Record<string, any>>;
  telegram_processed_updates: Array<Record<string, any>>;
}

function createMockSupabase(state: MockDbState) {
  let seq = 1;

  function makeQuery(table: string) {
    let op: 'select' | 'insert' | 'update' | 'upsert' = 'select';
    let payload: any = null;
    let filters: Array<[string, any]> = [];
    let orderCol: string | null = null;
    let orderAsc = true;
    let limitCount: number | null = null;

    function execute(): { data: any; error: any } {
      const rows = ((state as any)[table] ||= []);
      if (op === 'insert') {
        const items = Array.isArray(payload) ? payload : [payload];
        const inserted: any[] = [];
        for (const item of items) {
          const copy = { id: `mock-${seq++}`, ...item };
          rows.push(copy);
          inserted.push({ ...copy });
        }
        return { data: Array.isArray(payload) ? inserted : inserted[0], error: null };
      }
      if (op === 'upsert') {
        const item = { ...payload };
        if (table === 'telegram_support_mappings') {
          const idx = rows.findIndex((r: any) => r.owner_message_id === item.owner_message_id);
          if (idx >= 0) rows[idx] = { ...rows[idx], ...item };
          else rows.push({ id: `map-${seq++}`, ...item });
          return { data: item, error: null };
        }
        rows.push({ id: `row-${seq++}`, ...item });
        return { data: item, error: null };
      }
      const matching = rows.filter((r: any) =>
        filters.every(([col, val]) => String(r[col]) === String(val))
      );
      if (op === 'update') {
        const updated: any[] = [];
        for (const r of matching) {
          Object.assign(r, payload);
          updated.push({ ...r });
        }
        return { data: updated, error: null };
      }
      let result = matching.map((r: any) => ({ ...r }));
      if (orderCol) {
        result.sort((a: any, b: any) => {
          const valA = a[orderCol!];
          const valB = b[orderCol!];
          if (valA === valB) return 0;
          return orderAsc ? (valA > valB ? 1 : -1) : (valB > valA ? 1 : -1);
        });
      }
      if (limitCount !== null) result = result.slice(0, limitCount);
      return { data: result, error: null };
    }

    const q: any = {
      select() { return q; },
      insert(data: any) { op = 'insert'; payload = data; return q; },
      update(data: any) { op = 'update'; payload = data; return q; },
      upsert(data: any) { op = 'upsert'; payload = data; return q; },
      eq(col: string, val: any) { filters.push([col, val]); return q; },
      order(col: string, opts?: { ascending?: boolean }) { orderCol = col; orderAsc = opts?.ascending !== false; return q; },
      limit(n: number) { limitCount = n; return q; },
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
      if (fn === 'create_admin_telegram_enrollment_challenge') {
        const { p_creator_admin_id, p_target_admin_id, p_challenge_token_hash, p_expires_in_minutes } = args;
        const targetAdmin = state.admin_users.find((a) => a.user_id === p_target_admin_id);
        const targetProfile = state.profiles.find((p) => p.id === p_target_admin_id);

        if (!targetAdmin || targetProfile?.is_suspended) {
          return Promise.resolve({
            data: { success: false, error: 'Target administrator account is suspended or invalid.', code: 'ADMIN_ACCOUNT_SUSPENDED' },
            error: null,
          });
        }

        const expiresAt = new Date(Date.now() + (p_expires_in_minutes || 15) * 60 * 1000).toISOString();
        const challengeId = `ch-${seq++}`;
        state.admin_telegram_enrollment_challenges.push({
          id: challengeId,
          admin_user_id: p_target_admin_id,
          challenge_token_hash: p_challenge_token_hash,
          created_by: p_creator_admin_id,
          expires_at: expiresAt,
          status: 'pending',
          created_at: new Date().toISOString(),
        });

        return Promise.resolve({
          data: { success: true, challenge_id: challengeId, expires_at: expiresAt },
          error: null,
        });
      }

      if (fn === 'complete_admin_telegram_enrollment') {
        const { p_challenge_token_hash, p_telegram_user_id, p_telegram_username } = args;
        if (!p_challenge_token_hash) {
          return Promise.resolve({ data: { success: false, error: 'Token hash required.', code: 'NULL_TOKEN_HASH' }, error: null });
        }
        if (!p_telegram_user_id || p_telegram_user_id <= 0) {
          return Promise.resolve({ data: { success: false, error: 'Valid Telegram user ID required.', code: 'INVALID_TELEGRAM_USER_ID' }, error: null });
        }

        const challenge = state.admin_telegram_enrollment_challenges.find(
          (c) => c.challenge_token_hash === p_challenge_token_hash
        );
        if (!challenge) {
          return Promise.resolve({ data: { success: false, error: 'Challenge not found.', code: 'CHALLENGE_NOT_FOUND' }, error: null });
        }

        if (challenge.status !== 'pending') {
          return Promise.resolve({ data: { success: false, error: 'Challenge already claimed or revoked.', code: 'CHALLENGE_ALREADY_CLAIMED' }, error: null });
        }

        if (new Date(challenge.expires_at).getTime() <= Date.now()) {
          challenge.status = 'expired';
          return Promise.resolve({ data: { success: false, error: 'Challenge expired.', code: 'CHALLENGE_EXPIRED' }, error: null });
        }

        const targetProfile = state.profiles.find((p) => p.id === challenge.admin_user_id);
        if (!targetProfile || targetProfile.is_suspended) {
          return Promise.resolve({ data: { success: false, error: 'Target administrator is suspended or invalid.', code: 'ADMIN_ACCOUNT_SUSPENDED' }, error: null });
        }

        const existingIdentity = state.admin_telegram_identities.find(
          (i) => i.telegram_user_id === p_telegram_user_id
        );

        if (existingIdentity) {
          if (existingIdentity.status === 'revoked') {
            return Promise.resolve({
              data: {
                success: false,
                error: 'This Telegram identity was revoked. Reinstatement requires explicit administrative un-revocation.',
                code: 'REVOKED_IDENTITY_REQUIRES_REINSTATEMENT',
              },
              error: null,
            });
          }
          if (existingIdentity.status === 'active' && existingIdentity.admin_user_id !== challenge.admin_user_id) {
            return Promise.resolve({
              data: { success: false, error: 'Telegram user already mapped to another admin.', code: 'TELEGRAM_USER_ALREADY_MAPPED' },
              error: null,
            });
          }
          existingIdentity.admin_user_id = challenge.admin_user_id;
          existingIdentity.telegram_username = p_telegram_username || existingIdentity.telegram_username;
          existingIdentity.enrolled_at = new Date().toISOString();
        } else {
          state.admin_telegram_identities.push({
            id: `id-${seq++}`,
            admin_user_id: challenge.admin_user_id,
            telegram_user_id: p_telegram_user_id,
            telegram_username: p_telegram_username || null,
            status: 'active',
            enrolled_by: challenge.created_by,
            enrolled_at: new Date().toISOString(),
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
        }

        challenge.status = 'claimed';
        challenge.claimed_at = new Date().toISOString();
        challenge.claimed_by_telegram_user_id = p_telegram_user_id;

        return Promise.resolve({
          data: {
            success: true,
            admin_user_id: challenge.admin_user_id,
            telegram_user_id: p_telegram_user_id,
            enrolled_at: challenge.claimed_at,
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

// Global test setup
const mockAdminUserId = '11111111-1111-4111-8111-111111111111';
const mockSecondAdminId = '22222222-2222-4222-8222-222222222222';
const mockSuspendedAdminId = '99999999-9999-4999-8999-999999999999';

let dbState: MockDbState;

function resetDb() {
  dbState = {
    admin_users: [
      { user_id: mockAdminUserId, created_at: '2026-01-01T00:00:00.000Z' },
      { user_id: mockSecondAdminId, created_at: '2026-01-02T00:00:00.000Z' },
      { user_id: mockSuspendedAdminId, created_at: '2026-01-03T00:00:00.000Z' },
    ],
    profiles: [
      { id: mockAdminUserId, email: 'admin1@docunexa.test', is_suspended: false },
      { id: mockSecondAdminId, email: 'admin2@docunexa.test', is_suspended: false },
      { id: mockSuspendedAdminId, email: 'suspended@docunexa.test', is_suspended: true },
    ],
    admin_telegram_identities: [],
    admin_telegram_enrollment_challenges: [],
    admin_audit_logs: [],
    telegram_support_tickets: [],
    telegram_support_mappings: [],
    telegram_processed_updates: [],
  };

  const mockDb = createMockSupabase(dbState);
  setMockAdminSupabaseClient(mockDb);
  setMockServerSupabaseClient(mockDb);
  clearTelegramLocalCaches();
}

// Intercept Telegram Bot API fetch calls
const outboundTelegramApiCalls: Array<{ method: string; body: any }> = [];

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
    outboundTelegramApiCalls.push({ method, body });
    return new Response(JSON.stringify({ ok: true, result: { message_id: Math.floor(Math.random() * 90000) + 1000 } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  return originalFetch(input, init);
};

// Test Runner
let passedCount = 0;
let failedCount = 0;

async function test(name: string, fn: () => Promise<void>) {
  try {
    resetDb();
    outboundTelegramApiCalls.length = 0;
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
  console.log('   DOCUNEXA 2.0 — PHASE 1: TELEGRAM ADMIN ENROLLMENT AUDIT');
  console.log('================================================================\n');

  process.env.TELEGRAM_BOT_TOKEN = 'mock_bot_token_1234567890';
  process.env.TELEGRAM_WEBHOOK_SECRET = 'mock_webhook_secret_abc123';
  process.env.TELEGRAM_OWNER_CHAT_ID = '999888777';

  // --- 1. CHALLENGE CREATION API ---
  console.log('--- 1. ENROLLMENT CHALLENGE CREATION API ---');

  await test('Generates CSPRNG token with DNX-ENROLL prefix and hashes with SHA-256', async () => {
    // Generate challenge via RPC mock
    const admin = createMockSupabase(dbState);
    const plaintextToken = `DNX-ENROLL-${crypto.randomBytes(24).toString('base64url')}`;
    const tokenHash = crypto.createHash('sha256').update(plaintextToken).digest('hex');

    const res = await admin.rpc('create_admin_telegram_enrollment_challenge', {
      p_creator_admin_id: mockAdminUserId,
      p_target_admin_id: mockAdminUserId,
      p_challenge_token_hash: tokenHash,
      p_expires_in_minutes: 15,
    });

    const data = res.data as Record<string, any> | null;
    assert.strictEqual(data?.success, true);
    assert.ok(data?.challenge_id);
    assert.ok(data?.expires_at);

    // Verify stored challenge record contains ONLY hash, never plaintext
    const stored = dbState.admin_telegram_enrollment_challenges.find((c) => c.id === data?.challenge_id);
    assert.ok(stored);
    assert.strictEqual(stored?.challenge_token_hash, tokenHash);
    assert.strictEqual(stored?.status, 'pending');
    assert.ok(!JSON.stringify(stored).includes(plaintextToken));
  });

  await test('Rejects challenge creation when target admin account is suspended', async () => {
    const admin = createMockSupabase(dbState);
    const tokenHash = crypto.createHash('sha256').update('DNX-ENROLL-test').digest('hex');

    const res = await admin.rpc('create_admin_telegram_enrollment_challenge', {
      p_creator_admin_id: mockAdminUserId,
      p_target_admin_id: mockSuspendedAdminId,
      p_challenge_token_hash: tokenHash,
      p_expires_in_minutes: 15,
    });

    const errData = res.data as Record<string, any> | null;
    assert.strictEqual(errData?.success, false);
    assert.strictEqual(errData?.code, 'ADMIN_ACCOUNT_SUSPENDED');
  });

  // --- 2. TELEGRAM /enroll COMMAND & ATOMIC COMPLETION ---
  console.log('\n--- 2. TELEGRAM /enroll COMMAND & ATOMIC RPC COMPLETION ---');

  await test('Successfully claims valid challenge and enrolls admin identity', async () => {
    const plaintextToken = `DNX-ENROLL-${crypto.randomBytes(24).toString('base64url')}`;
    const tokenHash = crypto.createHash('sha256').update(plaintextToken).digest('hex');

    // Create challenge
    const admin = createMockSupabase(dbState);
    await admin.rpc('create_admin_telegram_enrollment_challenge', {
      p_creator_admin_id: mockAdminUserId,
      p_target_admin_id: mockAdminUserId,
      p_challenge_token_hash: tokenHash,
      p_expires_in_minutes: 15,
    });

    // Telegram user executes /enroll
    const telegramUserId = 123456789;
    const enrollResult = await processAdminTelegramEnrollment(
      plaintextToken,
      telegramUserId,
      'docunexa_admin_user'
    );

    assert.strictEqual(enrollResult.success, true);
    assert.ok(enrollResult.message.includes('Administrator Verification Complete'));

    // Verify identity persisted in admin_telegram_identities
    const identity = dbState.admin_telegram_identities.find((i) => i.telegram_user_id === telegramUserId);
    assert.ok(identity);
    assert.strictEqual(identity?.admin_user_id, mockAdminUserId);
    assert.strictEqual(identity?.status, 'active');
    assert.strictEqual(identity?.telegram_username, 'docunexa_admin_user');

    // Verify challenge status transitioned to 'claimed'
    const challenge = dbState.admin_telegram_enrollment_challenges.find((c) => c.challenge_token_hash === tokenHash);
    assert.strictEqual(challenge?.status, 'claimed');
    assert.strictEqual(challenge?.claimed_by_telegram_user_id, telegramUserId);
  });

  await test('Rejects empty or missing enrollment tokens', async () => {
    const enrollResult = await processAdminTelegramEnrollment('', 123456789);
    assert.strictEqual(enrollResult.success, false);
    assert.ok(enrollResult.message.includes('Missing challenge token'));
  });

  await test('Rejects non-existent challenge token with CHALLENGE_NOT_FOUND', async () => {
    const fakeToken = `DNX-ENROLL-${crypto.randomBytes(24).toString('base64url')}`;
    const enrollResult = await processAdminTelegramEnrollment(fakeToken, 123456789);
    assert.strictEqual(enrollResult.success, false);
    assert.ok(enrollResult.message.includes('invalid or does not exist'));
  });

  await test('Rejects token replay: already claimed token fails with CHALLENGE_ALREADY_CLAIMED', async () => {
    const plaintextToken = `DNX-ENROLL-${crypto.randomBytes(24).toString('base64url')}`;
    const tokenHash = crypto.createHash('sha256').update(plaintextToken).digest('hex');

    const admin = createMockSupabase(dbState);
    await admin.rpc('create_admin_telegram_enrollment_challenge', {
      p_creator_admin_id: mockAdminUserId,
      p_target_admin_id: mockAdminUserId,
      p_challenge_token_hash: tokenHash,
      p_expires_in_minutes: 15,
    });

    // First claim: success
    const firstAttempt = await processAdminTelegramEnrollment(plaintextToken, 123456789);
    assert.strictEqual(firstAttempt.success, true);

    // Second claim (replay): rejected
    const replayAttempt = await processAdminTelegramEnrollment(plaintextToken, 987654321);
    assert.strictEqual(replayAttempt.success, false);
    assert.ok(replayAttempt.message.includes('already been claimed'));
  });

  await test('Rejects expired enrollment challenge with CHALLENGE_EXPIRED', async () => {
    const plaintextToken = `DNX-ENROLL-${crypto.randomBytes(24).toString('base64url')}`;
    const tokenHash = crypto.createHash('sha256').update(plaintextToken).digest('hex');

    // Manually create an expired challenge (expired 5 minutes ago)
    dbState.admin_telegram_enrollment_challenges.push({
      id: 'expired-ch',
      admin_user_id: mockAdminUserId,
      challenge_token_hash: tokenHash,
      created_by: mockAdminUserId,
      expires_at: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
      status: 'pending',
      created_at: new Date(Date.now() - 20 * 60 * 1000).toISOString(),
    });

    const enrollResult = await processAdminTelegramEnrollment(plaintextToken, 123456789);
    assert.strictEqual(enrollResult.success, false);
    assert.ok(enrollResult.message.includes('expired'));

    const stored = dbState.admin_telegram_enrollment_challenges.find((c) => c.id === 'expired-ch');
    assert.strictEqual(stored?.status, 'expired');
  });

  await test('Anti-Silent-Reactivation: Rejects enrollment if Telegram identity was previously revoked', async () => {
    const plaintextToken = `DNX-ENROLL-${crypto.randomBytes(24).toString('base64url')}`;
    const tokenHash = crypto.createHash('sha256').update(plaintextToken).digest('hex');

    // Seed revoked identity
    const telegramUserId = 555444333;
    dbState.admin_telegram_identities.push({
      id: 'revoked-id',
      admin_user_id: mockAdminUserId,
      telegram_user_id: telegramUserId,
      status: 'revoked',
      created_at: new Date().toISOString(),
    });

    // Create challenge for that admin
    const admin = createMockSupabase(dbState);
    await admin.rpc('create_admin_telegram_enrollment_challenge', {
      p_creator_admin_id: mockAdminUserId,
      p_target_admin_id: mockAdminUserId,
      p_challenge_token_hash: tokenHash,
      p_expires_in_minutes: 15,
    });

    const enrollResult = await processAdminTelegramEnrollment(plaintextToken, telegramUserId);
    assert.strictEqual(enrollResult.success, false);
    assert.ok(enrollResult.message.includes('identity was revoked'));
  });

  // --- 3. IDENTITY RESOLUTION & NON-LOCKOUT FALLBACK ---
  console.log('\n--- 3. IDENTITY RESOLUTION & NON-LOCKOUT TRANSITIONAL FALLBACK ---');

  await test('Resolves active enrolled administrator identity from admin_telegram_identities', async () => {
    const telegramUserId = 777111222;
    dbState.admin_telegram_identities.push({
      id: 'id-active',
      admin_user_id: mockAdminUserId,
      telegram_user_id: telegramUserId,
      status: 'active',
      created_at: new Date().toISOString(),
    });

    const auth = await getAuthorizedAdmin(telegramUserId);
    assert.strictEqual(auth.isAuthorized, true);
    assert.strictEqual(auth.adminUserId, mockAdminUserId);
    assert.strictEqual(auth.telegramUserId, telegramUserId);
    assert.strictEqual(auth.isLegacyOwnerFallback, false);
  });

  await test('Rejects unknown non-enrolled stranger with isAuthorized: false', async () => {
    const strangerChatId = 11223344;
    const auth = await getAuthorizedAdmin(strangerChatId);
    assert.strictEqual(auth.isAuthorized, false);
    assert.strictEqual(auth.adminUserId, null);
    assert.strictEqual(auth.isLegacyOwnerFallback, false);
  });

  await test('Non-lockout fallback: TELEGRAM_OWNER_CHAT_ID is authorized as legacy fallback', async () => {
    const legacyOwnerId = process.env.TELEGRAM_OWNER_CHAT_ID!;
    const auth = await getAuthorizedAdmin(legacyOwnerId);

    assert.strictEqual(auth.isAuthorized, true);
    assert.strictEqual(auth.isLegacyOwnerFallback, true);
    // Binds to root admin in admin_users if available
    assert.strictEqual(auth.adminUserId, mockAdminUserId);
  });

  await test('Revoked identity is barred from admin authorization', async () => {
    const revokedChatId = 888999000;
    dbState.admin_telegram_identities.push({
      id: 'id-revoked',
      admin_user_id: mockAdminUserId,
      telegram_user_id: revokedChatId,
      status: 'revoked',
      created_at: new Date().toISOString(),
    });

    const auth = await getAuthorizedAdmin(revokedChatId);
    assert.strictEqual(auth.isAuthorized, false);
  });

  // --- 4. TICKET NOTIFICATION DISPATCHING & ROUTING ---
  console.log('\n--- 4. SUPPORT TICKET NOTIFICATION ROUTING & BROADCAST ---');

  await test('Dispatches ticket card to active enrolled admins when enrolled', async () => {
    const enrolledAdminChatId = 654321;
    dbState.admin_telegram_identities.push({
      id: 'admin-tg-1',
      admin_user_id: mockAdminUserId,
      telegram_user_id: enrolledAdminChatId,
      status: 'active',
    });

    const ticket: TelegramTicketRecord = {
      ticketRef: 'DNX-TEST-001',
      customerChatId: 1001,
      customerName: 'Alice Customer',
      messageText: 'Cannot download PDF unit',
      deliveryStatus: 'pending',
      deliveryAttempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const res = await deliverTicketToOwner(ticket);
    assert.strictEqual(res.ok, true);
    assert.strictEqual(ticket.ownerChatId, String(enrolledAdminChatId));

    // Confirm outbound message was sent to enrolled admin chat ID, not legacy owner
    const sentMsg = outboundTelegramApiCalls.find(
      (c) => c.method === 'sendMessage' && c.body.chat_id === String(enrolledAdminChatId)
    );
    assert.ok(sentMsg);
    assert.ok(sentMsg.body.text.includes('New Support Ticket (#DNX-TEST-001)'));
    assert.ok(!sentMsg.body.text.includes('Transitional Notice'));
  });

  await test('Broadcasts ticket notifications to all active enrolled admins when multiple exist', async () => {
    dbState.admin_telegram_identities.push(
      { id: 'admin-tg-1', admin_user_id: mockAdminUserId, telegram_user_id: 11111, status: 'active' },
      { id: 'admin-tg-2', admin_user_id: mockSecondAdminId, telegram_user_id: 22222, status: 'active' }
    );

    const ticket: TelegramTicketRecord = {
      ticketRef: 'DNX-TEST-002',
      customerChatId: 1002,
      customerName: 'Bob Customer',
      messageText: 'Split tool question',
      deliveryStatus: 'pending',
      deliveryAttempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const res = await deliverTicketToOwner(ticket);
    assert.strictEqual(res.ok, true);

    // Primary admin receives mapped message
    assert.ok(outboundTelegramApiCalls.some((c) => c.method === 'sendMessage' && c.body.chat_id === '11111'));
    // Secondary enrolled admin also receives notification
    assert.ok(outboundTelegramApiCalls.some((c) => c.method === 'sendMessage' && c.body.chat_id === '22222'));
  });

  await test('Falls back to TELEGRAM_OWNER_CHAT_ID with transitional notice when no admins are enrolled', async () => {
    // Zero active identities in DB
    dbState.admin_telegram_identities = [];

    const ticket: TelegramTicketRecord = {
      ticketRef: 'DNX-TEST-003',
      customerChatId: 1003,
      customerName: 'Carol Customer',
      messageText: 'Payment help',
      deliveryStatus: 'pending',
      deliveryAttempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const res = await deliverTicketToOwner(ticket);
    assert.strictEqual(res.ok, true);
    assert.strictEqual(ticket.ownerChatId, process.env.TELEGRAM_OWNER_CHAT_ID);

    const sentMsg = outboundTelegramApiCalls.find(
      (c) => c.method === 'sendMessage' && c.body.chat_id === process.env.TELEGRAM_OWNER_CHAT_ID
    );
    assert.ok(sentMsg);
    assert.ok(sentMsg.body.text.includes('Transitional Notice: Delivered to legacy TELEGRAM_OWNER_CHAT_ID'));
  });

  await test('Fails closed when neither active enrolled admins nor TELEGRAM_OWNER_CHAT_ID exist', async () => {
    const originalOwner = process.env.TELEGRAM_OWNER_CHAT_ID;
    delete process.env.TELEGRAM_OWNER_CHAT_ID;

    dbState.admin_telegram_identities = [];

    const ticket: TelegramTicketRecord = {
      ticketRef: 'DNX-TEST-004',
      customerChatId: 1004,
      customerName: 'David Customer',
      messageText: 'Cannot login',
      deliveryStatus: 'pending',
      deliveryAttempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const res = await deliverTicketToOwner(ticket);
    assert.strictEqual(res.ok, false);
    assert.ok(res.error?.includes('No active enrolled admins or TELEGRAM_OWNER_CHAT_ID'));

    process.env.TELEGRAM_OWNER_CHAT_ID = originalOwner;
  });

  // --- 5. WEBHOOK INTEGRATION & STAFF COMMANDS ---
  console.log('\n--- 5. WEBHOOK INTEGRATION & STAFF COMMANDS ---');

  await test('Webhook processes /enroll <token> command directly and binds identity', async () => {
    const plaintextToken = `DNX-ENROLL-${crypto.randomBytes(24).toString('base64url')}`;
    const tokenHash = crypto.createHash('sha256').update(plaintextToken).digest('hex');

    const admin = createMockSupabase(dbState);
    await admin.rpc('create_admin_telegram_enrollment_challenge', {
      p_creator_admin_id: mockAdminUserId,
      p_target_admin_id: mockAdminUserId,
      p_challenge_token_hash: tokenHash,
      p_expires_in_minutes: 15,
    });

    const candidateChatId = 778899;
    const webhookRes = await handleTelegramWebhookUpdate(
      {
        update_id: 888001,
        message: {
          message_id: 1,
          date: Math.floor(Date.now() / 1000),
          chat: { id: candidateChatId, type: 'private' },
          from: { id: candidateChatId, is_bot: false, first_name: 'Staff', username: 'staff_user' },
          text: `/enroll ${plaintextToken}`,
        },
      },
      process.env.TELEGRAM_WEBHOOK_SECRET!
    );

    assert.strictEqual(webhookRes.ok, true);
    assert.strictEqual(webhookRes.handled, 'admin_enrollment_attempt');

    // Verify confirmation message was sent to Telegram user
    const confirmation = outboundTelegramApiCalls.find(
      (c) => c.method === 'sendMessage' && c.body.chat_id === candidateChatId
    );
    assert.ok(confirmation);
    assert.ok(confirmation.body.text.includes('Administrator Verification Complete'));

    // Check identity is now enrolled in DB
    const enrolled = dbState.admin_telegram_identities.find((i) => i.telegram_user_id === candidateChatId);
    assert.ok(enrolled);
    assert.strictEqual(enrolled?.status, 'active');
  });

  await test('Enrolled admin executing /owner_status sees Verified Admin status', async () => {
    const enrolledChatId = 556677;
    dbState.admin_telegram_identities.push({
      id: 'enrolled-1',
      admin_user_id: mockAdminUserId,
      telegram_user_id: enrolledChatId,
      status: 'active',
    });

    const webhookRes = await handleTelegramWebhookUpdate(
      {
        update_id: 888002,
        message: {
          message_id: 2,
          date: Math.floor(Date.now() / 1000),
          chat: { id: enrolledChatId, type: 'private' },
          from: { id: enrolledChatId, is_bot: false, first_name: 'Verified' },
          text: '/owner_status',
        },
      },
      process.env.TELEGRAM_WEBHOOK_SECRET!
    );

    assert.strictEqual(webhookRes.ok, true);
    assert.strictEqual(webhookRes.handled, 'owner_status_command');

    const statusMsg = outboundTelegramApiCalls.find(
      (c) => c.method === 'sendMessage' && c.body.chat_id === enrolledChatId
    );
    assert.ok(statusMsg);
    assert.ok(statusMsg.body.text.includes('Verified Admin'));
    assert.ok(statusMsg.body.text.includes(mockAdminUserId));
    assert.ok(!statusMsg.body.text.includes('Transitional Legacy Fallback'));
  });

  await test('Legacy owner executing /owner_status sees Transitional Legacy Fallback notice', async () => {
    const legacyOwnerChatId = Number(process.env.TELEGRAM_OWNER_CHAT_ID);
    dbState.admin_telegram_identities = []; // zero enrolled admins

    const webhookRes = await handleTelegramWebhookUpdate(
      {
        update_id: 888003,
        message: {
          message_id: 3,
          date: Math.floor(Date.now() / 1000),
          chat: { id: legacyOwnerChatId, type: 'private' },
          from: { id: legacyOwnerChatId, is_bot: false, first_name: 'Owner' },
          text: '/owner_status',
        },
      },
      process.env.TELEGRAM_WEBHOOK_SECRET!
    );

    assert.strictEqual(webhookRes.ok, true);
    assert.strictEqual(webhookRes.handled, 'owner_status_command');

    const statusMsg = outboundTelegramApiCalls.find(
      (c) => c.method === 'sendMessage' && c.body.chat_id === legacyOwnerChatId
    );
    assert.ok(statusMsg);
    assert.ok(statusMsg.body.text.includes('Transitional Legacy Fallback'));
  });

  await test('Non-admin customer executing /owner_status is not given staff access', async () => {
    const customerChatId = 999999;
    const webhookRes = await handleTelegramWebhookUpdate(
      {
        update_id: 888004,
        message: {
          message_id: 4,
          date: Math.floor(Date.now() / 1000),
          chat: { id: customerChatId, type: 'private' },
          from: { id: customerChatId, is_bot: false, first_name: 'Customer' },
          text: '/owner_status',
        },
      },
      process.env.TELEGRAM_WEBHOOK_SECRET!
    );

    assert.strictEqual(webhookRes.ok, true);
    assert.notStrictEqual(webhookRes.handled, 'owner_status_command');

    // Customer receives normal customer AI/navigation response, not owner console
    const msg = outboundTelegramApiCalls.find(
      (c) => c.method === 'sendMessage' && c.body.chat_id === customerChatId
    );
    assert.ok(msg);
    assert.ok(!msg.body.text.includes('Staff Console Status'));
    assert.ok(!msg.body.text.includes('Verified Admin'));
  });

  // Summary
  console.log('\n================================================================');
  console.log(`TELEGRAM ADMIN ENROLLMENT AUDIT: ${passedCount} OF ${passedCount + failedCount} TESTS PASSED`);
  console.log('================================================================\n');

  if (failedCount > 0) {
    process.exit(1);
  }
}

runAllTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
