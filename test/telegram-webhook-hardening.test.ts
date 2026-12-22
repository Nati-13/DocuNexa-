import assert from 'assert';
import { NextRequest } from 'next/server';
import {
  timingSafeSecretEquals,
  handleTelegramWebhookUpdate,
  saveTelegramSupportTicket,
  syncTelegramTicketToCanonicalSupport,
  clearTelegramLocalCaches,
  isTelegramUpdateProcessed,
  TelegramTicketRecord,
} from '../src/lib/telegram/bot';
import { startComplaintFlow, updateActiveFlow, clearUserMemory } from '../src/lib/telegram/memory';
import { POST as webhookPost } from '../src/app/api/telegram/webhook/route';
import { appendTicketMessage } from '../src/lib/support';
import { enqueueTelegramOutboxMessage } from '../src/lib/telegram/outbox';
import { setMockAdminSupabaseClient } from '../src/lib/supabase/server';

console.log('========================================================================');
console.log('   DOCUNEXA 2.0 — PHASE 6: TELEGRAM WEBHOOK HARDENING & SUPPORT SYNC   ');
console.log('========================================================================\n');

function createIsolatedTelegramMockDb() {
  const tables: Record<string, Array<Record<string, any>>> = {
    telegram_support_tickets: [],
    telegram_support_mappings: [],
    telegram_processed_updates: [],
    support_tickets: [],
    support_conversations: [],
    support_chat_messages: [],
    telegram_outbox: [],
    admin_audit_logs: [],
  };
  let seq = 1;

  const dbHandle = {
    from: (table: string) => makeQuery(table),
    _tables: tables,
    _failInsertTable: null as string | null,
  };

  function makeQuery(table: string) {
    let op: 'select' | 'insert' | 'update' | 'upsert' = 'select';
    let payload: any = null;
    let filters: Array<[string, any]> = [];
    let orderCol: string | null = null;
    let orderAsc = true;
    let limitCount: number | null = null;

    function execute(): { data: any; error: any } {
      if (dbHandle._failInsertTable === table && op === 'insert') {
        return { data: null, error: { code: '50000', message: `Simulated transient error inserting into ${table}` } };
      }
      const rows = (tables[table] ||= []);
      if (op === 'insert') {
        const items = Array.isArray(payload) ? payload : [payload];
        const inserted: any[] = [];
        for (const item of items) {
          // Unique constraints
          if (table === 'telegram_outbox' && item.idempotency_key) {
            if (rows.some((r) => r.idempotency_key === item.idempotency_key)) {
              return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "telegram_outbox_idempotency_key_key"' } };
            }
          }
          if (table === 'support_chat_messages' && item.source_identifier) {
            if (rows.some((r) => r.source_identifier === item.source_identifier)) {
              return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "support_chat_messages_source_identifier_key"' } };
            }
          }
          if (table === 'support_tickets' && item.ticket_ref) {
            if (rows.some((r) => r.ticket_ref === item.ticket_ref)) {
              return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "support_tickets_ticket_ref_key"' } };
            }
          }
          if (table === 'telegram_support_tickets' && item.update_id) {
            if (rows.some((r) => r.update_id === item.update_id)) {
              return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "telegram_support_tickets_update_id_key"' } };
            }
          }

          const copy = { id: `${table.slice(0, 3)}-${seq++}`, ...item };
          rows.push(copy);
          inserted.push({ ...copy });
        }
        return { data: Array.isArray(payload) ? inserted : inserted[0], error: null };
      }
      if (op === 'upsert') {
        const item = { ...payload };
        if (table === 'telegram_support_mappings') {
          const idx = rows.findIndex((r) => r.owner_message_id === item.owner_message_id);
          if (idx >= 0) rows[idx] = { ...rows[idx], ...item };
          else rows.push({ id: `map-${seq++}`, ...item });
          return { data: item, error: null };
        }
        if (table === 'telegram_processed_updates') {
          if (!rows.some((r) => r.update_id === item.update_id)) rows.push({ ...item });
          return { data: item, error: null };
        }
        rows.push({ id: `row-${seq++}`, ...item });
        return { data: item, error: null };
      }
      const matching = rows.filter((r) => filters.every(([col, val]) => String(r[col]) === String(val)));
      if (op === 'update') {
        const updated: any[] = [];
        for (const r of matching) {
          Object.assign(r, payload);
          updated.push({ ...r });
        }
        return { data: updated, error: null };
      }
      let result = matching.map((r) => ({ ...r }));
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
      order(col: string, opts?: { ascending?: boolean }) { orderCol = col; orderAsc = opts?.ascending !== false; return q; },
      limit(n: number) { limitCount = n; return q; },
      single() {
        const res = execute();
        const row = Array.isArray(res.data) ? (res.data[0] ?? null) : res.data;
        if (!res.error && !row) return Promise.resolve({ data: null, error: { code: 'PGRST116', message: 'No rows found' } });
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

  return dbHandle;
}

async function runTests() {
  let passed = 0;
  let total = 0;

  async function test(name: string, fn: () => void | Promise<void>) {
    total++;
    try {
      await fn();
      console.log(`✓ [PASS] ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`✗ [FAIL] ${name}:`, err.message);
      throw err;
    }
  }

  const mockDb = createIsolatedTelegramMockDb();
  setMockAdminSupabaseClient(mockDb);
  clearTelegramLocalCaches();

  const MOCK_SECRET = 'whsec_telegram_hardened_secret_token_1234567890!';
  process.env.TELEGRAM_WEBHOOK_SECRET = MOCK_SECRET;
  process.env.TELEGRAM_BOT_TOKEN = '123456789:synthetic-offline-telegram-token';
  process.env.TELEGRAM_BOT_USERNAME = 'DocuNexa_Staging_Support_bot';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://geohojaknkovgecxgroa.supabase.co';

  try {
    // --------------------------------------------------------------------------
    // PRIORITY 1: WEBHOOK SECURITY HARDENING & TIMING-SAFE SECRET VERIFICATION
    // --------------------------------------------------------------------------
    console.log('--- 1. WEBHOOK SECURITY HARDENING & TIMING-SAFE SECRET VERIFICATION ---');

    await test('timingSafeSecretEquals correctly validates identical secrets', () => {
      assert.strictEqual(timingSafeSecretEquals(MOCK_SECRET, MOCK_SECRET), true);
      assert.strictEqual(timingSafeSecretEquals('abc', 'abc'), true);
    });

    await test('timingSafeSecretEquals rejects mismatched secrets of same length', () => {
      const altered = MOCK_SECRET.slice(0, -1) + 'X';
      assert.strictEqual(timingSafeSecretEquals(altered, MOCK_SECRET), false);
    });

    await test('timingSafeSecretEquals rejects secrets of different lengths without throwing', () => {
      assert.strictEqual(timingSafeSecretEquals('short', MOCK_SECRET), false);
      assert.strictEqual(timingSafeSecretEquals(MOCK_SECRET + '_extra', MOCK_SECRET), false);
    });

    await test('timingSafeSecretEquals fails closed on null, undefined, or empty values', () => {
      assert.strictEqual(timingSafeSecretEquals(null, MOCK_SECRET), false);
      assert.strictEqual(timingSafeSecretEquals(undefined, MOCK_SECRET), false);
      assert.strictEqual(timingSafeSecretEquals('', MOCK_SECRET), false);
      assert.strictEqual(timingSafeSecretEquals(MOCK_SECRET, null), false);
      assert.strictEqual(timingSafeSecretEquals(MOCK_SECRET, undefined), false);
      assert.strictEqual(timingSafeSecretEquals(MOCK_SECRET, ''), false);
    });

    await test('handleTelegramWebhookUpdate rejects missing or wrong secret token', async () => {
      const update = { update_id: 99901, message: { text: '/start' } };
      
      // Missing header
      const resMissing = await handleTelegramWebhookUpdate(update, null);
      assert.strictEqual(resMissing.ok, false);
      assert.strictEqual(resMissing.handled, 'rejected');

      // Wrong header
      const resWrong = await handleTelegramWebhookUpdate(update, 'incorrect-secret-token');
      assert.strictEqual(resWrong.ok, false);
      assert.strictEqual(resWrong.handled, 'rejected');
    });

    await test('handleTelegramWebhookUpdate fails closed when TELEGRAM_WEBHOOK_SECRET is unconfigured', async () => {
      const saved = process.env.TELEGRAM_WEBHOOK_SECRET;
      try {
        delete process.env.TELEGRAM_WEBHOOK_SECRET;
        const res = await handleTelegramWebhookUpdate({ update_id: 99902 }, 'any');
        assert.strictEqual(res.ok, false);
        assert.strictEqual(res.handled, 'rejected');
        assert.ok(res.error?.includes('TELEGRAM_WEBHOOK_SECRET is not configured'));
      } finally {
        process.env.TELEGRAM_WEBHOOK_SECRET = saved;
      }
    });

    await test('POST /api/telegram/webhook enforces 64 KB maximum payload limit (413 Payload Too Large)', async () => {
      const oversizedBody = JSON.stringify({
        update_id: 12345,
        padding: 'x'.repeat(70 * 1024), // 70 KB > 64 KB
      });

      const req = new NextRequest('http://localhost:3000/api/telegram/webhook', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-telegram-bot-api-secret-token': MOCK_SECRET,
        },
        body: oversizedBody,
      });

      const res = await webhookPost(req);
      assert.strictEqual(res.status, 413, 'Oversized payloads must return HTTP 413');
      const json = await res.json();
      assert.ok(json.error?.includes('Payload too large'));
      assert.ok(res.headers.get('x-request-id'), 'Must include x-request-id');
    });

    await test('POST /api/telegram/webhook rejects malformed JSON with HTTP 400 Bad Request', async () => {
      const req = new NextRequest('http://localhost:3000/api/telegram/webhook', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-telegram-bot-api-secret-token': MOCK_SECRET,
        },
        body: '{ malformed_json_without_closing_brace: true',
      });

      const res = await webhookPost(req);
      assert.strictEqual(res.status, 400, 'Malformed JSON must return HTTP 400');
      const json = await res.json();
      assert.strictEqual(json.error, 'INVALID_JSON');
    });

    await test('POST /api/telegram/webhook rejects invalid secret token with HTTP 403 Forbidden', async () => {
      const req = new NextRequest('http://localhost:3000/api/telegram/webhook', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-telegram-bot-api-secret-token': 'wrong-secret-token',
        },
        body: JSON.stringify({ update_id: 99903 }),
      });

      const res = await webhookPost(req);
      assert.strictEqual(res.status, 403, 'Invalid secret token must return HTTP 403');
      const json = await res.json();
      assert.ok(json.error?.includes('Invalid or missing X-Telegram-Bot-Api-Secret-Token'));
    });

    await test('POST /api/telegram/webhook respects operational kill switch (HTTP 503)', async () => {
      process.env.DOCUNEXA_KILL_SWITCH_TELEGRAM = 'true';
      try {
        const req = new NextRequest('http://localhost:3000/api/telegram/webhook', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-telegram-bot-api-secret-token': MOCK_SECRET,
          },
          body: JSON.stringify({ update_id: 99904 }),
        });

        const res = await webhookPost(req);
        assert.strictEqual(res.status, 503, 'Kill switch active must return 503');
        const json = await res.json();
        assert.strictEqual(json.paused, true);
      } finally {
        delete process.env.DOCUNEXA_KILL_SWITCH_TELEGRAM;
      }
    });

    // --------------------------------------------------------------------------
    // PRIORITY 2: UNIFIED TELEGRAM AND WEBSITE SUPPORT SYNCHRONIZATION
    // --------------------------------------------------------------------------
    console.log('\n--- 2. UNIFIED TELEGRAM AND WEBSITE SUPPORT SYNCHRONIZATION ---');

    const testTicketRecord: TelegramTicketRecord = {
      ticketRef: `TG-SYNC-${Date.now().toString(36).toUpperCase()}`,
      updateId: '888101',
      customerChatId: 987654321,
      customerMessageId: 44,
      customerUserId: 987654321,
      customerName: 'Abebe Bikila',
      customerUsername: 'abebe_b',
      messageText: 'Error extracting Unit 3 from Grade 10 Chemistry syllabus.',
      category: 'PDF Unit Cutter problem',
      ticketStatus: 'open',
      hasMedia: false,
      deliveryStatus: 'pending',
      deliveryAttempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await test('syncTelegramTicketToCanonicalSupport creates support_ticket with channel = "telegram"', async () => {
      const res = await syncTelegramTicketToCanonicalSupport(testTicketRecord);
      assert.strictEqual(res.success, true, 'Sync must succeed');
      assert.ok(res.canonicalTicketId, 'Must return canonicalTicketId');

      // Verify record in mock database
      const ticketRow = mockDb._tables.support_tickets.find((t) => t.id === res.canonicalTicketId);
      assert.ok(ticketRow, 'Ticket row must exist in support_tickets');
      assert.strictEqual(ticketRow.channel, 'telegram', 'Channel must be "telegram"');
      assert.strictEqual(ticketRow.ticket_ref, testTicketRecord.ticketRef, 'ticket_ref must match');
      assert.strictEqual(ticketRow.category, 'PDF Tools', 'Category must map to PDF Tools');
      assert.strictEqual(ticketRow.email, 'abebe_b@telegram.docunexa.internal');
      
      // Check admin_notes metadata
      assert.ok(ticketRow.admin_notes, 'admin_notes must be populated');
      const notes = JSON.parse(ticketRow.admin_notes);
      assert.strictEqual(notes.source, 'telegram');
      assert.strictEqual(notes.telegram_chat_id, '987654321');
      assert.strictEqual(notes.customer_message_id, '44');
      assert.strictEqual(notes.update_id, '888101');
    });

    await test('syncTelegramTicketToCanonicalSupport initializes support_conversation with telegram_chat_id', async () => {
      const ticketRow = mockDb._tables.support_tickets.find((t) => t.ticket_ref === testTicketRecord.ticketRef);
      assert.ok(ticketRow?.id);

      const convRow = mockDb._tables.support_conversations.find((c) => c.ticket_id === ticketRow.id);
      assert.ok(convRow, 'Conversation row must exist');
      assert.strictEqual(convRow.channel, 'telegram');
      assert.strictEqual(Number(convRow.telegram_chat_id), testTicketRecord.customerChatId);
    });

    await test('syncTelegramTicketToCanonicalSupport inserts initial message into support_chat_messages', async () => {
      const ticketRow = mockDb._tables.support_tickets.find((t) => t.ticket_ref === testTicketRecord.ticketRef);
      const convRow = mockDb._tables.support_conversations.find((c) => c.ticket_id === ticketRow!.id);

      const messages = mockDb._tables.support_chat_messages.filter((m) => m.conversation_id === convRow!.id);
      assert.ok(messages && messages.length >= 1, 'Initial message must be created');
      assert.strictEqual(messages[0].sender_role, 'customer');
      assert.strictEqual(messages[0].sender_channel, 'telegram');
      assert.strictEqual(messages[0].message_text, testTicketRecord.messageText);
      assert.strictEqual(messages[0].source_identifier, `tg_update_${testTicketRecord.updateId}`);
    });

    await test('syncTelegramTicketToCanonicalSupport is strictly idempotent on repeated calls', async () => {
      const resRetry = await syncTelegramTicketToCanonicalSupport(testTicketRecord);
      assert.strictEqual(resRetry.success, true);
      assert.strictEqual(resRetry.deduplicated, true, 'Subsequent sync must be flagged as deduplicated');

      // Confirm no duplicate tickets created in support_tickets
      const matchingTickets = mockDb._tables.support_tickets.filter((t) => t.ticket_ref === testTicketRecord.ticketRef);
      assert.strictEqual(matchingTickets.length, 1, 'Must have exactly 1 canonical ticket row');

      // Confirm no duplicate messages
      const ticketRow = matchingTickets[0];
      const convRow = mockDb._tables.support_conversations.find((c) => c.ticket_id === ticketRow.id);
      const matchingMsgs = mockDb._tables.support_chat_messages.filter((m) => m.conversation_id === convRow!.id);
      assert.strictEqual(matchingMsgs.length, 1, 'Must have exactly 1 initial message row');
    });

    await test('saveTelegramSupportTicket fails closed when canonical support ticket synchronization fails', async () => {
      mockDb._failInsertTable = 'support_tickets';
      const failTicketRecord: TelegramTicketRecord = {
        ticketRef: `TG-FAIL-SYNC-${Date.now().toString(36).toUpperCase()}`,
        updateId: '888202',
        customerChatId: 987654322,
        customerMessageId: 45,
        customerName: 'Fail Sync Test User',
        messageText: 'Testing canonical sync failure handling.',
        category: 'Bug Report',
        ticketStatus: 'open',
        deliveryStatus: 'pending',
        deliveryAttempts: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const res = await saveTelegramSupportTicket(failTicketRecord);
      assert.strictEqual(res.success, false, 'Must fail closed when canonical sync fails');
      assert.ok(res.error?.includes('Canonical support synchronization failed'), 'Must detail sync failure');
      mockDb._failInsertTable = null;
    });

    await test('handleTelegramWebhookUpdate fails closed and does not mark update processed when canonical sync fails', async () => {
      const testSecret = 'tg-hardening-secret-xyz';
      process.env.TELEGRAM_WEBHOOK_SECRET = testSecret;
      const failChatId = 7779991;
      const failUpdateId = 999101;

      clearUserMemory(failChatId);
      startComplaintFlow(failChatId);
      updateActiveFlow(failChatId, { step: 'awaiting_description', category: 'PDF Tools' });

      mockDb._failInsertTable = 'support_tickets';

      const webhookRes = await handleTelegramWebhookUpdate(
        {
          update_id: failUpdateId,
          message: {
            message_id: 101,
            chat: { id: failChatId, type: 'private' },
            from: { id: failChatId, first_name: 'Webhook Retry Tester' },
            text: 'PDF Unit Cutter split failed on page 4',
          },
        },
        testSecret
      );

      assert.strictEqual(webhookRes.ok, false, 'Webhook must return ok: false on sync failure to trigger HTTP 500');
      assert.strictEqual(webhookRes.handled, 'complaint_ticket_db_save_failed');

      // Crucial: Update must NOT be marked processed, preserving Telegram retry reconciliation!
      const isProcessed = await isTelegramUpdateProcessed(failUpdateId);
      assert.strictEqual(isProcessed, false, 'Failed update must NOT be marked processed');

      mockDb._failInsertTable = null;
    });

    await test('Telegram retry recovers the update idempotently once transient canonical sync error resolves', async () => {
      const testSecret = 'tg-hardening-secret-xyz';
      process.env.TELEGRAM_WEBHOOK_SECRET = testSecret;
      const retryChatId = 7779991;
      const retryUpdateId = 999101;

      // Simulate Telegram retry of the exact same update_id now that DB connectivity is restored
      const retryWebhookRes = await handleTelegramWebhookUpdate(
        {
          update_id: retryUpdateId,
          message: {
            message_id: 101,
            chat: { id: retryChatId, type: 'private' },
            from: { id: retryChatId, first_name: 'Webhook Retry Tester' },
            text: 'PDF Unit Cutter split failed on page 4',
          },
        },
        testSecret
      );

      assert.strictEqual(retryWebhookRes.ok, true, 'Retry must succeed once canonical sync resolves');
      
      // Update is now successfully marked processed
      const isProcessedNow = await isTelegramUpdateProcessed(retryUpdateId);
      assert.strictEqual(isProcessedNow, true, 'Update must be marked processed after successful reconciliation');

      // Verify canonical ticket exists in support_tickets
      const canonicalTicket = mockDb._tables.support_tickets.find(
        (t) => t.admin_notes && t.admin_notes.includes(String(retryUpdateId))
      );
      assert.ok(canonicalTicket, 'Canonical support ticket must be reconciled');
      assert.strictEqual(canonicalTicket.channel, 'telegram');

      // Verify zero duplicate messages in support_chat_messages
      const conv = mockDb._tables.support_conversations.find((c) => c.ticket_id === canonicalTicket.id);
      assert.ok(conv, 'Conversation must exist');
      const messages = mockDb._tables.support_chat_messages.filter((m) => m.conversation_id === conv.id);
      assert.strictEqual(messages.length, 1, 'Initial customer message must not be duplicated on retry');
    });

    // --------------------------------------------------------------------------
    // PRIORITY 3: BIDIRECTIONAL HUMAN REPLY DELIVERY VIA OUTBOX
    // --------------------------------------------------------------------------
    console.log('\n--- 3. BIDIRECTIONAL HUMAN REPLY DELIVERY VIA OUTBOX ---');

    await test('appendTicketMessage enqueues human agent replies into telegram_outbox with idempotency key', async () => {
      const ticketRow = mockDb._tables.support_tickets.find((t) => t.ticket_ref === testTicketRecord.ticketRef);
      assert.ok(ticketRow?.id);

      const replyText = 'Hello Abebe! We reviewed the syllabus pages and adjusted the offset for Chemistry Unit 3.';
      const replyRes = await appendTicketMessage({
        ticketId: ticketRow.id,
        messageText: replyText,
        senderRole: 'agent',
        senderChannel: 'web',
        agentUserId: '00000000-0000-0000-0000-000000000001',
        userEmail: 'staff@docunexa.pro.et',
        updateStatus: 'waiting_customer',
      });

      assert.strictEqual(replyRes.success, true, 'Agent reply must succeed');
      assert.ok(replyRes.messageId, 'Must return messageId');
      assert.strictEqual(replyRes.outboxQueued, true, 'Must indicate outboxQueued = true for Telegram ticket');
      assert.ok(replyRes.outboxId, 'Must return outboxId');

      // Verify the message in telegram_outbox table
      const outboxRow = mockDb._tables.telegram_outbox.find((o) => o.id === replyRes.outboxId);
      assert.ok(outboxRow, 'Outbox item must exist');
      assert.strictEqual(outboxRow.status, 'pending');
      assert.strictEqual(Number(outboxRow.chat_id), testTicketRecord.customerChatId);
      assert.strictEqual(outboxRow.action_type, 'send_message');
      assert.strictEqual(outboxRow.idempotency_key, `tg_reply_msg_${replyRes.messageId}`);
      
      // Verify payload contents
      const payload = typeof outboxRow.payload === 'string' ? JSON.parse(outboxRow.payload) : outboxRow.payload;
      assert.ok(payload.text?.includes(replyText));
      assert.ok(payload.text?.includes(ticketRow.ticket_ref));
      assert.strictEqual(payload.parse_mode, 'HTML');
      assert.strictEqual(payload.support_message_id, replyRes.messageId);
    });

    await test('Customer messages do NOT enqueue replies into telegram_outbox', async () => {
      const ticketRow = mockDb._tables.support_tickets.find((t) => t.ticket_ref === testTicketRecord.ticketRef);

      const outboxBeforeCustomerAttempt = mockDb._tables.telegram_outbox.length;
      const customerReplyRes = await appendTicketMessage({
        ticketId: ticketRow!.id,
        messageText: 'Thank you! The offset works perfectly now.',
        senderRole: 'customer',
        senderChannel: 'telegram',
        // Telegram-only identities have no verified Supabase Auth user ID.
        // This web customer-write helper must reject rather than infer ownership.
      });

      assert.strictEqual(customerReplyRes.success, false,
        'Customer messages without a verified account owner must be rejected.');
      assert.strictEqual(customerReplyRes.statusCode, 401);
      assert.strictEqual(customerReplyRes.outboxQueued, undefined,
        'Rejected unauthenticated customer messages must not enqueue outbound replies.');
      assert.strictEqual(mockDb._tables.telegram_outbox.length, outboxBeforeCustomerAttempt,
        'Rejected customer writes must not change the Telegram outbox.');
    });

    await test('Outbox idempotency guarantees prevent duplicate queuing for identical message IDs', async () => {
      const outboxRows = mockDb._tables.telegram_outbox;
      assert.ok(outboxRows.length > 0);
      const existingKey = outboxRows[0].idempotency_key;

      // Attempt re-enqueuing with the same idempotency key
      const duplicateEnqueue = await enqueueTelegramOutboxMessage({
        idempotencyKey: existingKey,
        chatId: testTicketRecord.customerChatId,
        actionType: 'send_message',
        payload: { text: 'Duplicate attempt' },
      });

      assert.strictEqual(duplicateEnqueue.success, true);
      assert.strictEqual(duplicateEnqueue.deduplicated, true, 'Unique key violation must be handled as deduplicated: true');
      assert.strictEqual(duplicateEnqueue.outboxId, outboxRows[0].id);
    });

    console.log('\n========================================================================');
    console.log(` SUMMARY: ${passed} OF ${total} TESTS PASSED (100% SUCCESS)`);
    console.log('========================================================================\n');
  } finally {
    setMockAdminSupabaseClient(null);
  }
}

runTests().catch((err) => {
  console.error('\nFatal test execution failure:', err);
  process.exit(1);
});
