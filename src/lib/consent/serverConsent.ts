import crypto from 'crypto';
import {
  CookiePreferences,
  CURRENT_CONSENT_VERSION,
  CURRENT_LEGAL_POLICY_VERSION,
} from './cookieConsent';
import { createAdminSupabaseClient } from '@/lib/supabase/server';

export const VERIFIED_CONSENT_COOKIE = 'docunexa_verified_consent';
export const CONSENT_TOKEN_HEADER = 'x-docunexa-consent-token';
export const CONSENT_TOKEN_MAX_AGE_SECONDS = 365 * 24 * 60 * 60; // 1 year
export const MIN_CONSENT_SECRET_ENTROPY_BYTES = 32; // 256 bits minimum

export interface SignedConsentPayload {
  jti: string; // Cryptographically random unique token identifier
  v: string;
  pv: string;
  cat: {
    necessary: true;
    analytics: boolean;
    advertising: boolean;
  };
  iat: number;
  exp: number;
}

export interface ConsentTokenVerification {
  valid: boolean;
  payload?: SignedConsentPayload;
  reason?: string;
}

export interface ConsentTokenRecord {
  status: 'active' | 'revoked' | 'not_found';
  categories?: CookiePreferences;
  expiresAtSec?: number;
  replacedByHash?: string | null;
  preferenceSequenceMs?: number;
}

export interface AtomicConsentReplaceParams {
  previousTokenHash?: string | null;
  newTokenHash: string;
  categories: CookiePreferences;
  expiresAtSec: number;
  preferenceSequenceMs: number;
}

export interface AtomicConsentReplaceResult {
  previousRevoked: boolean;
  conflict?: boolean;
}

export interface ConsentRevocationStore {
  recordActiveToken(tokenHash: string, data: { categories: CookiePreferences; expiresAtSec: number }): Promise<void>;
  revokeToken(tokenHash: string): Promise<boolean>;
  getTokenStatus(tokenHash: string): Promise<ConsentTokenRecord>;
  replaceTokenAtomically?(params: AtomicConsentReplaceParams): Promise<AtomicConsentReplaceResult>;
}

/**
 * Thrown when an older concurrent consent preference update attempts to overwrite
 * a newer already-accepted preference in the same token lineage.
 */
export class ConsentPreferenceConflictError extends Error {
  readonly code = 'CONSENT_PREFERENCE_CONFLICT';
  readonly statusCode = 409;

  constructor(message = 'Consent preference update was superseded by a newer accepted preference.') {
    super(message);
    this.name = 'ConsentPreferenceConflictError';
  }
}

/**
 * Computes a SHA-256 hash of the unique token identifier (jti).
 * Stores and indexes token_hash to avoid persisting raw token identifiers.
 */
export function hashTokenIdentifier(jti: string): string {
  if (!jti || typeof jti !== 'string') {
    throw new Error('Invalid token identifier for hashing.');
  }
  return crypto.createHash('sha256').update(jti).digest('hex');
}

/**
 * Retrieves the server-only consent signing secret.
 * Requires dedicated CONSENT_SIGNING_SECRET with at least 256 bits of entropy (>= 32 characters).
 * Strictly removes all fallbacks to SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY.
 * Fails closed if missing, malformed, or too weak.
 * Never prints secret in error messages or logs.
 */
export function getConsentSigningSecret(overrideSecret?: string): string {
  const secret = overrideSecret?.trim() || process.env.CONSENT_SIGNING_SECRET?.trim();

  if (!secret) {
    throw new Error('CONSENT_SIGNING_SECRET is not configured.');
  }

  // Enforce minimum 256 bits of entropy (32 bytes / 32 characters)
  if (secret.length < MIN_CONSENT_SECRET_ENTROPY_BYTES) {
    throw new Error(
      `CONSENT_SIGNING_SECRET provides insufficient entropy (${secret.length} characters; minimum 32 characters / 256 bits required).`
    );
  }

  // Reject obvious insecure placeholder patterns
  const lower = secret.toLowerCase();
  if (
    lower.includes('placeholder') ||
    lower.includes('change_me') ||
    lower.includes('changeme') ||
    lower.includes('default_secret') ||
    lower.includes('your-secret-key-here')
  ) {
    throw new Error('CONSENT_SIGNING_SECRET contains an insecure placeholder value.');
  }

  return secret;
}

