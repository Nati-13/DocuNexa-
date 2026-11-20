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
 * Extracts client IP safely using trusted reverse-proxy headers set by hosting platforms.
 * Prioritizes platform-set headers (x-vercel-ip, x-real-ip) over client-manipulable forwarded headers.
 */
export function getClientIp(req: Request): string {
  // 1. Edge platform-verified headers (cannot be forged by external clients through Vercel Edge)
  const vercelIp = req.headers.get('x-vercel-ip')?.trim();
  if (vercelIp) return vercelIp;

  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;

  const cfIp = req.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;

  // 2. Fallback to x-forwarded-for (first hop)
  const forwardedFor = req.headers.get('x-forwarded-for');
  if (forwardedFor) {
    const parts = forwardedFor.split(',').map((p) => p.trim()).filter(Boolean);
    if (parts.length > 0) {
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
 * Resets in-memory rate limit records (used in test suites).
 */
export function resetInMemoryRateLimits(): void {
  memoryRateLimits.clear();
}
