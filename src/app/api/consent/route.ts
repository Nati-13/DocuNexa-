import { NextRequest, NextResponse } from 'next/server';
import {
  replaceConsentToken,
  revokeConsentToken,
  verifySignedConsentToken,
  ConsentPreferenceConflictError,
  VERIFIED_CONSENT_COOKIE,
  CONSENT_TOKEN_MAX_AGE_SECONDS,
} from '@/lib/consent/serverConsent';
import { CookiePreferences, DEFAULT_PREFERENCES } from '@/lib/consent/cookieConsent';
import { guardApiRequest, readBoundedBody } from '@/lib/security/apiGuard';

export const dynamic = 'force-dynamic';

const MAX_CONSENT_BODY_BYTES = 4 * 1024;

/**
 * Consent mutations are browser-originated same-origin POSTs. An absent Origin
 * header is not treated as proof of trust: command-line clients and other
 * non-browser callers can omit both Origin and Fetch Metadata headers.
 */
function isAllowedConsentRequestOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return false;

  try {
    const parsedOrigin = new URL(origin).origin;
    const requestOrigin = new URL(req.url).origin;
    const allowedOrigins = new Set<string>([
      requestOrigin,
      'https://docunexa.pro.et',
    ]);

    for (const configuredUrl of [
      process.env.NEXT_PUBLIC_SITE_URL,
      process.env.NEXT_PUBLIC_APP_URL,
    ]) {
      if (!configuredUrl) continue;
      try {
        allowedOrigins.add(new URL(configuredUrl).origin);
      } catch {
        // Ignore malformed optional configuration; the request origin and
        // canonical production origin remain the only other trusted origins.
      }
    }

    return allowedOrigins.has(parsedOrigin);
  } catch {
    return false;
  }
}

function consentError(
  error: string,
  errorCode: string,
  requestId: string,
  status: number,
  extra: Record<string, unknown> = {}
): NextResponse {
  return NextResponse.json(
    { error, errorCode, requestId, ...extra },
    {
      status,
      headers: {
        'X-Request-Id': requestId,
        'Cache-Control': 'no-store, max-age=0',
      },
    }
  );
}

