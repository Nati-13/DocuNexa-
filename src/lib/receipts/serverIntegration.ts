/**
 * DocuNexa 2.0 — Phase 8 Group 6: Server-Side Receipt Issuance Integration & Recovery
 *
 * Connects authoritative payment confirmation paths to receipt generation with:
 * - Fail-closed feature flags & empty eligible-method allowlist preservation
 * - Durable recovery queue (`receipt_issuance_jobs`) so failed receipt generation
 *   never blocks or revokes subscription entitlements and can be retried cleanly
 * - Zero real email transmission unless explicitly enabled and in production
 */

import {
  isPaymentMethodEligibleForReceipt,
  isProductionRuntime,
  isReceiptEmailEnabled,
  isReceiptIssuanceEnabled,
} from './config';
import {
  issueReceiptForConfirmedOrder,
  type EligiblePaymentOrderInput,
  type ReceiptRepository,
} from './receiptService';
import type { ReceiptRecordKeyRing } from './recordSigner';
import type { PdfSigningCertificateConfig } from './pdfSigner';
import { SupabasePrivateReceiptStorageAdapter, type ReceiptStorageAdapter } from './storage';
import type { PaymentReceiptRecord, ReceiptIssuanceJobRecord, ReceiptStatus } from './types';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

async function recordReceiptPersistenceError(input: {
  code: string;
  message: string;
  userId?: string | null;
  databaseCode?: string | null;
  severity?: 'warning' | 'error' | 'critical';
}): Promise<void> {
  await recordSystemError({
    source: 'database',
    severity: input.severity || 'critical',
    code: input.code,
    message: input.message,
    route: '/internal/receipt-issuance',
    userId: input.userId || null,
    details: input.databaseCode ? { databaseCode: input.databaseCode } : {},
  });
}

function receiptDatabaseCode(error: any, fallback: string): string {
  return typeof error?.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(error.code)
    ? error.code
    : fallback;
}

export interface ReceiptIssuanceIntegrationDeps {
  repo?: ReceiptRepository;
  storage?: ReceiptStorageAdapter;
  recordKeyRing?: ReceiptRecordKeyRing | null;
  pdfCert?: PdfSigningCertificateConfig | null;
  bypassFeatureFlagForTest?: boolean;
}

export interface TriggerReceiptIssuanceResult {
  triggered: boolean;
  reason?: string;
  created?: boolean;
  receiptNumber?: string;
  queuedForRecovery?: boolean;
  emailQueued?: boolean;
}

export function derivePaymentMethodIdentifier(order: Record<string, any>): string {
  if (typeof order.payment_method === 'string' && order.payment_method.trim()) {
    return order.payment_method.trim().toLowerCase();
  }
  const amount = Number(order.payment_amount_usdt ?? 0);
  if (!Number.isFinite(amount) || amount <= 0) {
    return 'coupon_100';
  }
  const network = String(order.network || 'polygon').trim().toLowerCase().replace(/\s+/g, '_');
  const currency = String(order.currency || 'usdt').trim().toLowerCase();
  return `${network}_${currency}`;
}

export function mapDbOrderToEligibleInput(
  order: Record<string, any>,
  customerEmail?: string | null
): EligiblePaymentOrderInput {
  return {
    orderId: String(order.order_id),
    userId: order.user_id ? String(order.user_id) : null,
    customerEmail: customerEmail || null,
    status: String(order.status || ''),
    paymentMethod: derivePaymentMethodIdentifier(order),
    network: order.network ? String(order.network) : null,
    currency: String(order.currency || 'USDT'),
    amountExact: String(order.payment_amount_usdt ?? '0'),
    discountExact:
      order.discount_amount_usdt !== null && order.discount_amount_usdt !== undefined
        ? String(order.discount_amount_usdt)
        : null,
    couponCode: order.coupon_code ? String(order.coupon_code) : null,
    planId: String(order.plan_id || order.product || 'ad_free'),
    txId: order.tx_id ? String(order.tx_id) : null,
    createdAt: String(order.created_at || new Date().toISOString()),
    confirmedAt: order.confirmed_at ? String(order.confirmed_at) : null,
  };
}

