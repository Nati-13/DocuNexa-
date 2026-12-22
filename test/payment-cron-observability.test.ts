import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const checkout = read('src/app/api/payments/create-order/route.ts');
const maintenance = read('src/app/api/cron/maintenance/route.ts');
const receiptCron = read('src/app/api/cron/receipts/route.ts');

assert.match(checkout, /code: 'ZERO_COST_COUPON_REDEMPTION_FAILED'/);
assert.match(checkout, /code: 'PAYMENT_ORDER_ATOMIC_CREATE_FAILED'/);
assert.match(checkout, /code: 'PAYMENT_ORDER_ATOMIC_CREATE_EXCEPTION'/);
assert.match(checkout, /code: 'PAYMENT_ORDER_CREATE_UNEXPECTED_FAILURE'/);
assert.doesNotMatch(checkout, /console\.error\('\[create-order\].*rpcErr/);

assert.match(maintenance, /code: 'CRON_TELEGRAM_OUTBOX_FAILED'/);
assert.match(maintenance, /code: 'CRON_PAYMENT_RECONCILIATION_FAILED'/);
assert.match(maintenance, /code: 'CRON_TELEGRAM_CHALLENGE_EXPIRY_FAILED'/);
assert.match(maintenance, /code: 'CRON_RECEIPT_ISSUANCE_RECOVERY_FAILED'/);
assert.match(maintenance, /code: 'CRON_RECEIPT_EMAIL_OUTBOX_FAILED'/);
assert.match(maintenance, /criticalFailure = true;\s*receiptIssuanceSummary\.workerError/);
assert.match(maintenance, /criticalFailure = true;\s*receiptEmailSummary\.workerError/);

assert.match(receiptCron, /code: 'RECEIPT_CRON_ISSUANCE_FAILED'/);
assert.match(receiptCron, /code: 'RECEIPT_CRON_EMAIL_OUTBOX_FAILED'/);
assert.match(receiptCron, /code: 'RECEIPT_CRON_WORKER_FAILED'/);
assert.match(receiptCron, /status: hasWorkerError \? 500 : 200/);

console.log('PASS: checkout RPC and exception failures are persisted to Admin monitoring.');
console.log('PASS: maintenance and receipt cron worker failures are tracked and returned as failures.');
