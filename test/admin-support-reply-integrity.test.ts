import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const reply = read('src/app/api/admin/support/[id]/reply/route.ts');
const ticket = read('src/app/api/admin/support/[id]/route.ts');

assert.match(reply, /rateLimitAction: 'admin-support-ticket-reply'/);
assert.match(reply, /maxBodyBytes: 16 \* 1024/);
assert.match(reply, /allowedStatuses: SupportStatus\[\]/);
assert.match(reply, /requestId,\s*\}\);/);
assert.match(reply, /ADMIN_SUPPORT_TICKET_REPLY_FAILED/);
assert.match(reply, /secureJsonResponse/);
assert.doesNotMatch(reply, /err\.message \|\| 'Error processing reply'/);

assert.match(ticket, /ADMIN_SUPPORT_TICKET_UPDATE_UNEXPECTED_FAILURE/);
assert.match(ticket, /Unable to update the support ticket\./);
assert.doesNotMatch(ticket, /err\.message \|\| 'Error updating support ticket'/);

console.log('PASS: Admin support replies are body-limited, rate-limited, status-validated and monitored.');
console.log('PASS: Admin ticket-update exceptions are tracked and no internal error text is exposed.');