/**
 * Loads server-side Ed25519 record signing keys and PKCS#12 PDF certificate
 * strictly from environment variables. Fails closed (returns null) if absent
 * or if a self-signed certificate is configured in production.
 */
export function loadReceiptSigningConfiguration(): {
  recordKeyRing: ReceiptRecordKeyRing;
  pdfCert: PdfSigningCertificateConfig;
} | null {
  const activeKeyId = process.env.DOCUNEXA_RECEIPT_SIGNING_KEY_ID?.trim();
  const privateKeyPem = process.env.DOCUNEXA_RECEIPT_SIGNING_PRIVATE_KEY_PEM?.replace(/\\n/g, '\n').trim();
  const publicKeysRaw = process.env.DOCUNEXA_RECEIPT_PUBLIC_KEYS_JSON?.trim();
  const p12Base64 = process.env.DOCUNEXA_RECEIPT_PDF_P12_BASE64?.trim();
  const p12Passphrase = process.env.DOCUNEXA_RECEIPT_PDF_P12_PASSPHRASE ?? '';
  const isSelfSigned = process.env.DOCUNEXA_RECEIPT_PDF_CERT_SELF_SIGNED !== 'false';

  if (!activeKeyId || !privateKeyPem || !publicKeysRaw || !p12Base64) {
    return null;
  }

  if (isProductionRuntime() && isSelfSigned) {
    return null;
  }

  try {
    const publicKeysById = JSON.parse(publicKeysRaw) as Record<string, string>;
    if (!publicKeysById || typeof publicKeysById !== 'object' || !publicKeysById[activeKeyId]) {
      return null;
    }

    return {
      recordKeyRing: {
        activeKeyId,
        privateKeyPem,
        publicKeysById,
      },
      pdfCert: {
        p12Buffer: Buffer.from(p12Base64, 'base64'),
        passphrase: p12Passphrase,
        isSelfSigned,
      },
    };
  } catch {
    return null;
  }
}

