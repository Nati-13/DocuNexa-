import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import { Fraunces, Public_Sans } from 'next/font/google';
import './globals.css';
import { Navbar } from '@/components/layout/Navbar';
import { Footer } from '@/components/layout/Footer';
import { getCurrentUser } from '@/lib/auth';
import { isUserAdFree } from '@/lib/planCatalog';
import { AuthProvider } from '@/context/AuthContext';
import { MonetagServiceWorkerCleanup } from '@/components/ads/MonetagController';
import { MonetagZone, MonetagMainZone } from '@/components/ads/MonetagZone';
import { AnalyticsTracker } from '@/components/analytics/AnalyticsTracker';
import { ClientErrorReporter } from '@/components/monitoring/ClientErrorReporter';
import { CookieConsentBanner } from '@/components/legal/CookieConsentBanner';
import { FloatingSupportButton } from '@/components/layout/FloatingSupportButton';
import { ScrollProgress } from '@/components/ui/ScrollProgress';
import { BackToTop } from '@/components/ui/BackToTop';
import { isDocuNexaPublicBetaMode } from '@/lib/security/deploymentContext';

const fraunces = Fraunces({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-serif-display',
});

const publicSans = Public_Sans({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-sans',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
};

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || 'https://docunexa.pro.et'
  ),
  title: {
    default: 'Online PDF Tools — Split, Merge, Convert & Edit | DocuNexa',
    template: '%s | DocuNexa',
  },
  description:
    'DocuNexa offers browser-based PDF tools to split, merge, convert, compress, edit, protect, and extract textbook chapters. Free tier with per-tool daily limits.',
  alternates: {
    canonical: 'https://docunexa.pro.et/',
  },
  robots: isDocuNexaPublicBetaMode()
    ? { index: false, follow: false, noarchive: true, nosnippet: true }
    : undefined,
  keywords: [
    'DocuNexa',
    'PDF tools',
    'PDF Unit Cutter',
    'split PDF',
    'merge PDF',
    'textbook chapter splitter',
    'compress PDF',
    'PDF to Word',
    'convert PDF',
    'client-side PDF editor',
    'private PDF tools',
  ],
  authors: [{ name: 'DocuNexa' }],
  creator: 'DocuNexa',
  openGraph: {
    title: 'Online PDF Tools — Split, Merge, Convert & Edit | DocuNexa',
    description:
      'DocuNexa offers browser-based PDF tools to split, merge, convert, compress, edit, protect, and extract textbook chapters. Free tier with per-tool daily limits.',
    siteName: 'DocuNexa',
    locale: 'en_US',
    type: 'website',
    images: [
      {
        url: 'https://docunexa.pro.et/images/docunexa-brandmark.png',
        width: 512,
        height: 512,
        alt: 'Online PDF Tools — Split, Merge, Convert & Edit | DocuNexa',
      },
    ],
  },
  twitter: {
    card: 'summary',
    title: 'Online PDF Tools — Split, Merge, Convert & Edit | DocuNexa',
    description:
      'DocuNexa offers browser-based PDF tools to split, merge, convert, compress, edit, protect, and extract textbook chapters. Free tier with per-tool daily limits.',
    images: ['https://docunexa.pro.et/images/docunexa-brandmark.png'],
  },
  icons: {
    icon: [
      // Declare conventional crawler-friendly square favicon sizes, plus the
      // full-resolution brand mark for platforms that choose larger PNG icons.
      { url: '/favicon-48x48.png', sizes: '48x48', type: 'image/png' },
      { url: '/favicon-96x96.png', sizes: '96x96', type: 'image/png' },
      { url: '/images/docunexa-brandmark.png', sizes: '512x512', type: 'image/png' },
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon.ico', sizes: '16x16 32x32 48x48' },
    ],
    apple: [
      { url: '/apple-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
  manifest: '/manifest.json',
  verification: {
    google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION || undefined,
    other: process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION
      ? { 'msvalidate.01': process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION }
      : undefined,
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await getCurrentUser();
  const isAdFree = isUserAdFree(user?.plan, (user as any)?.subscription_expires_at);

  const isPublicBetaPreview = isDocuNexaPublicBetaMode();

  const rootJsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': 'https://docunexa.pro.et/#website',
        url: 'https://docunexa.pro.et/',
        name: 'DocuNexa',
        alternateName: 'DocuNexa PDF Tools',
        description: 'Browser-based PDF tools for splitting, merging, converting, and editing documents, including textbook chapter extraction.',
        inLanguage: 'en',
        publisher: {
          '@id': 'https://docunexa.pro.et/#organization',
        },
      },
      {
        '@type': 'Organization',
        '@id': 'https://docunexa.pro.et/#organization',
        name: 'DocuNexa',
        url: 'https://docunexa.pro.et/',
        logo: {
          '@type': 'ImageObject',
          url: 'https://docunexa.pro.et/images/docunexa-business-logo.svg',
          width: 1024,
          height: 1024,
        },
      },
    ],
  };

  return (
    <html
      lang="en"
      className={`h-full ${fraunces.variable} ${publicSans.variable}`}
      suppressHydrationWarning
    >
      <head>
        {/* Zero-flash blocking theme initialization script */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('theme');var d=window.matchMedia('(prefers-color-scheme: dark)').matches;if(t==='dark'||(!t&&d)){document.documentElement.classList.add('dark');}else{document.documentElement.classList.remove('dark');}}catch(e){}})();`,
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(rootJsonLd) }}
        />
      </head>
      <body className="min-h-screen bg-paper text-ink font-sans antialiased flex flex-col transition-colors selection:bg-brand/15 selection:text-ink">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[120] focus:px-4 focus:py-2.5 focus:rounded-md focus:bg-brand focus:text-brand-fg focus:text-sm focus:font-semibold focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-brand/60 focus:ring-offset-2 focus:ring-offset-paper"
        >
          Skip to main content
        </a>
        <AnalyticsTracker />
        <ClientErrorReporter />
        <AuthProvider initialUser={user ? { 
          id: user.id, 
          email: user.email, 
          plan: user.plan, 
          subscription_expires_at: (user as any)?.subscription_expires_at || null,
          subscription_started_at: (user as any)?.subscription_started_at || null,
          created_at: user.created_at 
        } : null}>
          {isPublicBetaPreview && (
            <div
              role="status"
              aria-label="Public Beta Preview notice"
              className="border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100"
            >
              <div className="mx-auto flex max-w-7xl flex-col items-center justify-center gap-1 text-center text-xs sm:flex-row sm:gap-2">
                <strong className="font-bold">Public Beta Preview</strong>
                <span>
                  Test-only environment: accounts and data are separate from the live site. Paid checkout is disabled; do not send cryptocurrency here.
                </span>
                <a
                  href="https://docunexa.pro.et"
                  className="font-semibold underline underline-offset-2"
                >
                  Open live site
                </a>
              </div>
            </div>
          )}
          <Navbar />
          <ScrollProgress />
          <div id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
            {children}
          </div>
          <BackToTop />
          <FloatingSupportButton />
          <Footer />
          <CookieConsentBanner />
          <MonetagZone zoneId="12217455" />
          <MonetagMainZone
            src="https://quge5.com/88/tag.min.js"
            data-zone="289364"
            data-cfasync="false"
            strategy="afterInteractive"
          />
          <MonetagServiceWorkerCleanup />
        </AuthProvider>
      </body>
    </html>
  );
}
