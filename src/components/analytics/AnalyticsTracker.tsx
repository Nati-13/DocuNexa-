'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { hasConsentFor, onConsentChange, getClientConsentToken } from '@/lib/consent/cookieConsent';

export function AnalyticsTracker() {
  const pathname = usePathname();
  const lastTrackedPath = useRef<string | null>(null);
  const [hasAnalyticsConsent, setHasAnalyticsConsent] = useState(() => hasConsentFor('analytics'));

  useEffect(() => {
    setHasAnalyticsConsent(hasConsentFor('analytics'));
    const unsubscribe = onConsentChange((consent) => {
      setHasAnalyticsConsent(Boolean(consent?.categories.analytics));
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    // Default-Deny: Never record analytics events without affirmative user consent
    if (!hasAnalyticsConsent) return;
    if (!pathname || pathname === lastTrackedPath.current) return;
    if (pathname.startsWith('/admin') || pathname.startsWith('/api')) return;

    lastTrackedPath.current = pathname;

    try {
      const consentToken = getClientConsentToken();
      fetch('/api/analytics/track', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-docunexa-consent': consentToken || '',
        },
        credentials: 'same-origin',
        body: JSON.stringify({ path: pathname }),
        keepalive: true,
      }).catch(() => {
        // Silent failure for analytics
      });
    } catch {
      // Ignored
    }
  }, [pathname, hasAnalyticsConsent]);

  return null;
}
