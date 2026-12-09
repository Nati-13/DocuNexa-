import crypto from 'node:crypto';
import type {
  CanonicalReceiptSnapshot,
  PaymentReceiptRecord,
  PublicReceiptVerificationResult,
  ReceiptStatus,
} from './types';
import {
  isPaymentMethodEligibleForReceipt,
  isReceiptIssuanceEnabled,
} from './config';
import {
  type ReceiptRecordKeyRing,
  signCanonicalReceiptRecord,
  verifyCanonicalReceiptRecord,
} from './recordSigner';
import {
  type PdfSigningCertificateConfig,
  signReceiptPdf,
  verifyReceiptPdfSignature,
} from './pdfSigner';
import {
  type ReceiptStorageAdapter,
  buildSafeReceiptObjectPath,
} from './storage';
import { generateReceiptPdfBytes } from './pdfGenerator';

export interface EligiblePaymentOrderInput {
  orderId: string;
  userId: string | null;
  customerEmail?: string | null;
  status: string;
  paymentMethod: string;
  network: string | null;
  currency: string;
  amountExact: string;
  discountExact?: string | null;
  couponCode?: string | null;
  planId: string;
  txId?: string | null;
  createdAt: string;
  confirmedAt: string | null;
}

export interface ReceiptRepository {
  findByOrderId(orderId: string): Promise<PaymentReceiptRecord | null>;
  findByReceiptNumber(receiptNumber: string): Promise<PaymentReceiptRecord | null>;
  listByUserId(userId: string): Promise<PaymentReceiptRecord[]>;
  insertReceipt(
    record: Omit<PaymentReceiptRecord, 'id'>,
    events: Array<{ event_type: string; actor_type: string; metadata: Record<string, unknown> }>
  ): Promise<PaymentReceiptRecord>;
  updateLifecycleStatus(
    receiptId: string,
    newStatus: Exclude<ReceiptStatus, 'issued'>,
    reason: string,
    actorType: 'system' | 'admin' | 'webhook',
    actorId?: string | null
  ): Promise<PaymentReceiptRecord>;
}

export interface IssueReceiptDependencies {
  repo: ReceiptRepository;
  storage: ReceiptStorageAdapter;
  recordKeyRing: ReceiptRecordKeyRing;
  pdfCert: PdfSigningCertificateConfig;
  bypassFeatureFlagForTest?: boolean;
}

export function maskTransactionReference(txId: string | null | undefined): string | null {
  if (!txId || txId.trim().length === 0) return null;
  const clean = txId.trim();
  if (clean.length <= 12) return `${clean.slice(0, 4)}...`;
  return `${clean.slice(0, 6)}...${clean.slice(-4)}`;
}

export function generateHighEntropyReceiptNumber(now = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `DNX-RCP-${y}${m}${d}-${rand}`;
}

export function generateVerificationToken(): { token: string; tokenHash: string } {
  const token = crypto.randomBytes(24).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(token, 'utf8').digest('hex');
  return { token, tokenHash };
}

export function hashVerificationToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function validateOrderEligibilityForReceipt(
  order: EligiblePaymentOrderInput,
  bypassFeatureFlag = false
): { eligible: boolean; reason?: string } {
  if (!bypassFeatureFlag && !isReceiptIssuanceEnabled()) {
    return { eligible: false, reason: 'RECEIPT_ISSUANCE_DISABLED' };
  }
  if (order.status !== 'confirmed' || !order.confirmedAt) {
    return { eligible: false, reason: `INELIGIBLE_ORDER_STATUS:${order.status}` };
  }
  if (order.paymentMethod === 'coupon_100' || Number(order.amountExact) <= 0) {
    return { eligible: false, reason: 'ZERO_CASH_OR_COUPON_ORDER_INELIGIBLE' };
  }
  if (!isPaymentMethodEligibleForReceipt(order.paymentMethod)) {
    return { eligible: false, reason: `PAYMENT_METHOD_NOT_IN_ALLOWLIST:${order.paymentMethod}` };
  }
  return { eligible: true };
}

/**
 * Issues one authoritative, cryptographically signed receipt for an eligible
 * confirmed payment order. Idempotent and fail-closed on signing/storage errors.
 */
