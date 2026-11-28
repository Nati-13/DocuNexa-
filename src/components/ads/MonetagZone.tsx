'use client';

import React, { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import Script from 'next/script';
import { useAuth } from '@/context/AuthContext';
import { isUserAdFree } from '@/lib/planCatalog';
import { hasConsentFor, onConsentChange } from '@/lib/consent/cookieConsent';

/**
 * Route prefixes where advertisements must NEVER be loaded:
 * - Admin dashboards (/admin, /admin-setup)
 * - API routes (/api)
 * - Authentication pages (/login, /signup, /forgot-password, /reset-password, /auth)
 * - Private account and payment/checkout pages (/account, /choose-plan)
 */
export const EXCLUDED_AD_ROUTES = [
  '/admin',
  '/admin-setup',
  '/api',
  '/auth',
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/account',
  '/choose-plan',
];

/**
 * Checks if a given pathname belongs to an excluded private/admin/auth/payment route.
 */
export function isRouteExcludedFromAds(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return EXCLUDED_AD_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  );
}

/**
 * Checks if the current environment is development or test or local preview.
 */
export function isLocalOrDevEnvironment(): boolean {
  if (process.env.NODE_ENV !== 'production') {
    return true;
  }
  if (process.env.NEXT_PUBLIC_VERCEL_ENV && process.env.NEXT_PUBLIC_VERCEL_ENV !== 'production') {
    return true;
  }
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.endsWith('.local')
    ) {
      return true;
    }
  }
  return false;
}

interface MonetagZoneProps {
  isAdFree?: boolean;
  zoneId?: string;
}

/**
 * Monetag Advertising Zone 12217455 (default) & legacy zone 12002632
 * Loads https://al5sm.com/tag.min.js safely via next/script on public-facing pages only.
 * Suppressed for Ad-Free users, excluded routes, and dev/test environments.
 */
export function MonetagZone({ isAdFree = false, zoneId = '12217455' }: MonetagZoneProps) {
  const pathname = usePathname();
  const { user } = useAuth();
  const [isClientLocal, setIsClientLocal] = useState(false);
  const [hasAdConsent, setHasAdConsent] = useState(() => hasConsentFor('advertising'));

  useEffect(() => {
    setHasAdConsent(hasConsentFor('advertising'));
    const unsubscribe = onConsentChange((consent) => {
      setHasAdConsent(Boolean(consent?.categories.advertising));
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const host = window.location.hostname;
      if (
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '::1' ||
        host.endsWith('.local')
      ) {
        setIsClientLocal(true);
      }
    }
  }, []);

  // Strict Pre-Consent Blocking: Never load or render Monetag ad scripts unless explicit consent is granted
  if (!hasAdConsent) {
    return null;
  }

  // Monetag must load ONLY on actual Vercel Production deployments.
  // Suppress on dev, test, local, and Vercel Preview environments.
  if (
    process.env.NODE_ENV !== 'production' ||
    process.env.NEXT_PUBLIC_VERCEL_ENV !== 'production' ||
    isClientLocal
  ) {
    return null;
  }

  // Suppress ads for ad-free subscribers (active weekly, monthly, yearly, pro, or grandfathered lifetime)
  if (isAdFree || user?.plan === 'ad_free' || isUserAdFree(user?.plan, user?.subscription_expires_at)) {
    return null;
  }

  // Suppress ads on admin, auth, account, payment, and API routes
  if (isRouteExcludedFromAds(pathname)) {
    return null;
  }

  // If a specific zoneId is passed (e.g. 12217455), use that; otherwise use default zone 12002632
  if (zoneId && zoneId !== '12002632') {
    return (
      <Script
        id={`monetag-zone-${zoneId}`}
        src="https://al5sm.com/tag.min.js"
        data-zone={zoneId}
        data-cfasync="false"
        async
        strategy="afterInteractive"
      />
    );
  }

  return (
    <Script
      id="monetag-zone-12002632"
      src="https://al5sm.com/tag.min.js"
      data-zone="12002632"
      data-cfasync="false"
      async
      strategy="afterInteractive"
    />
  );
}

export interface MonetagMainZoneProps {
  isAdFree?: boolean;
  src?: string;
  'data-zone'?: string;
  'data-cfasync'?: string;
  strategy?: 'afterInteractive' | 'lazyOnload' | 'beforeInteractive';
}

/**
 * Monetag Main Advertising Zone 289364
 * Loads https://quge5.com/88/tag.min.js safely via next/script on public-facing pages only.
 * Suppressed for Ad-Free users, excluded sensitive/private routes, and dev/test environments.
 */
export function MonetagMainZone({
  isAdFree = false,
  src = 'https://quge5.com/88/tag.min.js',
  'data-zone': dataZone = '289364',
  'data-cfasync': dataCfasync = 'false',
  strategy = 'afterInteractive',
}: MonetagMainZoneProps) {
  const pathname = usePathname();
  const { user } = useAuth();
  const [isClientLocal, setIsClientLocal] = useState(false);
  const [hasAdConsent, setHasAdConsent] = useState(() => hasConsentFor('advertising'));

  useEffect(() => {
    setHasAdConsent(hasConsentFor('advertising'));
    const unsubscribe = onConsentChange((consent) => {
      setHasAdConsent(Boolean(consent?.categories.advertising));
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const host = window.location.hostname;
      if (
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '::1' ||
        host.endsWith('.local')
      ) {
        setIsClientLocal(true);
      }
    }
  }, []);

  // Strict Pre-Consent Blocking: Never load or render Monetag ad scripts unless explicit consent is granted
  if (!hasAdConsent) {
    return null;
  }

  // Monetag must load ONLY on actual Vercel Production deployments.
  // Suppress on dev, test, local, and Vercel Preview environments.
  if (
    process.env.NODE_ENV !== 'production' ||
    process.env.NEXT_PUBLIC_VERCEL_ENV !== 'production' ||
    isClientLocal
  ) {
    return null;
  }

  // Suppress ads for ad-free subscribers (active weekly, monthly, yearly, pro, or grandfathered lifetime)
  if (isAdFree || user?.plan === 'ad_free' || isUserAdFree(user?.plan, user?.subscription_expires_at)) {
    return null;
  }

  // Suppress ads on admin, auth, account, payment, and API routes
  if (isRouteExcludedFromAds(pathname)) {
    return null;
  }

  return (
    <Script
      id="monetag-main-zone-289364"
      src={src}
      data-zone={dataZone}
      data-cfasync={dataCfasync}
      async
      strategy={strategy}
    />
  );
}