export function createSupabaseReceiptRepository(adminSupabase: any): ReceiptRepository {
  return {
    async findByOrderId(orderId: string): Promise<PaymentReceiptRecord | null> {
      const { data, error } = await adminSupabase
        .from('payment_receipts')
        .select('*')
        .eq('order_id', orderId)
        .maybeSingle();
      if (error) throw new Error(error.message || 'RECEIPT_QUERY_FAILED');
      return (data as PaymentReceiptRecord | null) || null;
    },

    async findByReceiptNumber(receiptNumber: string): Promise<PaymentReceiptRecord | null> {
      const { data, error } = await adminSupabase
        .from('payment_receipts')
        .select('*')
        .eq('receipt_number', receiptNumber)
        .maybeSingle();
      if (error) throw new Error(error.message || 'RECEIPT_QUERY_FAILED');
      return (data as PaymentReceiptRecord | null) || null;
    },

    async listByUserId(userId: string): Promise<PaymentReceiptRecord[]> {
      const { data, error } = await adminSupabase
        .from('payment_receipts')
        .select('*')
        .eq('user_id', userId)
        .order('issued_at', { ascending: false });
      if (error) throw new Error(error.message || 'RECEIPT_LIST_FAILED');
      return (data as PaymentReceiptRecord[]) || [];
    },

    async insertReceipt(record, events) {
      const { data, error } = await adminSupabase
        .from('payment_receipts')
        .insert(record)
        .select('*')
        .single();

      if (error) {
        // Handle unique conflict on order_id idempotently
        if (error.code === '23505') {
          const { data: existing } = await adminSupabase
            .from('payment_receipts')
            .select('*')
            .eq('order_id', record.order_id)
            .maybeSingle();
          if (existing) return existing as PaymentReceiptRecord;
        }
        throw new Error(error.message || 'RECEIPT_INSERT_FAILED');
      }

      const inserted = data as PaymentReceiptRecord;
      if (events.length > 0) {
        try {
          const { error: eventError } = await adminSupabase.from('payment_receipt_events').insert(
            events.map((evt) => ({
              receipt_id: inserted.id,
              event_type: evt.event_type,
              actor_type: evt.actor_type,
              metadata: evt.metadata,
            }))
          );
          if (eventError) {
            await recordReceiptPersistenceError({
              code: 'PAYMENT_RECEIPT_EVENT_INSERT_FAILED',
              message: 'The receipt record was inserted, but its issuance audit events could not be persisted.',
              userId: record.user_id || null,
              databaseCode: receiptDatabaseCode(eventError, 'RECEIPT_EVENT_INSERT_FAILED'),
            });
          }
        } catch {
          await recordReceiptPersistenceError({
            code: 'PAYMENT_RECEIPT_EVENT_INSERT_EXCEPTION',
            message: 'The receipt record was inserted, but its issuance audit event write threw an exception.',
            userId: record.user_id || null,
          });
        }
      }
      return inserted;
    },

    async updateLifecycleStatus(
      receiptId: string,
      newStatus: Exclude<ReceiptStatus, 'issued'>,
      reason: string,
      actorType: 'system' | 'admin' | 'webhook',
      actorId?: string | null
    ): Promise<PaymentReceiptRecord> {
      const nowIso = new Date().toISOString();
      const patch: Record<string, any> = {
        receipt_status: newStatus,
        lifecycle_reason: reason,
        updated_at: nowIso,
      };
      if (newStatus === 'refunded') patch.refunded_at = nowIso;
      if (newStatus === 'reversed') patch.reversed_at = nowIso;
      if (newStatus === 'voided') patch.voided_at = nowIso;

      const { data, error } = await adminSupabase
        .from('payment_receipts')
        .update(patch)
        .eq('id', receiptId)
        .select('*')
        .single();

      if (error || !data) {
        throw new Error(error?.message || 'RECEIPT_LIFECYCLE_UPDATE_FAILED');
      }

      try {
        const { error: eventError } = await adminSupabase.from('payment_receipt_events').insert({
          receipt_id: receiptId,
          event_type: newStatus,
          actor_type: actorType,
          actor_id: actorId || null,
          metadata: { reason },
        });
        if (eventError) {
          await recordReceiptPersistenceError({
            code: 'PAYMENT_RECEIPT_LIFECYCLE_EVENT_FAILED',
            message: 'The receipt lifecycle changed, but its audit event could not be persisted.',
            userId: actorId || null,
            databaseCode: receiptDatabaseCode(eventError, 'RECEIPT_LIFECYCLE_EVENT_FAILED'),
          });
        }
      } catch {
        await recordReceiptPersistenceError({
          code: 'PAYMENT_RECEIPT_LIFECYCLE_EVENT_EXCEPTION',
          message: 'The receipt lifecycle changed, but its audit event write threw an exception.',
          userId: actorId || null,
        });
      }

      return data as PaymentReceiptRecord;
    },
  };
}

/**
 * Authoritative post-confirmation receipt issuance hook.
 * Must be called ONLY after an authoritative server-side payment confirmation
 * RPC succeeds. Never throws and never interrupts subscription entitlements.
 * Records a durable `receipt_issuance_jobs` entry so failed attempts recover
 * automatically in the scheduled worker without requiring another payment.
 */
