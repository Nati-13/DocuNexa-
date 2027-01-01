import type { Metadata } from 'next';
import Link from 'next/link';
import { getFaqs } from '@/config/faqs';

export const metadata: Metadata = {
  title: 'Frequently Asked Questions',
  description:
    'Answers about DocuNexa browser-local PDF processing, PDF Unit Cutter vs Split PDF, free daily limits, OCR, and PowerPoint/Excel conversion.',
  alternates: {
    canonical: 'https://docunexa.pro.et/faq',
  },
};

export default function FaqPage() {
  const faqs = getFaqs();
  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer,
      },
    })),
  };

  return (
    <main className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />
      <div className="mb-10 space-y-3">
        <h1 className="font-serif text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          Frequently Asked Questions
        </h1>
        <p className="text-base text-muted">
          Clear, factual answers on how DocuNexa processes documents, what runs locally, and what daily limits apply.
        </p>
      </div>

      <div className="space-y-6">
        {faqs.map((faq) => (
          <section
            key={faq.question}
            className="rounded-lg border border-border bg-surface p-6 shadow-subtle"
          >
            <h2 className="text-lg font-semibold text-ink">{faq.question}</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">{faq.answer}</p>
          </section>
        ))}
      </div>

      <div className="mt-10 flex flex-wrap gap-4 border-t border-border pt-6 text-sm">
        <Link href="/tools" className="font-medium text-brand hover:underline">
          Browse All Tools
        </Link>
        <Link href="/guides" className="font-medium text-brand hover:underline">
          Read Guides
        </Link>
        <Link href="/pricing" className="font-medium text-brand hover:underline">
          View Pricing
        </Link>
      </div>
    </main>
  );
}
