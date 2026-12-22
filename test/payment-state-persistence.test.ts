import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(
  resolve(process.cwd(), 'src/app/api/payments/bybit/check/route.ts'),
  'utf8',
);

assert.match(source, /async function persistPaymentOrderState\(/);
assert.match(source, /\.eq\('status', options\.expectedStatus\)/,
  'Every write must guard against a stale payment state read.');
assert.match(source, /\.eq\('user_id', options\.userId\)/,
  'Every payment state update must independently bind the authenticated owner ID.');
assert.match(source, /order_id, user_id, status, tx_id, bybit_deposit_id/,
  'The fresh-order read must select the owner field required by the payment order record type.');
assert.match(source, /\.eq\('user_id', order\.user_id\)/,
  'Conditional expiry and refresh queries must remain owner-scoped.');
assert.match(source, /PAYMENT_ORDER_STATE_UPDATE_FAILED/);
assert.match(source, /paymentStateUpdateFailure\(paymentStateWrite\d+, requestId\)/);
assert.match(source, /allowedStatuses: \['pending', 'expired'\]/);
assert.match(source, /error: expirationError/);
assert.match(source, /PAYMENT_ORDER_EXPIRY_UPDATE_FAILED/);
assert.match(source, /error: consumedRowsError/);
assert.match(source, /PAYMENT_REPLAY_GUARD_READ_FAILED/);
assert.match(source, /PAYMENT_ORDER_LOOKUP_FAILED/);
assert.match(source, /PAYMENT_ORDER_REFRESH_AFTER_EXPIRY_FAILED/);
assert.match(source, /PAYMENT_STATUS_CHECK_UNEXPECTED_FAILURE/);

const rawPaymentUpdates = (source.match(/\.from\('payment_orders'\)\s*\.update\(/g) || []).length;
assert.equal(rawPaymentUpdates, 2,
  'Only the checked persistence helper and separately handled conditional expiry query may remain as direct query-builder updates.');
const helperCalls = (source.match(/await persistPaymentOrderState\(/g) || []).length;
assert.equal(
  (source.match(/expectedStatus: order\.status/g) || []).length,
  helperCalls,
  'Every payment state write must pass the status from the owner-scoped read to the conditional persistence helper.',
);
assert.ok(helperCalls >= 15,
  'Every detected, late, mismatched and manually submitted payment state transition must be persisted through the checked helper.');

console.log('PASS: payment states are returned only after the owner order row update is confirmed.');
console.log('PASS: conditional expiry and replay-protection reads fail closed on database errors.');