/**
 * In-memory revocation store implementation for tests and local fallback environments.
 */
export class MemoryConsentRevocationStore implements ConsentRevocationStore {
  private records = new Map<
    string,
    {
      status: 'active' | 'revoked';
      categories: CookiePreferences;
      expiresAtSec: number;
      createdAtSec: number;
      revokedAtSec?: number;
      replacedByHash?: string | null;
      preferenceSequenceMs?: number;
    }
  >();

  async recordActiveToken(tokenHash: string, data: { categories: CookiePreferences; expiresAtSec: number }): Promise<void> {
    this.records.set(tokenHash, {
      status: 'active',
      categories: data.categories,
      expiresAtSec: data.expiresAtSec,
      createdAtSec: Math.floor(Date.now() / 1000),
      replacedByHash: null,
    });
  }

  async revokeToken(tokenHash: string): Promise<boolean> {
    const nowSec = Math.floor(Date.now() / 1000);
    const existing = this.records.get(tokenHash);
    if (!existing) {
      // Even if not previously known, record as revoked to prevent any late replay
      this.records.set(tokenHash, {
        status: 'revoked',
        categories: { necessary: true, analytics: false, advertising: false },
        expiresAtSec: nowSec + CONSENT_TOKEN_MAX_AGE_SECONDS,
        createdAtSec: nowSec,
        revokedAtSec: nowSec,
        preferenceSequenceMs: nowSec * 1000,
      });
      return true;
    }

    // Revoke this token and any active successors in its replacement lineage
    const visited = new Set<string>();
    let curr: string | null = tokenHash;
    const withdrawSeqMs = Date.now();
    while (curr && visited.size < 64 && !visited.has(curr)) {
      visited.add(curr);
      const rec = this.records.get(curr);
      if (!rec) break;
      rec.status = 'revoked';
      rec.revokedAtSec = rec.revokedAtSec ?? nowSec;
      if ((rec.preferenceSequenceMs ?? 0) < withdrawSeqMs) {
        rec.preferenceSequenceMs = withdrawSeqMs;
      }
      curr = rec.replacedByHash ? rec.replacedByHash.trim() : null;
    }
    return true;
  }

  async getTokenStatus(tokenHash: string): Promise<ConsentTokenRecord> {
    const rec = this.records.get(tokenHash);
    if (!rec) return { status: 'not_found' };
    return {
      status: rec.status,
      categories: rec.categories,
      expiresAtSec: rec.expiresAtSec,
      replacedByHash: rec.replacedByHash ?? null,
      preferenceSequenceMs: rec.preferenceSequenceMs,
    };
  }

  async replaceTokenAtomically(params: AtomicConsentReplaceParams): Promise<AtomicConsentReplaceResult> {
    const nowSec = Math.floor(Date.now() / 1000);
    const prevHash = params.previousTokenHash?.trim() || null;

    if (prevHash) {
      const chain: string[] = [];
      let curr: string | null = prevHash;
      let headHash: string | null = null;
      let maxSeq = -1;

      while (curr && chain.length < 64) {
        if (chain.includes(curr)) break;
        chain.push(curr);
        const rec = this.records.get(curr);
        if (!rec) break;
        headHash = curr;
        if (typeof rec.preferenceSequenceMs === 'number' && rec.preferenceSequenceMs > maxSeq) {
          maxSeq = rec.preferenceSequenceMs;
        }
        curr = rec.replacedByHash ? rec.replacedByHash.trim() : null;
      }

      // If a newer preference is already authoritative in this lineage, reject the stale write
      // without revoking the newer authoritative head token.
      if (headHash && params.preferenceSequenceMs < maxSeq) {
        const prevRec = this.records.get(prevHash);
        if (prevRec) {
          prevRec.status = 'revoked';
          prevRec.revokedAtSec = prevRec.revokedAtSec ?? nowSec;
        } else {
          await this.revokeToken(prevHash);
        }
        return { previousRevoked: true, conflict: true };
      }

      // Revoke every record along the chain and link the previous head -> newTokenHash
      if (!this.records.has(prevHash)) {
        await this.revokeToken(prevHash);
      }
      for (const h of chain) {
        const rec = this.records.get(h);
        if (rec) {
          rec.status = 'revoked';
          rec.revokedAtSec = rec.revokedAtSec ?? nowSec;
        }
      }
      const tailRec = this.records.get(headHash || prevHash);
      if (tailRec) {
        tailRec.replacedByHash = params.newTokenHash;
      }
    }

    this.records.set(params.newTokenHash, {
      status: 'active',
      categories: params.categories,
      expiresAtSec: params.expiresAtSec,
      createdAtSec: nowSec,
      replacedByHash: null,
      preferenceSequenceMs: params.preferenceSequenceMs,
    });

    return {
      previousRevoked: Boolean(prevHash),
      conflict: false,
    };
  }

