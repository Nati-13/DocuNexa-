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
        await adminSupabase.from('payment_receipt_events').insert(
          events.map((evt) => ({
            receipt_id: inserted.id,
            event_type: evt.event_type,
            actor_type: evt.actor_type,
            metadata: evt.metadata,
          }))
        );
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

      await adminSupabase.from('payment_receipt_events').insert({
        receipt_id: receiptId,
        event_type: newStatus,
        actor_type: actorType,
        actor_id: actorId || null,
        metadata: { reason },
      });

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
  deps?: ReceiptIssuanceIntegrationDeps
): Promise<TriggerReceiptIssuanceResult> {
  try {
    if (!deps?.bypassFeatureFlagForTest && !isReceiptIssuanceEnabled()) {
      return { triggered: false, reason: 'RECEIPT_ISSUANCE_DISABLED' };
    }

    const { data: order, error: orderErr } = await adminSupabase
      .from('payment_orders')
      .select('*')
      .eq('order_id', orderId)
      .maybeSingle();

    if (orderErr || !order) {
      return { triggered: false, reason: 'ORDER_NOT_FOUND' };
    }

    if (order.status !== 'confirmed' || !order.confirmed_at) {
      return { triggered: false, reason: `ORDER_NOT_CONFIRMED:${order.status}` };
    }

    const paymentMethod = derivePaymentMethodIdentifier(order);
    if (paymentMethod === 'coupon_100' || Number(order.payment_amount_usdt ?? 0) <= 0) {
      return { triggered: false, reason: 'ZERO_CASH_OR_COUPON_ORDER_EXCLUDED' };
    }

    if (!isPaymentMethodEligibleForReceipt(paymentMethod)) {
      return { triggered: false, reason: `PAYMENT_METHOD_NOT_ELIGIBLE:${paymentMethod}` };
    }

    // 1. Durably enqueue an idempotent recovery job before attempting issuance
    await adminSupabase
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

    // 2. Resolve customer email if available (server-side only)
    let customerEmail: string | null = null;
    if (order.user_id) {
      const { data: profile } = await adminSupabase
        .from('profiles')
        .select('email')
        .eq('id', order.user_id)
        .maybeSingle();
      if (profile?.email) {
        customerEmail = String(profile.email);
      }
    }

    // 3. Load cryptographic keys (fail-closed -> remains in recovery queue)
    const signingConfig =
      deps?.recordKeyRing && deps?.pdfCert
        ? { recordKeyRing: deps.recordKeyRing, pdfCert: deps.pdfCert }
        : loadReceiptSigningConfiguration();

    if (!signingConfig) {
      await markIssuanceJobFailed(adminSupabase, order.order_id, 0, 'RECEIPT_SIGNING_CONFIG_UNAVAILABLE');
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

    await adminSupabase
      .from('receipt_issuance_jobs')
      .update({
        status: 'completed',
        receipt_id: issued.receipt.id,
        last_error: null,
        lease_expires_at: null,
        fencing_token: null,
        updated_at: new Date().toISOString(),
      })
      .eq('order_id', order.order_id);

    // 4. Enqueue receipt email ONLY if email feature flag is explicitly enabled
    if (issued.created && isReceiptEmailEnabled() && customerEmail) {
      await adminSupabase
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
    }

    return {
      triggered: true,
      created: issued.created,
      receiptNumber: issued.receipt.receipt_number,
    };
  } catch (err: any) {
    // Never interrupt payment confirmation or subscription entitlement
    try {
      await markIssuanceJobFailed(
        adminSupabase,
        orderId,
        0,
        String(err?.message || 'RECEIPT_ISSUANCE_FAILED').slice(0, 300)
      );
    } catch {
      // Ignore secondary logging/queue failure
    }
    return {
      triggered: true,
      queuedForRecovery: true,
      reason: String(err?.message || 'RECEIPT_ISSUANCE_FAILED').slice(0, 120),
    };
  }
}

async function markIssuanceJobFailed(
  adminSupabase: any,
  orderId: string,
  currentAttempts: number,
  errorMessage: string
) {
  const nextAttempts = currentAttempts + 1;
  const maxAttempts = 5;
  const delaySec = Math.min(86_400, 300 * Math.pow(2, currentAttempts));
  const nextRetryAt = new Date(Date.now() + delaySec * 1000).toISOString();
  await adminSupabase
    .from('receipt_issuance_jobs')
    .update({
      status: nextAttempts >= maxAttempts ? 'dead_letter' : 'failed',
      attempts: nextAttempts,
      last_error: errorMessage.slice(0, 300),
      next_retry_at: nextRetryAt,
      lease_expires_at: null,
      fencing_token: null,
      updated_at: new Date().toISOString(),
    })
    .eq('order_id', orderId);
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

    if (error) {
      return {
        disabled: false,
        recoveredCount: 0,
        orderIds: [],
        error: String(error.message || 'RECONCILE_RPC_FAILED').slice(0, 200),
      };
    }

    const parsed = typeof data === 'string' ? JSON.parse(data) : data;
    return {
      disabled: false,
      recoveredCount: Number(parsed?.recovered_count ?? 0),
      orderIds: Array.isArray(parsed?.order_ids) ? parsed.order_ids.map(String) : [],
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

    const { data: jobs, error: leaseErr } = await adminSupabase.rpc(
      'lease_receipt_issuance_jobs_batch',
      {
        p_batch_size: Math.min(Math.max(options.batchSize ?? 10, 1), 50),
        p_lease_seconds: Math.min(Math.max(options.leaseSeconds ?? 30, 5), 300),
      }
    );

    if (leaseErr) {
      summary.workerError = String(leaseErr.message || 'ISSUANCE_LEASE_FAILED').slice(0, 200);
      return summary;
    }

    const leased = Array.isArray(jobs) ? (jobs as ReceiptIssuanceJobRecord[]) : [];
    summary.leased = leased.length;

    for (const job of leased) {
      const res = await triggerReceiptIssuanceForConfirmedOrder(adminSupabase, job.order_id, deps);
      if (res.receiptNumber) {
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
