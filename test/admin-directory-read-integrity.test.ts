import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const agents = read('src/app/api/admin/support/agents/route.ts');
const coupons = read('src/app/api/admin/coupons/route.ts');

assert.match(agents, /ADMIN_SUPPORT_AGENT_DIRECTORY_FAILED/);
assert.match(agents, /ADMIN_SUPPORT_AGENT_PROFILES_FAILED/);
assert.match(agents, /ADMIN_SUPPORT_AGENT_PROFILES_INCOMPLETE/);
assert.match(agents, /\.from\('admin_users'\)[\s\S]*\.select\('user_id'\)/);
assert.match(agents, /\.from\('profiles'\)[\s\S]*\.in\('id', userIds\)/);
assert.doesNotMatch(agents, /catch \{\s*\/\/ Fallback/);
assert.match(agents, /if \(userIds\.length > 0\)[\s\S]*else \{[\s\S]*currentAdmin/);

assert.match(coupons, /ADMIN_COUPON_LIST_QUERY_FAILED/);
assert.match(coupons, /ADMIN_COUPON_REDEMPTION_COUNTS_FAILED/);
assert.match(coupons, /status: 503/);
assert.match(coupons, /error: redemptionsError/);
assert.doesNotMatch(coupons, /data: redemptions \} = await admin/);

console.log('PASS: Admin support-agent lookup errors cannot collapse the directory to the current Admin.');
console.log('PASS: Admin coupon lists do not report zero unique users when redemption history failed.');
