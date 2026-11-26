import { NextRequest, NextResponse } from 'next/server';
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
  // 1. Origin validation & anti-CSRF guard
  if (!isAllowedConsentOrigin(req)) {
    return NextResponse.json(
      { error: 'Untrusted origin. Cross-origin consent changes are forbidden.' },
      { status: 403 }
    );
  }

  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload in request body.' }, { status: 400 });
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
          return NextResponse.json(
            { error: 'Failed to revoke consent record on server.' },
            { status: 500 }
          );
        }
      } catch (err: any) {
        return NextResponse.json(
          { error: 'Failed to revoke consent record on server.' },
          { status: 500 }
        );
      }
    }

    const response = NextResponse.json({ success: true, withdrawn: true });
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

    const response = NextResponse.json({
      success: true,
      token,
      categories,
      previousRevoked,
    });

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
        { error: err.message, conflict: true },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: err.message || 'Failed to issue signed consent token.' },
      { status: 500 }
    );
  }
}
