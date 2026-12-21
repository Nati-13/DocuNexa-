import type { Metadata } from 'next';
import { ManualClient } from './ManualClient';
import {
  buildManualCatalog,
  MANUAL_CHAPTERS,
  MANUAL_FAQ,
  MANUAL_REVISION,
} from '@/lib/manual/manualContent';

const CANONICAL_URL = 'https://docunexa.pro.et/manual';

export const revalidate = 3600;

export const metadata: Metadata = {
  title: 'DocuNexa User Manual — PDF Tools, Plans, Help and Troubleshooting',
  description: 'The DocuNexa user manual explains 43 PDF tools, supported formats, step-by-step workflows, plans, daily limits, privacy, support, and troubleshooting.',
  alternates: { canonical: CANONICAL_URL },
  openGraph: {
    title: 'DocuNexa User Manual — PDF Tools and Help',
    description: 'Browse the 43 published DocuNexa tools and learn how to use, troubleshoot, and safely recover document workflows.',
    url: CANONICAL_URL,
    type: 'article',
    siteName: 'DocuNexa',
  },
  twitter: {
    card: 'summary',
    title: 'DocuNexa User Manual',
    description: 'Instructions for 43 PDF and document tools, plans, daily limits, privacy, support, and troubleshooting.',
  },
};

function safeJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

export default function ManualPage() {
  const tools = buildManualCatalog();
  const unitCutter = MANUAL_CHAPTERS.find((chapter) => chapter.id === 'unit-cutter');
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'TechArticle',
        '@id': CANONICAL_URL + '#article',
        headline: 'DocuNexa User Manual',
        description: 'Customer documentation for DocuNexa PDF and document tools, accounts, plans, privacy, support, and safe service recovery.',
        url: CANONICAL_URL,
        dateModified: MANUAL_REVISION,
        inLanguage: 'en',
        author: { '@type': 'Organization', name: 'DocuNexa', url: 'https://docunexa.pro.et' },
        publisher: { '@type': 'Organization', name: 'DocuNexa', url: 'https://docunexa.pro.et' },
        mainEntityOfPage: CANONICAL_URL,
        articleSection: MANUAL_CHAPTERS.map((chapter) => chapter.title),
      },
      {
        '@type': 'HowTo',
        '@id': CANONICAL_URL + '#pdf-unit-cutter-howto',
        name: 'How to split a textbook PDF into chapters with PDF Unit Cutter',
        description: unitCutter?.intro,
        url: CANONICAL_URL + '#unit-cutter',
        step: (unitCutter?.steps || []).map((step, index) => ({
          '@type': 'HowToStep',
          position: index + 1,
          text: step,
        })),
      },
      {
        '@type': 'ItemList',
        '@id': CANONICAL_URL + '#public-tools',
        name: 'DocuNexa public PDF and document tools',
        numberOfItems: tools.length,
        itemListElement: tools.map((tool, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name: tool.name,
          url: tool.canonicalUrl,
        })),
      },
      {
        '@type': 'FAQPage',
        '@id': CANONICAL_URL + '#faq',
        mainEntity: MANUAL_FAQ.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: { '@type': 'Answer', text: item.answer },
        })),
      },
    ],
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(structuredData) }} />
      <ManualClient chapters={MANUAL_CHAPTERS} faq={MANUAL_FAQ} tools={tools} />
    </>
  );
}
