import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const observation = read('src/lib/payments/observation.ts');
const paymentRoute = read('src/app/api/payments/bybit/check/route.ts');

assert.match(observation, /PAYMENT_PROVISIONAL_OBSERVATION_RPC_FAILED/);
assert.match(observation, /PAYMENT_PROVISIONAL_OBSERVATION_EMPTY_RESPONSE/);
assert.match(observation, /PAYMENT_PROVISIONAL_OBSERVATION_EXCEPTION/);
assert.match(observation, /PAYMENT_POLYGON_ATOMIC_CONFIRMATION_FAILED/);
assert.match(observation, /PAYMENT_POLYGON_ATOMIC_CONFIRMATION_EXCEPTION/);
assert.match(observation, /PAYMENT_ACCOUNTING_ADJUSTMENT_INSERT_FAILED/);
assert.match(observation, /PAYMENT_ACCOUNTING_ADJUSTMENT_EXCEPTION/);
assert.match(observation, /observationResult\?: PaymentObservationResult/);
assert.match(observation, /if \(!observationResult\.success\)/);
assert.match(observation, /observationResult\.code === 'AMOUNT_MISMATCH_QUARANTINED'/,
  'A deliberately quarantined underpayment must be distinguished from a failed evidence write.');
assert.match(observation, /underpaymentEvidenceQuarantined/);
assert.match(paymentRoute, /underpaymentWasSafelyQuarantined/);
assert.match(paymentRoute, /reconciliation\.status === 'underpayment'/);
assert.match(observation, /if \(params\.transfer\.confirmations < DEFAULT_MIN_POLYGON_CONFIRMATIONS\)/);
assert.match(observation, /if \(!confirmationResult\.success\)/);
assert.match(observation, /if \(!adjustmentResult\.success\)/);

const overpaymentStart = observation.indexOf('// Overpayment: first persist the full immutable observation.');
const waitingForFinality = observation.indexOf('if (params.transfer.confirmations < DEFAULT_MIN_POLYGON_CONFIRMATIONS)', overpaymentStart);
const overpaymentObservationCall = observation.indexOf('const observationResult = await recordProvisionalPaymentObservation', overpaymentStart);
const overpaymentObservationEnd = observation.indexOf('if (!observationResult.success)', overpaymentObservationCall);
assert.ok(overpaymentObservationCall > overpaymentStart && overpaymentObservationEnd > overpaymentObservationCall);
assert.match(observation.slice(overpaymentObservationCall, overpaymentObservationEnd), /amountAtomic: expectedAtomic/,
  'Overpayment must reserve the expected order amount for the atomic confirmation contract.');
const confirmationCall = observation.indexOf('const confirmationResult = await confirmPolygonUsdtPaymentAtomic', overpaymentStart);
const adjustmentCall = observation.indexOf('const adjustmentResult = await recordPaymentAccountingAdjustment', overpaymentStart);
assert.ok(overpaymentStart >= 0 && waitingForFinality > overpaymentStart);
assert.ok(confirmationCall > waitingForFinality,
  'An overpayment must reach the required confirmation depth before atomic confirmation.');
assert.ok(adjustmentCall > confirmationCall,
  'The excess-credit ledger entry must not be attempted before atomic payment confirmation.');
assert.ok(observation.indexOf('if (!confirmationResult.success)', confirmationCall) < adjustmentCall,
  'An unsuccessful confirmation must stop excess-credit posting.');
assert.ok(observation.indexOf('if (!adjustmentResult.success)', adjustmentCall) > adjustmentCall,
  'A failed excess-credit ledger insert must be reported as partial reconciliation.');

assert.equal(
  (paymentRoute.match(/const provisionalObservation = await recordProvisionalPaymentObservation\(/g) || []).length,
  3,
  'All direct Polygon confirmation/detection/late-payment observations must capture the result.'
);
assert.equal(
  (paymentRoute.match(/if \(!provisionalObservation\.success\)/g) || []).length,
  3,
  'No Polygon status transition may proceed after its provisional evidence write fails.'
);
assert.match(paymentRoute, /const reconciliation = await reconcilePaymentDiscrepancy\(/);
assert.match(paymentRoute, /if \(!reconciliation\.observationResult\?\.success\s*&&\s*!underpaymentWasSafelyQuarantined\)/, 'A failed evidence write blocks status changes; only a persisted quarantined underpayment is exempt.');
assert.match(paymentRoute, /if \(reconciliation\.status === 'overpayment'\)/);
assert.match(paymentRoute, /if \(reconciliation\.confirmationResult\?\.success\)/);
assert.match(paymentRoute, /excessCreditRecorded: ledgerRecorded/);
assert.match(paymentRoute, /status: 'confirmed'/);
assert.match(paymentRoute, /status: 'detected'/);

console.log('PASS: failed provisional observations cannot be followed by payment status writes.');
console.log('PASS: overpayment waits for finality and successful atomic confirmation before credit adjustment.');
console.log('PASS: a confirmed payment is not reported as failed solely because receipt/ledger follow-up needs recovery.');
