import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const migrationPath = 'supabase/migrations/20261230074100_restrict_admin_audit_log_truncate.sql';
const migration = readFileSync(resolve(process.cwd(), migrationPath), 'utf8');

assert.match(
  migration,
  /REVOKE ALL PRIVILEGES ON TABLE public\.admin_audit_logs\s+FROM PUBLIC, anon, authenticated/i,
  'Public and authenticated client roles must not retain direct audit-table privileges'
);
assert.match(
  migration,
  /REVOKE TRUNCATE ON TABLE public\.admin_audit_logs FROM service_role/i,
  'The backend service role must not be able to truncate the audit log'
);
assert.match(
  migration,
  /CREATE TRIGGER trg_admin_audit_logs_block_truncate\s+BEFORE TRUNCATE ON public\.admin_audit_logs\s+FOR EACH STATEMENT/i,
  'A statement-level trigger must block TRUNCATE even when RLS is bypassed'
);
assert.match(
  migration,
  /ERRCODE = '42501'/i,
  'The truncate guard must fail with insufficient-privilege semantics'
);
assert.match(
  migration,
  /SET search_path = pg_catalog/i,
  'The trigger function must use a hardened search path'
);

console.log('PASS: admin_audit_logs is revoked from public client roles.');
console.log('PASS: service_role cannot TRUNCATE the audit table.');
console.log('PASS: a hardened BEFORE TRUNCATE trigger preserves the audit trail.');
