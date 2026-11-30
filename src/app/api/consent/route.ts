import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import {
  replaceConsentToken,
  revokeConsentToken,
  parseConsentTokenPayload,
  isAllowedConsentOrigin,
  ConsentPreferenceConflictError,
  VERIFIED_CONSENT_COOKIE,
  CONSENT_TOKEN_HEADER,
  CONSENT_TOKEN_MAX_AGE_SECONDS,
} from '@/lib/consent/serverConsent';
import { CookiePreferences, DEFAULT_PREFERENCES } from '@/lib/consent/cookieConsent';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const requestId = crypto.randomUUID();
  // 1. Origin validation & anti-CSRF guard
  if (!isAllowedConsentOrigin(req)) {
    return NextResponse.json(
      {
        error: 'Untrusted origin. Cross-origin consent changes are forbidden.',
        errorCode: 'CONSENT_UNTRUSTED_ORIGIN',
        requestId,
      },
      { status: 403, headers: { 'X-Request-Id': requestId } }
    );
  }

  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      {
        error: 'Invalid JSON payload in request body.',
        errorCode: 'CONSENT_INVALID_JSON',
        requestId,
      },
      { status: 400, headers: { 'X-Request-Id': requestId } }
    );
  }

  const action = body?.action === 'withdraw' ? 'withdraw' : 'save';

  // 2. Handle Consent Withdrawal with immediate server-side revocation
  if (action === 'withdraw') {
    const cookieToken = req.cookies.get(VERIFIED_CONSENT_COOKIE)?.value;
    const headerToken = req.headers.get(CONSENT_TOKEN_HEADER);
    const bodyToken = typeof body?.token === 'string' ? body.token : undefined;
    const tokenToRevoke = cookieToken || headerToken || bodyToken;

    if (tokenToRevoke) {
      try {
        const parsed = parseConsentTokenPayload(tokenToRevoke);
        const revoked = await revokeConsentToken(tokenToRevoke);
        if (parsed?.jti && !revoked) {
          console.error('[api/consent] Failed to revoke consent record', {
            requestId,
            action: 'withdraw',
            operation: 'revokeConsentToken',
            errorCategory: 'REVOCATION_FAILED',
          });
          return NextResponse.json(
            {
              error: 'Consent service is temporarily unavailable.',
              errorCode: 'CONSENT_REVOKE_UNAVAILABLE',
              requestId,
            },
            { status: 503, headers: { 'X-Request-Id': requestId } }
          );
        }
      } catch {
        console.error('[api/consent] Exception during consent revocation', {
          requestId,
          action: 'withdraw',
          operation: 'revokeConsentToken',
          errorCategory: 'REVOCATION_EXCEPTION',
        });
        return NextResponse.json(
          {
            error: 'Consent service is temporarily unavailable.',
            errorCode: 'CONSENT_REVOKE_UNAVAILABLE',
            requestId,
          },
          { status: 503, headers: { 'X-Request-Id': requestId } }
        );
      }
    }

    const response = NextResponse.json(
      { success: true, withdrawn: true, requestId },
      { headers: { 'X-Request-Id': requestId } }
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

  // 3. Handle Consent Saving / Replacement: revoke previous HttpOnly cookie token first
  const rawCategories = body?.categories || DEFAULT_PREFERENCES;
  const categories: CookiePreferences = {
    necessary: true,
    analytics: Boolean(rawCategories.analytics),
    advertising: Boolean(rawCategories.advertising),
  };

  const previousCookieToken = req.cookies.get(VERIFIED_CONSENT_COOKIE)?.value;
  const clientSequenceMs =
    typeof body?.clientUpdatedAt === 'number' && Number.isFinite(body.clientUpdatedAt)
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
        token,
        categories,
        previousRevoked,
        requestId,
      },
      { headers: { 'X-Request-Id': requestId } }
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
      return NextResponse.json(
        {
          error: 'Consent preference conflict detected. Please refresh and try again.',
          errorCode: 'CONSENT_PREFERENCE_CONFLICT',
          conflict: true,
          requestId,
        },
        { status: 409, headers: { 'X-Request-Id': requestId } }
      );
    }
    const errorCode =
      typeof err?.message === 'string' && err.message.includes('CONSENT_SIGNING_SECRET')
        ? 'CONSENT_SIGNING_UNAVAILABLE'
        : 'CONSENT_SERVICE_UNAVAILABLE';
    console.error('[api/consent] Failed to issue consent token', { requestId, action, errorCode });
    return NextResponse.json(
      {
        error: 'Consent service is temporarily unavailable.',
        errorCode,
        requestId,
      },
      { status: 503, headers: { 'X-Request-Id': requestId } }
    );
  }
}