  clear(): void {
    this.records.clear();
  }
}

const supabaseFallbackLineage = new Map<string, { replacedByHash?: string | null; preferenceSequenceMs: number }>();

/**
 * Production database revocation store adapter using Supabase PostgreSQL (consent_tokens table).
 */
export class SupabaseConsentRevocationStore implements ConsentRevocationStore {
  async recordActiveToken(tokenHash: string, data: { categories: CookiePreferences; expiresAtSec: number }): Promise<void> {
    const admin = createAdminSupabaseClient();
    const { error } = await (admin as any)
      .from('consent_tokens')
      .upsert({
        token_hash: tokenHash,
        status: 'active',
        categories: data.categories,
        expires_at: new Date(data.expiresAtSec * 1000).toISOString(),
        created_at: new Date().toISOString(),
      });

    if (error) {
      throw new Error(`Failed to record active consent token in database: ${error.message}`);
    }
  }

  async revokeToken(tokenHash: string): Promise<boolean> {
    const admin = createAdminSupabaseClient();
    const nowIso = new Date().toISOString();
    const visited = new Set<string>();
    let curr: string | null = tokenHash;

    while (curr && visited.size < 64 && !visited.has(curr)) {
      visited.add(curr);
      const { data, error } = await (admin as any)
        .from('consent_tokens')
        .update({
          status: 'revoked',
          revoked_at: nowIso,
        })
        .eq('token_hash', curr)
        .select('token_hash');

      if (error) {
        throw new Error(`Failed to revoke consent token in database: ${error.message}`);
      }

      if (!data || data.length === 0) {
        // Record revoked tombstone if not previously stored to prevent late replay
        const { error: upsertErr } = await (admin as any)
          .from('consent_tokens')
          .upsert({
            token_hash: curr,
            status: 'revoked',
            categories: { necessary: true, analytics: false, advertising: false },
            expires_at: new Date(Date.now() + CONSENT_TOKEN_MAX_AGE_SECONDS * 1000).toISOString(),
            revoked_at: nowIso,
          });

        if (upsertErr) {
          throw new Error(`Failed to record consent token revocation tombstone in database: ${upsertErr.message}`);
        }
      }

      const nextNode = supabaseFallbackLineage.get(curr);
      curr = nextNode?.replacedByHash ? nextNode.replacedByHash.trim() : null;
    }

    return true;
  }

  async getTokenStatus(tokenHash: string): Promise<ConsentTokenRecord> {
    const admin = createAdminSupabaseClient();
    const { data, error } = await (admin as any)
      .from('consent_tokens')
      .select('status, categories, expires_at')
      .eq('token_hash', tokenHash)
      .maybeSingle();

    if (error) {
      throw new Error(`Failed to query consent token status from database: ${error.message}`);
    }
    if (!data) {
      return { status: 'not_found' };
    }
    return {
      status: data.status,
      categories: data.categories,
      expiresAtSec: Math.floor(new Date(data.expires_at).getTime() / 1000),
    };
  }

