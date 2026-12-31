import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const migrationPath = 'supabase/migrations/20261230142613_revoke_admin_audit_log_client_privileges.sql';
const migration = readFileSync(resolve(process.cwd(), migrationPath), 'utf8');
const adminRoute = readFileSync(
  resolve(process.cwd(), 'src/app/api/admin/audit/route.ts'),
  'utf8',
);
const auditLibrary = readFileSync(
  resolve(process.cwd(), 'src/lib/admin/audit.ts'),
  'utf8',
);

assert.match(
  migration,
  /REVOKE ALL PRIVILEGES ON TABLE public\.admin_audit_logs\s+FROM PUBLIC, anon, authenticated;/i,
  'Direct client privileges must be revoked from admin_audit_logs',
);
assert.doesNotMatch(
  migration,
  /GRANT\s+[^;]*\b(?:SELECT|INSERT|UPDATE|DELETE|TRUNCATE)\b/i,
  'The migration must not re-grant client privileges',
);
assert.match(
  adminRoute,
  /requireAdminPermission\('audit\.view'\)[\s\S]*?createAdminSupabaseClient\(\)[\s\S]*?\.from\('admin_audit_logs'\)/,
  'Audit listing must remain behind the Admin audit permission and service-role client',
);
assert.match(
  auditLibrary,
  /createAdminSupabaseClient\(\)[\s\S]*?\.from\('admin_audit_logs'\)\s*\.insert\(/,
  'Audit writes must remain server-side through service_role',
);

console.log('PASS: admin_audit_logs denies all direct anon/authenticated privileges.');
console.log('PASS: audit read and write paths remain server-side with Admin permission enforcement.');
