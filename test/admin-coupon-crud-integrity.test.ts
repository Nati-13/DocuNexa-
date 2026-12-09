import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const create = read('src/app/api/admin/coupons/route.ts');
const item = read('src/app/api/admin/coupons/[id]/route.ts');

assert.match(create, /rateLimitAction: 'admin-coupon-create'/);
assert.match(create, /ADMIN_COUPON_DUPLICATE_LOOKUP_FAILED/);
assert.match(create, /\.eq\('code', code\)\s*\.maybeSingle\(\)/);
assert.match(create, /if \(duplicateLookupError\) \{[\s\S]*status: 503/);
assert.match(create, /insertError\?\.code === '23505'/);
assert.match(create, /ADMIN_COUPON_CREATE_PERSISTENCE_FAILED/);

assert.match(item, /rateLimitAction: 'admin-coupon-update'/);
assert.match(item, /rateLimitAction: 'admin-coupon-delete'/);
assert.match(create, /function parseOptionalIsoDate/);
assert.match(create, /value === undefined \|\| value === null \|\| value === ''/);
assert.match(item, /function parseOptionalIsoDate/);
assert.match(item, /function parsePositiveIntegerOrNull/);
assert.match(item, /ADMIN_COUPON_UPDATE_LOOKUP_FAILED/);
assert.match(item, /\.eq\('id', couponId\)\s*\.maybeSingle\(\)/);
assert.match(item, /if \(fetchErr\) \{[\s\S]*status: 503/);
assert.match(item, /ADMIN_COUPON_UPDATE_PERSISTENCE_FAILED/);
assert.match(item, /ADMIN_COUPON_DELETE_RPC_FAILED/);
assert.match(item, /ADMIN_COUPON_DELETE_RPC_INVALID_RESPONSE/);
assert.doesNotMatch(create, /const \{ data: existingCoupon \} = await admin/);
assert.doesNotMatch(item, /if \(fetchErr \|\| !existingCoupon\)/);

assert.match(create, /parseOptionalIsoDate\(body\?\.startsAt\)/);
assert.match(create, /typeof body\?\.active !== 'boolean'/);
assert.match(create, /parsePositiveIntegerOrNull\(body\?\.maxRedemptions\)/);
assert.doesNotMatch(create, /Boolean\(body\.active\)/);
assert.doesNotMatch(create, /parseInt\(body\.maxRedemptionsPerUser, 10\)/);

console.log('PASS: coupon duplicate lookup failures cannot be mistaken for no existing coupon.');
console.log('PASS: coupon update database failures do not become false 404 results.');
console.log('PASS: coupon create/update/delete writes and atomic delete failures are guarded and tracked.');
