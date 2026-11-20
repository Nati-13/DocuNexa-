import { NextResponse } from 'next/server';
import { getClientIp, hashClientIdentifier, isRateLimited } from './rateLimit';

export interface GuardOptions {
  allowedMethods?: string[];
  maxBodyBytes?: number;
  rateLimitAction?: string;
  maxRequests?: number;
  windowSeconds?: number;
  failClosedOnUnavailable?: boolean;
}

const DEFAULT_MAX_BODY_BYTES = 64 * 1024; // 64 KB

/**
 * Standard security guard for Next.js Route Handlers.
 * Enforces:
 * 1. Allowed HTTP methods
 * 2. Content-Length preliminary check
 * 3. Abuse prevention & rate limiting (IP-based, excluding User-Agent)
 * 4. Automatic Request-ID attachment
 * 5. Private, non-cacheable security response headers
 */
export async function guardApiRequest(
  req: Request,
  options: GuardOptions = {}
): Promise<{
  errorResponse: NextResponse | null;
  requestId: string;
}> {
  const requestId = req.headers.get('x-request-id') || crypto.randomUUID();

  // 1. Method verification
  const allowed = options.allowedMethods || ['POST'];
  if (!allowed.includes(req.method)) {
    return {
      errorResponse: NextResponse.json(
        { error: `Method ${req.method} not allowed.` },
        {
          status: 405,
          headers: {
            Allow: allowed.join(', '),
            'x-request-id': requestId,
            'Cache-Control': 'no-store, max-age=0',
          },
        }
      ),
      requestId,
    };
  }

  // 2. Preliminary Content-Length check (fast path)
  const contentLength = req.headers.get('content-length');
  const maxBytes = options.maxBodyBytes || DEFAULT_MAX_BODY_BYTES;
  if (contentLength) {
    const parsedLength = parseInt(contentLength, 10);
    if (!isNaN(parsedLength) && parsedLength > maxBytes) {
      return {
        errorResponse: NextResponse.json(
          {
            error: 'Payload too large.',
            message: `Request body exceeds maximum allowed limit of ${maxBytes} bytes.`,
          },
          {
            status: 413,
            headers: {
              'x-request-id': requestId,
              'Cache-Control': 'no-store, max-age=0',
            },
          }
        ),
        requestId,
      };
    }
  }

  // 3. Rate limiting check (Keyed on IP and Action; User-Agent is excluded)
  if (options.rateLimitAction) {
    const ip = getClientIp(req);
    const key = hashClientIdentifier(ip, options.rateLimitAction);
    const maxReqs = options.maxRequests || 20;
    const windowSecs = options.windowSeconds || 60;

    const limitStatus = await isRateLimited(key, maxReqs, windowSecs, {
      failClosedOnUnavailable: options.failClosedOnUnavailable,
    });

    if (limitStatus.serviceUnavailable) {
      return {
        errorResponse: NextResponse.json(
          {
            error: 'RATE_LIMIT_UNAVAILABLE',
            message: 'Rate limit service is temporarily unavailable. Please try again shortly.',
          },
          {
            status: 503,
            headers: {
              'Retry-After': '5',
              'x-request-id': requestId,
              'Cache-Control': 'no-store, max-age=0',
            },
          }
        ),
        requestId,
      };
    }

    if (limitStatus.limited) {
      return {
        errorResponse: NextResponse.json(
          {
            error: 'Too many requests. Please slow down and try again later.',
            retryAfter: limitStatus.resetInSeconds,
          },
          {
            status: 429,
            headers: {
              'Retry-After': limitStatus.resetInSeconds.toString(),
              'x-request-id': requestId,
              'Cache-Control': 'no-store, max-age=0',
            },
          }
        ),
        requestId,
      };
    }
  }

  return {
    errorResponse: null,
    requestId,
  };
}

export interface BoundedBodyResult {
  rawText: string | null;
  byteLength: number;
  errorResponse: NextResponse | null;
}

/**
 * Genuinely bounds incoming request-body reading against actual received bytes.
 * Handles missing or misleading Content-Length headers and streamed/chunked delivery.
 * Immediately cancels the stream reader upon exceeding maxBytes to prevent memory exhaustion.
 */
