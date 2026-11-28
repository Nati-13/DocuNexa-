import crypto from 'node:crypto';
import type { CanonicalReceiptSnapshot, ReceiptRecordSigAlg } from './types';

export interface ReceiptRecordKeyRing {
  activeKeyId: string;
  privateKeyPem: string;
  publicKeysById: Record<string, string>;
}

export interface SignedRecordResult {
  canonicalJson: string;
  canonicalHash: string;
  algorithm: ReceiptRecordSigAlg;
  keyId: string;
  signature: string;
}

/**
 * Deterministic canonical JSON serialization (RFC 8785-style sorted object keys).
 */
export function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  const entries = keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(obj[k])}`);
  return `{${entries.join(',')}}`;
}

export function computeCanonicalHash(snapshot: CanonicalReceiptSnapshot): {
  canonicalJson: string;
  canonicalHash: string;
} {
  const canonicalJson = canonicalizeJson(snapshot);
  const canonicalHash = crypto.createHash('sha256').update(canonicalJson, 'utf8').digest('hex');
  return { canonicalJson, canonicalHash };
}

/**
 * Signs a canonical receipt snapshot using a dedicated Ed25519 receipt-signing key.
 * Fails closed if the active key is missing.
 */
export function signCanonicalReceiptRecord(
  snapshot: CanonicalReceiptSnapshot,
  keyRing: ReceiptRecordKeyRing
): SignedRecordResult {
  if (!keyRing?.activeKeyId || !keyRing?.privateKeyPem) {
    throw new Error('RECEIPT_SIGNING_KEY_UNAVAILABLE: Dedicated receipt signing key is not configured.');
  }

  const { canonicalJson, canonicalHash } = computeCanonicalHash(snapshot);
  const signatureBuf = crypto.sign(
    null,
    Buffer.from(canonicalJson, 'utf8'),
    crypto.createPrivateKey(keyRing.privateKeyPem)
  );

  return {
    canonicalJson,
    canonicalHash,
    algorithm: 'Ed25519',
    keyId: keyRing.activeKeyId,
    signature: signatureBuf.toString('base64url'),
  };
}

/**
 * Verifies a canonical receipt record signature against the keyId's public key
 * (supporting historical verification after key rotation). Fails closed if keyId is unknown.
 */
export function verifyCanonicalReceiptRecord(
  snapshot: CanonicalReceiptSnapshot,
  expectedHash: string,
  signatureB64Url: string,
  keyId: string,
  publicKeysById: Record<string, string>
): { valid: boolean; reason?: string } {
  const publicKeyPem = publicKeysById?.[keyId];
  if (!publicKeyPem) {
    return { valid: false, reason: 'UNKNOWN_OR_UNAVAILABLE_KEY_ID' };
  }

  try {
    const { canonicalJson, canonicalHash } = computeCanonicalHash(snapshot);
    if (canonicalHash !== expectedHash) {
      return { valid: false, reason: 'CANONICAL_HASH_MISMATCH' };
    }

    const ok = crypto.verify(
      null,
      Buffer.from(canonicalJson, 'utf8'),
      crypto.createPublicKey(publicKeyPem),
      Buffer.from(signatureB64Url, 'base64url')
    );

    return ok ? { valid: true } : { valid: false, reason: 'SIGNATURE_VERIFICATION_FAILED' };
  } catch {
    return { valid: false, reason: 'SIGNATURE_VERIFICATION_ERROR' };
  }
}

/**
 * Test-only ephemeral Ed25519 key pair generator.
 */
export function generateEphemeralEd25519KeyPair(keyId = `test-rcp-${Date.now()}`): {
  keyId: string;
  privateKeyPem: string;
  publicKeyPem: string;
} {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519', {
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  return { keyId, privateKeyPem: privateKey, publicKeyPem: publicKey };
}
