import type { Metadata } from 'next';
import Link from 'next/link';

const CANONICAL_URL = 'https://docunexa.pro.et/guides/ocr-scanned-pdf-extract-text';

export const metadata: Metadata = {
  title: 'How to OCR a Scanned PDF and Extract Text',
  description:
    'Turn scanned PDFs and images into UTF-8 text with browser OCR. Review search-layer verification and Ethiopic transcript fallback.',
  alternates: { canonical: CANONICAL_URL },
  openGraph: {
    title: 'How to OCR a Scanned PDF and Extract Text',
    description:
      'A practical guide to optical character recognition for PDF scans and images, including English, Amharic, output formats, and limits.',
    url: CANONICAL_URL,
    type: 'article',
    siteName: 'DocuNexa',
  },
  twitter: {
    card: 'summary',
    title: 'How to OCR a Scanned PDF and Extract Text',
    description:
      'Learn how browser OCR handles scanned PDFs, page images, UTF-8 transcripts, and searchable PDF text.',
  },
};

const steps = [
  {
    name: 'Check whether the pages are scans',
    text: 'Try selecting or searching for a word in the PDF. If the page is only an image, it has no selectable text for ordinary PDF-to-Word or PDF-to-Excel extraction. Use OCR to recognize characters in the page images.',
  },
  {
    name: 'Upload a supported PDF or image',
    text: 'OCR PDF accepts PDF files and JPG, PNG, or WebP page images. An image is first normalized into a one-page PDF in your browser before recognition starts.',
  },
  {
    name: 'Choose English or Amharic',
    text: 'Select the primary language used on the scanned pages. Recognition quality depends on the source language, scan clarity, page orientation, and image resolution.',
  },
  {
    name: 'Run OCR and inspect both outputs',
    text: 'Start optical character recognition, review the UTF-8 transcript, and inspect the OCR PDF. The result indicates whether the PDF text layer was verified as searchable; do not assume every script is fully searchable.',
  },
];

const faqItems = [
  {
    question: 'Can OCR make a scanned PDF searchable?',
    answer:
      'OCR can add a text layer to supported scanned PDFs. DocuNexa reports whether the search layer is verified. Searchability depends on the script and available PDF font encoding, so inspect the output before relying on text search.',
  },
  {
    question: 'Can I OCR JPG, PNG, and WebP images?',
    answer:
      'Yes. OCR PDF accepts PDF, JPG, PNG, and WebP inputs. A single image is converted to a one-page PDF in the browser before text recognition.',
  },
  {
    question: 'Does OCR PDF support Amharic?',
    answer:
      'The tool has an Amharic recognition option and preserves the transcript as UTF-8. It attempts to embed the bundled Noto Sans Ethiopic font and independently verifies that the Ethiopic character sequence extracted from the generated PDF exactly matches the sequence recognized by OCR. If Ethiopic characters are not verified, use the complete transcript for search and copying.',
  },
  {
    question: 'How many pages can I OCR at once?',
    answer:
      'The browser OCR beta supports up to 80 PDF pages per run, with a 20-million-pixel budget per rendered page and a 100-million-pixel total budget at 2x scale. Larger documents must be split into smaller parts first.',
  },
  {
    question: 'Does OCR upload my document to a server?',
    answer:
      'The selected document, page images, and extracted text are processed in your browser. On first use, the OCR engine may download public language-model data from a CDN; that download is separate from your document.',
  },
  {
    question: 'Should I use OCR or PDF to Word?',
    answer:
      'Use OCR first when a PDF contains page images without selectable text. PDF to Word then reconstructs editable paragraphs from selectable text; it does not recognize text directly from scanned page images.',
  },
];

const structuredData = [
  {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: 'How to OCR a Scanned PDF and Extract Text',
    description:
      'A practical guide to OCR for scanned PDF documents and page images, including output formats and language limitations.',
    mainEntityOfPage: CANONICAL_URL,
    datePublished: '2026-12-20',
    dateModified: '2026-12-30',
    inLanguage: 'en',
    author: {
      '@type': 'Organization',
      name: 'DocuNexa',
      url: 'https://docunexa.pro.et/',
    },
    publisher: {
      '@type': 'Organization',
      name: 'DocuNexa',
      url: 'https://docunexa.pro.et/',
    },
  },
  {
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    name: 'How to OCR a scanned PDF',
    description:
      'Identify image-only pages, upload a supported file, choose its language, and review the OCR transcript and PDF.',
    step: steps.map((step) => ({
      '@type': 'HowToStep',
      name: step.name,
      text: step.text,
    })),
    tool: [{ '@type': 'HowToTool', name: 'DocuNexa OCR PDF' }],
  },
  {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqItems.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })),
  },
];

