/**
 * DocuNexa 2.0 — Phase 8 Group 6: Fail-Closed Receipt Feature Flags & Config
 *
 * All production defaults are strictly disabled (fail-closed) until explicitly
 * authorized and provisioned by the product owner.
 */

export interface ReceiptIssuerInfo {
  platformName: string;
  legalEntityName: string | null;
  registrationNumber: string | null;
  address: string | null;
  supportEmail: string | null;
}

export function isReceiptIssuanceEnabled(): boolean {
  return process.env.DOCUNEXA_RECEIPT_ISSUANCE_ENABLED === 'true';
}

export function isReceiptEmailEnabled(): boolean {
  return process.env.DOCUNEXA_RECEIPT_EMAIL_ENABLED === 'true';
}

/**
 * Fail-closed payment method allowlist.
 * Defaults to empty ([]) so no payment method is silently treated as eligible.
 */
export function getEligibleReceiptPaymentMethods(): string[] {
  const raw = process.env.DOCUNEXA_RECEIPT_ELIGIBLE_METHODS?.trim();
  if (!raw) return [];
  return raw
    .split(',')
    .map((m) => m.trim().toLowerCase())
    .filter(Boolean);
}

export function isPaymentMethodEligibleForReceipt(method: string | null | undefined): boolean {
  if (!method) return false;
  const allowlist = getEligibleReceiptPaymentMethods();
  return allowlist.includes(method.trim().toLowerCase());
}

/**
 * Returns the validated canonical application URL from server configuration.
 * Never trusts the incoming HTTP Host header.
 */
export function getCanonicalAppUrl(): string {
  const raw =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    'https://docunexa.pro.et';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
      return 'https://docunexa.pro.et';
    }
    return parsed.origin;
  } catch {
    return 'https://docunexa.pro.et';
  }
}

export function isProductionRuntime(): boolean {
  return process.env.VERCEL_ENV === 'production';
}

export function getReceiptStorageBucket(): string {
  return process.env.DOCUNEXA_RECEIPT_STORAGE_BUCKET?.trim() || 'payment-receipts';
}

/**
 * Populates issuer metadata strictly from verified configuration variables.
 * Never fabricates legal entity names, registration numbers, addresses, or tax IDs.
 */
export function getVerifiedReceiptIssuerInfo(): ReceiptIssuerInfo {
  return {
    platformName: 'DocuNexa',
    legalEntityName: process.env.DOCUNEXA_COMPANY_LEGAL_NAME?.trim() || null,
    registrationNumber: process.env.DOCUNEXA_COMPANY_REG_NUMBER?.trim() || null,
    address: process.env.DOCUNEXA_COMPANY_ADDRESS?.trim() || null,
    supportEmail: process.env.DOCUNEXA_COMPANY_SUPPORT_EMAIL?.trim() || null,
  };
}
