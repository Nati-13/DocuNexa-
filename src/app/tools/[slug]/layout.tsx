import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getCurrentProfile, createServerSupabaseClient } from '@/lib/supabase/server';
import { isUserAdmin, isAuthSessionMissingError } from '@/lib/admin/auth';
import Link from 'next/link';
import { hasProTestAccess, requiresProTestAccess } from '@/lib/tools/featureEntitlements';
import { ALL_TOOLS, TOOL_CATEGORIES, getToolBySlug } from '@/config/tools';
import { getToolSeoData } from '@/config/seoInventory';

export const dynamicParams = false;
export const dynamic = 'force-dynamic';

function IntelligenceAccessUnavailable() {
  return (
    <div className="min-h-[50vh] flex items-center justify-center px-4 py-12">
      <div role="alert" className="max-w-lg rounded-lg border border-amber-300 dark:border-amber-900 bg-surface p-6 space-y-3 text-center">
        <h1 className="text-lg font-bold text-ink">PDF Intelligence access check temporarily unavailable</h1>
        <p className="text-sm text-muted">
          DocuNexa could not verify the signed-in account&apos;s Pro/Admin entitlement. No access has been granted. Retry after account services recover.
        </p>
        <Link href="/tools" className="inline-flex items-center rounded-md border border-border px-3 py-2 text-xs font-semibold text-ink hover:bg-paper">
          Return to Tools
        </Link>
      </div>
    </div>
  );
}

export async function generateStaticParams() {
  return ALL_TOOLS
    .filter((t) => t.slug !== 'pdf-unit-cutter' && !t.isHidden)
    .map((t) => ({ slug: t.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const tool = getToolBySlug(slug);

  if (!tool || tool.isHidden) {
    return {
      title: 'Tool Not Found | DocuNexa',
      description: 'The requested PDF tool was not found in the DocuNexa registry.',
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  const seo = getToolSeoData(slug);
  return {
    title: seo.title,
    description: seo.description,
    ...(requiresProTestAccess(tool.category) ? { robots: { index: false, follow: false } } : {}),
    alternates: {
      canonical: seo.canonicalUrl,
    },
    openGraph: {
      title: seo.title,
      description: seo.description,
      url: seo.canonicalUrl,
      type: 'website',
      siteName: 'DocuNexa',
      images: [
        {
          url: 'https://docunexa.pro.et/icon.svg',
          width: 512,
          height: 512,
          alt: `${tool.name} — DocuNexa`,
        },
      ],
    },
    twitter: {
      card: 'summary',
      title: seo.title,
      description: seo.description,
      images: ['https://docunexa.pro.et/icon.svg'],
    },
  };
}

export default async function ToolSlugLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const tool = getToolBySlug(slug);

  if (!tool) {
    notFound();
  }

  if (requiresProTestAccess(tool.category)) {
    const returnPath = `/tools/${encodeURIComponent(slug)}`;

    // Verify the session independently. A genuine signed-out visitor is sent
    // to login; Auth/profile/Admin lookup outages never masquerade as guests.
    let sessionUser: any = null;
    try {
      const sessionClient = await createServerSupabaseClient();
      const { data, error } = await sessionClient.auth.getUser();
      if (error && isAuthSessionMissingError(error) && !data?.user) {
        redirect(`/login?redirect=${encodeURIComponent(returnPath)}`);
      }
      if (error || !data?.user) {
        return <IntelligenceAccessUnavailable />;
      }
      sessionUser = data.user;
    } catch (error: any) {
      if (error?.digest?.startsWith?.('NEXT_REDIRECT')) throw error;
      return <IntelligenceAccessUnavailable />;
    }

    const accountMeta = sessionUser.app_metadata || {};
    if (accountMeta.consent_persistence_failed === true || accountMeta.registration_failed === true) {
      redirect(`/choose-plan?required=pro&feature=pdf-intelligence&redirect=${encodeURIComponent(returnPath)}`);
    }

    const profile = await getCurrentProfile();
    if (!profile) {
      return <IntelligenceAccessUnavailable />;
    }

    let isAdmin = false;
    try {
      isAdmin = await isUserAdmin(profile.id);
    } catch (error: any) {
      if (error?.statusCode === 503) return <IntelligenceAccessUnavailable />;
      throw error;
    }

    if (!hasProTestAccess(profile, isAdmin)) {
      redirect(`/choose-plan?required=pro&feature=pdf-intelligence&redirect=${encodeURIComponent(returnPath)}`);
    }
  }

  const seo = getToolSeoData(slug);
  const categoryInfo = TOOL_CATEGORIES.find((c) => c.id === tool.category);

  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Home',
          item: 'https://docunexa.pro.et/',
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Tools',
          item: 'https://docunexa.pro.et/tools',
        },
        {
          '@type': 'ListItem',
          position: 3,
          name: categoryInfo?.name || 'Category',
          item: `https://docunexa.pro.et/tools#${tool.category}`,
        },
        {
          '@type': 'ListItem',
          position: 4,
          name: tool.name,
          item: seo.canonicalUrl,
        },
      ],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: tool.name,
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Any (Modern Web Browser)',
      url: seo.canonicalUrl,
      description: seo.description,
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
      },
    },
  ];

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      {children}
    </>
  );
}