export async function triggerReceiptIssuanceForConfirmedOrder(
  adminSupabase: any,
  orderId: string,
  deps?: ReceiptIssuanceIntegrationDeps,
  currentAttempts?: number,
): Promise<TriggerReceiptIssuanceResult> {
  let orderUserId: string | null = null;
  const suppliedAttempts = Number(currentAttempts ?? 0);
  let attemptsForFailure = Number.isFinite(suppliedAttempts) ? Math.max(0, suppliedAttempts) : 0;

  try {
    if (!deps?.bypassFeatureFlagForTest && !isReceiptIssuanceEnabled()) {
      return { triggered: false, reason: 'RECEIPT_ISSUANCE_DISABLED' };
    }

    const { data: order, error: orderErr } = await adminSupabase
      .from('payment_orders')
      .select('*')
      .eq('order_id', orderId)
      .maybeSingle();

    if (orderErr) {
      await recordReceiptPersistenceError({
        code: 'RECEIPT_CONFIRMED_ORDER_LOOKUP_FAILED',
        message: 'The confirmed payment order could not be read for receipt issuance.',
        databaseCode: receiptDatabaseCode(orderErr, 'RECEIPT_ORDER_LOOKUP_FAILED'),
      });
      return { triggered: false, reason: 'RECEIPT_ORDER_LOOKUP_FAILED' };
    }

    if (!order) {
      return { triggered: false, reason: 'RECEIPT_ORDER_NOT_FOUND' };
    }

    orderUserId = order.user_id || null;
    if (order.status !== 'confirmed' || !order.confirmed_at) {
      return { triggered: false, reason: 'RECEIPT_ORDER_NOT_CONFIRMED' };
    }

    const paymentMethod = derivePaymentMethodIdentifier(order);
    if (paymentMethod === 'coupon_100' || Number(order.payment_amount_usdt ?? 0) <= 0) {
      return { triggered: false, reason: 'ZERO_CASH_OR_COUPON_ORDER_EXCLUDED' };
    }

    if (!isPaymentMethodEligibleForReceipt(paymentMethod)) {
      return { triggered: false, reason: 'PAYMENT_METHOD_NOT_ELIGIBLE' };
    }

    // Persist the recovery job before generating a receipt. Do not continue if this fails.
    const { error: enqueueError } = await adminSupabase
      .from('receipt_issuance_jobs')
      .upsert(
        {
          order_id: order.order_id,
          user_id: order.user_id || null,
          status: 'pending',
          next_retry_at: new Date().toISOString(),
        },
        { onConflict: 'order_id', ignoreDuplicates: true }
      );

    if (enqueueError) {
      await recordReceiptPersistenceError({
        code: 'RECEIPT_ISSUANCE_JOB_ENQUEUE_FAILED',
        message: 'The durable receipt-issuance recovery job could not be enqueued.',
        userId: orderUserId,
        databaseCode: receiptDatabaseCode(enqueueError, 'RECEIPT_JOB_ENQUEUE_FAILED'),
      });
      return { triggered: false, reason: 'RECEIPT_ISSUANCE_JOB_ENQUEUE_FAILED' };
    }

    if (currentAttempts === undefined) {
      const { data: jobState, error: jobStateError } = await adminSupabase
        .from('receipt_issuance_jobs')
        .select('attempts')
        .eq('order_id', order.order_id)
        .maybeSingle();

      if (jobStateError || !jobState) {
        await recordReceiptPersistenceError({
          code: 'RECEIPT_ISSUANCE_JOB_ATTEMPT_READ_FAILED',
          message: 'The receipt-issuance retry counter could not be read before processing.',
          userId: orderUserId,
          databaseCode: receiptDatabaseCode(jobStateError, 'RECEIPT_JOB_ATTEMPT_READ_FAILED'),
        });
        return {
          triggered: false,
          reason: 'RECEIPT_ISSUANCE_JOB_ATTEMPT_READ_FAILED',
        };
      }
      const storedAttempts = Number(jobState.attempts ?? 0);
      attemptsForFailure = Number.isFinite(storedAttempts) ? Math.max(0, storedAttempts) : 0;
    }

    // Profile/email lookup failure remains retryable; it must not be mistaken for no email.
    let customerEmail: string | null = null;
    let profileLookupFailed = false;
    if (isReceiptEmailEnabled() && order.user_id) {
      const { data: profile, error: profileError } = await adminSupabase
        .from('profiles')
        .select('email')
        .eq('id', order.user_id)
        .maybeSingle();

      if (profileError) {
        profileLookupFailed = true;
        await recordReceiptPersistenceError({
          code: 'RECEIPT_CUSTOMER_EMAIL_LOOKUP_FAILED',
          message: 'The customer profile could not be read while preparing receipt delivery.',
          userId: orderUserId,
          databaseCode: receiptDatabaseCode(profileError, 'RECEIPT_PROFILE_LOOKUP_FAILED'),
          severity: 'warning',
        });
      } else if (profile?.email) {
        customerEmail = String(profile.email);
      }
    }

    const signingConfig =
      deps?.recordKeyRing && deps?.pdfCert
        ? { recordKeyRing: deps.recordKeyRing, pdfCert: deps.pdfCert }
        : loadReceiptSigningConfiguration();

    if (!signingConfig) {
      await markIssuanceJobFailed(adminSupabase, order.order_id, attemptsForFailure, 'RECEIPT_SIGNING_CONFIG_UNAVAILABLE', orderUserId);
      return {
        triggered: true,
        queuedForRecovery: true,
        reason: 'RECEIPT_SIGNING_CONFIG_UNAVAILABLE',
      };
    }

    const repo = deps?.repo ?? createSupabaseReceiptRepository(adminSupabase);
    const storage = deps?.storage ?? new SupabasePrivateReceiptStorageAdapter(adminSupabase);
    const eligibleInput = mapDbOrderToEligibleInput(order, customerEmail);

    const issued = await issueReceiptForConfirmedOrder(eligibleInput, {
      repo,
      storage,
      recordKeyRing: signingConfig.recordKeyRing,
      pdfCert: signingConfig.pdfCert,
      bypassFeatureFlagForTest: deps?.bypassFeatureFlagForTest,
    });

    if (profileLookupFailed) {
      await markIssuanceJobFailed(adminSupabase, order.order_id, attemptsForFailure, 'RECEIPT_CUSTOMER_EMAIL_LOOKUP_FAILED', orderUserId);
      return {
        triggered: true,
        created: issued.created,
        receiptNumber: issued.receipt.receipt_number,
        queuedForRecovery: true,
        reason: 'RECEIPT_CUSTOMER_EMAIL_LOOKUP_FAILED',
      };
    }

    // Retry the idempotent upsert for both new and existing receipts. This repairs
    // an earlier email-queue failure after the receipt record was already committed.
    let emailQueued = false;
    if (isReceiptEmailEnabled() && customerEmail) {
      const { error: emailEnqueueError } = await adminSupabase
        .from('receipt_email_outbox')
        .upsert(
          {
            receipt_id: issued.receipt.id,
            recipient_email: customerEmail,
            idempotency_key: `receipt-email:${issued.receipt.id}`,
            status: 'pending',
          },
          { onConflict: 'idempotency_key', ignoreDuplicates: true }
        );

      if (emailEnqueueError) {
        await recordReceiptPersistenceError({
          code: 'RECEIPT_EMAIL_OUTBOX_ENQUEUE_FAILED',
          message: 'The receipt exists, but its durable email outbox item could not be enqueued.',
          userId: orderUserId,
          databaseCode: receiptDatabaseCode(emailEnqueueError, 'RECEIPT_EMAIL_ENQUEUE_FAILED'),
        });
        await markIssuanceJobFailed(adminSupabase, order.order_id, attemptsForFailure, 'RECEIPT_EMAIL_OUTBOX_ENQUEUE_FAILED', orderUserId);
        return {
          triggered: true,
          created: issued.created,
          receiptNumber: issued.receipt.receipt_number,
          queuedForRecovery: true,
          reason: 'RECEIPT_EMAIL_OUTBOX_ENQUEUE_FAILED',
        };
      }
      emailQueued = true;
    }

    const { data: completedJob, error: completionError } = await adminSupabase
      .from('receipt_issuance_jobs')
      .update({
        status: 'completed',
        receipt_id: issued.receipt.id,
        last_error: null,
        lease_expires_at: null,
        fencing_token: null,
        updated_at: new Date().toISOString(),
      })
      .eq('order_id', order.order_id)
      .select('order_id')
      .maybeSingle();

    if (completionError || !completedJob?.order_id) {
      await recordReceiptPersistenceError({
        code: 'RECEIPT_ISSUANCE_JOB_FINALIZATION_FAILED',
        message: 'The receipt was created, but its durable issuance job could not be finalized.',
        userId: orderUserId,
        databaseCode: receiptDatabaseCode(completionError, 'RECEIPT_JOB_FINALIZE_FAILED'),
      });
      await markIssuanceJobFailed(adminSupabase, order.order_id, attemptsForFailure, 'RECEIPT_ISSUANCE_JOB_FINALIZATION_FAILED', orderUserId);
      return {
        triggered: true,
        created: issued.created,
        receiptNumber: issued.receipt.receipt_number,
        queuedForRecovery: true,
        reason: 'RECEIPT_ISSUANCE_JOB_FINALIZATION_FAILED',
        emailQueued,
      };
    }

    return {
      triggered: true,
      created: issued.created,
      receiptNumber: issued.receipt.receipt_number,
      emailQueued,
    };
  } catch {
    await recordReceiptPersistenceError({
      code: 'RECEIPT_ISSUANCE_UNEXPECTED_FAILURE',
      message: 'Receipt issuance failed unexpectedly and requires scheduled recovery.',
      userId: orderUserId,
    });
    await markIssuanceJobFailed(adminSupabase, orderId, attemptsForFailure, 'RECEIPT_ISSUANCE_UNEXPECTED_FAILURE', orderUserId);
    return {
      triggered: true,
      queuedForRecovery: true,
      reason: 'RECEIPT_ISSUANCE_UNEXPECTED_FAILURE',
    };
  }
}

