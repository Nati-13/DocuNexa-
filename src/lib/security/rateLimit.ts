import crypto from 'crypto';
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
 * Validates whether a string is a well-formed IPv4 or IPv6 address.
 */
function isValidIp(ip: string): boolean {
  if (!ip || ip.length > 45) return false;
  // IPv4 validation: 4 octets 0-255
  const ipv4Match = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    return ipv4Match.slice(1).every((oct) => {
      const num = parseInt(oct, 10);
      return num >= 0 && num <= 255 && oct === num.toString();
    });
  }
  // IPv6 validation: hex groups separated by colons
  if (ip.includes(':') && /^[0-9a-fA-F:]+$/.test(ip)) {
    return true;
  }
  return false;
}

/**
 * Extracts client IP safely using trusted reverse-proxy headers set by hosting platforms.
 * Prioritizes Vercel's documented `x-real-ip` header as the primary trusted client IP source.
 * Does not trust arbitrary client-controlled forwarding headers (x-forwarded-for, x-vercel-ip).
 * If a trusted client IP cannot be established in production, fails safely by mapping to a
 * shared restricted identity ('0.0.0.0') to prevent rate-limit evasion.
 */
export function getClientIp(req: Request): string {
  // 1. Primary trusted header: Vercel's documented x-real-ip
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp && isValidIp(realIp)) {
    return realIp;
  }

  // 2. Secondary platform header: Cloudflare connecting IP
  const cfIp = req.headers.get('cf-connecting-ip')?.trim();
  if (cfIp && isValidIp(cfIp)) {
    return cfIp;
  }

  // 3. Fallback for development and test environments only
  const isProd = process.env.NODE_ENV === 'production' && process.env.DOCUNEXA_TEST_ENV !== 'true';
  if (!isProd) {
    const forwardedFor = req.headers.get('x-forwarded-for');
    if (forwardedFor) {
      const parts = forwardedFor.split(',').map((p) => p.trim()).filter(Boolean);
      if (parts.length > 0 && isValidIp(parts[0])) {
        return parts[0];
      }
    }
    return '127.0.0.1';
  }

  // 4. In production without trusted platform headers: fail safely by assigning to a single shared bucket
  return '0.0.0.0';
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
 * Resets in-memory rate limit records (used in test suites).
 */
export function resetInMemoryRateLimits(): void {
  memoryRateLimits.clear();
}
