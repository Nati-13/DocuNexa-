import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const detail = read('src/app/api/admin/users/[id]/route.ts');
const list = read('src/app/api/admin/users/route.ts');

assert.match(detail, /\.eq\('id', targetUserId\)\s*\.maybeSingle\(\)/,
  'Admin user detail must look up one exact profile ID.');
assert.match(detail, /ADMIN_USER_PROFILE_LOOKUP_FAILED/);
assert.match(detail, /ADMIN_USER_AUTH_METADATA_LOOKUP_FAILED/);
assert.match(detail, /ADMIN_USER_AUTH_RECORD_MISSING/);
assert.match(detail, /ADMIN_USER_PAYMENT_HISTORY_FAILED/);
assert.match(detail, /ADMIN_USER_REDEMPTIONS_LOOKUP_FAILED/);
assert.match(detail, /ADMIN_USER_AUDIT_HISTORY_FAILED/);
assert.match(detail, /\.eq\('user_id', targetUserId\)/,
  'Payment and redemption history must remain scoped to the selected customer ID.');
assert.match(detail, /\.eq\('target_user_id', targetUserId\)/,
  'Audit history must remain scoped to the selected customer ID.');
assert.match(detail, /status: 503/);
assert.doesNotMatch(detail, /data: payments \} =/);
assert.doesNotMatch(detail, /data: redemptions \} =/);
assert.doesNotMatch(detail, /data: auditEvents \} =/);

assert.match(list, /ADMIN_USERS_PROFILE_LIST_FAILED/);
assert.match(list, /ADMIN_USERS_PAYMENT_SUMMARY_FAILED/);
assert.match(list, /ADMIN_USERS_REDEMPTIONS_SUMMARY_FAILED/);
assert.match(list, /ADMIN_USERS_AUTH_METADATA_PARTIAL/);
assert.match(list, /\.in\('user_id', userIds\)/,
  'Related payment and redemption summaries must stay limited to the current profile page.');
assert.match(list, /lastLogin: lastLoginMap\[u\.id\] \?\? null/,
  'Unknown last-login metadata must remain null, not be replaced with profile updated_at.');
assert.match(list, /lastLoginStatus: authLookupFailureUserIds\.has\(u\.id\) \? 'unavailable' : 'available'/,
  'An Auth lookup failure must be distinguishable from a user who never signed in.');
assert.doesNotMatch(list, /lastLogin: lastLoginMap\[u\.id\] \|\| u\.updated_at/);

const usersPage = read('src/app/admin/users/page.tsx');
assert.match(usersPage, /const \[listError, setListError\] = useState<string \| null>\(null\)/);
assert.match(usersPage, /setListError\(error\?\.message \|\| 'Unable to load user records\. Please retry\.'\)/);
assert.match(usersPage, /u\.lastLoginStatus === 'unavailable'[\s\S]*'Unavailable'[\s\S]*'Never'/,
  'The UI must show Unavailable for failed Auth lookups and reserve Never for confirmed null last-login timestamps.');
assert.match(usersPage, /onClick=\{\(\) => fetchUsers\(\)\}[\s\S]*Retry/);

console.log('PASS: Admin user detail does not hide profile/Auth/payment/redemption/audit query failures.');
console.log('PASS: Admin user list does not synthesize financial totals from failed related queries.');
console.log('PASS: Auth metadata failures are tracked and never mislabeled as last-login timestamps.');
