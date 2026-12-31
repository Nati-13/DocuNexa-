import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const migrationPath = 'supabase/migrations/20261230134745_remove_direct_client_tool_access_settings.sql';
const migration = readFileSync(resolve(process.cwd(), migrationPath), 'utf8');
const accessControl = readFileSync(
  resolve(process.cwd(), 'src/lib/tools/accessControl.ts'),
  'utf8',
);
const adminRoute = readFileSync(
  resolve(process.cwd(), 'src/app/api/admin/tools/access/route.ts'),
  'utf8',
);

assert.match(
  migration,
  /REVOKE ALL PRIVILEGES ON TABLE public\.tool_access_settings\s+FROM PUBLIC, anon, authenticated/i,
  'Direct table privileges must be removed from all client roles',
);
assert.match(
  migration,
  /DROP POLICY IF EXISTS "Public can view tool access settings"/i,
  'The public SELECT policy must be removed to prevent future accidental exposure',
);
assert.match(
  migration,
  /DROP POLICY IF EXISTS "Admins can insert tool access settings"/i,
  'Direct client INSERT policy is no longer needed with the server-side admin API',
);
assert.match(
  migration,
  /DROP POLICY IF EXISTS "Admins can update tool access settings"/i,
  'Direct client UPDATE policy is no longer needed with the server-side admin API',
);
assert.match(
  migration,
  /DROP POLICY IF EXISTS "Admins can delete tool access settings"/i,
  'Direct client DELETE policy is no longer needed with the server-side admin API',
);
assert.doesNotMatch(
  migration,
  /GRANT\s+[^;]*\b(?:SELECT|INSERT|UPDATE|DELETE|TRUNCATE)\b/i,
  'No direct client table privileges should be re-granted',
);
assert.match(
  accessControl,
  /const admin = createAdminSupabaseClient\(\);[\s\S]*?\.from\('tool_access_settings'\)/,
  'Tool access policy lookups must remain server-side through service_role',
);
assert.match(
  adminRoute,
  /requireAdminPermission\('tools\.(?:view|manage)'\)[\s\S]*?createAdminSupabaseClient\(\)[\s\S]*?\.from\('tool_access_settings'\)/,
  'The Admin tool-access UI/API must retain its authenticated permission check and server-side database access',
);

console.log('PASS: tool_access_settings has no direct public or authenticated table access.');
console.log('PASS: all application access remains behind server-side service-role APIs and admin permissions.');