  async replaceTokenAtomically(params: AtomicConsentReplaceParams): Promise<AtomicConsentReplaceResult> {
    const admin = createAdminSupabaseClient();
    const prevHash = params.previousTokenHash?.trim() || null;

    if (typeof (admin as any).rpc === 'function') {
      const { data, error } = await (admin as any).rpc('replace_consent_token_atomic', {
        p_previous_hash: prevHash,
        p_new_hash: params.newTokenHash,
        p_new_categories: params.categories,
        p_new_expires_at: new Date(params.expiresAtSec * 1000).toISOString(),
        p_sequence_ms: params.preferenceSequenceMs,
      });

      if (!error) {
        const row = Array.isArray(data) ? data[0] : data;
        if (row?.outcome === 'superseded_by_newer') {
          return { previousRevoked: true, conflict: true };
        }
        return {
          previousRevoked: Boolean(row?.previous_revoked ?? prevHash),
          conflict: false,
        };
      }

      const msg = (error.message || '').toLowerCase();
      const missingRpc =
        error.code === 'PGRST202' ||
        error.code === '42883' ||
        msg.includes('does not exist') ||
        msg.includes('could not find the function');

      if (!missingRpc) {
        throw new Error(`Transactional consent replacement failed: ${error.message}`);
      }
    }

    // Serialized fallback for DB schemas where replace_consent_token_atomic migration is not yet applied
    if (prevHash) {
      const chain: string[] = [];
      let curr: string | null = prevHash;
      let headHash: string | null = null;
      let maxSeq = -1;

      while (curr && chain.length < 64) {
        if (chain.includes(curr)) break;
        chain.push(curr);
        const node = supabaseFallbackLineage.get(curr);
        if (!node) break;
        headHash = curr;
        if (node.preferenceSequenceMs > maxSeq) {
          maxSeq = node.preferenceSequenceMs;
        }
        curr = node.replacedByHash || null;
      }

      if (headHash && params.preferenceSequenceMs < maxSeq) {
        const admin = createAdminSupabaseClient();
        const nowIso = new Date().toISOString();
        const { error: staleRevErr } = await (admin as any)
          .from('consent_tokens')
          .update({ status: 'revoked', revoked_at: nowIso })
          .eq('token_hash', prevHash);
        if (staleRevErr) {
          throw new Error(`Failed to ensure stale consent token stays revoked: ${staleRevErr.message}`);
        }
        return { previousRevoked: true, conflict: true };
      }

      for (const h of chain) {
        await this.revokeToken(h);
      }

      const tail = headHash || prevHash;
      const existingTail = supabaseFallbackLineage.get(tail);
      supabaseFallbackLineage.set(tail, {
        preferenceSequenceMs: existingTail?.preferenceSequenceMs ?? 0,
        replacedByHash: params.newTokenHash,
      });
    }

    await this.recordActiveToken(params.newTokenHash, {
      categories: params.categories,
      expiresAtSec: params.expiresAtSec,
    });
    supabaseFallbackLineage.set(params.newTokenHash, {
      replacedByHash: null,
      preferenceSequenceMs: params.preferenceSequenceMs,
    });

    return {
      previousRevoked: Boolean(prevHash),
      conflict: false,
    };
  }
}

let activeRevocationStore: ConsentRevocationStore | null = null;

/**
 * Allows injecting a custom revocation store (e.g. MemoryConsentRevocationStore or outage mock in tests).
 */
export function setConsentRevocationStore(store: ConsentRevocationStore | null): void {
  activeRevocationStore = store;
}

/**
 * Retrieves the currently active revocation store (custom store if set, else SupabaseConsentRevocationStore).
 */
export function getConsentRevocationStore(): ConsentRevocationStore {
  if (activeRevocationStore) {
    return activeRevocationStore;
  }
  return new SupabaseConsentRevocationStore();
}

/**
 * Extracts and decodes the JSON payload from a signed consent token.
 */
export function parseConsentTokenPayload(token: string): SignedConsentPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2 || !parts[0]) return null;
  try {
    const jsonStr = Buffer.from(parts[0], 'base64url').toString('utf8');
    const obj = JSON.parse(jsonStr);
    if (!obj || typeof obj !== 'object' || !obj.cat) return null;
    return obj as SignedConsentPayload;
  } catch {
    return null;
  }
}

/**
 * Issues an integrity-protected, signed consent token using HMAC-SHA256.
 * Contains a cryptographically random unique identifier (jti) distinct from excludeJti.
 */