async function markIssuanceJobFailed(
  adminSupabase: any,
  orderId: string,
  currentAttempts: number,
  errorCode: string,
  userId?: string | null,
): Promise<boolean> {
  try {
    const safeAttempts = Number.isFinite(Number(currentAttempts))
      ? Math.max(0, Number(currentAttempts))
      : 0;
    const nextAttempts = safeAttempts + 1;
    const maxAttempts = 5;
    const delaySec = Math.min(86_400, 300 * Math.pow(2, safeAttempts));
    const nextRetryAt = new Date(Date.now() + delaySec * 1000).toISOString();
    const { data, error } = await adminSupabase
      .from('receipt_issuance_jobs')
      .update({
        status: nextAttempts >= maxAttempts ? 'dead_letter' : 'failed',
        attempts: nextAttempts,
        last_error: errorCode.slice(0, 80),
        next_retry_at: nextRetryAt,
        lease_expires_at: null,
        fencing_token: null,
        updated_at: new Date().toISOString(),
      })
      .eq('order_id', orderId)
      .select('order_id')
      .maybeSingle();

    if (error || !data?.order_id) {
      await recordReceiptPersistenceError({
        code: 'RECEIPT_ISSUANCE_FAILURE_STATE_UPDATE_FAILED',
        message: 'A failed receipt-issuance job could not be moved to a retryable or dead-letter state.',
        userId,
        databaseCode: receiptDatabaseCode(error, 'RECEIPT_JOB_FAILURE_UPDATE_FAILED'),
      });
      return false;
    }

    return true;
  } catch {
    await recordReceiptPersistenceError({
      code: 'RECEIPT_ISSUANCE_FAILURE_STATE_UPDATE_EXCEPTION',
      message: 'An exception prevented a failed receipt-issuance job from being marked for recovery.',
      userId,
    });
    return false;
  }
}

