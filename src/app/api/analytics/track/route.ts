import { NextRequest, NextResponse } from 'next/server';
import { recordAnalyticsEvent } from '@/lib/analytics/tracker';
import { getClientIp } from '@/lib/security/rateLimit';
import { getCurrentProfile } from '@/lib/supabase/server';
import {
  verifyServerConsent,
  VERIFIED_CONSENT_COOKIE,
  CONSENT_TOKEN_HEADER,
} from '@/lib/consent/serverConsent';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    // 1. Server-Side Consent Verification (Fail-Closed: Strictly require valid server-signed AND active server-side consent token)
    const verifiedCookie = req.cookies.get(VERIFIED_CONSENT_COOKIE)?.value;
    const tokenHeader = req.headers.get(CONSENT_TOKEN_HEADER);
    const legacyHeader = req.headers.get('x-docunexa-consent');
    const legacyCookie = req.cookies.get('docunexa_consent')?.value;

    // Retrieve candidate token from HttpOnly cookie or token header or legacy header
    const candidateToken = verifiedCookie || tokenHeader || legacyHeader || legacyCookie;

    let hasAnalyticsConsent = false;
    if (candidateToken) {
      const verification = await verifyServerConsent(candidateToken);
      if (verification.valid && verification.payload?.cat?.analytics === true) {
        hasAnalyticsConsent = true;
      }
    }

    if (!hasAnalyticsConsent) {
      return NextResponse.json(
        { success: false, ignored: true, reason: 'ANALYTICS_CONSENT_REQUIRED' },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const rawPath = typeof body?.path === 'string' ? body.path : '/';

    // Disallow tracking internal admin paths to keep public metrics pure
    if (rawPath.startsWith('/admin') || rawPath.startsWith('/api')) {
      return NextResponse.json({ success: true, ignored: true });
    }

    const countryCode =
      req.headers.get('x-vercel-ip-country') ||
      (req as any).geo?.country ||
      req.headers.get('cf-ipcountry') ||
      req.headers.get('x-country-code') ||
      req.headers.get('x-country') ||
      null;

    const ip = getClientIp(req);
    const profile = await getCurrentProfile().catch(() => null);

    await recordAnalyticsEvent({
      eventType: 'pageview',
      path: rawPath,
      countryCode,
      ip,
      userId: profile?.id || null,
    });

    return NextResponse.json({ success: true });
  } catch {
    // Analytics tracking must fail silently and never disrupt client experience
    return NextResponse.json({ success: false }, { status: 200 });
  }
}