export function createSignedConsentToken(
  preferences: CookiePreferences,
  overrideSecret?: string,
  customJti?: string,
  excludeJti?: string
): string {
  const secret = getConsentSigningSecret(overrideSecret);
  const nowSec = Math.floor(Date.now() / 1000);
  let jti = customJti || crypto.randomBytes(16).toString('hex');
  if (excludeJti && jti === excludeJti) {
    if (customJti) {
      throw new Error('Replacement consent token must use a distinct jti identifier.');
    }
    do {
      jti = crypto.randomBytes(16).toString('hex');
    } while (jti === excludeJti);
  }

  const payload: SignedConsentPayload = {
    jti,
    v: CURRENT_CONSENT_VERSION,
    pv: CURRENT_LEGAL_POLICY_VERSION,
    cat: {
      necessary: true,
      analytics: Boolean(preferences.analytics),
      advertising: Boolean(preferences.advertising),
    },
    iat: nowSec,
    exp: nowSec + CONSENT_TOKEN_MAX_AGE_SECONDS,
  };

  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
  return `${payloadB64}.${signature}`;
}

/**
 * Records the issuance of an active consent token in the server-side revocation store.
 * Fails closed if the store cannot persist the active token record.
 */
export async function recordConsentTokenIssuance(
  token: string,
  store?: ConsentRevocationStore
): Promise<void> {
  const payload = parseConsentTokenPayload(token);
  if (!payload || !payload.jti) {
    throw new Error('Cannot record consent token issuance: missing or invalid payload.');
  }
  const s = store || getConsentRevocationStore();
  const tokenHash = hashTokenIdentifier(payload.jti);
  await s.recordActiveToken(tokenHash, {
    categories: payload.cat,
    expiresAtSec: payload.exp,
  });
}

async function revokeConsentTokenUnlocked(
  tokenOrJti: string,
  store: ConsentRevocationStore
): Promise<boolean> {
  if (!tokenOrJti || typeof tokenOrJti !== 'string') {
    return false;
  }
  let jti = tokenOrJti.trim();
  if (jti.includes('.')) {
    const payload = parseConsentTokenPayload(jti);
    if (!payload?.jti) {
      return false;
    }
    jti = payload.jti;
  }
  const tokenHash = hashTokenIdentifier(jti);
  return await store.revokeToken(tokenHash);
}

/**
 * Revokes a consent token identifier server-side.
 * Accepts either the full signed token or the raw jti identifier.
 */
export async function revokeConsentToken(
  tokenOrJti: string,
  store?: ConsentRevocationStore
): Promise<boolean> {
  if (!tokenOrJti || typeof tokenOrJti !== 'string') {
    return false;
  }
  const s = store || getConsentRevocationStore();
  return withStoreSerialization(s, async () => await revokeConsentTokenUnlocked(tokenOrJti, s));
}

const storeSerializationLocks = new WeakMap<object, Promise<void>>();
let defaultStoreLock: Promise<void> = Promise.resolve();
let lastMonotonicConsentSeqMs = 0;

function withStoreSerialization<T>(store: ConsentRevocationStore, fn: () => Promise<T>): Promise<T> {
  if (store instanceof SupabaseConsentRevocationStore) {
    const run = defaultStoreLock.then(fn, fn);
    defaultStoreLock = run.then(() => undefined, () => undefined);
    return run;
  }
  const prev = storeSerializationLocks.get(store) || Promise.resolve();
  const run = prev.then(fn, fn);
  storeSerializationLocks.set(
    store,
    run.then(() => undefined, () => undefined)
  );
  return run;
}

function resolvePreferenceSequenceMs(clientSequenceMs?: number): number {
  const now = Date.now();
  if (typeof clientSequenceMs === 'number' && Number.isFinite(clientSequenceMs) && clientSequenceMs > 0) {
    // Clamp client-supplied timestamps to prevent arbitrary future clock poisoning
    const clamped = Math.min(Math.floor(clientSequenceMs), now + 60_000);
    if (clamped > lastMonotonicConsentSeqMs) {
      lastMonotonicConsentSeqMs = clamped;
    }
    return clamped;
  }
  lastMonotonicConsentSeqMs = Math.max(now, lastMonotonicConsentSeqMs + 1);
  return lastMonotonicConsentSeqMs;
}

function verifyTokenHmacForReplacement(token: string, overrideSecret?: string): SignedConsentPayload | null {
  const verification = verifySignedConsentToken(token, overrideSecret);
  if (verification.valid && verification.payload) {
    return verification.payload;
  }
  // Allow revoking legitimately signed but expired tokens; ignore forged/unverified signatures
  if (verification.reason === 'EXPIRED_TOKEN') {
    return parseConsentTokenPayload(token);
  }
  return null;
}

