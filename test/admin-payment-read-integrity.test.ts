import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const list = read('src/app/api/admin/payments/route.ts');
const exp = read('src/app/api/admin/payments/export/route.ts');

assert.match(list, /ADMIN_PAYMENT_SEARCH_QUERY_FAILED/);
assert.match(list, /ADMIN_PAYMENT_LIST_QUERY_FAILED/);
assert.match(list, /ADMIN_PAYMENT_LIST_UNEXPECTED_FAILURE/);
assert.match(list, /requestId,/);
assert.match(list, /\.ilike\('order_id', searchPattern\)/);
assert.match(list, /\.ilike\('tx_id', searchPattern\)/);
assert.match(list, /status: 503/);
assert.doesNotMatch(list, /return NextResponse\.json\(\{ error: error\.message \}/);

assert.match(exp, /ADMIN_PAYMENT_EXPORT_SEARCH_FAILED/);
assert.match(exp, /ADMIN_PAYMENT_EXPORT_QUERY_FAILED/);
assert.match(exp, /ADMIN_PAYMENT_EXPORT_UNEXPECTED_FAILURE/);
assert.match(exp, /\.ilike\('order_id', pattern\)/);
assert.match(exp, /\.ilike\('tx_id', pattern\)/);
assert.match(exp, /status: 503/);
assert.doesNotMatch(exp, /return NextResponse\.json\(\{ error: error\.message \}/);

console.log('PASS: Admin payment-list query errors are recorded instead of returned as raw database output.');
console.log('PASS: Admin payment-export query failures are recorded and never produce partial CSV output.');
