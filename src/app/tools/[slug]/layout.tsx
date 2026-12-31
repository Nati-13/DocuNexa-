import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getCurrentProfile, createServerSupabaseClient } from '@/lib/supabase/server';
import { isUserAdmin, isAuthSessionMissingError } from '@/lib/admin/auth';
import Link from 'next/link';
import { hasProTestAccess, requiresProTestAccess } from '@/lib/tools/featureEntitlements';
import { ALL_TOOLS, TOOL_CATEGORIES, getToolBySlug } from '@/config/tools';
import { getToolSeoData } from '@/config/seoInventory';
import { ToolSeoSection } from '@/components/tools/ToolSeoSection';
import type { ToolItem } from '@/types';

export const dynamicParams = false;
export const dynamic = 'force-dynamic';

function IntelligenceToolPublicLanding({
  tool,
  notice,
}: {
  tool: ToolItem;
  notice?: string;
}) {
  const seo = getToolSeoData(tool.slug);
  const returnPath = `/tools/${encodeURIComponent(tool.slug)}`;
  const loginUrl = `/login?redirect=${encodeURIComponent(returnPath)}`;
  const planUrl = `/choose-plan?required=pro&feature=pdf-intelligence&redirect=${encodeURIComponent(returnPath)}`;
  const publicPageJsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://docunexa.pro.et/' },
        { '@type': 'ListItem', position: 2, name: 'Tools', item: 'https://docunexa.pro.et/tools' },
        { '@type': 'ListItem', position: 3, name: tool.name, item: seo.canonicalUrl },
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
      featureList: seo.capabilities,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'HowTo',
      name: `How to use ${tool.name}`,
      description: seo.description,
      step: seo.howToSteps.map((step, index) => ({
        '@type': 'HowToStep',
        position: index + 1,
        name: `Step ${index + 1}`,
        text: step,
      })),
    },
  ];

  return (
    <main className="min-h-screen bg-paper text-ink">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(publicPageJsonLd) }}
      />
      <div className="mx-auto max-w-7xl space-y-8 px-4 py-10 sm:px-6 lg:px-8">
        <nav aria-label="Breadcrumb" className="text-xs text-muted">
          <Link href="/" className="hover:text-brand hover:underline">Home</Link>
          <span aria-hidden="true"> / </span>
          <Link href="/tools" className="hover:text-brand hover:underline">Tools</Link>
          <span aria-hidden="true"> / </span>
          <span aria-current="page">{tool.name}</span>
        </nav>
        <header className="mx-auto max-w-3xl space-y-4 text-center">
          <p className="text-xs font-bold uppercase tracking-wider text-brand">DocuNexa PDF Intelligence</p>
          <h1 className="text-3xl font-serif font-bold tracking-tight sm:text-5xl">{tool.name}</h1>
          <p className="text-base leading-relaxed text-muted">{seo.description}</p>
          <p className="text-sm text-muted">
            This page explains the tool and its current capabilities. Launching the interactive workspace requires a Pro plan or Admin test access.
          </p>
          {notice && (
            <p role="status" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
              {notice}
            </p>
          )}
          <div className="flex flex-wrap justify-center gap-3">
            <Link href={loginUrl} className="rounded-md border border-border bg-surface px-5 py-3 text-sm font-semibold text-ink hover:border-brand">
              Sign in
            </Link>
            <Link href={planUrl} className="rounded-md bg-brand px-5 py-3 text-sm font-semibold text-brand-fg hover:opacity-90">
              Explore Pro access
            </Link>
            <Link href="/pricing" className="rounded-md border border-border px-5 py-3 text-sm font-semibold text-ink hover:border-brand">
              Compare plans
            </Link>
          </div>
        </header>
        <ToolSeoSection tool={tool} />
      </div>
    </main>
  );
}

export async function generateStaticParams() {
  return ALL_TOOLS
    .filter((t) => t.slug !== 'pdf-unit-cutter' && !t.isHidden && t.status !== 'hidden')
    .map((t) => ({ slug: t.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const tool = getToolBySlug(slug);

  if (!tool || tool.isHidden || tool.status === 'hidden') {
    return {
      title: 'Tool Not Found',
      description: 'The requested PDF tool was not found in the DocuNexa registry.',
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  const seo = getToolSeoData(slug);
  // Emit the full SEO title directly. The parent root title template is not
  // consistently applied to this streamed dynamic layout in production HTML;
  // an absolute title prevents both a missing and a duplicated brand suffix.
  return {
    title: { absolute: seo.title },
    description: seo.description,
    keywords: seo.keywords,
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

  if (!tool || tool.isHidden || tool.status === 'hidden') {
    notFound();
  }

  if (requiresProTestAccess(tool.category)) {
    // Public tool documentation remains available to visitors and crawlers.
    // The interactive workspace is rendered only after a successful Pro/Admin check.
    let sessionUser: any = null;
    try {
      const sessionClient = await createServerSupabaseClient();
      const { data, error } = await sessionClient.auth.getUser();
      if (error && isAuthSessionMissingError(error) && !data?.user) {
        return <IntelligenceToolPublicLanding tool={tool} />;
      }
      if (error || !data?.user) {
        return <IntelligenceToolPublicLanding tool={tool} notice="DocuNexa could not verify account access just now. No Pro workspace access has been granted; please retry after account services recover." />;
      }
      sessionUser = data.user;
    } catch (error: any) {
      if (error?.digest?.startsWith?.('NEXT_REDIRECT')) throw error;
      return <IntelligenceToolPublicLanding tool={tool} notice="DocuNexa could not verify account access just now. No Pro workspace access has been granted; please retry after account services recover." />;
    }

    const returnPath = `/tools/${encodeURIComponent(slug)}`;
    const accountMeta = sessionUser.app_metadata || {};
    if (accountMeta.consent_persistence_failed === true || accountMeta.registration_failed === true) {
      redirect(`/choose-plan?required=pro&feature=pdf-intelligence&redirect=${encodeURIComponent(returnPath)}`);
    }

    const profile = await getCurrentProfile();
    if (!profile) {
      return <IntelligenceToolPublicLanding tool={tool} notice="DocuNexa could not verify account access just now. No Pro workspace access has been granted; please retry after account services recover." />;
    }

    let isAdmin = false;
    try {
      isAdmin = await isUserAdmin(profile.id);
    } catch (error: any) {
      if (error?.statusCode === 503) return <IntelligenceToolPublicLanding tool={tool} notice="DocuNexa could not verify account access just now. No Pro workspace access has been granted; please retry after account services recover." />;
      throw error;
    }

    if (!hasProTestAccess(profile, isAdmin)) {
      return <IntelligenceToolPublicLanding tool={tool} />;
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
      featureList: seo.capabilities,
      ...(requiresProTestAccess(tool.category)
        ? {}
        : {
            offers: {
              '@type': 'Offer',
              price: '0',
              priceCurrency: 'USD',
              description: 'Free plan with per-tool daily allowances; see current pricing and tool limits.',
            },
          }),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'HowTo',
      name: `How to use ${tool.name}`,
      description: seo.description,
      step: seo.howToSteps.map((step, index) => ({
        '@type': 'HowToStep',
        position: index + 1,
        name: `Step ${index + 1}`,
        text: step,
      })),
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
