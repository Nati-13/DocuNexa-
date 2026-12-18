import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'src/lib/receipts/serverIntegration.ts'), 'utf8');
const cron = fs.readFileSync(path.join(root, 'src/app/api/cron/maintenance/route.ts'), 'utf8');
const storage = fs.readFileSync(path.join(root, 'src/lib/receipts/storage.ts'), 'utf8');
const receiptService = fs.readFileSync(path.join(root, 'src/lib/receipts/receiptService.ts'), 'utf8');
const downloadRoute = fs.readFileSync(path.join(root, 'src/app/api/account/receipts/[receiptId]/download/route.ts'), 'utf8');

assert.match(source, /RECEIPT_CONFIRMED_ORDER_LOOKUP_FAILED/);
assert.match(source, /RECEIPT_ISSUANCE_JOB_ENQUEUE_FAILED/);
assert.match(source, /RECEIPT_CUSTOMER_EMAIL_LOOKUP_FAILED/);
assert.match(source, /RECEIPT_EMAIL_OUTBOX_ENQUEUE_FAILED/);
assert.match(source, /RECEIPT_ISSUANCE_JOB_FINALIZATION_FAILED/);
assert.match(source, /RECEIPT_ISSUANCE_FAILURE_STATE_UPDATE_FAILED/);
assert.match(source, /PAYMENT_RECEIPT_EVENT_INSERT_FAILED/);
assert.match(source, /PAYMENT_RECEIPT_EVENT_INSERT_EXCEPTION/);
assert.match(source, /PAYMENT_RECEIPT_LIFECYCLE_EVENT_FAILED/);
assert.match(source, /PAYMENT_RECEIPT_LIFECYCLE_EVENT_EXCEPTION/);
assert.match(source, /if \(isReceiptEmailEnabled\(\) && order\.user_id\)/);

const triggerStart = source.indexOf('export async function triggerReceiptIssuanceForConfirmedOrder');
const triggerEnd = source.indexOf('async function markIssuanceJobFailed', triggerStart);
const trigger = source.slice(triggerStart, triggerEnd);
const emailGate = trigger.indexOf('if (isReceiptEmailEnabled() && customerEmail)');
assert.ok(emailGate > 0, 'Email queue must remain behind the fail-closed feature flag.');
assert.doesNotMatch(trigger.slice(Math.max(0, emailGate - 500), emailGate), /if\s*\([^)]*issued\.created[^)]*\)/,
  'Email outbox recovery must not depend on whether this attempt created the receipt.');
assert.match(trigger, /const \{ error: emailEnqueueError \} = await adminSupabase/);
assert.match(trigger, /if \(emailEnqueueError\)/);
assert.match(trigger, /completionError \|\| !completedJob\?\.order_id/);

