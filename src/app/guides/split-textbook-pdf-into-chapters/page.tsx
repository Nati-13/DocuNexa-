import type { Metadata } from 'next';
import Link from 'next/link';
import { SUPPORTED_LANGUAGES, SUPPORTED_OCR_LANGUAGES } from '@/lib/multilingual';

const CANONICAL_URL = 'https://docunexa.pro.et/guides/split-textbook-pdf-into-chapters';

const OCR_MODEL_NAMES = SUPPORTED_OCR_LANGUAGES.map((code) => SUPPORTED_LANGUAGES[code].name);
const OCR_UNSUPPORTED_LANGUAGE_NAMES = Object.values(SUPPORTED_LANGUAGES)
  .filter((language) => !language.ocrSupported)
  .map((language) => language.name);
const OCR_MODEL_SUMMARY =
  SUPPORTED_OCR_LANGUAGES.length + ' verified Tesseract language models: ' + OCR_MODEL_NAMES.join(', ') + '.';
const OCR_UNSUPPORTED_MODEL_NOTE = OCR_UNSUPPORTED_LANGUAGE_NAMES.length
  ? OCR_UNSUPPORTED_LANGUAGE_NAMES.join(', ') + ' has no official Tesseract OCR model.'
  : '';

export const metadata: Metadata = {
  title: 'Split a Textbook PDF into Chapters & Units',
  description:
    'Learn to split textbook PDFs by chapter, unit, or page range. Compare automatic table-of-contents detection, custom ranges, and PDF cropping.',
  alternates: { canonical: CANONICAL_URL },
  openGraph: {
    title: 'Split a Textbook PDF into Chapters & Units',
    description:
      'A practical guide to choosing the right PDF workflow for textbook chapters, custom page ranges, and scanned course materials.',
    url: CANONICAL_URL,
    type: 'article',
    siteName: 'DocuNexa',
  },
  twitter: {
    card: 'summary',
    title: 'Split a Textbook PDF into Chapters & Units',
    description:
      'Choose between automatic chapter detection, custom page ranges, and cropping a PDF page.',
  },
};

const steps = [
  {
    name: 'Check whether the PDF contains selectable text',
    text: 'Open the textbook and check whether chapter headings can be selected or searched. Click Analyze & Detect Units. If the initial text extraction identifies a scanned or low-text PDF, Unit Cutter automatically starts browser OCR before detecting units. When a document is already marked as scanned, the main action reads Run OCR & Detect Units. Confirm the Document Language; if recognition remains uncertain, choose another supported language and click Run OCR Recognition to retry. ' + OCR_MODEL_SUMMARY + ' ' + OCR_UNSUPPORTED_MODEL_NOTE + ' Review recognized headings and page ranges.',
  },
  {
    name: 'Choose chapter detection or a page-range split',
    text: 'Use PDF Unit Cutter when you want to find chapter or unit boundaries from the document outline, table of contents, and heading patterns. Use Split PDF when you already know the page numbers.',
  },
  {
    name: 'Review the detected boundaries',
    text: 'Inspect the proposed unit names, confidence indicators, and page boundaries. Correct printed-page versus PDF-page offsets and edit sections when the document needs manual adjustments.',
  },
  {
    name: 'Export the sections and verify the files',
    text: 'Process the reviewed sections and download individual PDFs or a ZIP bundle. Open the exported files and check the first and last pages of each chapter.',
  },
];