export async function issueReceiptForConfirmedOrder(
  order: EligiblePaymentOrderInput,
  deps: IssueReceiptDependencies
): Promise<{ created: boolean; receipt: PaymentReceiptRecord; verificationToken?: string }> {
  const eligibility = validateOrderEligibilityForReceipt(order, deps.bypassFeatureFlagForTest);
  if (!eligibility.eligible) {
    throw new Error(eligibility.reason || 'ORDER_INELIGIBLE_FOR_RECEIPT');
  }

  const existing = await deps.repo.findByOrderId(order.orderId);
  if (existing) {
    return { created: false, receipt: existing };
  }

  const nowIso = new Date().toISOString();
  const receiptNumber = generateHighEntropyReceiptNumber();
  const { token, tokenHash } = generateVerificationToken();

  const snapshot: CanonicalReceiptSnapshot = {
    version: '1.0',
    receiptNumber,
    orderId: order.orderId,
    paymentMethod: order.paymentMethod,
    network: order.network,
    currency: order.currency,
    amountExact: order.amountExact,
    discountExact: order.discountExact || null,
    couponCode: order.couponCode || null,
    planId: order.planId,
    txRefMasked: maskTransactionReference(order.txId),
    paymentCreatedAt: order.createdAt,
    confirmedAt: order.confirmedAt!,
    issuedAt: nowIso,
    statusAtIssuance: 'confirmed',
    issuerPlatform: 'DocuNexa',
  };

  // 1. Sign canonical transaction record
  const signedRecord = signCanonicalReceiptRecord(snapshot, deps.recordKeyRing);

  // 2. Generate PDF and embed genuine PKCS#7 digital signature
  const unsignedPdf = await generateReceiptPdfBytes({
    snapshot,
    verificationToken: token,
    customerEmail: order.customerEmail,
  });
  const signedPdfResult = await signReceiptPdf(unsignedPdf, deps.pdfCert);

  // 3. Store in private storage
  const storagePath = buildSafeReceiptObjectPath(receiptNumber);
  const stored = await deps.storage.putPdf(storagePath, signedPdfResult.signedPdf);

  try {
    const inserted = await deps.repo.insertReceipt(
      {
        receipt_number: receiptNumber,
        order_id: order.orderId,
        user_id: order.userId,
        verification_token_hash: tokenHash,
        receipt_status: 'issued',
        currency: order.currency,
        amount_exact: order.amountExact,
        payment_method: order.paymentMethod,
        network: order.network,
        canonical_snapshot: snapshot,
        canonical_hash: signedRecord.canonicalHash,
        record_sig_alg: signedRecord.algorithm,
        record_key_id: signedRecord.keyId,
        record_signature: signedRecord.signature,
        pdf_storage_path: stored.storagePath,
        pdf_sha256: stored.sha256,
        pdf_sig_alg: signedPdfResult.algorithm,
        pdf_cert_thumbprint: signedPdfResult.certThumbprint,
        pdf_cert_is_self_signed: signedPdfResult.isSelfSigned,
        issued_at: nowIso,
        refunded_at: null,
        reversed_at: null,
        voided_at: null,
        lifecycle_reason: null,
      },
      [
        { event_type: 'issued', actor_type: 'system', metadata: { orderId: order.orderId } },
        {
          event_type: 'pdf_signed',
          actor_type: 'system',
          metadata: {
            pdfSha256: stored.sha256,
            certThumbprint: signedPdfResult.certThumbprint,
            isSelfSigned: signedPdfResult.isSelfSigned,
          },
        },
      ]
    );
    return { created: true, receipt: inserted, verificationToken: token };
  } catch (err) {
    // Clean up orphaned PDF on DB insert failure or concurrent duplicate race
    await deps.storage.deletePdf(stored.storagePath).catch(() => {});
    const raceWinner = await deps.repo.findByOrderId(order.orderId);
    if (raceWinner) {
      return { created: false, receipt: raceWinner };
    }
    throw err;
  }
}

/**
 * Publicly verifies a receipt against its authoritative record, canonical signature,
 * and (when storage is provided) stored PDF signature & SHA-256 hash.
 * Discloses only minimal non-PII fields.
 */
