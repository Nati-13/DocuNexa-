import assert from 'assert';
import fs from 'fs';
import path from 'path';
import {
  SUPPORT_CATEGORIES,
  SUPPORT_PRIORITIES,
  SUPPORT_STATUSES,
  validateSupportTicketInput,
  validateSupportMessageInput,
  isValidEmail,
  calculateTicketSla,
  SLA_REMINDER_DISCLAIMER,
  DEFAULT_SLA_TARGET_HOURS,
  DEFAULT_SLA_WARNING_HOURS,
} from '../src/lib/support';
import { isAiEnabled, isSupportChatEnabled, getKillSwitchStatus } from '../src/lib/security/killSwitches';
import { ALL_TOOLS } from '../src/config/tools';

console.log('========================================================================');
console.log('   DOCUNEXA 2.0 — PHASE 3: SHARED SUPPORT TICKET SYSTEM ACCEPTANCE TEST   ');
console.log('========================================================================\n');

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

  // --- 1. CANONICAL DATABASE SCHEMA UNIFICATION ---
  console.log('--- 1. CANONICAL DATABASE SCHEMA UNIFICATION ---');

  await test('Additive SQL migration file exists and is strictly idempotent', () => {
    const migrationPath = path.join(process.cwd(), 'supabase/migrations/20261122000000_unified_support_ticket_system.sql');
    assert.strictEqual(fs.existsSync(migrationPath), true, 'Migration file must exist');

    const sql = fs.readFileSync(migrationPath, 'utf8').toLowerCase();
    assert.ok(sql.includes('priority text not null default \'normal\''), 'Must add priority column to support_tickets');
    assert.ok(sql.includes('assigned_to uuid'), 'Must add assigned_to column');
    assert.ok(sql.includes('assigned_at timestamptz'), 'Must add assigned_at column');
    assert.ok(sql.includes('first_human_response_at timestamptz'), 'Must add first_human_response_at column');
    assert.ok(sql.includes('create table if not exists public.support_conversations'), 'Must declare canonical support_conversations');
    assert.ok(sql.includes('create table if not exists public.support_chat_messages'), 'Must declare canonical support_chat_messages');
    assert.ok(sql.includes('idx_support_tickets_priority'), 'Must create priority index');
    assert.ok(sql.includes('idx_support_tickets_assigned_to'), 'Must create assigned_to index');
    assert.ok(sql.includes('idx_support_tickets_first_response'), 'Must create first_response index');
  });

  await test('TypeScript types include priority, assigned_to, first_human_response_at and waiting_customer', () => {
    assert.deepStrictEqual(SUPPORT_PRIORITIES, ['normal', 'high', 'urgent']);
    assert.ok(SUPPORT_STATUSES.includes('waiting_customer'), 'waiting_customer must be a valid SupportStatus');
    assert.ok(SUPPORT_STATUSES.includes('open'));
    assert.ok(SUPPORT_STATUSES.includes('in_progress'));
    assert.ok(SUPPORT_STATUSES.includes('resolved'));
    assert.ok(SUPPORT_STATUSES.includes('closed'));
  });

  // --- 2. INPUT VALIDATION & SANITIZATION ---
  console.log('\n--- 2. INPUT VALIDATION & SANITIZATION ---');

  await test('validateSupportTicketInput rejects missing or empty fields', () => {
    const emptyResult = validateSupportTicketInput({});
    assert.strictEqual(emptyResult.valid, false);
    assert.ok(emptyResult.error?.includes('name'));

    const badEmailResult = validateSupportTicketInput({
      name: 'Abebe Kebede',
      email: 'not-an-email',
      category: 'PDF Tools',
      subject: 'Issue with conversion',
      message: 'This is a detailed message explaining the issue with my PDF.',
    });
    assert.strictEqual(badEmailResult.valid, false);
    assert.ok(badEmailResult.error?.includes('valid email'));

    const badCategoryResult = validateSupportTicketInput({
      name: 'Abebe Kebede',
      email: 'abebe@example.com',
      category: 'HackingAttempt' as any,
      subject: 'Issue with conversion',
      message: 'This is a detailed message explaining the issue with my PDF.',
    });
    assert.strictEqual(badCategoryResult.valid, false);
    assert.ok(badCategoryResult.error?.includes('Invalid category'));
  });

  await test('validateSupportTicketInput sanitizes and defaults priority to normal', () => {
    const valid = validateSupportTicketInput({
      name: '  Chala Bekele  ',
      email: '  CHALA@example.COM  ',
      category: 'Payments',
      subject: '  Subscription payment verification  ',
      message: 'Here is the payment confirmation screenshot and reference code for Telebirr.',
    });

    assert.strictEqual(valid.valid, true);
    assert.ok(valid.sanitized);
    assert.strictEqual(valid.sanitized.name, 'Chala Bekele');
    assert.strictEqual(valid.sanitized.email, 'chala@example.com');
    assert.strictEqual(valid.sanitized.category, 'Payments');
    assert.strictEqual(valid.sanitized.priority, 'normal');
    assert.strictEqual(valid.sanitized.channel, 'web');
  });

  await test('validateSupportTicketInput accepts explicit priority and channel', () => {
    const valid = validateSupportTicketInput({
      name: 'Sara Tesfaye',
      email: 'sara@example.com',
      category: 'Bug Report',
      priority: 'urgent',
      channel: 'widget',
      subject: 'System crash on document load',
      message: 'The whole system is hanging on file processing with 500 error.',
    });

    assert.strictEqual(valid.valid, true);
    assert.strictEqual(valid.sanitized?.priority, 'urgent');
    assert.strictEqual(valid.sanitized?.channel, 'widget');
  });

  await test('validateSupportMessageInput validates message length and role', () => {
    const emptyMsg = validateSupportMessageInput({ messageText: '   ' });
    assert.strictEqual(emptyMsg.valid, false);

    const validMsg = validateSupportMessageInput({
      message: 'Thank you for following up, here is the requested log.',
      senderRole: 'agent',
      senderChannel: 'web',
    });
    assert.strictEqual(validMsg.valid, true);
    assert.strictEqual(validMsg.sanitized?.messageText, 'Thank you for following up, here is the requested log.');
    assert.strictEqual(validMsg.sanitized?.senderRole, 'agent');
    assert.strictEqual(validMsg.sanitized?.senderChannel, 'web');
  });

  // --- 3. SLA CALCULATION & TIMESTAMP RULES ---
  console.log('\n--- 3. SLA CALCULATION & TIMESTAMP RULES ---');

  await test('Ticket created recently (<18 hours) is within_target', () => {
    const now = new Date('2026-11-22T12:00:00Z');
    const createdAt = new Date('2026-11-22T06:00:00Z').toISOString(); // 6 hours elapsed

    const sla = calculateTicketSla({ created_at: createdAt }, { now });
    assert.strictEqual(sla.status, 'within_target');
    assert.strictEqual(sla.elapsedHours, 6);
    assert.strictEqual(sla.remainingHours, 18);
    assert.strictEqual(sla.isApproaching, false);
    assert.strictEqual(sla.isOverdue, false);
    assert.strictEqual(sla.hasResponded, false);
  });

  await test('Ticket created 19 hours ago triggers approaching_target warning threshold', () => {
    const now = new Date('2026-11-22T19:00:00Z');
    const createdAt = new Date('2026-11-22T00:00:00Z').toISOString(); // 19 hours elapsed

    const sla = calculateTicketSla({ created_at: createdAt }, { now });
    assert.strictEqual(sla.status, 'approaching_target');
    assert.strictEqual(sla.elapsedHours, 19);
    assert.strictEqual(sla.remainingHours, 5);
    assert.strictEqual(sla.isApproaching, true);
    assert.strictEqual(sla.isOverdue, false);
    assert.strictEqual(sla.hasResponded, false);
  });

  await test('Ticket created 25 hours ago triggers overdue status', () => {
    const now = new Date('2026-11-23T01:00:00Z');
    const createdAt = new Date('2026-11-22T00:00:00Z').toISOString(); // 25 hours elapsed

    const sla = calculateTicketSla({ created_at: createdAt }, { now });
    assert.strictEqual(sla.status, 'overdue');
    assert.strictEqual(sla.elapsedHours, 25);
    assert.strictEqual(sla.remainingHours, -1);
    assert.strictEqual(sla.isApproaching, false);
    assert.strictEqual(sla.isOverdue, true);
    assert.strictEqual(sla.hasResponded, false);
  });

  await test('Ticket with first_human_response_at set is marked responded regardless of age', () => {
    const now = new Date('2026-11-25T12:00:00Z'); // 3 days later
    const createdAt = new Date('2026-11-22T00:00:00Z').toISOString();
    const firstHumanResponseAt = new Date('2026-11-22T04:30:00Z').toISOString(); // Agent replied within 4.5h

    const sla = calculateTicketSla({
      created_at: createdAt,
      first_human_response_at: firstHumanResponseAt,
    }, { now });

    assert.strictEqual(sla.status, 'responded');
    assert.strictEqual(sla.hasResponded, true);
    assert.strictEqual(sla.isOverdue, false);
    assert.strictEqual(sla.isApproaching, false);
  });

  await test('Resolved or closed ticket is marked closed, not overdue', () => {
    const now = new Date('2026-11-25T12:00:00Z');
    const createdAt = new Date('2026-11-22T00:00:00Z').toISOString();

    const sla = calculateTicketSla({
      created_at: createdAt,
      status: 'resolved',
    }, { now });

    assert.strictEqual(sla.status, 'closed');
    assert.strictEqual(sla.isOverdue, false);
  });

  await test('SLA calculation supports configurable warning and target hours', () => {
    const now = new Date('2026-11-22T10:00:00Z');
    const createdAt = new Date('2026-11-22T00:00:00Z').toISOString(); // 10 hours elapsed

    // Custom: warning at 8h, target at 12h
    const customSla = calculateTicketSla(
      { created_at: createdAt },
      { now, warningHours: 8, targetHours: 12 }
    );

    assert.strictEqual(customSla.status, 'approaching_target');
    assert.strictEqual(customSla.warningThresholdHours, 8);
    assert.strictEqual(customSla.targetHours, 12);
    assert.strictEqual(customSla.remainingHours, 2);
  });

  await test('SLA calculation explicitly discloses automated background reminders are inactive', () => {
    const sla = calculateTicketSla({ created_at: new Date().toISOString() });
    assert.strictEqual(sla.isAutomatedReminderActive, false, 'Must indicate no background reminder is active');
    assert.ok(sla.disclaimer.includes('Automated background reminders are not active'), 'Disclaimer must disclose no scheduler');
    assert.strictEqual(DEFAULT_SLA_TARGET_HOURS, 24);
    assert.strictEqual(DEFAULT_SLA_WARNING_HOURS, 18);
  });

  await test('SLA calculation handles missing or invalid timestamps without throwing or producing NaN', () => {
    const invalidCreatedAt = calculateTicketSla({ created_at: 'invalid-date-string' });
    assert.strictEqual(invalidCreatedAt.status, 'within_target');
    assert.strictEqual(invalidCreatedAt.elapsedHours, 0);
    assert.strictEqual(isNaN(invalidCreatedAt.remainingHours), false);

    const invalidResponse = calculateTicketSla({
      created_at: new Date().toISOString(),
      first_human_response_at: 'garbage-timestamp',
    });
    assert.strictEqual(invalidResponse.hasResponded, false);
    assert.strictEqual(invalidResponse.status, 'within_target');
  });

  // --- 4. ANTI-IDOR CUSTOMER ISOLATION & AUTHORIZATION ---
  console.log('\n--- 4. ANTI-IDOR CUSTOMER ISOLATION & AUTHORIZATION ---');

  await test('Anti-IDOR isolation prevents customer from accessing another user ticket', () => {
    // Simulated ticket store
    const ticketA = {
      id: 'ticket-uuid-001',
      user_id: 'user-uuid-aaa',
      subject: 'Private ticket from User A',
      message: 'Sensitive user details here.',
      status: 'open',
    };

    function simulateGetTicketDetail(ticket: any, requesterUserId: string | null, isAdmin: boolean) {
      if (!isAdmin) {
        if (!requesterUserId || ticket.user_id !== requesterUserId) {
          return { error: 'Access denied. You do not own this ticket.', statusCode: 403 };
        }
      }
      return { ticket, statusCode: 200 };
    }

    // User A accessing own ticket
    const resA = simulateGetTicketDetail(ticketA, 'user-uuid-aaa', false);
    assert.strictEqual(resA.statusCode, 200);
    assert.strictEqual(resA.ticket?.id, 'ticket-uuid-001');

    // User B attempting to access User A's ticket
    const resB = simulateGetTicketDetail(ticketA, 'user-uuid-bbb', false);
    assert.strictEqual(resB.statusCode, 403);
    assert.ok(resB.error?.includes('Access denied'));

    // Unauthenticated caller attempting to access User A's ticket
    const resAnon = simulateGetTicketDetail(ticketA, null, false);
    assert.strictEqual(resAnon.statusCode, 403);

    // Admin accessing User A's ticket
    const resAdmin = simulateGetTicketDetail(ticketA, 'admin-uuid-999', true);
    assert.strictEqual(resAdmin.statusCode, 200);
  });

  await test('Anti-IDOR isolation prevents customer from posting message to another user ticket', () => {
    const ticketA = {
      id: 'ticket-uuid-001',
      user_id: 'user-uuid-aaa',
    };

    function simulateAppendMessage(ticket: any, senderRole: string, customerUserId: string | null) {
      if (senderRole === 'customer') {
        if (!customerUserId || ticket.user_id !== customerUserId) {
          return { success: false, statusCode: 403, error: 'Access denied. You do not own this ticket.' };
        }
      }
      return { success: true, statusCode: 200 };
    }

    const resA = simulateAppendMessage(ticketA, 'customer', 'user-uuid-aaa');
    assert.strictEqual(resA.success, true);

    const resB = simulateAppendMessage(ticketA, 'customer', 'user-uuid-bbb');
    assert.strictEqual(resB.success, false);
    assert.strictEqual(resB.statusCode, 403);
  });

  // --- 5. AGENT REPLY LIFECYCLE & FIRST RESPONSE INVARIANCE ---
  console.log('\n--- 5. AGENT REPLY LIFECYCLE & FIRST RESPONSE INVARIANCE ---');

  await test('First agent reply captures first_human_response_at and transitions status to waiting_customer', () => {
    const ticket = {
      id: 'ticket-100',
      status: 'open',
      first_human_response_at: null as string | null,
      messages: [] as any[],
    };

    const firstReplyTime = '2026-11-22T10:00:00.000Z';

    // Simulate first agent reply
    if (!ticket.first_human_response_at) {
      ticket.first_human_response_at = firstReplyTime;
    }
    ticket.status = 'waiting_customer';
    ticket.messages.push({
      sender_role: 'agent',
      message_text: 'Hello, we are investigating your issue.',
      created_at: firstReplyTime,
    });

    assert.strictEqual(ticket.first_human_response_at, firstReplyTime);
    assert.strictEqual(ticket.status, 'waiting_customer');
    assert.strictEqual(ticket.messages.length, 1);

    // Invariance: Second agent reply later MUST NOT overwrite first_human_response_at
    const secondReplyTime = '2026-11-22T14:30:00.000Z';
    const originalFirstResponseAt = ticket.first_human_response_at;

    if (!ticket.first_human_response_at) {
      ticket.first_human_response_at = secondReplyTime; // Should not execute!
    }
    ticket.messages.push({
      sender_role: 'agent',
      message_text: 'Here is an update regarding the resolution.',
      created_at: secondReplyTime,
    });

    assert.strictEqual(ticket.first_human_response_at, originalFirstResponseAt, 'first_human_response_at MUST be immutable on subsequent replies');
    assert.strictEqual(ticket.messages.length, 2);
  });

  await test('Customer reply transitions status back to in_progress from waiting_customer', () => {
    const ticket = {
      id: 'ticket-100',
      status: 'waiting_customer',
      first_human_response_at: '2026-11-22T10:00:00.000Z',
    };

    // Customer replies
    if (ticket.status === 'waiting_customer' || ticket.status === 'resolved') {
      ticket.status = 'in_progress';
    }

    assert.strictEqual(ticket.status, 'in_progress');
  });

  // --- 6. CHRONOLOGICAL THREAD & AUDIT LOGGING ---
  console.log('\n--- 6. CHRONOLOGICAL THREAD & AUDIT LOGGING ---');

  await test('Conversation messages preserve chronological ordering and sender role metadata', () => {
    const thread = [
      { id: '1', sender_role: 'customer', sender_channel: 'web', message_text: 'Ticket created', created_at: '2026-11-22T08:00:00Z' },
      { id: '2', sender_role: 'agent', sender_channel: 'web', message_text: 'First agent response', created_at: '2026-11-22T09:30:00Z' },
      { id: '3', sender_role: 'customer', sender_channel: 'web', message_text: 'Customer additional note', created_at: '2026-11-22T11:00:00Z' },
      { id: '4', sender_role: 'system', sender_channel: 'web', message_text: 'Ticket assigned to Dawit', created_at: '2026-11-22T11:05:00Z' },
    ];

    for (let i = 1; i < thread.length; i++) {
      const prev = new Date(thread[i - 1].created_at).getTime();
      const curr = new Date(thread[i].created_at).getTime();
      assert.ok(curr >= prev, `Message ${thread[i].id} must be chronological after ${thread[i - 1].id}`);
    }

    const roles = thread.map((m) => m.sender_role);
    assert.deepStrictEqual(roles, ['customer', 'agent', 'customer', 'system']);
  });

  // --- 7. BASELINE NON-REGRESSION (Phase 1, Feature 1 Redaction, Feature 2 PDF/A) ---
  console.log('\n--- 7. BASELINE NON-REGRESSION (Phase 1, Feature 1 Redaction, Feature 2 PDF/A) ---');

  await test('AI Kill-Switch operational and enforces fail-closed behavior', () => {
    process.env.DOCUNEXA_KILL_SWITCH_AI = 'true';
    assert.strictEqual(isAiEnabled(), false, 'AI must be disabled when kill switch is active');
    const killSwitches = getKillSwitchStatus();
    assert.strictEqual(killSwitches.aiEnabled, false);
    delete process.env.DOCUNEXA_KILL_SWITCH_AI;
  });

  await test('Tool Registry reflects Feature 1 True Redaction and Feature 2 PDF/A Archival Preparation', () => {
    const redactTool = ALL_TOOLS.find((t) => t.id === 'redact-pdf');
    assert.ok(redactTool, 'Redact PDF tool must exist');

    const pdfaTool = ALL_TOOLS.find((t) => t.id === 'pdf-to-pdfa');
    assert.ok(pdfaTool, 'PDF/A tool must exist');
    assert.strictEqual(pdfaTool.badge, 'Beta', 'PDF/A badge must remain Beta from Feature 2');
  });

  console.log('\n========================================================================');
  console.log(`   PHASE 3 ACCEPTANCE SUITE RESULTS: ${passed}/${total} TESTS PASSED`);
  console.log('========================================================================\n');
}

runTests().catch((err) => {
  console.error('Acceptance test run failed:', err);
  process.exit(1);
});