export default function OcrScannedPdfGuidePage() {
  return (
    <main className="min-h-screen bg-paper text-ink">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <article className="mx-auto max-w-4xl space-y-10 px-4 py-12 sm:px-6 lg:px-8">
        <nav aria-label="Breadcrumb" className="text-sm text-muted">
          <Link href="/" className="hover:text-brand hover:underline">Home</Link>
          <span aria-hidden="true"> / </span>
          <Link href="/guides" className="hover:text-brand hover:underline">Guides</Link>
          <span aria-hidden="true"> / </span>
          <span aria-current="page">OCR a scanned PDF</span>
        </nav>

        <header className="space-y-4">
          <p className="text-xs font-bold uppercase tracking-wider text-brand">PDF workflow guide</p>
          <h1 className="text-3xl font-serif font-bold tracking-tight sm:text-5xl">
            How to OCR a Scanned PDF and Extract Text
          </h1>
          <p className="max-w-3xl text-base leading-relaxed text-muted sm:text-lg">
            A scanned PDF is often a collection of page images, not a text document. Optical
            character recognition (OCR) analyzes those images and creates a UTF-8 transcript and,
            when the script can be represented, a PDF with a searchable text layer.
          </p>
          <Link
            href="/tools/ocr-pdf"
            className="inline-flex items-center rounded-md bg-brand px-5 py-3 text-sm font-semibold text-brand-fg hover:opacity-90"
          >
            Open OCR PDF
          </Link>
        </header>

        <section className="space-y-4" aria-labelledby="ocr-or-extract">
          <h2 id="ocr-or-extract" className="text-2xl font-bold">When should you use OCR?</h2>
          <p className="leading-relaxed text-muted">
            First try to select a sentence or search for a word in the source PDF. If no text can
            be selected, the page may be scanned. Standard text extraction tools cannot recover
            text that exists only as pixels. OCR recognizes characters from the page image and
            creates text that can be reviewed, copied, and used by other document workflows.
          </p>
          <div className="rounded-lg border border-border bg-surface p-5">
            <h3 className="font-semibold">OCR versus ordinary PDF text extraction</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              OCR analyzes page images. PDF to Word and PDF to Excel read text already embedded
              in a PDF. For a scanned spreadsheet or textbook, run OCR first, verify the result,
              and then choose a suitable conversion or chapter workflow.
            </p>
          </div>
        </section>

        <section className="space-y-4" aria-labelledby="ocr-steps">
          <h2 id="ocr-steps" className="text-2xl font-bold">How to OCR a scanned PDF in your browser</h2>
          <ol className="space-y-4">
            {steps.map((step, index) => (
              <li key={step.name} className="rounded-lg border border-border bg-surface p-5">
                <div className="mb-2 flex items-center gap-3">
                  <span className="flex h-8 w-8 items-center justify-center rounded-md bg-brand/10 text-sm font-bold text-brand">
                    {index + 1}
                  </span>
                  <h3 className="font-semibold">{step.name}</h3>
                </div>
                <p className="text-sm leading-relaxed text-muted">{step.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="space-y-4" aria-labelledby="ocr-output">
          <h2 id="ocr-output" className="text-2xl font-bold">What does OCR PDF produce?</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-surface p-5">
              <h3 className="font-semibold">UTF-8 text transcript (.txt)</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                The transcript preserves recognized text as UTF-8, including Amharic/Ethiopic
                characters when the OCR engine recognizes them. Review punctuation, numbers,
                reading order, and spelling before reuse.
              </p>
            </div>
            <div className="rounded-lg border border-border bg-surface p-5">
              <h3 className="font-semibold">OCR PDF (.pdf)</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                The PDF contains the original pages with an OCR text layer where supported. The
                interface reports whether that layer is verified as searchable. For Amharic,
                use the UTF-8 transcript as the more reliable text output in this beta.
              </p>
            </div>
          </div>
        </section>

        <section className="space-y-4" aria-labelledby="ocr-language">
          <h2 id="ocr-language" className="text-2xl font-bold">English and Amharic OCR: an important difference</h2>
          <p className="leading-relaxed text-muted">
            OCR PDF currently offers English and Amharic recognition models. The complete
            recognized transcript is preserved as UTF-8. For Amharic/Ethiopic characters, OCR PDF
            attempts to embed the bundled Noto Sans Ethiopic font and independently verifies that the Ethiopic character sequence extracted from the generated PDF exactly matches the sequence recognized by OCR. If the check fails, the PDF may not be searchable in Ethiopic;
            use the transcript for complete Amharic text search and copying. Do not treat the font
            attempt as a guarantee—inspect the output verification result.
          </p>
          <p className="leading-relaxed text-muted">
            On first use, the browser may download the public OCR language data needed by
            Tesseract.js. The document itself and the recognized text remain in the browser;
            downloading the OCR model is separate from uploading a document.
          </p>
        </section>

        <section className="space-y-4" aria-labelledby="ocr-limits">
          <h2 id="ocr-limits" className="text-2xl font-bold">Page limits and scan-quality tips</h2>
          <p className="leading-relaxed text-muted">
            This browser OCR beta processes up to 80 PDF pages per run. It also enforces a
            20-million-pixel budget per rendered page and a 100-million-pixel total budget at
            2x scale to avoid unsafe browser canvas allocations. Split larger documents into
            smaller page ranges before OCR.
          </p>
          <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted">
            <li>Use clear, upright scans with strong contrast and minimal blur.</li>
            <li>For printed pages, 150–300 DPI is a useful starting point; OCR accuracy still depends on the original scan.</li>
            <li>Review the transcript against the page images, especially names, dates, equations, tables, and page numbers.</li>
            <li>Do not assume OCR can reliably read handwriting or badly damaged scans.</li>
          </ul>
          <div className="flex flex-wrap gap-3">
            <Link href="/tools/split-pdf" className="font-semibold text-brand hover:underline">Split PDF into smaller ranges</Link>
            <Link href="/tools/pdf-unit-cutter" className="font-semibold text-brand hover:underline">Split a textbook into chapters</Link>
          </div>
        </section>

        <section className="space-y-4" aria-labelledby="ocr-after">
          <h2 id="ocr-after" className="text-2xl font-bold">What to do after OCR</h2>
          <p className="leading-relaxed text-muted">
            After verifying the transcript, you can use{' '}
            <Link href="/tools/pdf-to-word" className="font-semibold text-brand hover:underline">PDF to Word</Link>
            {' '}to reconstruct editable paragraphs from selectable text, or{' '}
            <Link href="/tools/pdf-to-excel" className="font-semibold text-brand hover:underline">PDF to Excel</Link>
            {' '}to analyze table-like text. These tools have their own page and layout limitations;
            OCR does not guarantee that the converted Word or Excel file will preserve the original
            visual layout perfectly.
          </p>
        </section>

        <section className="space-y-4" aria-labelledby="ocr-faq">
          <h2 id="ocr-faq" className="text-2xl font-bold">Scanned PDF OCR questions</h2>
          {faqItems.map((item, index) => (
            <details key={item.question} open={index === 0} className="rounded-lg border border-border bg-surface p-4">
              <summary className="cursor-pointer font-semibold">{item.question}</summary>
              <p className="pt-3 text-sm leading-relaxed text-muted">{item.answer}</p>
            </details>
          ))}
        </section>

        <footer className="border-t border-border pt-6 text-sm text-muted">
          Related tools: <Link href="/tools/ocr-pdf" className="font-semibold text-brand hover:underline">OCR PDF</Link>
          {' · '}<Link href="/tools/pdf-to-word" className="font-semibold text-brand hover:underline">PDF to Word</Link>
          {' · '}<Link href="/tools/pdf-to-excel" className="font-semibold text-brand hover:underline">PDF to Excel</Link>
        </footer>
      </article>
    </main>
  );
}