export async function verifyPublicReceipt(
  receiptNumber: string,
  token: string,
  deps: {
    repo: ReceiptRepository;
    publicKeysById: Record<string, string>;
    storage?: ReceiptStorageAdapter;
  }
): Promise<PublicReceiptVerificationResult> {
  if (!receiptNumber || !token) {
    return {
      outcome: 'invalid_not_found',
      authentic: false,
      receiptNumber: null,
      status: null,
      issuedAt: null,
      message: 'Receipt reference or verification token is missing.',
    };
  }

  let receipt: PaymentReceiptRecord | null = null;
  try {
    receipt = await deps.repo.findByReceiptNumber(receiptNumber.trim());
  } catch {
    return {
      outcome: 'temporarily_unverifiable',
      authentic: false,
      receiptNumber: null,
      status: null,
      issuedAt: null,
      message: 'Receipt verification is temporarily unavailable.',
    };
  }

  if (!receipt) {
    return {
      outcome: 'invalid_not_found',
      authentic: false,
      receiptNumber: null,
      status: null,
      issuedAt: null,
      message: 'Receipt not found or invalid verification token.',
    };
  }

  const providedHash = Buffer.from(hashVerificationToken(token.trim()), 'hex');
  const storedHash = Buffer.from(receipt.verification_token_hash, 'hex');
  if (
    providedHash.length !== storedHash.length ||
    !crypto.timingSafeEqual(providedHash, storedHash)
  ) {
    return {
      outcome: 'invalid_not_found',
      authentic: false,
      receiptNumber: null,
      status: null,
      issuedAt: null,
      message: 'Receipt not found or invalid verification token.',
    };
  }

  // Verify canonical record signature
  const recordCheck = verifyCanonicalReceiptRecord(
    receipt.canonical_snapshot,
    receipt.canonical_hash,
    receipt.record_signature,
    receipt.record_key_id,
    deps.publicKeysById
  );

  if (!recordCheck.valid) {
    return {
      outcome:
        recordCheck.reason === 'UNKNOWN_OR_UNAVAILABLE_KEY_ID'
          ? 'temporarily_unverifiable'
          : 'signature_invalid_or_altered',
      authentic: false,
      receiptNumber: receipt.receipt_number,
      status: receipt.receipt_status,
      issuedAt: receipt.issued_at,
      message:
        recordCheck.reason === 'UNKNOWN_OR_UNAVAILABLE_KEY_ID'
          ? 'Verification key is currently unavailable.'
          : 'Receipt record signature is invalid or has been altered.',
    };
  }

  // Verify stored PDF hash + PDF digital signature if storage is provided.
  // A missing object and a storage service failure are both unverifiable publicly;
  // the account download endpoint distinguishes missing (404) from outage (503).
  if (deps.storage) {
    let pdfBytes: Buffer | null = null;
    try {
      pdfBytes = await deps.storage.getPdf(receipt.pdf_storage_path);
    } catch {
      return {
        outcome: 'temporarily_unverifiable',
        authentic: false,
        receiptNumber: receipt.receipt_number,
        status: receipt.receipt_status,
        issuedAt: receipt.issued_at,
        message: 'Receipt PDF storage is temporarily unavailable for signature verification.',
      };
    }
    if (!pdfBytes) {
      return {
        outcome: 'temporarily_unverifiable',
        authentic: false,
        receiptNumber: receipt.receipt_number,
        status: receipt.receipt_status,
        issuedAt: receipt.issued_at,
        message: 'Stored receipt PDF is temporarily unavailable for signature verification.',
      };
    }

    const actualPdfSha256 = crypto.createHash('sha256').update(pdfBytes).digest('hex');
    if (actualPdfSha256 !== receipt.pdf_sha256) {
      return {
        outcome: 'signature_invalid_or_altered',
        authentic: false,
        receiptNumber: receipt.receipt_number,
        status: receipt.receipt_status,
        issuedAt: receipt.issued_at,
        message: 'Stored receipt PDF hash mismatch.',
      };
    }

    const pdfSig = verifyReceiptPdfSignature(pdfBytes);
    if (!pdfSig.valid) {
      return {
        outcome: 'signature_invalid_or_altered',
        authentic: false,
        receiptNumber: receipt.receipt_number,
        status: receipt.receipt_status,
        issuedAt: receipt.issued_at,
        message: 'Receipt PDF digital signature is invalid or altered.',
      };
    }
  }

  if (receipt.receipt_status === 'refunded') {
    return {
      outcome: 'refunded',
      authentic: true,
      receiptNumber: receipt.receipt_number,
      status: 'refunded',
      issuedAt: receipt.issued_at,
      message: 'Authentic receipt — payment has been refunded.',
    };
  }
  if (receipt.receipt_status === 'reversed') {
    return {
      outcome: 'reversed',
      authentic: true,
      receiptNumber: receipt.receipt_number,
      status: 'reversed',
      issuedAt: receipt.issued_at,
      message: 'Authentic receipt — payment has been reversed.',
    };
  }
  if (receipt.receipt_status === 'voided') {
    return {
      outcome: 'voided',
      authentic: true,
      receiptNumber: receipt.receipt_number,
      status: 'voided',
      issuedAt: receipt.issued_at,
      message: 'Authentic receipt — receipt has been voided.',
    };
  }

  return {
    outcome: 'authentic_confirmed',
    authentic: true,
    receiptNumber: receipt.receipt_number,
    status: 'issued',
    issuedAt: receipt.issued_at,
    message: 'Authentic and confirmed payment receipt.',
  };
}
