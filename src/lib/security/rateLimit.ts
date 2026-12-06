import crypto from 'crypto';
import { isIP } from 'net';
import { createAdminSupabaseClient } from '@/lib/supabase/server';

interface InMemoryBucket {
  count: number;
  resetAt: number;
}

// Fallback in-memory cache for ultra-fast local checks or database-failover
const memoryRateLimits = new Map<string, InMemoryBucket>();

// Clean up expired in-memory buckets periodically
if (typeof setInterval !== 'undefined') {
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, val] of memoryRateLimits.entries()) {
      if (val.resetAt < now) {
        memoryRateLimits.delete(key);
      }
    }
  }, 60000);
  if (timer.unref) {
    timer.unref();
  }
}

/**
 * Generates a privacy-preserving one-way hash of client identifier without storing raw IP.
 * Security Note: User-Agent is deliberately EXCLUDED from the hash so rotating User-Agent
 * cannot bypass rate limits.
 */
export function hashClientIdentifier(ip: string, actionOrUserAgent: string, maybeAction?: string): string {
  // Support both (ip, action) and legacy (ip, userAgent, action) signatures without hashing userAgent
  const action = maybeAction !== undefined ? maybeAction : actionOrUserAgent;
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || 'docunexa-rl-salt';
  return crypto
    .createHash('sha256')
    .update(`${ip}:${action}:${secret}`)
    .digest('hex')
    .slice(0, 32);
}

/**
 * Validates whether a string is a strictly well-formed IPv4 or IPv6 address.
 * Uses Node.js standard library isIP to ensure RFC compliance and reject
 * malformed strings, arbitrary colons, out-of-range octets, brackets, ports, and masks.
 */
export function isValidIp(ip: string | null | undefined): boolean {
  if (!ip || typeof ip !== 'string' || ip.length > 45) return false;
  const trimmed = ip.trim();
  // Reject port suffixes, brackets, or CIDR notation
  if (trimmed.includes('/') || trimmed.includes('[') || trimmed.includes(']')) return false;
  return isIP(trimmed) !== 0;
}

/**
 * Returns true only if Cloudflare trusted-proxy mode has been explicitly configured.
 * Disabled by default. Only enabled when DOCUNEXA_TRUSTED_PROXY === 'cloudflare'
 * or DOCUNEXA_TRUST_CLOUDFLARE_PROXY === 'true'.
 */
export function isCloudflareProxyTrusted(): boolean {
  return (
    process.env.DOCUNEXA_TRUSTED_PROXY === 'cloudflare' ||
    process.env.DOCUNEXA_TRUST_CLOUDFLARE_PROXY === 'true'
  );
}

/**
 * Extracts client IP safely using trusted reverse-proxy headers.
 * The application is deployed on Vercel: Vercel's documented `x-real-ip` is the primary trusted client IP.
 *
 * Security rules:
 * 1. Cloudflare's `cf-connecting-ip` is ONLY trusted when explicitly enabled via configuration
 *    (DOCUNEXA_TRUSTED_PROXY='cloudflare' or DOCUNEXA_TRUST_CLOUDFLARE_PROXY='true').
 *    It is NEVER trusted unconditionally by default.
 * 2. `x-forwarded-for` and `x-vercel-ip` are client-spoofable and are NEVER trusted in production.
 * 3. In production, if `x-real-ip` is missing or invalid (and Cloudflare proxy mode is not enabled),
 *    the client is mapped to a shared restricted identity ('0.0.0.0') to prevent rate-limit evasion.
 * 4. In non-production environments (development/offline test), fallback to x-forwarded-for or '127.0.0.1' is permitted.
 */