const faqItems = [
  {
    question: 'How do I split a textbook PDF into chapters automatically?',
    answer:
      'Use PDF Unit Cutter. It checks the embedded PDF outline, table-of-contents text, and heading patterns to suggest chapter or unit boundaries. Review the suggested boundaries and adjust them before exporting.',
  },
  {
    question: 'What is the difference between PDF Unit Cutter and Split PDF?',
    answer:
      'PDF Unit Cutter is for structure-based textbook splitting when you want the tool to suggest chapters or units. Split PDF is for page ranges or equal page intervals when you already know where each output should begin and end.',
  },
  {
    question: 'Does Crop PDF split a textbook into chapters?',
    answer:
      'No. Crop PDF trims the visible page area or margins. It does not divide a document into separate chapter files. Use PDF Unit Cutter or Split PDF to create separate PDF files.',
  },
  {
    question: 'Can I split a scanned textbook?',
    answer:
      'A scanned PDF may contain page images rather than selectable text. Click Analyze & Detect Units. If the initial text extraction identifies a scanned or low-text PDF, Unit Cutter automatically starts browser OCR before detecting units. If the document is already marked as scanned, the main action reads Run OCR & Detect Units. Confirm the Document Language and use Run OCR Recognition to retry with another supported language when needed. ' + OCR_MODEL_SUMMARY + ' ' + OCR_UNSUPPORTED_MODEL_NOTE + ' Review recognized headings and physical page ranges because accuracy depends on scan quality and language support. For a separate OCR transcript or OCR PDF output, use OCR PDF.',
  },
  {
    question: 'Can I split a PDF by its table of contents?',
    answer:
      'Yes, when the PDF contains readable table-of-contents entries or bookmarks. PDF Unit Cutter parses those entries, checks their page references, and suggests section boundaries. Review the detected ranges because printed page numbers can differ from PDF page positions.',
  },
  {
    question: 'Can I turn a long course pack into separate lesson PDFs?',
    answer:
      'Yes. Use PDF Unit Cutter to review chapter or unit boundaries and export the sections as individual PDF files or a ZIP. If you already know each lesson page range, Split PDF is the simpler page-range workflow.',
  },
  {
    question: 'Does PDF Unit Cutter split every scanned textbook automatically?',
    answer:
      'No. Starting Analyze & Detect Units automatically routes a scanned or low-text PDF through browser OCR before chapter detection, but that does not guarantee correct chapter boundaries. Confirm the Document Language, review the recognized headings and every proposed range, and correct uncertain sections manually. Use Run OCR Recognition to retry with a different supported language when needed.',
  },
  {
    question: 'Can I correct a chapter boundary before downloading?',
    answer:
      'Yes. PDF Unit Cutter provides a visual structure workspace where you can review, edit, split, merge, or manually create sections before processing.',
  },
];

