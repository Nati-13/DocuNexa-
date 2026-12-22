import nodemailer from 'nodemailer';
import { isReceiptEmailEnabled } from './config';
import { getSmtpConfig, isSmtpConfigured } from '@/lib/auth/email';
import type { PaymentReceiptRecord, ReceiptEmailOutboxRecord } from './types';
import { SupabasePrivateReceiptStorageAdapter, type ReceiptStorageAdapter } from './storage';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export interface ReceiptEmailOutboxRepository {
  enqueue(
    receiptId: string,
    recipientEmail: string,
    idempotencyKey: string
  ): Promise<ReceiptEmailOutboxRecord>;
  findByIdempotencyKey(idempotencyKey: string): Promise<ReceiptEmailOutboxRecord | null>;
  markAccepted(outboxId: string, messageId: string): Promise<void>;
  markFailed(outboxId: string, errorMessage: string, nextRetryAtIso: string): Promise<void>;
}

export interface ReceiptEmailTransport {
  sendReceiptEmail(params: {
    to: string;
    receiptNumber: string;
    pdfBytes: Buffer;
    idempotencyKey: string;
  }): Promise<{ accepted: boolean; messageId?: string; error?: string }>;
}

/**
 * Processes a durable receipt email outbox item.
 * Disabled by default (DOCUNEXA_RECEIPT_EMAIL_ENABLED !== 'true').
 * Never logs PDF contents or sensitive credentials.
 */
export async function deliverReceiptEmailFromOutbox(
  outbox: ReceiptEmailOutboxRecord,
  receipt: PaymentReceiptRecord,
  deps: {
    outboxRepo: ReceiptEmailOutboxRepository;
    storage: ReceiptStorageAdapter;
    transport: ReceiptEmailTransport;
    bypassEmailFlagForTest?: boolean;
  }
): Promise<{ status: 'disabled' | 'already_sent' | 'accepted' | 'failed'; messageId?: string }> {
  if (outbox.status === 'accepted' || outbox.status === 'delivered') {
    return { status: 'already_sent', messageId: outbox.transport_message_id || undefined };
  }

  if (!deps.bypassEmailFlagForTest && !isReceiptEmailEnabled()) {
    return { status: 'disabled' };
  }

  const pdfBytes = await deps.storage.getPdf(receipt.pdf_storage_path);
  if (!pdfBytes) {
    const nextRetry = new Date(Date.now() + 5 * 60_000).toISOString();
    await deps.outboxRepo.markFailed(outbox.id, 'RECEIPT_PDF_NOT_FOUND_IN_STORAGE', nextRetry);
    return { status: 'failed' };
  }

  const result = await deps.transport.sendReceiptEmail({
    to: outbox.recipient_email,
    receiptNumber: receipt.receipt_number,
    pdfBytes,
    idempotencyKey: outbox.idempotency_key,
  });

  if (result.accepted && result.messageId) {
    await deps.outboxRepo.markAccepted(outbox.id, result.messageId);
    return { status: 'accepted', messageId: result.messageId };
  }

  const backoffMinutes = Math.min(60, Math.pow(2, outbox.attempts + 1));
  const nextRetry = new Date(Date.now() + backoffMinutes * 60_000).toISOString();
  await deps.outboxRepo.markFailed(outbox.id, result.error || 'SMTP_TRANSPORT_REJECTED', nextRetry);
  return { status: 'failed' };
}

export interface ReceiptEmailBatchOptions {
  batchSize?: number;
  leaseSeconds?: number;
  maxExecutionTimeMs?: number;
}

export interface ReceiptEmailBatchSummary {
  disabled: boolean;
  leased: number;
  accepted: number;
  failed: number;
  deadLettered: number;
  skipped: number;
  workerError: string | null;
}

export interface ReceiptEmailBatchWorkerStore {
  leaseBatch(batchSize: number, leaseSeconds: number): Promise<ReceiptEmailOutboxRecord[]>;
  findReceiptById(receiptId: string): Promise<PaymentReceiptRecord | null>;
  finalize(params: {
    outboxId: string;
    fencingToken: string;
    status: 'accepted' | 'failed' | 'dead_letter';
    transportMessageId?: string | null;
    lastError?: string | null;
    retryDelaySeconds?: number;
  }): Promise<boolean>;
}

/**
 * Server-only Nodemailer transport for receipt PDF attachments.
 * Refuses to transmit outside Vercel Production or when DOCUNEXA_TEST_ENV=true.
 */
export class NodemailerReceiptEmailTransport implements ReceiptEmailTransport {
  async sendReceiptEmail(params: {
    to: string;
    receiptNumber: string;
    pdfBytes: Buffer;
    idempotencyKey: string;
  }): Promise<{ accepted: boolean; messageId?: string; error?: string }> {
    if (process.env.DOCUNEXA_TEST_ENV === 'true' || !isSmtpConfigured()) {
      return {
        accepted: false,
        error: 'SMTP_DELIVERY_DISABLED_IN_NON_PRODUCTION',
      };
    }

    try {
      const { host, port, secure, user, pass, from } = getSmtpConfig();
      const transporter = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: { user, pass },
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 10_000,
      });