const failedStart = source.indexOf('async function markIssuanceJobFailed');
const failedEnd = source.indexOf('export interface ReceiptIssuanceRecoverySummary', failedStart);
const failedHelper = source.slice(failedStart, failedEnd);
assert.match(failedHelper, /\.select\('order_id'\)/);
assert.match(failedHelper, /\.maybeSingle\(\)/);
assert.match(failedHelper, /if \(error \|\| !data\?\.order_id\)/);
assert.match(failedHelper, /RECEIPT_ISSUANCE_FAILURE_STATE_UPDATE_EXCEPTION/);
assert.match(failedHelper, /catch \{/);
assert.match(failedHelper, /last_error: errorCode\.slice/);

const recoveryStart = source.indexOf('export async function processReceiptIssuanceRecoveryBatch');
const recovery = source.slice(recoveryStart);
assert.match(recovery, /triggerReceiptIssuanceForConfirmedOrder\(adminSupabase, job\.order_id, deps, job\.attempts\)/);
assert.match(trigger, /let attemptsForFailure[\s\S]*?try \{/, 
  'The retry counter must be in function scope so the catch path can use it.');
assert.match(trigger, /if \(currentAttempts === undefined\)/,
  'Direct receipt triggers must load the persisted retry counter.');
assert.match(trigger, /attemptsForFailure = Number\.isFinite\(storedAttempts\)/);
assert.match(recovery, /if \(res\.queuedForRecovery\)/);
assert.match(recovery, /if \(reconcileRes\.error\)/);
assert.match(recovery, /if \(leaseErr \|\| !Array\.isArray\(jobs\)\)/);
assert.match(cron, /if \(receiptIssuanceSummary\.workerError\)/);
assert.match(cron, /CRON_RECEIPT_ISSUANCE_WORKER_REPORTED_FAILURE/);
assert.match(cron, /if \(receiptEmailSummary\.workerError\)/);
assert.match(cron, /CRON_RECEIPT_EMAIL_WORKER_REPORTED_FAILURE/);
assert.match(cron, /CRON_RECEIPT_ISSUANCE_DEAD_LETTERED/);
assert.match(cron, /CRON_RECEIPT_EMAIL_DEAD_LETTERED/);
assert.match(storage, /RECEIPT_STORAGE_UPLOAD_FAILED/);
assert.match(storage, /RECEIPT_STORAGE_DOWNLOAD_FAILED/);
assert.match(storage, /RECEIPT_STORAGE_OBJECT_MISSING/);
assert.match(storage, /RECEIPT_STORAGE_DELETE_FAILED/);
assert.match(storage, /RECEIPT_STORAGE_UPLOAD_EXCEPTION/);
assert.match(storage, /RECEIPT_STORAGE_DOWNLOAD_EXCEPTION/);
assert.match(storage, /RECEIPT_STORAGE_BUFFER_READ_FAILED/);
assert.match(storage, /RECEIPT_STORAGE_DELETE_EXCEPTION/);
const emailOutbox = fs.readFileSync(path.join(root, 'src/lib/receipts/emailOutbox.ts'), 'utf8');
assert.match(emailOutbox, /RECEIPT_EMAIL_OUTBOX_FINALIZE_NOT_CONFIRMED/);
assert.match(emailOutbox, /RECEIPT_EMAIL_OUTBOX_FINALIZE_FAILED/);
assert.match(emailOutbox, /if \(finalized\) summary\.accepted\+\+/);
assert.match(emailOutbox, /if \(!finalized\)/);
assert.match(emailOutbox, /OUTBOX_LEASE_INVALID_RESPONSE/);
assert.match(source, /Number\.isFinite\(suppliedAttempts\)/);


// Storage outage and corrupt stream reads must throw so account downloads return 503;
// genuine absence is the only getPdf outcome mapped to "missing object".
assert.match(storage, /RECEIPT_STORAGE_DOWNLOAD_EXCEPTION[\s\S]*throw new Error\('RECEIPT_STORAGE_DOWNLOAD_FAILED'\)/);
assert.match(storage, /RECEIPT_STORAGE_DOWNLOAD_FAILED[\s\S]*throw new Error\('RECEIPT_STORAGE_DOWNLOAD_FAILED'\)/);
assert.match(storage, /function isMissingPrivateReceiptObjectError/);
assert.match(storage, /code === 'NoSuchKey' \|\| code === 'not_found'/);
assert.match(storage, /if \(isMissingPrivateReceiptObjectError\(error\)\)[\s\S]*RECEIPT_STORAGE_OBJECT_MISSING[\s\S]*return null/);
assert.match(storage, /if \(error\)[\s\S]*throw new Error\('RECEIPT_STORAGE_DOWNLOAD_FAILED'\)/);
assert.match(storage, /RECEIPT_STORAGE_BUFFER_READ_FAILED[\s\S]*throw new Error\('RECEIPT_STORAGE_BUFFER_READ_FAILED'\)/);
assert.match(receiptService, /let pdfBytes: Buffer \| null = null[\s\S]*catch \{[\s\S]*outcome: 'temporarily_unverifiable'/);
assert.match(downloadRoute, /catch \{[\s\S]*ACCOUNT_RECEIPT_STORAGE_READ_FAILED[\s\S]*status: 503/);
assert.match(downloadRoute, /\.eq\('id', receiptId\)[\s\S]*\.eq\('user_id', user\.id\)/);

console.log('PASS: Receipt/outbox/job writes are checked and surfaced to monitoring.');
console.log('PASS: Email queue retries existing receipts instead of requiring issued.created.');
console.log('PASS: Receipt recovery preserves job attempt counters and finalization failures remain retryable.');
