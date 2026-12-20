import type { Metadata } from 'next';
import Link from 'next/link';

const CANONICAL_URL = 'https://docunexa.pro.et/guides';

export const metadata: Metadata = {
  title: 'PDF Guides — Split, OCR, Convert & Protect Documents | DocuNexa',
  description:
    'Practical PDF guides explain how to split textbook chapters, OCR scanned documents, and choose PDF-to-Office conversion tools.',
  alternates: { canonical: CANONICAL_URL },
  openGraph: {
    title: 'Practical PDF Guides from DocuNexa',
    description:
      'Step-by-step guides to textbook chapter splitting, scanned PDF OCR, and PDF-to-Office conversion.',
    url: CANONICAL_URL,
    type: 'website',
    siteName: 'DocuNexa',
  },
  twitter: {
    card: 'summary',
    title: 'PDF Guides — DocuNexa',
    description:
      'Learn how to split textbook PDFs, extract text with OCR, and convert PDFs to Office documents.',
  },
};

const guides = [
  {
    href: '/guides/split-textbook-pdf-into-chapters',
    title: 'How to Split a Textbook PDF into Chapters and Units',
    description:
      'Choose automatic chapter detection, custom page-range splitting, or PDF cropping. Learn how to review chapter boundaries and export sections.',
    topics: ['Textbook chapters', 'Page ranges', 'Table of contents'],
  },
  {
    href: '/guides/ocr-scanned-pdf-extract-text',
    title: 'How to OCR a Scanned PDF and Extract Text',
    description:
      'Understand image-only PDFs, language selection, UTF-8 transcripts, searchable text layers, Amharic limitations, and browser page limits.',
    topics: ['Scanned PDF', 'English and Amharic OCR', 'Text extraction'],
  },
  {
    href: '/guides/convert-pdf-to-word-excel-powerpoint',
    title: 'Convert PDF to Word, Excel, or PowerPoint: Which Tool?',
    description:
      'Compare editable DOCX paragraphs, XLSX table extraction, and image-based PPTX slides before choosing a PDF converter.',
    topics: ['PDF to Word', 'PDF to Excel', 'PDF to PowerPoint'],
  },
  {
    href: '/guides/unlock-pdf-with-password',
    title: 'How to Remove a PDF Password and Save an Unlocked PDF',
    description:
      'Create an unencrypted PDF copy when you know the correct document password. Learn what an unlock tool can and cannot do.',
    topics: ['Unlock PDF', 'Remove known PDF password', 'Unencrypted PDF'],
  },
];

const collectionData = {
  '@context': 'https://schema.org',
  '@type': 'CollectionPage',
  name: 'DocuNexa PDF Guides',
  url: CANONICAL_URL,
  description:
    'Practical guides for PDF splitting, OCR, and document conversion.',
  mainEntity: {
    '@type': 'ItemList',
    itemListElement: guides.map((guide, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: guide.title,
      url: `https://docunexa.pro.et${guide.href}`,
    })),
  },
};

export default function GuidesIndexPage() {
  return (
    <main className="min-h-screen bg-paper text-ink">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(collectionData) }}
      />
      <div className="mx-auto max-w-5xl space-y-10 px-4 py-12 sm:px-6 lg:px-8">
        <nav aria-label="Breadcrumb" className="text-sm text-muted">
          <Link href="/" className="hover:text-brand hover:underline">Home</Link>
          <span aria-hidden="true"> / </span>
          <span aria-current="page">PDF Guides</span>
        </nav>
        <header className="max-w-3xl space-y-4">
          <p className="text-xs font-bold uppercase tracking-wider text-brand">DocuNexa learning center</p>
          <h1 className="text-3xl font-serif font-bold tracking-tight sm:text-5xl">Practical PDF Guides</h1>
          <p className="text-base leading-relaxed text-muted sm:text-lg">
            Choose the right document workflow before you process a file. These guides explain
            what each tool does, which output it creates, and where its current limitations apply.
          </p>
        </header>

        <section className="grid gap-5 md:grid-cols-2" aria-label="PDF workflow guides">
          {guides.map((guide) => (
            <article key={guide.href} className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-6">
              <div className="space-y-2">
                <h2 className="text-xl font-bold leading-snug">
                  <Link href={guide.href} className="hover:text-brand hover:underline">
                    {guide.title}
                  </Link>
                </h2>
                <p className="text-sm leading-relaxed text-muted">{guide.description}</p>
              </div>
              <ul className="flex flex-wrap gap-2" aria-label="Guide topics">
                {guide.topics.map((topic) => (
                  <li key={topic} className="rounded-full border border-border px-2.5 py-1 text-xs text-muted">{topic}</li>
                ))}
              </ul>
              <div className="mt-auto">
                <Link href={guide.href} className="font-semibold text-brand hover:underline">
                  Read guide →
                </Link>
              </div>
            </article>
          ))}
        </section>
        <footer className="border-t border-border pt-6 text-sm text-muted">
          Browse the <Link href="/tools" className="font-semibold text-brand hover:underline">PDF and document tools directory</Link> to open a workflow.
        </footer>
      </div>
    </main>
  );
}