      const info = await transporter.sendMail({
        from,
        to: params.to,
        subject: `DocuNexa Payment Confirmation Receipt (${params.receiptNumber})`,
        text: `Thank you for your payment. Attached is your official DocuNexa Payment Confirmation Receipt (${params.receiptNumber}). Note: This is a payment confirmation record, not a certified tax invoice.`,
        attachments: [
          {
            filename: `DocuNexa-Receipt-${params.receiptNumber}.pdf`,
            content: params.pdfBytes,
            contentType: 'application/pdf',
          },
        ],
        headers: {
          'X-Idempotency-Key': params.idempotencyKey,
        },
      });

      return {
        accepted: true,
        messageId: info.messageId || `smtp-${params.idempotencyKey}`,
      };
    } catch (err: any) {
      return {
        accepted: false,
        error: sanitizeEmailWorkerError(err?.message || 'SMTP_SEND_ERROR'),
      };
    }
  }
}

export function sanitizeEmailWorkerError(raw: string): string {
  return String(raw || 'UNKNOWN_ERROR')
    .replace(/([a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+\.[a-zA-Z0-9_-]+)/g, '[REDACTED_EMAIL]')
    .slice(0, 300);
}

/**
 * Creates a Supabase-backed batch store using atomic RPCs
 * (`lease_receipt_email_outbox_batch` and `finalize_receipt_email_outbox`).
 */
export function createSupabaseEmailOutboxBatchStore(adminSupabase: any): ReceiptEmailBatchWorkerStore {
  return {
    async leaseBatch(batchSize: number, leaseSeconds: number) {
      const { data, error } = await adminSupabase.rpc('lease_receipt_email_outbox_batch', {
        p_batch_size: batchSize,
        p_lease_seconds: leaseSeconds,
      });
      if (error || !Array.isArray(data)) {
        throw new Error(error ? 'OUTBOX_LEASE_FAILED' : 'OUTBOX_LEASE_INVALID_RESPONSE');
      }
      return data as ReceiptEmailOutboxRecord[];
    },
    async findReceiptById(receiptId: string) {
      const { data, error } = await adminSupabase
        .from('payment_receipts')
        .select('*')
        .eq('id', receiptId)
        .maybeSingle();
      if (error) throw new Error('RECEIPT_LOOKUP_FAILED');
      return (data as PaymentReceiptRecord | null) || null;
    },
    async finalize(params) {
      const { data, error } = await adminSupabase.rpc('finalize_receipt_email_outbox', {
        p_outbox_id: params.outboxId,
        p_fencing_token: params.fencingToken,
        p_status: params.status,
        p_transport_message_id: params.transportMessageId ?? null,
        p_last_error: params.lastError ?? null,
        p_retry_delay_seconds: params.retryDelaySeconds ?? 300,
      });
      if (error) throw new Error('OUTBOX_FINALIZE_FAILED');
      return Boolean(data);
    },
  };
}

async function finalizeReceiptEmailOutboxItem(
  store: ReceiptEmailBatchWorkerStore,
  params: Parameters<ReceiptEmailBatchWorkerStore['finalize']>[0],
): Promise<boolean> {
  try {
    const finalized = await store.finalize(params);
    if (finalized) return true;
    await recordSystemError({
      source: 'database',
      severity: 'critical',
      code: 'RECEIPT_EMAIL_OUTBOX_FINALIZE_NOT_CONFIRMED',
      message: 'The receipt email outbox finalization RPC did not confirm a persisted state transition.',
      route: '/api/cron/maintenance',
    });
    return false;
  } catch {
    await recordSystemError({
      source: 'database',
      severity: 'critical',
      code: 'RECEIPT_EMAIL_OUTBOX_FINALIZE_FAILED',
      message: 'The receipt email outbox finalization operation failed.',
      route: '/api/cron/maintenance',
    });
    return false;
  }
}

/**
 * Authenticated scheduled worker for `receipt_email_outbox`.
 * Uses atomic batch leasing with fencing tokens, bounded execution, exponential backoff,
 * and dead-lettering. Distinguishes `pending` (queued), `accepted` (SMTP relay accepted),
 * and `delivered` (final delivery) strictly.
 */
export async function processReceiptEmailOutboxBatch(
  options: ReceiptEmailBatchOptions = {},
  deps?: {
    store?: ReceiptEmailBatchWorkerStore;
    storage?: ReceiptStorageAdapter;
    transport?: ReceiptEmailTransport;
    adminSupabase?: any;
    bypassEmailFlagForTest?: boolean;
  }
): Promise<ReceiptEmailBatchSummary> {
  const summary: ReceiptEmailBatchSummary = {
    disabled: false,
    leased: 0,
    accepted: 0,
    failed: 0,
    deadLettered: 0,
    skipped: 0,
    workerError: null,
  };

  if (!deps?.bypassEmailFlagForTest && !isReceiptEmailEnabled()) {
    summary.disabled = true;
    return summary;
  }

  const batchSize = Math.min(Math.max(options.batchSize ?? 10, 1), 50);
  const leaseSeconds = Math.min(Math.max(options.leaseSeconds ?? 30, 5), 300);
  const maxExecutionTimeMs = options.maxExecutionTimeMs ?? 12_000;
  const startTime = Date.now();

  const store =
    deps?.store ??
    (deps?.adminSupabase ? createSupabaseEmailOutboxBatchStore(deps.adminSupabase) : null);
  const storage =
    deps?.storage ??
    (deps?.adminSupabase ? new SupabasePrivateReceiptStorageAdapter(deps.adminSupabase) : null);
  const transport = deps?.transport ?? new NodemailerReceiptEmailTransport();

  if (!store || !storage) {
    summary.workerError = 'EMAIL_OUTBOX_WORKER_NOT_CONFIGURED';
    return summary;
  }

  let leased: ReceiptEmailOutboxRecord[] = [];
  try {
    leased = await store.leaseBatch(batchSize, leaseSeconds);
  } catch (err: any) {
    summary.workerError = sanitizeEmailWorkerError(err?.message || 'LEASE_ERROR');
    return summary;
  }

  summary.leased = leased.length;

  for (const item of leased) {
    if (Date.now() - startTime > maxExecutionTimeMs) {
      summary.skipped++;
      continue;
    }

    const fencingToken = item.fencing_token || '';
    if (!fencingToken) {
      summary.skipped++;
      continue;
    }

    try {
      const receipt = await store.findReceiptById(item.receipt_id);
      if (!receipt) {
        const finalized = await finalizeReceiptEmailOutboxItem(store, {
          outboxId: item.id,
          fencingToken,
          status: 'dead_letter',
          lastError: 'RECEIPT_RECORD_MISSING',
        });
        if (finalized) summary.deadLettered++;
        else {
          summary.failed++;
          summary.workerError = 'RECEIPT_EMAIL_OUTBOX_FINALIZE_FAILED';
        }
        continue;
      }

      const pdfBytes = await storage.getPdf(receipt.pdf_storage_path);
      if (!pdfBytes) {
        const retryDelaySeconds = Math.min(86_400, 300 * Math.pow(2, item.attempts));
        const willDeadLetter = item.attempts + 1 >= item.max_attempts;
        const finalized = await finalizeReceiptEmailOutboxItem(store, {
          outboxId: item.id,
          fencingToken,
          status: willDeadLetter ? 'dead_letter' : 'failed',
          lastError: 'RECEIPT_PDF_NOT_FOUND_IN_STORAGE',
          retryDelaySeconds,
        });
        if (!finalized) {
          summary.failed++;
          summary.workerError = 'RECEIPT_EMAIL_OUTBOX_FINALIZE_FAILED';
        } else if (willDeadLetter) {
          summary.deadLettered++;
        } else {
          summary.failed++;
        }
        continue;
      }

      const sendResult = await transport.sendReceiptEmail({
        to: item.recipient_email,
        receiptNumber: receipt.receipt_number,
        pdfBytes,
        idempotencyKey: item.idempotency_key,
      });

      if (sendResult.accepted && sendResult.messageId) {
        const finalized = await finalizeReceiptEmailOutboxItem(store, {
          outboxId: item.id,
          fencingToken,
          status: 'accepted',
          transportMessageId: sendResult.messageId,
        });
        if (finalized) summary.accepted++;
        else {
          summary.failed++;
          summary.workerError = 'RECEIPT_EMAIL_OUTBOX_FINALIZE_FAILED';
        }
      } else {
        const retryDelaySeconds = Math.min(86_400, 300 * Math.pow(2, item.attempts));
        const willDeadLetter = item.attempts + 1 >= item.max_attempts;
        const finalized = await finalizeReceiptEmailOutboxItem(store, {
          outboxId: item.id,
          fencingToken,
          status: willDeadLetter ? 'dead_letter' : 'failed',
          lastError: sanitizeEmailWorkerError(sendResult.error || 'SMTP_TRANSPORT_REJECTED'),
          retryDelaySeconds,
        });
        if (!finalized) {
          summary.failed++;
          summary.workerError = 'RECEIPT_EMAIL_OUTBOX_FINALIZE_FAILED';
        } else if (willDeadLetter) {
          summary.deadLettered++;
        } else {
          summary.failed++;
        }
      }
    } catch {
      const retryDelaySeconds = Math.min(86_400, 300 * Math.pow(2, item.attempts));
      const willDeadLetter = item.attempts + 1 >= item.max_attempts;
      const finalized = await finalizeReceiptEmailOutboxItem(store, {
        outboxId: item.id,
        fencingToken,
        status: willDeadLetter ? 'dead_letter' : 'failed',
        lastError: 'WORKER_PROCESSING_ERROR',
        retryDelaySeconds,
      });
      if (!finalized) {
        summary.failed++;
        summary.workerError = 'RECEIPT_EMAIL_OUTBOX_FINALIZE_FAILED';
      } else if (willDeadLetter) {
        summary.deadLettered++;
      } else {
        summary.failed++;
      }
    }
  }
  return summary;
}