export interface ReceiptIssuanceRecoverySummary {
  disabled: boolean;
  reconciledMissingJobs?: number;
  leased: number;
  completed: number;
  failed: number;
  deadLettered: number;
  workerError: string | null;
}

/**
 * Bounded, concurrency-safe reconciliation sweep that discovers confirmed, non-zero
 * payment orders missing both an issued receipt and an issuance job (e.g., due to
 * a crash before transactional enqueue or legacy confirmed orders within lookback).
 */
export async function reconcileMissingReceiptIssuanceJobs(
  adminSupabase: any,
  options: { lookbackHours?: number; batchSize?: number; bypassFeatureFlagForTest?: boolean } = {}
): Promise<{ disabled: boolean; recoveredCount: number; orderIds: string[]; error: string | null }> {
  if (!options.bypassFeatureFlagForTest && !isReceiptIssuanceEnabled()) {
    return { disabled: true, recoveredCount: 0, orderIds: [], error: null };
  }

  try {
    const { data, error } = await adminSupabase.rpc('reconcile_missing_receipt_issuance_jobs', {
      p_lookback_hours: Math.min(Math.max(options.lookbackHours ?? 168, 1), 8760),
      p_batch_size: Math.min(Math.max(options.batchSize ?? 25, 1), 100),
    });

    if (error || !data) {
      await recordReceiptPersistenceError({
        code: 'RECEIPT_MISSING_JOB_RECONCILIATION_FAILED',
        message: 'The missing receipt-issuance job reconciliation RPC failed or returned an empty result.',
        databaseCode: receiptDatabaseCode(error, 'RECEIPT_JOB_RECONCILIATION_FAILED'),
      });
      return {
        disabled: false,
        recoveredCount: 0,
        orderIds: [],
        error: 'RECEIPT_JOB_RECONCILIATION_FAILED',
      };
    }

    const parsed = typeof data === 'string' ? JSON.parse(data) : data;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.order_ids)) {
      await recordReceiptPersistenceError({
        code: 'RECEIPT_MISSING_JOB_RECONCILIATION_INVALID_RESPONSE',
        message: 'The missing receipt-issuance job reconciliation RPC returned an invalid payload.',
      });
      return {
        disabled: false,
        recoveredCount: 0,
        orderIds: [],
        error: 'RECEIPT_JOB_RECONCILIATION_INVALID_RESPONSE',
      };
    }

    return {
      disabled: false,
      recoveredCount: Number(parsed.recovered_count ?? 0),
      orderIds: parsed.order_ids.map(String),
      error: null,
    };
  } catch (err: any) {
    return {
      disabled: false,
      recoveredCount: 0,
      orderIds: [],
      error: String(err?.message || 'RECONCILE_EXCEPTION').slice(0, 200),
    };
  }
}

