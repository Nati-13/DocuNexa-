/**
 * DocuNexa — Deterministic Supabase Mock & Idempotency Verification Suite
 *
 * Runs strictly offline (`DOCUNEXA_TEST_ENV = 'true'`) without `.env.local` or live Supabase/Telegram.
 * Includes:
 * - 14 controlled Supabase-mock regression suites asserting payloads, call counts, cache eviction, and failure semantics
 * - PGlite WASM PostgreSQL SQL preflight, repeatability, unique index, and RLS verification for migrations
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';

process.env.DOCUNEXA_TEST_ENV = 'true';

import { setMockAdminSupabaseClient } from '../src/lib/supabase/server';
import {
  clearTelegramLocalCaches,
  saveTelegramSupportTicket,
  updateTelegramSupportTicket,
  getTelegramSupportTicket,
  listRecentTelegramTickets,
  saveTelegramMapping,
  getTelegramMapping,
  deliverTicketToOwner,
  handleTelegramWebhookUpdate,
} from '../src/lib/telegram/bot';
import { startComplaintFlow, updateActiveFlow, clearUserMemory } from '../src/lib/telegram/memory';

interface MockDbOptions {
  missingOptionalColumns?: boolean;
  optionalSchemaErrorCode?: 'PGRST204' | '42703';
  failInsertError?: { code: string; message: string } | null;
  failRetryError?: { code: string; message: string } | null;
  unconfirmedRetryInsert?: boolean;
  throwOnInsert?: boolean;
  failMappingTable?: { code: string; message: string } | null;
  failTicketUpdateError?: { code: string; message: string } | null;
  forcePreLookupEmptyForRace?: boolean;
  skipTicketFallbackOnMapping?: boolean;
}

function createControlledMockSupabase(opts: MockDbOptions = {}) {
  const tables: Record<string, Array<Record<string, any>>> = {
    telegram_support_tickets: [],
    telegram_support_mappings: [],
    telegram_processed_updates: [],
    support_tickets: [],
    admin_audit_logs: [],
  };

  const spy = {
    ticketSelects: 0,
    ticketInserts: 0,
    ticketUpdates: 0,
    mappingUpserts: 0,
    mappingSelects: 0,
    auditInserts: 0,
    supportTicketInserts: 0,
    insertedTicketPayloads: [] as Array<Record<string, any>>,
    updatedTicketPayloads: [] as Array<Record<string, any>>,
    selectFilters: [] as Array<{ table: string; filters: Array<[string, any]> }>,
  };

  let seq = 1;
  const OPTIONAL_COLS = ['category', 'ticket_status', 'metadata', 'resolved_at'];

  function makeQuery(table: string) {
    let op: 'select' | 'insert' | 'update' | 'upsert' = 'select';
    let payload: any = null;
    const filters: Array<[string, any]> = [];
    let orderCol: string | null = null;
    let orderAsc = true;
    let limitCount: number | null = null;

    function execute(): { data: any; error: any } {
      const rows = (tables[table] ||= []);

      if (table === 'telegram_support_tickets') {
        if (op === 'insert') {
          spy.ticketInserts++;
          const row = { ...payload };
          spy.insertedTicketPayloads.push({ ...row });

          if (opts.throwOnInsert) {
            throw new Error('ECONNRESET: simulated network failure during insert');
          }
          if (opts.failInsertError) {
            return { data: null, error: opts.failInsertError };
          }

          if (opts.missingOptionalColumns) {
            const hasOpt = OPTIONAL_COLS.find((c) => c in row);
            if (hasOpt) {
              if (opts.failRetryError && spy.ticketInserts > 1) {
                return { data: null, error: opts.failRetryError };
              }
              const errCode = opts.optionalSchemaErrorCode || 'PGRST204';
              return {
                data: null,
                error:
                  errCode === '42703'
                    ? { code: '42703', message: `column "${hasOpt}" of relation "telegram_support_tickets" does not exist` }
                    : {
                        code: 'PGRST204',
                        message: `Could not find the '${hasOpt}' column of 'telegram_support_tickets' in the schema cache`,
                      },
              };
            }
            if (opts.failRetryError) {
              return { data: null, error: opts.failRetryError };
            }
            if (opts.unconfirmedRetryInsert) {
              return { data: null, error: null };
            }
          }

          if (!row.ticket_ref) {
            return {
              data: null,
              error: {
                code: '23502',
                message: 'null value in column "ticket_ref" of relation "telegram_support_tickets" violates not-null constraint',
              },
            };
          }
          if (rows.some((r) => r.ticket_ref === row.ticket_ref)) {
            return {
              data: null,
              error: {
                code: '23505',
                message: 'duplicate key value violates unique constraint "telegram_support_tickets_ticket_ref_key"',
              },
            };
          }
          if (row.update_id && rows.some((r) => r.update_id === row.update_id)) {
            return {
              data: null,
              error: {
                code: '23505',
                message: 'duplicate key value violates unique constraint "idx_tg_tickets_update_id_unique"',
              },
            };
          }

          const stored = { id: `row-tg-${seq++}`, ...row };
          rows.push(stored);
          return { data: { ...stored }, error: null };
        }

        if (op === 'update') {
          spy.ticketUpdates++;
          const patch = { ...payload };
          spy.updatedTicketPayloads.push({ ...patch });

          if (opts.failTicketUpdateError) {
            return { data: null, error: opts.failTicketUpdateError };
          }
          if (opts.skipTicketFallbackOnMapping && 'owner_message_id' in patch && Object.keys(patch).length <= 2) {
            return { data: [], error: null };
          }
          if (opts.missingOptionalColumns) {
            const badCol = OPTIONAL_COLS.find((c) => c in patch);
            if (badCol) {
              return {
                data: null,
                error: {
                  code: 'PGRST204',
                  message: `Could not find the '${badCol}' column of 'telegram_support_tickets' in the schema cache`,
                },
              };
            }
          }

          const matching = rows.filter((r) => filters.every(([col, val]) => String(r[col]) === String(val)));
          const updated = matching.map((r) => {
            Object.assign(r, patch);
            return { ...r };
          });
          return { data: updated, error: null };
        }

        if (op === 'select') {
          spy.ticketSelects++;
          spy.selectFilters.push({ table, filters: [...filters] });
          if (opts.forcePreLookupEmptyForRace && filters.some(([c]) => c === 'update_id') && spy.ticketInserts === 0) {
            return { data: [], error: null };
          }
        }
      }

      if (table === 'telegram_support_mappings') {
        if (op === 'upsert') {
          spy.mappingUpserts++;
          if (opts.failMappingTable) {
            return { data: null, error: opts.failMappingTable };
          }
          const item = { ...payload };
          const idx = rows.findIndex((r) => r.owner_message_id === item.owner_message_id);
          if (idx >= 0) rows[idx] = { ...rows[idx], ...item };
          else rows.push({ id: `map-${seq++}`, ...item });
          return { data: item, error: null };
        }
        if (op === 'select') {
          spy.mappingSelects++;
          spy.selectFilters.push({ table, filters: [...filters] });
        }
      }

      if (table === 'telegram_processed_updates' && op === 'upsert') {
        const item = { ...payload };
        if (!rows.some((r) => r.update_id === item.update_id)) {
          rows.push(item);
        }
        return { data: item, error: null };
      }

      if (table === 'support_tickets' && op === 'insert') {
        spy.supportTicketInserts++;
        const item = { id: `st-${seq++}`, ...payload };
        rows.push(item);
        return { data: item, error: null };
      }

      if (table === 'admin_audit_logs' && op === 'insert') {
        spy.auditInserts++;
        const item = { id: `audit-${seq++}`, ...payload };
        rows.push(item);
        return { data: item, error: null };
      }

      let result = rows
        .filter((r) => filters.every(([col, val]) => String(r[col]) === String(val)))
        .map((r) => ({ ...r }));
      if (orderCol) {
        result.sort((a, b) => (orderAsc ? (a[orderCol!] > b[orderCol!] ? 1 : -1) : (b[orderCol!] > a[orderCol!] ? 1 : -1)));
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
      order(col: string, optsArg?: { ascending?: boolean }) {
        orderCol = col;
        orderAsc = optsArg?.ascending !== false;
        return q;
      },
      limit(n: number) { limitCount = n; return q; },
      single() {
        const res = execute();
        const row = Array.isArray(res.data) ? (res.data[0] ?? null) : res.data;
        if (!res.error && !row) {
          return Promise.resolve({ data: null, error: { code: 'PGRST116', message: 'No rows' } });
        }
        return Promise.resolve({ data: row, error: res.error });
      },
      maybeSingle() {
        const res = execute();
        const row = Array.isArray(res.data) ? (res.data[0] ?? null) : res.data;
        return Promise.resolve({ data: row, error: res.error });
      },
      then(resolve: any, reject?: any) {
        return Promise.resolve(execute()).then(resolve, reject);
      },
    };
    return q;
  }

  return {
    tables,
    spy,
    client: {
      from: (table: string) => makeQuery(table),
    },
  };
}

let passed = 0;
let total = 0;

async function test(name: string, fn: () => Promise<void> | void) {
  total++;
  clearTelegramLocalCaches();
  try {
    await fn();
    console.log(`  ✓ [PASS] ${name}`);
    passed++;
  } catch (err: any) {
    console.error(`  ✗ [FAIL] ${name}`);
    console.error(`    Details: ${err.message || err}`);
    process.exitCode = 1;
  }
}

async function runTests() {
  console.log('================================================================');
  console.log(' DOCUNEXA — DETERMINISTIC PERSISTENCE & IDEMPOTENCY SUITE       ');
  console.log(' (Controlled Mock DB & Disposable PGlite PostgreSQL Verification)');
  console.log('================================================================\n');

  // --------------------------------------------------------------------------
  // SUITE A: SCHEMA FALLBACK & ERROR HANDLING (CASES 1 - 6)
  // --------------------------------------------------------------------------
  console.log('--- SUITE A: SCHEMA FALLBACK, CACHE HYGIENE & ERROR MATRIX ---');

  await test('Case 1: PGRST204 and 42703 trigger exactly one fallback stripping only optional columns', async () => {
    for (const code of ['PGRST204', '42703'] as const) {
      const mock = createControlledMockSupabase({ missingOptionalColumns: true, optionalSchemaErrorCode: code });
      setMockAdminSupabaseClient(mock.client);
      clearTelegramLocalCaches();

      const res = await saveTelegramSupportTicket({
        ticketRef: `TG-FALLBACK-${code}`,
        updateId: `upd-${code}`,
        customerChatId: 100200,
        customerUserId: 100200,
        customerName: 'Fallback Tester',
        messageText: 'Testing unmigrated schema fallback',
        category: 'Bug report',
        ticketStatus: 'open',
        metadata: { source: 'test' },
        resolvedAt: null,
        deliveryStatus: 'pending',
        deliveryAttempts: 0,
        createdAt: '2026-11-10T10:00:00.000Z',
        updatedAt: '2026-11-10T10:00:00.000Z',
      });

      assert.strictEqual(res.success, true, `${code} fallback must succeed`);
      assert.strictEqual(res.enhancementColumnsPersisted, false);
      assert.strictEqual(mock.spy.ticketInserts, 2, `${code} must trigger exactly 1 primary + 1 fallback insert`);

      const [firstPayload, retryPayload] = mock.spy.insertedTicketPayloads;
      assert.ok('category' in firstPayload && 'ticket_status' in firstPayload && 'metadata' in firstPayload && 'resolved_at' in firstPayload);
      assert.strictEqual('category' in retryPayload, false);
      assert.strictEqual('ticket_status' in retryPayload, false);
      assert.strictEqual('metadata' in retryPayload, false);
      assert.strictEqual('resolved_at' in retryPayload, false);

      // Required base columns & idempotency identifiers preserved verbatim
      assert.strictEqual(retryPayload.ticket_ref, `TG-FALLBACK-${code}`);
      assert.strictEqual(retryPayload.update_id, `upd-${code}`);
      assert.strictEqual(retryPayload.customer_chat_id, '100200');
      assert.strictEqual(retryPayload.message_text, 'Testing unmigrated schema fallback');
    }
  });

  await test('Case 2: Fallback succeeds only when Supabase confirms the insert with row id', async () => {
    const unconfirmed = createControlledMockSupabase({
      missingOptionalColumns: true,
      unconfirmedRetryInsert: true,
    });
    setMockAdminSupabaseClient(unconfirmed.client);

    const resUnconfirmed = await saveTelegramSupportTicket({
      ticketRef: 'TG-UNCONFIRMED-1',
      customerChatId: 100300,
      customerName: 'Unconfirmed',
      messageText: 'Must not return success without DB id',
      deliveryStatus: 'pending',
      deliveryAttempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    assert.strictEqual(resUnconfirmed.success, false, 'Unconfirmed fallback insert must return success: false');
    assert.strictEqual(unconfirmed.spy.ticketInserts, 2);
  });

  await test('Case 3: Failed fallback returns failure without infinite retries', async () => {
    const mock = createControlledMockSupabase({
      missingOptionalColumns: true,
      failRetryError: { code: '500', message: 'Internal storage failure on retry' },
    });
    setMockAdminSupabaseClient(mock.client);

    const res = await saveTelegramSupportTicket({
      ticketRef: 'TG-RETRY-FAIL',
      customerChatId: 100400,
      customerName: 'Retry Fail',
      messageText: 'Simulate fallback failure',
      deliveryStatus: 'pending',
      deliveryAttempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    assert.strictEqual(res.success, false);
    assert.strictEqual(mock.spy.ticketInserts, 2, 'Must stop after single fallback retry');
    assert.strictEqual(mock.tables.telegram_support_tickets.length, 0);
    assert.strictEqual(mock.spy.supportTicketInserts, 1, 'Emergency staff alert recorded separately');
  });

  await test('Case 4: 23502, 23505, 42501, network exceptions, base-column PGRST204, and PGRST301 never trigger fallback', async () => {
    const errorMatrix: Array<{ label: string; opts: MockDbOptions; ticketRef: string | null }> = [
      {
        label: '23502 NOT NULL mentioning word column',
        opts: {
          failInsertError: {
            code: '23502',
            message: 'null value in column "ticket_ref" of relation "telegram_support_tickets" violates not-null constraint',
          },
        },
        ticketRef: null,
      },
      {
        label: '23505 duplicate key without update_id',
        opts: {
          failInsertError: {
            code: '23505',
            message: 'duplicate key value violates unique constraint "telegram_support_tickets_ticket_ref_key"',
          },
        },
        ticketRef: 'TG-DUP-KEY',
      },
      {
        label: '42501 permission denied for column',
        opts: {
          failInsertError: {
            code: '42501',
            message: 'permission denied for column category in table telegram_support_tickets',
          },
        },
        ticketRef: 'TG-PERM-DENIED',
      },
      {
        label: 'PGRST204 missing required base column ticket_ref',
        opts: {
          failInsertError: {
            code: 'PGRST204',
            message: "Could not find the 'ticket_ref' column of 'telegram_support_tickets' in the schema cache",
          },
        },
        ticketRef: 'TG-MISSING-BASE',
      },
      {
        label: 'PGRST301 JWT error',
        opts: {
          failInsertError: { code: 'PGRST301', message: 'JWT expired' },
        },
        ticketRef: 'TG-JWT-FAIL',
      },
      {
        label: 'Network exception thrown during insert',
        opts: { throwOnInsert: true },
        ticketRef: 'TG-NET-ERR',
      },
    ];

    for (const item of errorMatrix) {
      const mock = createControlledMockSupabase(item.opts);
      setMockAdminSupabaseClient(mock.client);
      clearTelegramLocalCaches();

      const res = await saveTelegramSupportTicket({
        ticketRef: item.ticketRef as any,
        customerChatId: 555,
        customerName: 'Error Matrix',
        messageText: 'Matrix test',
        deliveryStatus: 'pending',
        deliveryAttempts: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      assert.strictEqual(res.success, false, `${item.label} must return success: false`);
      assert.strictEqual(mock.spy.ticketInserts, 1, `${item.label} must NEVER retry schema fallback`);
    }
  });

  await test('Case 5: Failed ticket writes never enter persisted-ticket cache', async () => {
    const mock = createControlledMockSupabase({
      failInsertError: { code: '42501', message: 'permission denied for table telegram_support_tickets' },
    });
    setMockAdminSupabaseClient(mock.client);

    const ref = 'TG-NO-CACHE-TICKET';
    const saveRes = await saveTelegramSupportTicket({
      ticketRef: ref,
      customerChatId: 222333,
      customerName: 'Uncached Failure',
      messageText: 'Should never be cached',
      deliveryStatus: 'pending',
      deliveryAttempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    assert.strictEqual(saveRes.success, false);
    const lookup = await getTelegramSupportTicket(ref);
    assert.strictEqual(lookup, null, 'Failed ticket must not appear in warm-process lookup');
  });

  await test('Case 6: Failed mapping writes never enter mapping cache and audit-only write fails closed', async () => {
    const mock = createControlledMockSupabase({
      failMappingTable: { code: '500', message: 'telegram_support_mappings unavailable' },
      skipTicketFallbackOnMapping: true,
    });
    setMockAdminSupabaseClient(mock.client);

    const ownerMsgId = 818181;
    const mapRes = await saveTelegramMapping(ownerMsgId, {
      customer_chat_id: 999111,
      customer_message_id: 12,
      customer_name: 'Audit Only Fail',
      ticket_ref: 'TG-MAP-FAIL-1',
    });

    assert.strictEqual(mapRes.success, false, 'Mapping failure must return success: false even if audit alert logged');
    assert.strictEqual(mock.spy.auditInserts, 1, 'Diagnostic audit log alert should still be recorded');
    const cachedCheck = await getTelegramMapping(ownerMsgId);
    assert.strictEqual(cachedCheck, null, 'Failed mapping must never enter localMappingCache');
  });

  // --------------------------------------------------------------------------
  // SUITE B: CACHE EVICTION, OWNER MAPPING & RESOLUTION LIFECYCLE (CASES 7 - 11)
  // --------------------------------------------------------------------------
  console.log('\n--- SUITE B: CACHE-EVICTION RECOVERY, MAPPING SAFETY & RESOLUTION ---');

  await test('Case 7: Confirmed ticket is recovered after cache eviction via fresh mocked DB read', async () => {
    const mock = createControlledMockSupabase();
    setMockAdminSupabaseClient(mock.client);

    const ref = 'TG-RECOVER-DB-1';
    const saveRes = await saveTelegramSupportTicket({
      ticketRef: ref,
      customerChatId: 445566,
      customerUserId: 445566,
      customerName: 'DB Recovery User',
      messageText: 'Verify fresh DB read',
      category: 'PDF tool problem',
      deliveryStatus: 'pending',
      deliveryAttempts: 0,
      createdAt: '2026-11-10T09:00:00.000Z',
      updatedAt: '2026-11-10T09:00:00.000Z',
    });
    assert.strictEqual(saveRes.success, true);

    const selectsBefore = mock.spy.ticketSelects;
    clearTelegramLocalCaches();

    const recovered = await getTelegramSupportTicket(ref);
    assert.strictEqual(mock.spy.ticketSelects, selectsBefore + 1, 'Must issue fresh SELECT after cache eviction');
    assert.ok(recovered);
    assert.strictEqual(recovered?.ticketRef, ref);
    assert.strictEqual(String(recovered?.customerChatId), '445566');
    assert.strictEqual(recovered?.category, 'PDF tool problem');
  });

  await test('Case 8: Confirmed mapping is recovered after cache eviction (primary & verified ticket fallback)', async () => {
    // 8a. Primary telegram_support_mappings recovery
    const mockA = createControlledMockSupabase();
    setMockAdminSupabaseClient(mockA.client);

    const resA = await saveTelegramMapping(90101, {
      customer_chat_id: 777888,
      customer_message_id: 14,
      customer_name: 'Primary Map User',
      ticket_ref: 'TG-MAP-RECOVER-A',
    });
    assert.strictEqual(resA.success, true);

    clearTelegramLocalCaches();
    const selectsBeforeA = mockA.spy.mappingSelects;
    const recoveredA = await getTelegramMapping(90101);
    assert.strictEqual(mockA.spy.mappingSelects, selectsBeforeA + 1, 'Must query telegram_support_mappings after eviction');
    assert.strictEqual(String(recoveredA?.customer_chat_id), '777888');
    assert.strictEqual(recoveredA?.ticket_ref, 'TG-MAP-RECOVER-A');

    // 8b. Verified telegram_support_tickets ownership fallback recovery when mappings table fails
    const mockB = createControlledMockSupabase({
      failMappingTable: { code: '500', message: 'mappings table unavailable' },
    });
    setMockAdminSupabaseClient(mockB.client);
    clearTelegramLocalCaches();

    await saveTelegramSupportTicket({
      ticketRef: 'TG-MAP-RECOVER-B',
      customerChatId: 666555,
      customerName: 'Fallback Ticket Owner',
      messageText: 'Recover mapping via ticket owner_message_id',
      deliveryStatus: 'pending',
      deliveryAttempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const resB = await saveTelegramMapping(90202, {
      customer_chat_id: 666555,
      customer_message_id: 22,
      customer_name: 'Fallback Ticket Owner',
      ticket_ref: 'TG-MAP-RECOVER-B',
    });
    assert.strictEqual(resB.success, true, 'Verified customer_chat_id + ticket_ref ticket fallback should succeed');

    clearTelegramLocalCaches();
    const recoveredB = await getTelegramMapping(90202);
    assert.strictEqual(String(recoveredB?.customer_chat_id), '666555');
    assert.strictEqual(recoveredB?.ticket_ref, 'TG-MAP-RECOVER-B');
  });

  await test('Case 9: Failed mapping persistence never promises direct replies; verified persistence enables them only via post-verify edit', async () => {
    const origToken = process.env.TELEGRAM_BOT_TOKEN;
    const origOwner = process.env.TELEGRAM_OWNER_CHAT_ID;
    const origFetch = global.fetch;

    process.env.TELEGRAM_BOT_TOKEN = '123456:TEST_TOKEN_ABC';
    process.env.TELEGRAM_OWNER_CHAT_ID = '999000111';

    const sentTelegramCalls: Array<{ method: string; text: string }> = [];
    global.fetch = async (url: any, init?: any) => {
      const u = String(url);
      const body = JSON.parse(init?.body || '{}');
      const method = u.split('/').pop() || '';
      sentTelegramCalls.push({ method, text: body.text || '' });
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, result: { message_id: 50001 } }),
      } as any;
    };

    try {
      // 9a. Failure path: mapping cannot be persisted -> must NOT promise direct replies
      const failMock = createControlledMockSupabase({
        failMappingTable: { code: '500', message: 'mapping DB error' },
        skipTicketFallbackOnMapping: true,
      });
      setMockAdminSupabaseClient(failMock.client);
      clearTelegramLocalCaches();

      const ticketFailMap = {
        ticketRef: 'TG-DELIVER-NOMAP',
        customerChatId: 300400,
        customerName: 'Customer NoMap',
        messageText: 'Can you help?',
        deliveryStatus: 'pending' as const,
        deliveryAttempts: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await saveTelegramSupportTicket(ticketFailMap);

      const failDelivery = await deliverTicketToOwner(ticketFailMap);
      assert.strictEqual(failDelivery.ok, true);
      assert.strictEqual(failDelivery.mappingSaved, false);
      assert.strictEqual(failDelivery.directRepliesEnabled, false);
      assert.ok(
        sentTelegramCalls.every((c) => !c.text.includes('Reply directly to this card')),
        'No sent or edited message may promise direct replies when mapping fails'
      );
      assert.ok(
        sentTelegramCalls.some((c) => c.text.includes('Direct Replies Unavailable')),
        'Owner must receive truthful warning that direct replies are unavailable'
      );

      // 9b. Success path: initial sendMessage has no premature promise; editMessageText enables direct replies AFTER DB verify
      sentTelegramCalls.length = 0;
      const okMock = createControlledMockSupabase();
      setMockAdminSupabaseClient(okMock.client);
      clearTelegramLocalCaches();

      const ticketOkMap = {
        ticketRef: 'TG-DELIVER-OKMAP',
        customerChatId: 300401,
        customerName: 'Customer OkMap',
        messageText: 'Need reply link',
        deliveryStatus: 'pending' as const,
        deliveryAttempts: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await saveTelegramSupportTicket(ticketOkMap);

      const okDelivery = await deliverTicketToOwner(ticketOkMap);
      assert.strictEqual(okDelivery.ok, true);
      assert.strictEqual(okDelivery.mappingSaved, true);
      assert.strictEqual(okDelivery.directRepliesEnabled, true);
      assert.strictEqual(okDelivery.ticketUpdated, true);

      const sendCall = sentTelegramCalls.find((c) => c.method === 'sendMessage');
      const editCall = sentTelegramCalls.find((c) => c.method === 'editMessageText');
      assert.ok(sendCall && !sendCall.text.includes('Reply directly to this card'), 'Initial send must not promise direct replies pre-verify');
      assert.ok(editCall && editCall.text.includes('Reply directly to this card'), 'Post-verify edit enables direct-reply instruction');
    } finally {
      global.fetch = origFetch;
      if (origToken !== undefined) process.env.TELEGRAM_BOT_TOKEN = origToken;
      else delete process.env.TELEGRAM_BOT_TOKEN;
      if (origOwner !== undefined) process.env.TELEGRAM_OWNER_CHAT_ID = origOwner;
      else delete process.env.TELEGRAM_OWNER_CHAT_ID;
    }
  });

  await test('Case 10: Repeated resolution preserves original resolved_at and listRecentTelegramTickets includes resolvedAt', async () => {
    const mock = createControlledMockSupabase();
    setMockAdminSupabaseClient(mock.client);

    const ref = 'TG-RESOLVE-REPEAT';
    await saveTelegramSupportTicket({
      ticketRef: ref,
      customerChatId: 777111,
      customerName: 'Repeated Resolver',
      messageText: 'Resolve twice',
      deliveryStatus: 'delivered',
      deliveryAttempts: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    clearTelegramLocalCaches();
    const firstResolve = await updateTelegramSupportTicket(ref, { ticketStatus: 'resolved' });
    assert.strictEqual(firstResolve.success, true);
    assert.ok(firstResolve.resolvedAt);
    const originalTs = firstResolve.resolvedAt!;

    await new Promise((r) => setTimeout(r, 15));
    clearTelegramLocalCaches();
    const selectsBeforeSecond = mock.spy.ticketSelects;

    // Even if caller sends an explicit later resolvedAt on second resolution, original persisted resolved_at wins
    const secondResolve = await updateTelegramSupportTicket(ref, {
      ticketStatus: 'resolved',
      resolvedAt: '2099-01-01T00:00:00.000Z',
    });
    assert.strictEqual(secondResolve.success, true);
    assert.strictEqual(mock.spy.ticketSelects, selectsBeforeSecond + 1, 'Must read existing persisted resolved_at before update');
    assert.strictEqual(secondResolve.resolvedAt, originalTs, 'Original resolved_at must be preserved');

    const recent = await listRecentTelegramTickets(5);
    const listed = recent.find((t) => t.ticketRef === ref);
    assert.strictEqual(listed?.resolvedAt, originalTs, 'listRecentTelegramTickets must include resolvedAt');
  });

  await test('Case 11: Failed resolution updates are reported as failures and do not poison cache', async () => {
    // 11a. Enhancement columns unavailable (PGRST204) when resolving ticket
    const mockUnmigrated = createControlledMockSupabase({ missingOptionalColumns: true });
    setMockAdminSupabaseClient(mockUnmigrated.client);

    const ref = 'TG-UNMIGRATED-RESOLVE';
    const saveRes = await saveTelegramSupportTicket({
      ticketRef: ref,
      customerChatId: 551122,
      customerName: 'Unmigrated Resolve',
      messageText: 'Test fail resolution when columns missing',
      deliveryStatus: 'pending',
      deliveryAttempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    assert.strictEqual(saveRes.success, true);

    const resUnmigrated = await updateTelegramSupportTicket(ref, { ticketStatus: 'resolved' });
    assert.strictEqual(resUnmigrated.success, false, 'Must fail instead of pretending resolution metadata was saved');
    assert.strictEqual(resUnmigrated.enhancementColumnsPersisted, false);
    assert.strictEqual(mockUnmigrated.spy.ticketUpdates, 1, 'Must not retry stripping resolved_at to fake success');

    const checkCached = await getTelegramSupportTicket(ref);
    assert.notStrictEqual(checkCached?.ticketStatus, 'resolved');
    assert.strictEqual(checkCached?.resolvedAt, null);

    // 11b. Database failure on update
    const mockErr = createControlledMockSupabase({
      failTicketUpdateError: { code: '500', message: 'DB write timeout' },
    });
    setMockAdminSupabaseClient(mockErr.client);
    await saveTelegramSupportTicket({
      ticketRef: 'TG-UPD-ERR',
      customerChatId: 551123,
      customerName: 'Update DB Fail',
      messageText: 'Fail update',
      deliveryStatus: 'pending',
      deliveryAttempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const resErr = await updateTelegramSupportTicket('TG-UPD-ERR', { ticketStatus: 'resolved' });
    assert.strictEqual(resErr.success, false);
    const afterErr = await getTelegramSupportTicket('TG-UPD-ERR');
    assert.strictEqual(afterErr?.resolvedAt, null, 'Cache must not be mutated before DB confirms');

    // 11c. Nonexistent ticket update
    const resMissing = await updateTelegramSupportTicket('TG-DOES-NOT-EXIST', { ticketStatus: 'resolved' });
    assert.strictEqual(resMissing.success, false);
  });

  // --------------------------------------------------------------------------
  // SUITE C: IDEMPOTENCY, OWNERSHIP & DB UNAVAILABILITY (CASES 12 - 14 + PGLITE)
  // --------------------------------------------------------------------------
  console.log('\n--- SUITE C: IDEMPOTENCY, CONCURRENCY, OWNERSHIP & DB OUTAGE ---');

  await test('Case 12a: Concurrent duplicate update_id race recovers one ticketRef without duplicate rows or schema fallback', async () => {
    const raceMock = createControlledMockSupabase({ forcePreLookupEmptyForRace: true });
    setMockAdminSupabaseClient(raceMock.client);

    const sharedUpdateId = '987654321';
    const ticketBase = {
      updateId: sharedUpdateId,
      customerChatId: 888999,
      customerUserId: 888999,
      customerName: 'Concurrent Customer',
      messageText: 'Clicked submit twice concurrently',
      category: 'Bug report',
      deliveryStatus: 'pending' as const,
      deliveryAttempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const [r1, r2] = await Promise.all([
      saveTelegramSupportTicket({ ...ticketBase, ticketRef: 'TG-RACE-A' }),
      saveTelegramSupportTicket({ ...ticketBase, ticketRef: 'TG-RACE-B' }),
    ]);

    assert.strictEqual(r1.success, true);
    assert.strictEqual(r2.success, true);
    assert.strictEqual(r1.ticketRef, r2.ticketRef, 'Both concurrent callers must recover the exact same ticketRef');
    assert.strictEqual(raceMock.tables.telegram_support_tickets.length, 1, 'Database must contain exactly 1 ticket row');
    assert.strictEqual(raceMock.spy.ticketInserts, 2, '23505 recovery must not run schema fallback retries');
  });

  await test('Case 12b: Webhook partial-failure retry recovers original ticketRef instead of creating a duplicate ticket', async () => {
    const origSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
    const origToken = process.env.TELEGRAM_BOT_TOKEN;
    const origFetch = global.fetch;
    process.env.TELEGRAM_WEBHOOK_SECRET = 'retry-secret';
    process.env.TELEGRAM_BOT_TOKEN = '123456:MOCK_RETRY_BOT_TOKEN';

    const mock = createControlledMockSupabase();
    setMockAdminSupabaseClient(mock.client);

    const sentTexts: string[] = [];
    global.fetch = async (url: any, init?: any) => {
      if (String(url).includes('api.telegram.org')) {
        const body = JSON.parse(init?.body || '{}');
        sentTexts.push(body.text || '');
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, result: { message_id: 71001 } }),
        } as any;
      }
      return origFetch(url, init);
    };

    try {
      const chatId = 601200;
      clearUserMemory(chatId);
      startComplaintFlow(chatId);
      updateActiveFlow(chatId, { step: 'awaiting_description', category: 'PDF Unit Cutter problem' });

      // Simulate earlier request saved ticket for update_id=77712345 before crashing prior to markTelegramUpdateProcessed
      const firstSave = await saveTelegramSupportTicket({
        ticketRef: 'TG-ORIGINAL-REF',
        updateId: '77712345',
        customerChatId: chatId,
        customerUserId: chatId,
        customerName: 'Retry Customer',
        messageText: 'Original complaint',
        category: 'PDF Unit Cutter problem',
        deliveryStatus: 'delivered',
        customerAcknowledged: true,
        deliveryAttempts: 1,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      assert.strictEqual(firstSave.success, true);
      clearTelegramLocalCaches();

      // Telegram retries the exact same update_id
      const retryWebhookRes = await handleTelegramWebhookUpdate(
        {
          update_id: 77712345,
          message: {
            message_id: 55,
            chat: { id: chatId, type: 'private' },
            from: { id: chatId, first_name: 'Retry Customer' },
            text: 'Original complaint',
          },
        },
        'retry-secret'
      );

      assert.strictEqual(retryWebhookRes.ok, true);
      assert.strictEqual(retryWebhookRes.ticketRef, 'TG-ORIGINAL-REF', 'Retry must recover the original persisted ticketRef');
      assert.strictEqual(mock.tables.telegram_support_tickets.length, 1, 'No second ticket row may be created');
      assert.strictEqual(sentTexts.length, 0, 'Already delivered & acknowledged ticket must not duplicate spam');
    } finally {
      global.fetch = origFetch;
      if (origSecret !== undefined) process.env.TELEGRAM_WEBHOOK_SECRET = origSecret;
      else delete process.env.TELEGRAM_WEBHOOK_SECRET;
      if (origToken !== undefined) process.env.TELEGRAM_BOT_TOKEN = origToken;
      else delete process.env.TELEGRAM_BOT_TOKEN;
    }
  });

  await test('Case 12c: PGlite SQL verification of duplicate-detection preflight, partial unique index, repeatability & RLS', async () => {
    const migrationInit = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/20261011120000_add_telegram_support_tickets_table.sql'),
      'utf8'
    );
    const migrationEnhance = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/20261110000000_telegram_ai_support_enhancements.sql'),
      'utf8'
    );
    const migrationIdemp = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/20261110010000_telegram_ticket_update_id_idempotency.sql'),
      'utf8'
    );

    const roleBootstrap = `
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
      END $$;
    `;

    // 1. Preflight blocks when duplicate update_id exists AND preserves both existing rows untouched
    const pgDup = new PGlite();
    await pgDup.exec(roleBootstrap);
    await pgDup.exec(migrationInit);
    await pgDup.exec(migrationEnhance);
    await pgDup.exec(`
      INSERT INTO public.telegram_support_tickets (ticket_ref, update_id, customer_chat_id, message_text)
      VALUES ('TG-EXISTING-1', '50001', '111', 'First row'),
             ('TG-EXISTING-2', '50001', '111', 'Second duplicate row');
    `);

    let preflightBlocked = false;
    try {
      await pgDup.exec(migrationIdemp);
    } catch (err: any) {
      preflightBlocked = err.message.includes('MIGRATION BLOCKED') && err.message.includes('50001');
    }
    assert.strictEqual(preflightBlocked, true, 'Migration preflight must raise exception when duplicate update_id exists');
    const rowCountRes = await pgDup.query<{ cnt: string }>('SELECT count(*)::text AS cnt FROM public.telegram_support_tickets');
    assert.strictEqual(rowCountRes.rows[0].cnt, '2', 'Preflight must never auto-delete existing customer rows');

    // 2. On clean data, migration installs partial unique index, is repeatable, rejects dup update_id, allows multiple NULLs, and keeps RLS restricted
    const pgClean = new PGlite();
    await pgClean.exec(roleBootstrap);
    await pgClean.exec(migrationInit);
    await pgClean.exec(migrationEnhance);
    await pgClean.exec(migrationIdemp);
    // Repeatability check
    await pgClean.exec(migrationEnhance);
    await pgClean.exec(migrationIdemp);

    await pgClean.exec(`
      INSERT INTO public.telegram_support_tickets (ticket_ref, update_id, customer_chat_id, message_text)
      VALUES ('TG-NULL-1', NULL, '10', 'Manual 1'),
             ('TG-NULL-2', NULL, '11', 'Manual 2'),
             ('TG-UNIQ-1', '88881', '12', 'Webhook 1');
    `);

    let dupRejected = false;
    try {
      await pgClean.exec(`
        INSERT INTO public.telegram_support_tickets (ticket_ref, update_id, customer_chat_id, message_text)
        VALUES ('TG-UNIQ-2', '88881', '12', 'Webhook duplicate');
      `);
    } catch (err: any) {
      dupRejected = err.code === '23505';
    }
    assert.strictEqual(dupRejected, true, 'Partial unique index must reject duplicate non-null update_id with 23505');

    const rlsRes = await pgClean.query<{ relrowsecurity: boolean }>(
      `SELECT relrowsecurity FROM pg_class WHERE relname = 'telegram_support_tickets'`
    );
    assert.strictEqual(rlsRes.rows[0].relrowsecurity, true, 'RLS must remain enabled');

    const policyRes = await pgClean.query<{ roles: string[] }>(
      `SELECT roles::text[] FROM pg_policies WHERE tablename = 'telegram_support_tickets'`
    );
    assert.strictEqual(policyRes.rows.length, 1);
    assert.deepStrictEqual(policyRes.rows[0].roles, ['service_role'], 'RLS must remain restricted to service_role only');
  });

  await test('Case 13: Ownership verification blocks cross-user inspection and allows creator after cache eviction', async () => {
    const origSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
    const origToken = process.env.TELEGRAM_BOT_TOKEN;
    const origFetch = global.fetch;
    process.env.TELEGRAM_WEBHOOK_SECRET = 'own-secret';
    process.env.TELEGRAM_BOT_TOKEN = '123456:MOCK_OWNERSHIP_BOT_TOKEN';

    const mock = createControlledMockSupabase();
    setMockAdminSupabaseClient(mock.client);

    const deliveries: Array<{ chat_id: any; text: string }> = [];
    global.fetch = async (url: any, init?: any) => {
      if (String(url).includes('api.telegram.org')) {
        const body = JSON.parse(init?.body || '{}');
        deliveries.push({ chat_id: body.chat_id, text: body.text || '' });
        return { ok: true, status: 200, json: async () => ({ ok: true, result: { message_id: 99 } }) } as any;
      }
      return origFetch(url, init);
    };

    try {
      await saveTelegramSupportTicket({
        ticketRef: 'TG-OWNER-99',
        customerChatId: 111222,
        customerUserId: 111222,
        customerName: 'Real Owner',
        messageText: 'My confidential ticket',
        deliveryStatus: 'pending',
        deliveryAttempts: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      clearTelegramLocalCaches();

      const attackerRes = await handleTelegramWebhookUpdate(
        {
          update_id: 40010,
          message: {
            message_id: 1,
            chat: { id: 999888, type: 'private' },
            from: { id: 999888, first_name: 'Intruder' },
            text: '/ticket TG-OWNER-99',
          },
        },
        'own-secret'
      );
      assert.strictEqual(attackerRes.handled, 'customer_ticket_unauthorized');

      const creatorRes = await handleTelegramWebhookUpdate(
        {
          update_id: 40011,
          message: {
            message_id: 2,
            chat: { id: 111222, type: 'private' },
            from: { id: 111222, first_name: 'Real Owner' },
            text: '/ticket TG-OWNER-99',
          },
        },
        'own-secret'
      );
      assert.strictEqual(creatorRes.handled, 'customer_ticket_lookup');
      assert.ok(deliveries.some((d) => d.chat_id === 111222 && d.text.includes('TG-OWNER-99')));
    } finally {
      global.fetch = origFetch;
      if (origSecret !== undefined) process.env.TELEGRAM_WEBHOOK_SECRET = origSecret;
      else delete process.env.TELEGRAM_WEBHOOK_SECRET;
      if (origToken !== undefined) process.env.TELEGRAM_BOT_TOKEN = origToken;
      else delete process.env.TELEGRAM_BOT_TOKEN;
    }
  });

  await test('Case 14: Database unavailability returns truthful Service Alert across complaint, media, and AI tickets', async () => {
    const origSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
    const origToken = process.env.TELEGRAM_BOT_TOKEN;
    const origKey = process.env.NVIDIA_API_KEY;
    const origBase = process.env.NVIDIA_API_BASE_URL;
    const origFetch = global.fetch;

    process.env.TELEGRAM_WEBHOOK_SECRET = 'outage-secret';
    process.env.TELEGRAM_BOT_TOKEN = '123456:MOCK_OUTAGE_BOT_TOKEN';
    process.env.NVIDIA_API_KEY = 'nvapi-mock-test-key-0000000';
    process.env.NVIDIA_API_BASE_URL = 'https://mock-nvidia.local/v1';

    // Database completely unavailable (mock client null with DOCUNEXA_TEST_ENV=true causes createAdminSupabaseClient to throw)
    setMockAdminSupabaseClient(null);

    const sentMessages: Array<{ chat_id: any; text: string }> = [];
    global.fetch = async (url: any, init?: any) => {
      const u = String(url);
      if (u.includes('api.telegram.org')) {
        const body = JSON.parse(init?.body || '{}');
        sentMessages.push({ chat_id: body.chat_id, text: body.text || '' });
        return { ok: true, status: 200, json: async () => ({ ok: true, result: { message_id: 55 } }) } as any;
      }
      if (u.includes('mock-nvidia.local')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            choices: [
              {
                message: {
                  tool_calls: [
                    {
                      function: {
                        name: 'create_support_ticket',
                        arguments: JSON.stringify({ category: 'Bug report', description: 'Tool failed' }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
        } as any;
      }
      return origFetch(url, init);
    };

    try {
      // 14a. Complaint wizard path
      const chat1 = 71001;
      clearUserMemory(chat1);
      startComplaintFlow(chat1);
      updateActiveFlow(chat1, { step: 'awaiting_description', category: 'Bug report' });

      const compRes = await handleTelegramWebhookUpdate(
        {
          update_id: 50001,
          message: {
            message_id: 1,
            chat: { id: chat1, type: 'private' },
            from: { id: chat1, first_name: 'Outage User 1' },
            text: 'DB is down complaint',
          },
        },
        'outage-secret'
      );
      assert.strictEqual(compRes.ok, false);
      assert.strictEqual(compRes.handled, 'complaint_ticket_db_save_failed');
      assert.ok(sentMessages.some((m) => m.chat_id === chat1 && m.text.includes('Service Alert') && !m.text.includes('#TG-')));

      // 14b. Media attachment path
      sentMessages.length = 0;
      const chat2 = 71002;
      clearUserMemory(chat2);
      const mediaRes = await handleTelegramWebhookUpdate(
        {
          update_id: 50002,
          message: {
            message_id: 2,
            chat: { id: chat2, type: 'private' },
            from: { id: chat2, first_name: 'Outage User 2' },
            photo: [{ file_id: 'photo-1' }],
          },
        },
        'outage-secret'
      );
      assert.strictEqual(mediaRes.ok, false);
      assert.strictEqual(mediaRes.handled, 'media_ticket_db_save_failed');
      assert.ok(sentMessages.some((m) => m.chat_id === chat2 && m.text.includes('Service Alert') && !m.text.includes('#TG-')));

      // 14c. AI-triggered ticket path
      sentMessages.length = 0;
      const chat3 = 71003;
      clearUserMemory(chat3);
      const aiRes = await handleTelegramWebhookUpdate(
        {
          update_id: 50003,
          message: {
            message_id: 3,
            chat: { id: chat3, type: 'private' },
            from: { id: chat3, first_name: 'Outage User 3' },
            text: 'Please create a support ticket for this bug',
          },
        },
        'outage-secret'
      );
      assert.strictEqual(aiRes.ok, false);
      assert.strictEqual(aiRes.handled, 'ai_ticket_db_save_failed');
      assert.ok(sentMessages.some((m) => m.chat_id === chat3 && m.text.includes('Service Alert') && !m.text.includes('#TG-')));
    } finally {
      global.fetch = origFetch;
      if (origSecret !== undefined) process.env.TELEGRAM_WEBHOOK_SECRET = origSecret;
      else delete process.env.TELEGRAM_WEBHOOK_SECRET;
      if (origToken !== undefined) process.env.TELEGRAM_BOT_TOKEN = origToken;
      else delete process.env.TELEGRAM_BOT_TOKEN;
      if (origKey !== undefined) process.env.NVIDIA_API_KEY = origKey;
      else delete process.env.NVIDIA_API_KEY;
      if (origBase !== undefined) process.env.NVIDIA_API_BASE_URL = origBase;
      else delete process.env.NVIDIA_API_BASE_URL;
      setMockAdminSupabaseClient(null);
    }
  });

  console.log('\n================================================================');
  console.log(` SUMMARY: ${passed} OF ${total} TESTS PASSED`);
  console.log('================================================================');
}

runTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
