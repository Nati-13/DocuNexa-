export type ReceiptStatus = 'issued' | 'refunded' | 'reversed' | 'voided';

export type VerificationOutcome =
  | 'authentic_confirmed'
  | 'invalid_not_found'
  | 'signature_invalid_or_altered'
  | 'refunded'
  | 'reversed'
  | 'voided'
  | 'temporarily_unverifiable';

export type ReceiptRecordSigAlg = 'Ed25519';
export type ReceiptPdfSigAlg = 'PKCS7-SHA256';

export interface CanonicalReceiptSnapshot {
  version: '1.0';
  receiptNumber: string;
  orderId: string;
  paymentMethod: string;
  network: string | null;
  currency: string;
  amountExact: string;
  discountExact: string | null;
  couponCode: string | null;
  planId: string;
  txRefMasked: string | null;
  paymentCreatedAt: string;
  confirmedAt: string;
  issuedAt: string;
  statusAtIssuance: 'confirmed';
  issuerPlatform: 'DocuNexa';
}

export interface PaymentReceiptRecord {
  id: string;
  receipt_number: string;
  order_id: string;
  user_id: string | null;
  verification_token_hash: string;
  receipt_status: ReceiptStatus;
  currency: string;
  amount_exact: string;
  payment_method: string;
  network: string | null;
  canonical_snapshot: CanonicalReceiptSnapshot;
  canonical_hash: string;
  record_sig_alg: ReceiptRecordSigAlg;
  record_key_id: string;
  record_signature: string;
  pdf_storage_path: string;
  pdf_sha256: string;
  pdf_sig_alg: ReceiptPdfSigAlg;
  pdf_cert_thumbprint: string;
  pdf_cert_is_self_signed: boolean;
  issued_at: string;
  refunded_at: string | null;
  reversed_at: string | null;
  voided_at: string | null;
  lifecycle_reason: string | null;
}

export interface PublicReceiptVerificationResult {
  outcome: VerificationOutcome;
  authentic: boolean;
  receiptNumber: string | null;
  status: ReceiptStatus | null;
  issuedAt: string | null;
  message: string;
}

export type ReceiptEmailOutboxStatus =
  | 'pending'
  | 'processing'
  | 'accepted'
  | 'delivered'
  | 'failed'
  | 'dead_letter';

export interface ReceiptEmailOutboxRecord {
  id: string;
  receipt_id: string;
  recipient_email: string;
  idempotency_key: string;
  status: ReceiptEmailOutboxStatus;
  attempts: number;
  max_attempts: number;
  next_retry_at: string;
  lease_expires_at?: string | null;
  fencing_token?: string | null;
  last_error: string | null;
  transport_message_id: string | null;
  accepted_at: string | null;
  delivered_at: string | null;
}

export type ReceiptIssuanceJobStatus =
  | 'pending'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'dead_letter';

export interface ReceiptIssuanceJobRecord {
  id: string;
  order_id: string;
  user_id: string | null;
  status: ReceiptIssuanceJobStatus;
  attempts: number;
  max_attempts: number;
  next_retry_at: string;
  lease_expires_at: string | null;
  fencing_token: string | null;
  last_error: string | null;
  receipt_id: string | null;
}
