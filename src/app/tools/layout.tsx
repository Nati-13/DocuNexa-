import type { Metadata } from 'next';

const CANONICAL_URL = 'https://docunexa.pro.et/tools';

export const metadata: Metadata = {
  title: 'All 43 PDF Tools — Free & Private In-Browser Document Workspace | DocuNexa',
  description:
    'Explore all 43 available PDF tools in DocuNexa, including new open-beta workspaces. Split textbooks, merge, compress, convert, edit, inspect, and secure PDFs directly in your browser.',
  alternates: {
    canonical: CANONICAL_URL,
  },
  openGraph: {
    title: 'All 43 PDF Tools — Free & Private In-Browser Document Workspace | DocuNexa',
    description:
      'Explore all 43 available PDF tools in DocuNexa, including new open-beta workspaces. Split textbooks, merge, compress, convert, edit, inspect, and secure PDFs directly in your browser.',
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
    title: 'All 43 PDF Tools — Free & Private In-Browser Document Workspace | DocuNexa',
    description:
      'Explore all 43 available PDF tools in DocuNexa, including new open-beta workspaces. Split textbooks, merge, compress, convert, edit, inspect, and secure PDFs directly in your browser.',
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
