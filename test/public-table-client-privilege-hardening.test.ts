import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const migrationPath = 'supabase/migrations/20261230133806_reconcile_public_table_client_privileges.sql';
const migration = readFileSync(resolve(process.cwd(), migrationPath), 'utf8');

const serverOnlyTables = [
  'account_login_attempts',
  'analytics_events',
  'coupons',
  'password_resets',
  'rate_limits',
  'ai_usage_ledger',
  'telegram_support_mappings',
  'telegram_support_tickets',
];

for (const table of serverOnlyTables) {
  assert.ok(
    migration.includes(`public.${table}`),
    `Server-only table ${table} must have its public client privileges revoked.`,
  );
}

const ownerReadTables = [
  'coupon_redemptions',
  'payment_orders',
  'profiles',
  'support_tickets',
];
for (const table of ownerReadTables) {
  assert.ok(
    migration.includes(`public.${table}`),
    `Owner-readable table ${table} must be included in the narrow authenticated SELECT grant.`,
  );
}

assert.match(
  migration,
  /REVOKE ALL PRIVILEGES ON TABLE[\s\S]*?public\.account_login_attempts[\s\S]*?FROM PUBLIC, anon, authenticated;/i,
  'Server-managed tables must revoke all direct client grants',
);
assert.match(
  migration,
  /GRANT SELECT ON TABLE[\s\S]*?public\.coupon_redemptions[\s\S]*?TO authenticated;/i,
  'User-owned tables must retain only authenticated SELECT grants, controlled by RLS',
);
assert.match(
  migration,
  /REVOKE ALL PRIVILEGES ON TABLE public\.tool_access_settings\s+FROM PUBLIC, anon, authenticated;/i,
  'Tool-access settings must first remove inherited default grants',
);
assert.match(
  migration,
  /GRANT SELECT ON TABLE public\.tool_access_settings TO anon;/i,
  'The existing public read policy must retain its SELECT privilege',
);
assert.match(
  migration,
  /GRANT SELECT, INSERT, UPDATE, DELETE\s+ON TABLE public\.tool_access_settings TO authenticated;/i,
  'Authenticated admins must retain the row operations allowed by the existing admin-only RLS policies',
);
assert.doesNotMatch(
  migration,
  /GRANT\s+[^;]*\bTRUNCATE\b/i,
  'The migration must not grant TRUNCATE to client roles',
);
assert.doesNotMatch(
  migration,
  /DROP POLICY|CREATE POLICY/i,
  'This is an ACL-only migration and must not replace existing RLS policy logic',
);

console.log('PASS: server-managed tables revoke all direct client grants.');
console.log('PASS: owner-readable tables retain authenticated SELECT only.');
console.log('PASS: tool-access settings retain public read and RLS-gated admin row access without TRUNCATE.');
