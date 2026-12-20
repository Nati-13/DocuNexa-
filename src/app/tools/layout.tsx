import type { Metadata } from 'next';
import { ALL_TOOLS } from '@/config/tools';

const PUBLIC_TOOL_COUNT = ALL_TOOLS.filter((tool) => !tool.isHidden && tool.status !== 'hidden').length;

const CANONICAL_URL = 'https://docunexa.pro.et/tools';

export const metadata: Metadata = {
  title: `All ${PUBLIC_TOOL_COUNT} Online PDF Tools — Split, Merge & Convert | DocuNexa`,
  description:
    `Browse ${PUBLIC_TOOL_COUNT} public PDF and document tools in DocuNexa. Split textbooks, merge, compress, convert, edit, inspect, and secure files in your browser. Free tier with per-tool daily limits.`,
  alternates: {
    canonical: CANONICAL_URL,
  },
  openGraph: {
    title: `All ${PUBLIC_TOOL_COUNT} Online PDF Tools — Split, Merge & Convert | DocuNexa`,
    description:
      `Browse ${PUBLIC_TOOL_COUNT} public PDF and document tools in DocuNexa. Split textbooks, merge, compress, convert, edit, inspect, and secure files in your browser. Free tier with per-tool daily limits.`,
    url: CANONICAL_URL,
    siteName: 'DocuNexa',
    type: 'website',
    images: [
      {
        url: 'https://docunexa.pro.et/images/docunexa-brandmark.png',
        width: 512,
        height: 512,
        alt: 'DocuNexa PDF Tools Directory',
      },
    ],
  },
  twitter: {
    card: 'summary',
    title: `All ${PUBLIC_TOOL_COUNT} Online PDF Tools — Split, Merge & Convert | DocuNexa`,
    description:
      `Browse ${PUBLIC_TOOL_COUNT} public PDF and document tools in DocuNexa. Split textbooks, merge, compress, convert, edit, inspect, and secure files in your browser. Free tier with per-tool daily limits.`,
    images: ['https://docunexa.pro.et/images/docunexa-brandmark.png'],
  },
};

export default function ToolsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const breadcrumbJsonLd = {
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
        item: CANONICAL_URL,
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      {children}
    </>
  );
}
