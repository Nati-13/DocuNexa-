import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(
  resolve(process.cwd(), 'src/app/api/admin/users/[id]/status/route.ts'),
  'utf8',
);

assert.match(source, /maxBodyBytes: 4 \* 1024/);
assert.match(source, /if \(!payload \|\| typeof payload !== 'object' \|\| Array\.isArray\(payload\)\)/);
assert.match(source, /typeof body\.reason === 'string'/);
assert.match(source, /body\.confirm === true/);
assert.match(source, /\.maybeSingle\(\)/,
  'The target lookup must distinguish a missing user from a database read failure.');
assert.match(source, /if \(fetchErr\) \{[\s\S]*ADMIN_USER_STATUS_LOOKUP_FAILED[\s\S]*status: 503/);
assert.match(source, /\.update\([\s\S]*?\.eq\('id', targetUserId\)\s*\.select\('id'\)\s*\.maybeSingle\(\)/,
  'Profile writes must confirm that a row was actually updated.');
assert.match(source, /ADMIN_USER_STATUS_PROFILE_UPDATE_FAILED/);
assert.match(source, /const \{ error \} = await admin\.auth\.admin\.updateUserById/);
assert.match(source, /if \(authBanError\) \{[\s\S]*ADMIN_USER_AUTH_BAN_SYNC_FAILED[\s\S]*partial: true[\s\S]*status: 503/);
assert.match(source, /const auditResult = await logAdminAction/);
assert.match(source, /if \(!auditResult\.success\) \{[\s\S]*ADMIN_USER_STATUS_AUDIT_FAILED[\s\S]*partial: true[\s\S]*status: 503/);
assert.match(source, /ADMIN_USER_STATUS_REQUEST_FAILED/);
assert.equal(source.includes('targetEmail: targetUser.email'), false,
  'Audit metadata must not duplicate a customer email address.');
assert.equal(source.includes('adminEmail: adminProfile.email'), false,
  'Audit metadata must not duplicate an administrator email address.');
assert.equal(source.includes('details: { targetUserId'), false,
  'Monitoring diagnostics must not copy target account UUIDs into retained JSON details.');

console.log('PASS: Admin account-status input is normalized and bounded.');
console.log('PASS: user lookup and profile write failures cannot be reported as successful status changes.');
console.log('PASS: Supabase Auth returned errors and audit persistence failures are tracked and returned as partial failures.');