/**
 * Scheduled worker recovery for failed or interrupted `receipt_issuance_jobs`.
 * Runs bounded reconciliation first to discover any confirmed orders missing jobs.
 */
export async function processReceiptIssuanceRecoveryBatch(
  adminSupabase: any,
  options: { batchSize?: number; leaseSeconds?: number; lookbackHours?: number } = {},
  deps?: ReceiptIssuanceIntegrationDeps
): Promise<ReceiptIssuanceRecoverySummary> {
  const summary: ReceiptIssuanceRecoverySummary = {
    disabled: false,
    reconciledMissingJobs: 0,
    leased: 0,
    completed: 0,
    failed: 0,
    deadLettered: 0,
    workerError: null,
  };

  if (!deps?.bypassFeatureFlagForTest && !isReceiptIssuanceEnabled()) {
    summary.disabled = true;
    return summary;
  }

  try {
    const reconcileRes = await reconcileMissingReceiptIssuanceJobs(adminSupabase, {
      lookbackHours: options.lookbackHours ?? 168,
      batchSize: Math.min(Math.max(options.batchSize ?? 25, 1), 100),
      bypassFeatureFlagForTest: deps?.bypassFeatureFlagForTest,
    });
    summary.reconciledMissingJobs = reconcileRes.recoveredCount;
    if (reconcileRes.error) {
      summary.workerError = reconcileRes.error;
    }

    const { data: jobs, error: leaseErr } = await adminSupabase.rpc(
      'lease_receipt_issuance_jobs_batch',
      {
        p_batch_size: Math.min(Math.max(options.batchSize ?? 10, 1), 50),
        p_lease_seconds: Math.min(Math.max(options.leaseSeconds ?? 30, 5), 300),
      }
    );

    if (leaseErr || !Array.isArray(jobs)) {
      await recordReceiptPersistenceError({
        code: 'RECEIPT_ISSUANCE_JOB_LEASE_FAILED',
        message: 'The receipt-issuance recovery worker could not lease a batch of jobs.',
        databaseCode: receiptDatabaseCode(leaseErr, 'ISSUANCE_LEASE_FAILED'),
      });
      summary.workerError = summary.workerError || 'RECEIPT_ISSUANCE_JOB_LEASE_FAILED';
      return summary;
    }

    const leased = jobs as ReceiptIssuanceJobRecord[];
    summary.leased = leased.length;

    for (const job of leased) {
      const res = await triggerReceiptIssuanceForConfirmedOrder(adminSupabase, job.order_id, deps, job.attempts);
      if (res.queuedForRecovery) {
        if (job.attempts + 1 >= job.max_attempts) summary.deadLettered++;
        else summary.failed++;
      } else if (res.receiptNumber) {
        summary.completed++;
      } else if (job.attempts + 1 >= job.max_attempts) {
        summary.deadLettered++;
      } else {
        summary.failed++;
      }
    }
  } catch (err: any) {
    summary.workerError = String(err?.message || 'ISSUANCE_RECOVERY_EXCEPTION').slice(0, 200);
  }

  return summary;
}