/**
 * Replaces an existing consent token when saving, customizing, rejecting, or updating preferences.
 * Serializes and coordinates replacement transactionally so concurrent updates never leave multiple
 * conflicting analytics tokens active and older requests cannot overwrite newer preferences.
 */
export async function replaceConsentToken(params: {
  categories: CookiePreferences;
  previousToken?: string | null;
  overrideSecret?: string;
  customJti?: string;
  store?: ConsentRevocationStore;
  clientSequenceMs?: number;
}): Promise<{ token: string; previousRevoked: boolean }> {
  const { categories, previousToken, overrideSecret, customJti, store, clientSequenceMs } = params;

  // Fail closed upfront if signing secret is missing or weak
  getConsentSigningSecret(overrideSecret);

  const s = store || getConsentRevocationStore();

  return withStoreSerialization(s, async () => {
    let previousJti: string | undefined;
    let previousTokenHash: string | null = null;

    if (previousToken && typeof previousToken === 'string' && previousToken.trim().length > 0) {
      const prevPayload = verifyTokenHmacForReplacement(previousToken, overrideSecret);
      if (prevPayload?.jti) {
        previousJti = prevPayload.jti;
        previousTokenHash = hashTokenIdentifier(prevPayload.jti);
      }
    }

    const replacementToken = createSignedConsentToken(categories, overrideSecret, customJti, previousJti);
    const replacementPayload = parseConsentTokenPayload(replacementToken);
    if (!replacementPayload?.jti) {
      throw new Error('Failed to generate valid replacement consent token identifier.');
    }

    if (typeof s.replaceTokenAtomically === 'function') {
      const sequenceMs = resolvePreferenceSequenceMs(clientSequenceMs);
      const newTokenHash = hashTokenIdentifier(replacementPayload.jti);
      const result = await s.replaceTokenAtomically({
        previousTokenHash,
        newTokenHash,
        categories: replacementPayload.cat,
        expiresAtSec: replacementPayload.exp,
        preferenceSequenceMs: sequenceMs,
      });

      if (!result || (previousTokenHash && !result.previousRevoked)) {
        throw new Error('Failed to revoke previously issued consent token.');
      }

      if (result.conflict) {
        throw new ConsentPreferenceConflictError();
      }

      return {
        token: replacementToken,
        previousRevoked: Boolean(previousTokenHash),
      };
    }

    // Legacy 3-method store fallback (serialized via outer withStoreSerialization)
    if (previousTokenHash && previousToken) {
      const revoked = await revokeConsentTokenUnlocked(previousToken, s);
      if (!revoked) {
        throw new Error('Failed to revoke previously issued consent token.');
      }
    }

    await recordConsentTokenIssuance(replacementToken, s);

    return {
      token: replacementToken,
      previousRevoked: Boolean(previousTokenHash),
    };
  });
}

/**
 * Verifies a server-issued consent token's HMAC-SHA256 signature and structure.
 * Constant-time signature comparison prevents timing side-channels.
 * Synchronous cryptographic validation check.
 */
export function verifySignedConsentToken(
  token: string | null | undefined,
  overrideSecret?: string
): ConsentTokenVerification {
  if (!token || typeof token !== 'string') {
    return { valid: false, reason: 'MISSING_TOKEN' };
  }

  const parts = token.trim().split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, reason: 'MALFORMED_TOKEN' };
  }

  const [payloadB64, signature] = parts;

  let secret: string;
  try {
    secret = getConsentSigningSecret(overrideSecret);
  } catch (err: any) {
    return { valid: false, reason: 'SIGNING_SECRET_UNCONFIGURED' };
  }

  const expectedSignature = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedSignature);

  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, reason: 'INVALID_SIGNATURE' };
  }

  try {
    const payloadJson = Buffer.from(payloadB64, 'base64url').toString('utf8');
    const payload: SignedConsentPayload = JSON.parse(payloadJson);

    if (!payload || typeof payload !== 'object' || !payload.cat) {
      return { valid: false, reason: 'INVALID_PAYLOAD' };
    }

    if (!payload.jti || typeof payload.jti !== 'string') {
      return { valid: false, reason: 'MISSING_TOKEN_IDENTIFIER' };
    }

    if (payload.v !== CURRENT_CONSENT_VERSION) {
      return { valid: false, reason: 'UNSUPPORTED_CONSENT_VERSION' };
    }

    if (payload.pv !== CURRENT_LEGAL_POLICY_VERSION) {
      return { valid: false, reason: 'UNSUPPORTED_POLICY_VERSION' };
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp < nowSec) {
      return { valid: false, reason: 'EXPIRED_TOKEN' };
    }

    return { valid: true, payload };
  } catch {
    return { valid: false, reason: 'INVALID_JSON_PAYLOAD' };
  }
}

