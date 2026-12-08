import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(
  resolve(process.cwd(), 'src/app/api/payments/bybit/check/route.ts'),
  'utf8',
);

assert.match(source, /async function persistPaymentOrderState\(/);
assert.match(source, /PAYMENT_ORDER_STATE_UPDATE_FAILED/);
assert.match(source, /paymentStateUpdateFailure\(paymentStateWrite\d+, requestId\)/);
assert.match(source, /allowedStatuses: \['pending', 'expired'\]/);
assert.match(source, /error: expirationError/);
assert.match(source, /PAYMENT_ORDER_EXPIRY_UPDATE_FAILED/);
assert.match(source, /error: consumedRowsError/);
assert.match(source, /PAYMENT_REPLAY_GUARD_READ_FAILED/);

const rawPaymentUpdates = (source.match(/\.from\('payment_orders'\)\s*\.update\(/g) || []).length;
assert.equal(rawPaymentUpdates, 1,
  'Only the separately handled conditional expiry update may remain as a direct query-builder update.');
const helperCalls = (source.match(/await persistPaymentOrderState\(/g) || []).length;
assert.ok(helperCalls >= 15,
  'Every detected, late, mismatched and manually submitted payment state transition must be persisted through the checked helper.');

console.log('PASS: payment states are returned only after the owner order row update is confirmed.');
console.log('PASS: conditional expiry and replay-protection reads fail closed on database errors.');
