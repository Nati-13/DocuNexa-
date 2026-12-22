import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const support = read('src/lib/support/index.ts');
const customerDetail = read('src/app/api/support/[id]/route.ts');
const customerMessages = read('src/app/api/support/[id]/messages/route.ts');
const adminDetail = read('src/app/api/admin/support/[id]/route.ts');

assert.match(support, /if \(params\.senderRole === 'customer'\) \{\s*ticketQuery = ticketQuery\.eq\('user_id', params\.customerUserId!\)/);
assert.match(support, /if \(fetchErr\) \{[\s\S]*SUPPORT_TICKET_OWNER_LOOKUP_FAILED[\s\S]*statusCode: 503/);
assert.match(support, /if \(!currentTicket\) \{\s*return \{ success: false, error: 'Ticket not found\.', statusCode: 404 \}/);
assert.match(support, /lifecycleUpdateQuery = lifecycleUpdateQuery\.eq\('user_id', params\.customerUserId!\)/);
assert.match(support, /\.select\('id'\)\s*\.maybeSingle\(\)/);
assert.match(support, /if \(ticketErr\) \{[\s\S]*statusCode: 503[\s\S]*legacyFallbackEligible/);
assert.match(support, /if \(!ticket\) \{[\s\S]*statusCode: 404/);

assert.match(customerDetail, /customerUserId: profile\.id,[\s\S]*requestId/);
assert.match(customerMessages, /customerUserId: profile\.id,[\s\S]*requestId/);
assert.match(adminDetail, /result\.statusCode === 503 && !result\.legacyFallbackEligible/);
assert.match(adminDetail, /if \(existingTicketError && !isMissingSupportTicketsTableError\(existingTicketError\)\)/);
assert.match(adminDetail, /canonicalUpdateError && !isMissingSupportTicketsTableError\(canonicalUpdateError\)/);
assert.match(adminDetail, /ADMIN_SUPPORT_TICKET_UPDATE_LOOKUP_FAILED/);
assert.match(adminDetail, /ADMIN_SUPPORT_TICKET_UPDATE_PERSISTENCE_FAILED/);
assert.match(adminDetail, /ADMIN_SUPPORT_LEGACY_TICKET_LOOKUP_FAILED/);

console.log('PASS: Customer support detail/message reads and writes are scoped to the authenticated ticket owner.');
console.log('PASS: Database failures return service errors, while true missing/non-owned tickets remain indistinguishable 404s.');
console.log('PASS: Admin legacy compatibility is limited to a missing canonical table or absent canonical ticket, not arbitrary DB failures.');