export async function readBoundedBody(
  req: Request,
  maxBytes: number,
  requestId: string
): Promise<BoundedBodyResult> {
  // 1. Fast check: declared Content-Length
  const contentLength = req.headers.get('content-length');
  if (contentLength) {
    const declared = parseInt(contentLength, 10);
    if (!isNaN(declared) && declared > maxBytes) {
      return {
        rawText: null,
        byteLength: declared,
        errorResponse: NextResponse.json(
          {
            error: 'Payload too large.',
            message: `Request body exceeds maximum allowed limit of ${maxBytes} bytes.`,
          },
          {
            status: 413,
            headers: {
              'x-request-id': requestId,
              'Cache-Control': 'no-store, max-age=0',
            },
          }
        ),
      };
    }
  }

  // 2. Stream-based bounded reading
  if (req.body) {
    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            // Cancel stream immediately
            try {
              await reader.cancel('Payload too large');
            } catch {
              // Ignore cancellation errors
            }

            return {
              rawText: null,
              byteLength: totalBytes,
              errorResponse: NextResponse.json(
                {
                  error: 'Payload too large.',
                  message: `Request body exceeds maximum allowed limit of ${maxBytes} bytes.`,
                },
                {
                  status: 413,
                  headers: {
                    'x-request-id': requestId,
                    'Cache-Control': 'no-store, max-age=0',
                  },
                }
              ),
            };
          }
          chunks.push(value);
        }
      }
    } catch (err: any) {
      if (totalBytes > maxBytes) {
        return {
          rawText: null,
          byteLength: totalBytes,
          errorResponse: NextResponse.json(
            {
              error: 'Payload too large.',
              message: `Request body exceeds maximum allowed limit of ${maxBytes} bytes.`,
            },
            {
              status: 413,
              headers: {
                'x-request-id': requestId,
                'Cache-Control': 'no-store, max-age=0',
              },
            }
          ),
        };
      }
      throw err;
    }

    const buffer = Buffer.concat(chunks);
    return {
      rawText: buffer.toString('utf8'),
      byteLength: totalBytes,
      errorResponse: null,
    };
  }

  // 3. Fallback when req.body stream is unavailable (e.g. some mock environments)
  let text = '';
  try {
    text = await req.text();
  } catch {
    text = '';
  }

  const actualBytes = Buffer.byteLength(text, 'utf8');
  if (actualBytes > maxBytes) {
    return {
      rawText: null,
      byteLength: actualBytes,
      errorResponse: NextResponse.json(
        {
          error: 'Payload too large.',
          message: `Request body exceeds maximum allowed limit of ${maxBytes} bytes.`,
        },
        {
          status: 413,
          headers: {
            'x-request-id': requestId,
            'Cache-Control': 'no-store, max-age=0',
          },
        }
      ),
    };
  }

  return {
    rawText: text,
    byteLength: actualBytes,
    errorResponse: null,
  };
}

/**
 * Safely reads and parses JSON from a request body with strict bounded byte limits.
 * Enforces size limit before JSON.parse to prevent Denial-of-Service via huge payloads.
 */
export async function readBoundedJson<T = any>(
  req: Request,
  maxBytes: number,
  requestId: string
): Promise<{ data: T | null; errorResponse: NextResponse | null }> {
  const bounded = await readBoundedBody(req, maxBytes, requestId);
  if (bounded.errorResponse) {
    return { data: null, errorResponse: bounded.errorResponse };
  }

  const raw = bounded.rawText?.trim() || '';
  if (!raw) {
    return {
      data: null,
      errorResponse: NextResponse.json(
        { success: false, error: 'EMPTY_INSTRUCTION', message: 'Instruction string is required.' },
        {
          status: 400,
          headers: {
            'x-request-id': requestId,
            'Cache-Control': 'no-store, max-age=0',
          },
        }
      ),
    };
  }

  try {
    const data = JSON.parse(raw);
    return { data, errorResponse: null };
  } catch {
    return {
      data: null,
      errorResponse: NextResponse.json(
        { success: false, error: 'INVALID_JSON', message: 'Malformed JSON payload.' },
        {
          status: 400,
          headers: {
            'x-request-id': requestId,
            'Cache-Control': 'no-store, max-age=0',
          },
        }
      ),
    };
  }
}

/**
 * Helper to construct standardized secure JSON responses with security headers and request-id.
 */
export function secureJsonResponse(
  data: any,
  init?: ResponseInit,
  requestId?: string
): NextResponse {
  const headers = new Headers(init?.headers);
  if (requestId) {
    headers.set('x-request-id', requestId);
  }
  headers.set('Cache-Control', 'private, no-cache, no-store, max-age=0, must-revalidate');
  return NextResponse.json(data, { ...init, headers });
}