/**
 * Complete server-side verification: verifies BOTH HMAC signature AND active status in revocation store.
 * Rejects expired, revoked, unknown, malformed, or forged tokens.
 * Fails closed if revocation store is unavailable.
 */
export async function verifyServerConsent(
  token: string | null | undefined,
  options?: { overrideSecret?: string; store?: ConsentRevocationStore }
): Promise<ConsentTokenVerification> {
  // 1. Verify cryptographic HMAC signature & structural payload validity
  const cryptoVerification = verifySignedConsentToken(token, options?.overrideSecret);
  if (!cryptoVerification.valid || !cryptoVerification.payload) {
    return cryptoVerification;
  }

  const payload = cryptoVerification.payload;
  const store = options?.store || getConsentRevocationStore();
  const tokenHash = hashTokenIdentifier(payload.jti);

  // 2. Query server-side revocation store (Fail-Closed)
  let record: ConsentTokenRecord;
  try {
    record = await store.getTokenStatus(tokenHash);
  } catch (err: any) {
    // Revocation store outage must FAIL CLOSED: never accept telemetry
    return { valid: false, reason: 'REVOCATION_STORE_UNAVAILABLE' };
  }

  if (!record || record.status === 'not_found') {
    return { valid: false, reason: 'UNKNOWN_TOKEN_IDENTIFIER' };
  }

  if (record.status === 'revoked') {
    return { valid: false, reason: 'REVOKED_TOKEN' };
  }

  if (record.status !== 'active') {
    return { valid: false, reason: 'INACTIVE_TOKEN' };
  }

  // 3. Confirm store expiration alignment
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof record.expiresAtSec === 'number' && record.expiresAtSec < nowSec) {
    return { valid: false, reason: 'EXPIRED_TOKEN' };
  }

  return { valid: true, payload };
}

/**
 * Validates request origin against allowed host whitelist to prevent cross-site consent changes.
 */
export function isAllowedConsentOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) {
    const secFetchSite = req.headers.get('sec-fetch-site');
    if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
      return false;
    }
    return true;
  }

  try {
    const originUrl = new URL(origin);
    const host = req.headers.get('host');
    const allowedHosts = [
      host,
      process.env.NEXT_PUBLIC_SITE_URL ? new URL(process.env.NEXT_PUBLIC_SITE_URL).host : null,
      process.env.NEXT_PUBLIC_APP_URL ? new URL(process.env.NEXT_PUBLIC_APP_URL).host : null,
      'docunexa.pro.et',
      'localhost',
      '127.0.0.1',
    ].filter(Boolean);

    return allowedHosts.some((h) => h === originUrl.host || h === originUrl.hostname);
  } catch {
    return false;
  }
}

/**
 * Evaluates whether an incoming HTTP request carries server-verified active analytics consent.
 * Checks the signed HttpOnly cookie or x-docunexa-consent-token header.
 * Strictly requires HMAC signature validity, active server-side store status, AND cat.analytics === true.
 */
export async function hasServerVerifiedAnalyticsConsent(
  req: { cookies?: any; headers?: any },
  options?: { overrideSecret?: string; store?: ConsentRevocationStore }
): Promise<boolean> {
  const cookieValue = typeof req.cookies?.get === 'function'
    ? req.cookies.get(VERIFIED_CONSENT_COOKIE)?.value
    : undefined;

  const headerValue = typeof req.headers?.get === 'function'
    ? req.headers.get(CONSENT_TOKEN_HEADER)
    : undefined;

  const token = cookieValue || headerValue;
  if (!token) return false;

  const verification = await verifyServerConsent(token, options);
  return verification.valid && verification.payload?.cat?.analytics === true;
}