export async function POST(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: MAX_CONSENT_BODY_BYTES,
    rateLimitAction: 'consent-api',
    maxRequests: 20,
    windowSeconds: 60,
    failClosedOnUnavailable: true,
  });
  if (errorResponse) return errorResponse;

  // Origin is a CSRF signal, not authentication. Require the browser-provided
  // same-origin value and never treat missing browser metadata as trusted.
  if (!isAllowedConsentRequestOrigin(req)) {
    return consentError(
      'Untrusted or missing request origin.',
      'CONSENT_UNTRUSTED_ORIGIN',
      requestId,
      403
    );
  }

  // Enforce the actual streamed body size, even when Content-Length is missing
  // or incorrect. Keep JSON parsing behind this limit.
  const boundedBody = await readBoundedBody(req, MAX_CONSENT_BODY_BYTES, requestId);
  if (boundedBody.errorResponse) return boundedBody.errorResponse;

  let body: Record<string, any>;
  try {
    const parsed = JSON.parse(boundedBody.rawText || '');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Consent payload must be a JSON object.');
    }
    body = parsed as Record<string, any>;
  } catch {
    return consentError(
      'Invalid JSON payload in request body.',
      'CONSENT_INVALID_JSON',
      requestId,
      400
    );
  }

  const action = body.action === 'withdraw' ? 'withdraw' : 'save';

  // Withdraw only the server-issued HttpOnly cookie. Never accept a caller-
  // supplied header/body token or raw JTI as authority to write revocation
  // tombstones. Verify the HMAC before extracting the identifier. An expired
  // but correctly signed token is still eligible for revocation.
  if (action === 'withdraw') {
    const cookieToken = req.cookies.get(VERIFIED_CONSENT_COOKIE)?.value;

    if (cookieToken) {
      const verification = verifySignedConsentToken(cookieToken);
      if (verification.reason === 'SIGNING_SECRET_UNCONFIGURED') {
        return consentError(
          'Consent service is temporarily unavailable.',
          'CONSENT_SIGNING_UNAVAILABLE',
          requestId,
          503
        );
      }

      const signatureVerified =
        verification.valid || verification.reason === 'EXPIRED_TOKEN';

      if (signatureVerified) {
        try {
          const revoked = await revokeConsentToken(cookieToken);
          if (!revoked) {
            console.error('[api/consent] Failed to revoke verified consent record', {
              requestId,
              action: 'withdraw',
              operation: 'revokeConsentToken',
              errorCategory: 'REVOCATION_FAILED',
            });
            return consentError(
              'Consent service is temporarily unavailable.',
              'CONSENT_REVOKE_UNAVAILABLE',
              requestId,
              503
            );
          }
        } catch {
          console.error('[api/consent] Exception during verified consent revocation', {
            requestId,
            action: 'withdraw',
            operation: 'revokeConsentToken',
            errorCategory: 'REVOCATION_EXCEPTION',
          });
          return consentError(
            'Consent service is temporarily unavailable.',
            'CONSENT_REVOKE_UNAVAILABLE',
            requestId,
            503
          );
        }
      }
      // Invalid or forged cookies are not allowed to trigger any database
      // writes. Clearing them is safe because they are not server-verified.
    }

    const response = NextResponse.json(
      { success: true, withdrawn: true, requestId },
      {
        headers: {
          'X-Request-Id': requestId,
          'Cache-Control': 'no-store, max-age=0',
        },
      }
    );
    response.cookies.set(VERIFIED_CONSENT_COOKIE, '', {
      path: '/',
      maxAge: 0,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
    });
    return response;
  }

  // Handle consent saving/replacement. Only the existing HttpOnly cookie can
  // identify a previous server-issued token; clientUpdatedAt is advisory and
  // is clamped by the server-side replacement helper.
  const rawCategories = body.categories || DEFAULT_PREFERENCES;
  const categories: CookiePreferences = {
    necessary: true,
    analytics: Boolean(rawCategories.analytics),
    advertising: Boolean(rawCategories.advertising),
  };

  const previousCookieToken = req.cookies.get(VERIFIED_CONSENT_COOKIE)?.value;
  const clientSequenceMs =
    typeof body.clientUpdatedAt === 'number' && Number.isFinite(body.clientUpdatedAt)
      ? body.clientUpdatedAt
      : undefined;

  try {
    const { token, previousRevoked } = await replaceConsentToken({
      categories,
      previousToken: previousCookieToken,
      clientSequenceMs,
    });

    const response = NextResponse.json(
      {
        success: true,
        categories,
        previousRevoked,
        requestId,
      },
      {
        headers: {
          'X-Request-Id': requestId,
          'Cache-Control': 'no-store, max-age=0',
        },
      }
    );

    response.cookies.set(VERIFIED_CONSENT_COOKIE, token, {
      path: '/',
      maxAge: CONSENT_TOKEN_MAX_AGE_SECONDS,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
    });

    return response;
  } catch (err: any) {
    if (err instanceof ConsentPreferenceConflictError || err?.statusCode === 409) {
      return consentError(
        'Consent preference conflict detected. Please refresh and try again.',
        'CONSENT_PREFERENCE_CONFLICT',
        requestId,
        409,
        { conflict: true }
      );
    }
    const errorCode =
      typeof err?.message === 'string' && err.message.includes('CONSENT_SIGNING_SECRET')
        ? 'CONSENT_SIGNING_UNAVAILABLE'
        : 'CONSENT_SERVICE_UNAVAILABLE';
    console.error('[api/consent] Failed to issue consent token', {
      requestId,
      action,
      errorCode,
    });
    return consentError(
      'Consent service is temporarily unavailable.',
      errorCode,
      requestId,
      503
    );
  }
}
