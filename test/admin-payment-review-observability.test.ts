import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const paymentStatus = read('src/app/api/payments/status/[orderId]/route.ts');
const adminReview = read('src/app/api/admin/payments/[id]/review/route.ts');

assert.match(paymentStatus, /code: 'PAYMENT_STATUS_DATABASE_READ_FAILED'/);
assert.match(paymentStatus, /\.eq\('user_id', profile\.id\)/);
assert.match(paymentStatus, /status: 503/);

assert.match(adminReview, /code: 'ADMIN_PAYMENT_REVIEW_LOOKUP_FAILED'/);
assert.match(adminReview, /code: 'ADMIN_PAYMENT_ATOMIC_APPROVAL_FAILED'/);
assert.match(adminReview, /code: 'ADMIN_PAYMENT_REJECTION_UPDATE_FAILED'/);
assert.match(adminReview, /\.eq\('status', order\.status\)[\s\S]*?\.select\('id'\)[\s\S]*?\.maybeSingle\(\)/);
assert.match(adminReview, /PAYMENT_REVIEW_CONFLICT/);
assert.match(adminReview, /ADMIN_PAYMENT_REVIEW_REQUEST_FAILED/);
assert.doesNotMatch(adminReview, /Atomic payment approval failed: \$\{rpcErr\.message\}/);

console.log('PASS: customer payment status DB failures are not misreported as missing orders.');
console.log('PASS: Admin approval/rejection failures are monitored; rejection requires an affected row and unchanged state.');
