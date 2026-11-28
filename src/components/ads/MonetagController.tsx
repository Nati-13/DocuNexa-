'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { isRouteExcludedFromAds } from './MonetagZone';
import { isUserAdFree } from '@/lib/planCatalog';
import { hasConsentFor, onConsentChange } from '@/lib/consent/cookieConsent';

/**
 * Known domains and signatures used by Monetag service worker registrations.
 */
export const KNOWN_MONETAG_HOSTS = ['3nbf4.com', 'quge5.com', 'al5sm.com'];

/**
 * Positively verifies whether a service worker registration belongs to Monetag.
 * Protects application/PWA service workers (/sw.js) from accidental unregistration.
 */
export function isMonetagServiceWorker(scriptUrl: string | null | undefined): boolean {
  if (!scriptUrl || typeof scriptUrl !== 'string') {
    return false;
  }

  try {
    const url = new URL(
      scriptUrl,
      typeof window !== 'undefined' ? window.location.origin : 'https://docunexa.pro.et'
    );

    // 1. External scripts from known Monetag domains
    if (KNOWN_MONETAG_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))) {
      return true;
    }

    // 2. Monetag specific query parameters (e.g. ?r=sw or zone parameters)
    if (url.searchParams.get('r') === 'sw' || url.search.includes('zoneId=') || url.search.includes('monetag')) {
      return true;
    }

    // 3. Monetag dedicated worker file paths
    if (
      url.pathname.includes('/monetag-sw') ||
      url.pathname.includes('/inapp.sw') ||
      url.pathname.includes('service-worker.min.js')
    ) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

/**
 * Client-side component that ensures AD-FREE users, visitors without advertising consent,
 * and visitors on sensitive/private routes do not have the Monetag service worker
 * actively registered, and removes any lingering injected third-party ad DOM artifacts.
 */
export function MonetagServiceWorkerCleanup() {
  const pathname = usePathname();
  const { user } = useAuth();
  const [hasAdConsent, setHasAdConsent] = useState(() => hasConsentFor('advertising'));

  useEffect(() => {
    setHasAdConsent(hasConsentFor('advertising'));
    const unsubscribe = onConsentChange((consent) => {
      setHasAdConsent(Boolean(consent?.categories.advertising));
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    const isAdFree = isUserAdFree(user?.plan, user?.subscription_expires_at);
    const isExcluded = isRouteExcludedFromAds(pathname);
    const shouldSuppressAds = isAdFree || isExcluded || !hasAdConsent;

    // 1. Unregister Monetag service worker ONLY when positively identified
    if ('serviceWorker' in navigator && shouldSuppressAds) {
      navigator.serviceWorker.getRegistrations().then((registrations) => {
        for (const reg of registrations) {
          const scriptUrl =
            reg.active?.scriptURL ||
            reg.installing?.scriptURL ||
            reg.waiting?.scriptURL ||
            '';

          // Strictly require verified Monetag identity; never unregister standard PWA workers
          if (isMonetagServiceWorker(scriptUrl)) {
            reg.unregister().catch(() => {});
          }
        }
      }).catch(() => {});
    }

    // 2. Remove any dynamically injected Monetag popunder/push DOM nodes
    if (shouldSuppressAds) {
      try {
        const injectedAds = document.querySelectorAll(
          '[id*="monetag"], [class*="monetag"], script[src*="quge5.com"], script[src*="al5sm.com"]'
        );
        injectedAds.forEach((el) => {
          // Remove dynamically injected nodes that are not the Next.js script declarations
          if (
            el.tagName !== 'SCRIPT' ||
            (!el.id?.includes('monetag-zone-') && !el.id?.includes('monetag-main-zone-'))
          ) {
            el.remove();
          }
        });
      } catch {
        // Ignore DOM removal errors
      }
    }
  }, [pathname, user, hasAdConsent]);

  return null;
}