const structuredData = [
  {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: 'Split a Textbook PDF into Chapters & Units',
    description:
      'A practical guide to choosing chapter detection, page-range splitting, or page cropping for PDF textbooks.',
    mainEntityOfPage: CANONICAL_URL,
    datePublished: '2026-12-20',
    dateModified: '2026-12-29',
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
    name: 'How to split a textbook PDF into chapters',
    description:
      'Check the text layer, choose a splitting method, review boundaries, and export the resulting PDF chapters.',
    step: steps.map((step) => ({
      '@type': 'HowToStep',
      name: step.name,
      text: step.text,
    })),
    tool: [
      { '@type': 'HowToTool', name: 'PDF Unit Cutter' },
      { '@type': 'HowToTool', name: 'PDF Splitter' },
    ],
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

export default function SplitTextbookPdfGuidePage() {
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
          <Link href="/tools" className="hover:text-brand hover:underline">Tools</Link>
          <span aria-hidden="true"> / </span>
          <span aria-current="page">Split a textbook PDF into chapters</span>
        </nav>

        <header className="space-y-4">
          <p className="text-xs font-bold uppercase tracking-wider text-brand">PDF workflow guide</p>
          <h1 className="text-3xl font-serif font-bold tracking-tight sm:text-5xl">
            Split a Textbook PDF into Chapters & Units
          </h1>
          <p className="max-w-3xl text-base leading-relaxed text-muted sm:text-lg">
            The PDF Unit Cutter works as a PDF chapter splitter when you need to detect chapter
            boundaries from a textbook’s table of contents. For known page ranges, use Split PDF;
            to trim the margins of each page, use Crop PDF. These are different PDF tasks and need
            different tools.
          </p>
          <Link
            href="/tools/pdf-unit-cutter"
            className="inline-flex items-center rounded-md bg-brand px-5 py-3 text-sm font-semibold text-brand-fg hover:opacity-90"
          >
            Open PDF Unit Cutter
          </Link>
        </header>

        <section className="space-y-4" aria-labelledby="choose-method">
          <h2 id="choose-method" className="text-2xl font-bold">Choose the right PDF splitting method</h2>
          <div className="overflow-x-auto rounded-lg border border-border bg-surface">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="p-4 font-semibold">Your goal</th>
                  <th className="p-4 font-semibold">Use this tool</th>
                  <th className="p-4 font-semibold">What it does</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-border">
                  <td className="p-4">Create one PDF per textbook chapter or unit</td>
                  <td className="p-4"><Link className="font-semibold text-brand hover:underline" href="/tools/pdf-unit-cutter">PDF Unit Cutter</Link></td>
                  <td className="p-4">Suggests boundaries from PDF bookmarks, table-of-contents text, and heading patterns; you review and edit them.</td>
                </tr>
                <tr className="border-b border-border">
                  <td className="p-4">Split at known page numbers or every N pages</td>
                  <td className="p-4"><Link className="font-semibold text-brand hover:underline" href="/tools/split-pdf">Split PDF</Link></td>
                  <td className="p-4">Creates separate PDFs from custom page ranges or equal page intervals.</td>
                </tr>
                <tr>
                  <td className="p-4">Trim white margins or focus on part of each page</td>
                  <td className="p-4"><Link className="font-semibold text-brand hover:underline" href="/tools/crop-pdf">Crop PDF</Link></td>
                  <td className="p-4">Changes the visible page area; it does not create chapter files.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="space-y-4" aria-labelledby="chapter-workflow">
          <h2 id="chapter-workflow" className="text-2xl font-bold">How to split a textbook PDF into chapters</h2>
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

        <section className="space-y-4" aria-labelledby="unit-cutter-details">
          <h2 id="unit-cutter-details" className="text-2xl font-bold">What PDF Unit Cutter checks</h2>
          <p className="leading-relaxed text-muted">
            PDF Unit Cutter is intended for long textbooks, course packs, and syllabi where the
            page numbers alone do not tell you where each chapter begins. It can inspect embedded
            PDF bookmarks, parse table-of-contents entries, and use heading patterns to suggest
            boundaries. It also helps calibrate printed page numbers against the PDF’s physical
            page positions, which matters when a book includes covers or front matter.
          </p>
          <p className="leading-relaxed text-muted">
            The tool shows confidence indicators and a visual page preview so you can check the
            suggestions. You can adjust page ranges, split or merge sections, create manual
            sections, and export individual PDFs or a ZIP archive. Non-standard headings may need
            manual correction; automatic detection should always be reviewed before you distribute
            the resulting files.
          </p>
          <Link href="/tools/pdf-unit-cutter" className="font-semibold text-brand hover:underline">
            Try the PDF Unit Cutter workspace →
          </Link>
        </section>

        <section className="space-y-4" aria-labelledby="scanned-textbooks">
          <h2 id="scanned-textbooks" className="text-2xl font-bold">What if the textbook is scanned?</h2>
          <p className="leading-relaxed text-muted">
            Click Analyze & Detect Units to begin. When initial text extraction identifies a scanned or low-text textbook, OCR starts automatically as part of Analyze & Detect Units before chapter detection. If the document is already marked as scanned, the main action reads Run OCR & Detect Units. Confirm the Document Language; use Run OCR Recognition to retry with another supported language if needed. {OCR_MODEL_SUMMARY} {OCR_UNSUPPORTED_MODEL_NOTE} Keep the tab open while recognition runs, then review the headings and physical page ranges. Accuracy depends on image clarity, contrast, skew, and language support. For a separate OCR transcript or OCR PDF output, use <Link href="/tools/ocr-pdf" className="font-semibold text-brand hover:underline">OCR PDF</Link>. The standalone OCR workflow’s UTF-8 transcript may preserve Amharic text even when the PDF search layer cannot represent all characters.
          </p>
          <p className="text-sm text-muted">
            If the headings are unusual or a scan remains difficult to read, use manual section
            creation in PDF Unit Cutter and verify every exported chapter.
          </p>
        </section>

        <section className="space-y-4" aria-labelledby="guide-faq">
          <h2 id="guide-faq" className="text-2xl font-bold">Textbook PDF splitting questions</h2>
          {faqItems.map((item, index) => (
            <details key={item.question} open={index === 0} className="rounded-lg border border-border bg-surface p-4">
              <summary className="cursor-pointer font-semibold">{item.question}</summary>
              <p className="pt-3 text-sm leading-relaxed text-muted">{item.answer}</p>
            </details>
          ))}
        </section>

        <footer className="border-t border-border pt-6 text-sm text-muted">
          Related workflows: <Link href="/tools/split-pdf" className="font-semibold text-brand hover:underline">Split PDF</Link>
          {' · '}<Link href="/tools/crop-pdf" className="font-semibold text-brand hover:underline">Crop PDF</Link>
          {' · '}<Link href="/tools/ocr-pdf" className="font-semibold text-brand hover:underline">OCR PDF</Link>
        </footer>
      </article>
    </main>
  );
}
