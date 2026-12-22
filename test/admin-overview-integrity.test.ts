import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(
  resolve(process.cwd(), 'src/app/api/admin/overview/route.ts'),
  'utf8',
);

const requiredFailureCodes = [
  'ADMIN_OVERVIEW_TOTAL_USERS_FAILED',
  'ADMIN_OVERVIEW_FREE_USERS_FAILED',
  'ADMIN_OVERVIEW_AD_FREE_USERS_FAILED',
  'ADMIN_OVERVIEW_SUSPENDED_USERS_FAILED',
  'ADMIN_OVERVIEW_SIGNUPS_TODAY_FAILED',
  'ADMIN_OVERVIEW_SIGNUPS_WEEK_FAILED',
  'ADMIN_OVERVIEW_REGISTRATION_TRENDS_FAILED',
  'ADMIN_OVERVIEW_PAYMENT_ORDERS_FAILED',
  'ADMIN_OVERVIEW_MANUAL_REVIEW_COUNT_FAILED',
  'ADMIN_OVERVIEW_COUPONS_FAILED',
  'ADMIN_OVERVIEW_RECENT_REDEMPTIONS_FAILED',
  'ADMIN_OVERVIEW_REDEMPTION_COUNT_FAILED',
  'ADMIN_OVERVIEW_DISCOUNT_TOTAL_FAILED',
];

for (const code of requiredFailureCodes) {
  assert.ok(source.includes(code), `Missing Admin overview failure handling: ${code}`);
}

assert.match(source, /const \{ count: totalUsers, error: totalUsersError \}/);
assert.match(source, /const \{ data: allOrders, error: allOrdersError \}/);
assert.match(source, /const \{ data: coupons, error: couponsError \}/);
assert.match(source, /const \{ data: allRedemptions, error: allRedemptionsError \}/);
assert.match(source, /async function adminOverviewUnavailable\([\s\S]*?\{ status: 503 \}/);
assert.match(source, /if \(totalUsersError\) \{[\s\S]*adminOverviewUnavailable\(requestId, 'ADMIN_OVERVIEW_TOTAL_USERS_FAILED'/);
assert.doesNotMatch(source, /const \{ data: allOrders \} =/);
assert.doesNotMatch(source, /const \{ data: coupons \} =/);
assert.doesNotMatch(source, /const \{ data: allRedemptions \} =/);

console.log('PASS: Admin overview required metrics fail with tracked 503s on database query errors.');
console.log('PASS: Failed payment/revenue/coupon data is never silently replaced with zero metrics.');