export function getClientIp(req: Request): string {
  // 1. If trusted proxy mode is explicitly configured for Cloudflare, verify and accept cf-connecting-ip
  if (isCloudflareProxyTrusted()) {
    const cfIp = req.headers.get('cf-connecting-ip')?.trim();
    if (isValidIp(cfIp)) {
      return cfIp!;
    }
  }

  // 2. Primary trusted platform header: Vercel documented x-real-ip
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (isValidIp(realIp)) {
    return realIp!;
  }

  // 3. In production, never trust client-forged headers (x-forwarded-for, x-vercel-ip, cf-connecting-ip).
  // Fail safely to a shared restricted identity ('0.0.0.0') so all unverified callers share a single rate-limit quota.
  const isProd = process.env.NODE_ENV === 'production' && process.env.DOCUNEXA_TEST_ENV !== 'true';
  if (isProd) {
    return '0.0.0.0';
  }

  // 4. Non-production (local development / offline test) fallback only
  const forwardedFor = req.headers.get('x-forwarded-for');
  if (forwardedFor) {
    const parts = forwardedFor.split(',').map((p) => p.trim()).filter(Boolean);
    if (parts.length > 0 && isValidIp(parts[0])) {
      return parts[0];
    }
  }

  return '127.0.0.1';
}

export interface RateLimitOptions {
  failClosedOnUnavailable?: boolean;
}

export interface RateLimitResult {
  limited: boolean;
  remaining: number;
  resetInSeconds: number;
  serviceUnavailable?: boolean;
}

/**
 * Serverless-compatible rate limiter.
 * Checks PostgreSQL rate_limits table via atomic RPC check_rate_limit.
 * In strict production mode, when failClosedOnUnavailable is requested,
 * it fails closed if the persistent store is unreachable.
 */
export async function isRateLimited(
  key: string,
  maxRequests: number,
  windowSeconds: number,
  options?: RateLimitOptions
): Promise<RateLimitResult> {
  const now = Date.now();

  // Offline test isolation: use fast in-memory rate limiting without hitting DB
  if (process.env.DOCUNEXA_TEST_ENV === 'true') {
    return checkInMemoryBucket(key, maxRequests, windowSeconds, now);
  }

  let dbSucceeded = false;
  try {
    const admin = createAdminSupabaseClient();
    const { data: allowed, error } = await (admin as any).rpc('check_rate_limit', {
      p_key: key,
      p_max_requests: maxRequests,
      p_window_seconds: windowSeconds,
    });

    if (!error && typeof allowed === 'boolean') {
      dbSucceeded = true;
      return {
        limited: !allowed,
        remaining: allowed ? maxRequests - 1 : 0,
        resetInSeconds: windowSeconds,
      };
    }
  } catch (err) {
    // Persistent store check failed
  }

  // If persistent limiter is unavailable
  if (!dbSucceeded) {
    if (options?.failClosedOnUnavailable) {
      return {
        limited: true,
        remaining: 0,
        resetInSeconds: windowSeconds,
        serviceUnavailable: true,
      };
    }
  }

  // Fallback to in-memory bucket
  return checkInMemoryBucket(key, maxRequests, windowSeconds, now);
}

function checkInMemoryBucket(
  key: string,
  maxRequests: number,
  windowSeconds: number,
  now: number
): RateLimitResult {
  const record = memoryRateLimits.get(key);
  if (!record || record.resetAt < now) {
    memoryRateLimits.set(key, {
      count: 1,
      resetAt: now + windowSeconds * 1000,
    });
    return { limited: false, remaining: maxRequests - 1, resetInSeconds: windowSeconds };
  }

  if (record.count >= maxRequests) {
    const remainingSeconds = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
    return { limited: true, remaining: 0, resetInSeconds: remainingSeconds };
  }

  record.count += 1;
  const remainingSeconds = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
  return {
    limited: false,
    remaining: Math.max(0, maxRequests - record.count),
    resetInSeconds: remainingSeconds,
  };
}


/**
 * Reads an in-process bucket for isolated tests and local preview diagnostics.
 * Production usage snapshots must come from the persistent rate_limits table.
 */
export function readInMemoryRateLimitBucket(key: string): { count: number; resetAt: number } | null {
  const record = memoryRateLimits.get(key);
  if (!record || record.resetAt <= Date.now()) return null;
  return { count: record.count, resetAt: record.resetAt };
}

/**
 * Resets in-memory rate limit records (used in test suites).
 */
export function resetInMemoryRateLimits(): void {
  memoryRateLimits.clear();
}
