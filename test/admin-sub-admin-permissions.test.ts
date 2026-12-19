import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ADMIN_PERMISSION_DEFINITIONS,
  GRANTABLE_ADMIN_PERMISSIONS,
  hasAdminPermission,
  normalizeAdminPermissions,
} from '../src/lib/admin/permissionCatalog';

const ownerOnly = ADMIN_PERMISSION_DEFINITIONS.filter((permission) => permission.ownerOnly);
const grantable = GRANTABLE_ADMIN_PERMISSIONS.map((permission) => permission.key);
const sampleSubAdminPermissions = ['users.view', 'payments.review', 'support.reply'];

for (const permission of ADMIN_PERMISSION_DEFINITIONS) {
  assert.equal(hasAdminPermission('owner', [], permission.key), true,
    'Owner retains all permissions without relying on a stored client-side list.');
}

assert.equal(hasAdminPermission('sub_admin', sampleSubAdminPermissions, 'users.view'), true);
assert.equal(hasAdminPermission('sub_admin', sampleSubAdminPermissions, 'payments.review'), true);
assert.equal(hasAdminPermission('sub_admin', sampleSubAdminPermissions, 'payments.export'), false);
assert.equal(hasAdminPermission('sub_admin', sampleSubAdminPermissions, 'admin.subadmins.manage' as any), false);

const normalized = normalizeAdminPermissions([
  'users.view',
  'users.view',
  'security.ip.manage',
  'account.security.manage',
  'unknown.permission',
  42,
]);
assert.deepEqual(normalized, ['users.view']);
const grantableSet = new Set<string>(grantable);
const ownerOnlySet = new Set<string>(ownerOnly.map((permission) => permission.key));
assert.ok(ownerOnly.every((permission) => !grantableSet.has(permission.key)));
assert.ok(grantable.every((key) => !ownerOnlySet.has(key)));

const auth = readFileSync(resolve(process.cwd(), 'src/lib/admin/auth.ts'), 'utf8');
const managementApi = readFileSync(resolve(process.cwd(), 'src/app/api/admin/sub-admins/route.ts'), 'utf8');
const ownerPage = readFileSync(resolve(process.cwd(), 'src/app/admin/sub-admins/page.tsx'), 'utf8');
const migration = readFileSync(resolve(process.cwd(), 'supabase/migrations/20261217155222_owner_managed_sub_admins.sql'), 'utf8');
const nvidiaSyntheticRoute = readFileSync(resolve(process.cwd(), 'src/app/api/admin/ai/nvidia-synthetic-eval/route.ts'), 'utf8');
const nvidiaSyntheticHelper = readFileSync(resolve(process.cwd(), 'src/lib/ai/nvidiaSyntheticEvaluation.ts'), 'utf8');
const settingsPage = readFileSync(resolve(process.cwd(), 'src/app/admin/settings/page.tsx'), 'utf8');
const settingsLayout = readFileSync(resolve(process.cwd(), 'src/app/admin/settings/layout.tsx'), 'utf8');

assert.match(auth, /export async function requireOwner/);
assert.match(auth, /export async function requireAdminPermission/);
assert.match(auth, /membership\.is_active !== true/);
assert.match(managementApi, /await requireOwner\(\)/);
assert.match(managementApi, /role: 'sub_admin'/);
assert.match(managementApi, /email_confirmed_at/);
assert.match(managementApi, /\.eq\('role', 'sub_admin'\)/);
assert.match(managementApi, /sub_admin_removed/);
assert.match(ownerPage, /GRANTABLE_ADMIN_PERMISSIONS/);
assert.match(ownerPage, /Owner-only controls are never assignable/);
assert.match(migration, /role text not null default 'owner'/);
assert.match(migration, /permissions jsonb not null default/);
assert.match(migration, /revoke all on table public\.admin_users from anon, authenticated/i);
assert.match(migration, /grant select, insert, update, delete on table public\.admin_users to service_role/i);

assert.match(nvidiaSyntheticRoute, /await requireOwner\(\)/);
assert.match(nvidiaSyntheticRoute, /maxRequests: 1/);
assert.match(nvidiaSyntheticRoute, /content-length/);
assert.match(nvidiaSyntheticRoute, /req\.body !== null/);
assert.match(nvidiaSyntheticHelper, /env\.VERCEL_ENV === 'preview'/);
assert.match(nvidiaSyntheticHelper, /env\.VERCEL_GIT_COMMIT_REF === EVALUATION_BRANCH/);
assert.match(nvidiaSyntheticHelper, /NVIDIA_SYNTHETIC_EVAL_MARKER/);
assert.match(settingsPage, /environmentName === 'preview'/);
assert.match(settingsPage, /api\/admin\/ai\/nvidia-synthetic-eval/);
assert.match(settingsLayout, /AdminPermissionGate permission="settings\.environment\.view"/);

console.log('PASS: Owners retain all permissions; Sub-admin permissions are least-privilege and grantable only from the safe catalog.');
console.log('PASS: Owner-only actions cannot be assigned, inactive memberships are denied, and Sub-admin lifecycle routes are Owner-protected.');
console.log('PASS: admin_users remains service-role-only with a migration-backed Owner/Sub-admin role model.');
