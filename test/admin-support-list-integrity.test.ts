import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isMissingSupportTicketsTableError } from '../src/lib/support/dbErrors';

assert.equal(isMissingSupportTicketsTableError({
  code: '42P01',
  message: 'relation "public.support_tickets" does not exist',
}), true);
assert.equal(isMissingSupportTicketsTableError({
  code: 'PGRST205',
  message: 'Could not find the table public.support_tickets in the schema cache',
}), true);
assert.equal(isMissingSupportTicketsTableError({
  code: 'DB_OFFLINE',
  message: 'connection refused',
}), false);
assert.equal(isMissingSupportTicketsTableError({
  code: 'PGRST204',
  message: 'Could not find column priority in support_tickets',
}), false);
assert.equal(isMissingSupportTicketsTableError({
  code: 'PGRST205',
  message: 'Could not find the table public.profiles in the schema cache',
}), false);

const route = readFileSync(
  resolve(process.cwd(), 'src/app/api/admin/support/route.ts'),
  'utf8',
);
assert.match(route, /isMissingSupportTicketsTableError\(canonicalTicketQueryError\)/);
assert.match(route, /ADMIN_SUPPORT_CANONICAL_QUERY_FAILED/);
assert.match(route, /ADMIN_SUPPORT_LEGACY_AUDIT_QUERY_FAILED/);
assert.match(route, /ADMIN_SUPPORT_AUDIT_FALLBACK_FAILED/);
assert.match(route, /status: 503/);
assert.doesNotMatch(route, /catch \{\s*source = 'audit_logs';/,
  'An arbitrary canonical-query failure must not silently switch to legacy data.');

console.log('PASS: legacy support fallback is allowed only when support_tickets is genuinely absent.');
console.log('PASS: canonical and legacy audit query failures are surfaced to Admin monitoring and return 503.');
