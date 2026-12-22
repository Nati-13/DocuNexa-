import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getCustomerTickets } from '../src/lib/support';
import { setMockAdminSupabaseClient } from '../src/lib/supabase/server';

const ownerId = '10000000-0000-4000-8000-000000000001';
const ticketId = '20000000-0000-4000-8000-000000000002';

async function run() {
  const filters: Array<{ column: string; value: string }> = [];
  const row = {
    id: ticketId,
    user_id: ownerId,
    ticket_ref: 'DNX-TEST',
    name: 'Test Customer',
    email: 'customer@example.invalid',
    category: 'Bug Report',
    priority: 'normal',
    status: 'open',
    subject: 'Test issue',
    message: 'Synthetic support message.',
    channel: 'web',
    assigned_to: null,
    assigned_at: null,
    first_human_response_at: null,
    admin_notes: 'PRIVATE STAFF NOTE',
    created_at: '2026-12-08T12:00:00.000Z',
    updated_at: '2026-12-08T12:00:00.000Z',
  };
  const query: any = {
    select() { return this; },
    eq(column: string, value: string) {
      filters.push({ column, value });
      return this;
    },
    order: async () => ({ data: [row], error: null }),
  };
  setMockAdminSupabaseClient({ from: (table: string) => {
    assert.equal(table, 'support_tickets');
    return query;
  } });

  try {
    const tickets = await getCustomerTickets(ownerId);
    assert.equal(filters.length, 1);
    assert.deepEqual(filters[0], { column: 'user_id', value: ownerId },
      'The customer ID must be bound into the database query');
    assert.equal(tickets.length, 1);
    assert.equal(tickets[0].user_id, ownerId);
    assert.equal(tickets[0].admin_notes, null,
      'Private staff notes must not be returned in the customer view');
  } finally {
    setMockAdminSupabaseClient(null);
  }

  const failureQuery: any = {
    select() { return this; },
    eq() { return this; },
    order: async () => ({
      data: null,
      error: { code: 'DB_OFFLINE', message: 'synthetic connection failure' },
    }),
  };
  setMockAdminSupabaseClient({ from: () => failureQuery });
  try {
    await assert.rejects(
      () => getCustomerTickets(ownerId),
      /Customer support tickets could not be loaded/,
      'A failed ticket query must not be represented as an empty successful list',
    );
  } finally {
    setMockAdminSupabaseClient(null);
  }

  const routeSource = readFileSync(resolve(process.cwd(), 'src/app/api/support/route.ts'), 'utf8');
  assert.match(routeSource, /code: 'SUPPORT_TICKET_LIST_FAILED'/);
  assert.match(routeSource, /status: 503/);
  assert.match(routeSource, /code: 'SUPPORT_TICKET_SUBMISSION_UNEXPECTED_FAILURE'/);
  assert.match(routeSource, /code: 'SUPPORT_TELEGRAM_NOTIFICATION_FAILED'/);
  assert.doesNotMatch(routeSource, /err\.message \|\| 'Error fetching support tickets'/,
    'Database/internal error text must not be sent directly to customer responses');

  console.log('PASS: support list is owner-scoped and excludes private staff notes.');
  console.log('PASS: database query failure rejects instead of returning a false empty success.');
  const supportSource = readFileSync(resolve(process.cwd(), 'src/lib/support/index.ts'), 'utf8');
  assert.match(supportSource, /code: 'SUPPORT_CONVERSATION_LOOKUP_FAILED'/);
  assert.match(supportSource, /code: 'SUPPORT_CONVERSATION_CREATE_FAILED'/);
  assert.match(supportSource, /code: 'SUPPORT_MESSAGE_INSERT_FAILED'/);
  assert.match(supportSource, /code: 'SUPPORT_TICKET_LIFECYCLE_UPDATE_FAILED'/);
  assert.match(supportSource, /code: 'SUPPORT_TELEGRAM_REPLY_ENQUEUE_FAILED'/);
  assert.match(supportSource, /if \(conversationLookupError\) \{\s*throw new Error\('Support conversation details could not be loaded\.'/);
  assert.match(supportSource, /if \(messagesLookupError \|\| !Array\.isArray\(messages\)\)/);
  assert.match(supportSource, /if \(agentProfileError\)/);
  const detailRouteSource = readFileSync(resolve(process.cwd(), 'src/app/api/support/[id]/route.ts'), 'utf8');
  assert.match(detailRouteSource, /code: 'SUPPORT_TICKET_DETAIL_FAILED'/);

  console.log('PASS: support list/submit and Telegram notification failures are recorded for Admin monitoring.');
  console.log('PASS: message persistence, lifecycle update, and Telegram enqueue partial failures are tracked.');
  console.log('PASS: conversation/message query errors no longer masquerade as empty successful ticket details.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
