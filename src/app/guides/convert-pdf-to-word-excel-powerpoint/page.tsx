import type { Metadata } from 'next';
import Link from 'next/link';

const CANONICAL_URL = 'https://docunexa.pro.et/guides/convert-pdf-to-word-excel-powerpoint';

export const metadata: Metadata = {
  title: 'Convert PDF to Word, Excel, or PowerPoint: Which Tool?',
  description:
    'Compare PDF to DOCX, XLSX, and PPTX conversion. Learn what stays editable, page limits, scanned-file support, and output trade-offs.',
  alternates: { canonical: CANONICAL_URL },
  openGraph: {
    title: 'Convert PDF to Word, Excel, or PowerPoint',
    description:
      'Choose a PDF-to-Office workflow based on whether you need editable paragraphs, extracted tables, or visual presentation slides.',
    url: CANONICAL_URL,
    type: 'article',
    siteName: 'DocuNexa',
  },
  twitter: {
    card: 'summary',
    title: 'Convert PDF to Word, Excel, or PowerPoint',
    description:
      'Compare DOCX, XLSX, and PPTX output and understand their layout and scanned-PDF limitations.',
  },
};

const steps = [
  {
    name: 'Check whether the PDF contains selectable text',
    text: 'Try selecting and copying a sentence. If the pages are image-only scans, run OCR PDF first and review its transcript and text layer. A converter cannot reliably reconstruct text that is only present as pixels.',
  },
  {
    name: 'Choose the output based on your goal',
    text: 'Choose PDF to Word for editable paragraphs and headings, PDF to Excel for table-like rows and columns, or PDF to PowerPoint for visual slides that preserve page appearance as images.',
  },
  {
    name: 'Select the pages you need',
    text: 'Use the page-selection controls to convert a smaller range when the document is large. The Word and Excel converters support up to 200 selected pages per run; PowerPoint supports up to 75 slides per run.',
  },
  {
    name: 'Review the generated document',
    text: 'Open the DOCX, XLSX, or PPTX in a compatible office application. Check reading order, columns, numbers, formulas, speaker notes, and page-to-slide mapping before sharing the result.',
  },
];

const faqItems = [
  {
    question: 'Which DocuNexa tool converts PDF to editable Word?',
    answer:
      'PDF to Word creates a genuine DOCX file by extracting selectable text and reconstructing paragraphs and headings. Complex multi-column layouts may be linearized, and scanned image-only PDFs need OCR first.',
  },
  {
    question: 'Can PDF to Excel extract tables from a PDF?',
    answer:
      'PDF to Excel analyzes text coordinates and row/column alignment to create an XLSX workbook. It provides confidence and warnings; scanned pages with no selectable text do not create a blank workbook and should be processed with OCR first.',
  },
  {
    question: 'Does PDF to PowerPoint make every slide element editable?',
    answer:
      'No. Each selected PDF page is rendered as an image on a 16:9 PowerPoint slide. Extracted selectable text is added to speaker notes when available; the slide image is not reconstructed as separate editable text, shapes, charts, or tables.',
  },
  {
    question: 'Can I convert a scanned PDF directly to Word or Excel?',
    answer:
      'Not reliably. These converters read selectable text streams and layout coordinates. Use OCR PDF first for scanned pages, then inspect the recognized text before converting.',
  },
  {
    question: 'What are the page limits for PDF-to-Office tools?',
    answer:
      'PDF to Word supports up to 200 selected pages per run, PDF to Excel supports up to 200 selected pages per run, and PDF to PowerPoint supports up to 75 slides per run. Browser memory and source complexity can affect practical performance.',
  },
  {
    question: 'Will the converted file look exactly like the original PDF?',
    answer:
      'Not necessarily. Word reconstructs editable text structure, Excel detects table-like alignment, and PowerPoint prioritizes visual page appearance using slide images. Review every output for layout, reading order, and data accuracy.',
  },
];

const structuredData = [
  {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: 'Convert PDF to Word, Excel, or PowerPoint: Which Tool?',
    description:
      'A comparison of DOCX, XLSX, and PPTX conversion workflows, including the output each tool creates and where it has limitations.',
    mainEntityOfPage: CANONICAL_URL,
    datePublished: '2026-12-20',
    dateModified: '2026-12-20',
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
    name: 'How to convert a PDF to an Office document',
    description:
      'Check the PDF text layer, choose the correct output format, select pages, and review the generated office file.',
    step: steps.map((step) => ({
      '@type': 'HowToStep',
      name: step.name,
      text: step.text,
    })),
    tool: [
      { '@type': 'HowToTool', name: 'PDF to Word' },
      { '@type': 'HowToTool', name: 'PDF to Excel' },
      { '@type': 'HowToTool', name: 'PDF to PowerPoint' },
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

export default function ConvertPdfToOfficeGuidePage() {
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
          <span aria-current="page">Convert PDF to Office</span>
        </nav>

        <header className="space-y-4">
          <p className="text-xs font-bold uppercase tracking-wider text-brand">PDF workflow guide</p>
          <h1 className="text-3xl font-serif font-bold tracking-tight sm:text-5xl">
            Convert PDF to Word, Excel, or PowerPoint: Which Tool?
          </h1>
          <p className="max-w-3xl text-base leading-relaxed text-muted sm:text-lg">
            The best PDF converter depends on what you want to edit. DOCX is for paragraphs and
            headings, XLSX is for table-like data, and PPTX is for presenting page visuals. These
            formats are not interchangeable, and each conversion has different limitations.
          </p>
        </header>

        <section className="space-y-4" aria-labelledby="office-compare">
          <h2 id="office-compare" className="text-2xl font-bold">Choose the right PDF-to-Office converter</h2>
          <div className="overflow-x-auto rounded-lg border border-border bg-surface">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="p-4 font-semibold">Your goal</th>
                  <th className="p-4 font-semibold">DocuNexa tool</th>
                  <th className="p-4 font-semibold">What the output contains</th>
                  <th className="p-4 font-semibold">Important limitation</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-border">
                  <td className="p-4">Edit paragraphs and headings</td>
                  <td className="p-4"><Link href="/tools/pdf-to-word" className="font-semibold text-brand hover:underline">PDF to Word</Link></td>
                  <td className="p-4">A DOCX file with reconstructed paragraphs and heading levels.</td>
                  <td className="p-4">Complex columns and layouts may be linearized; scanned pages need OCR first.</td>
                </tr>
                <tr className="border-b border-border">
                  <td className="p-4">Extract rows and columns into a spreadsheet</td>
                  <td className="p-4"><Link href="/tools/pdf-to-excel" className="font-semibold text-brand hover:underline">PDF to Excel</Link></td>
                  <td className="p-4">An XLSX workbook created from detected table-like text alignment.</td>
                  <td className="p-4">Unstructured prose is not a reliable table; image-only scans need OCR first.</td>
                </tr>
                <tr>
                  <td className="p-4">Present each PDF page as a slide</td>
                  <td className="p-4"><Link href="/tools/pdf-to-powerpoint" className="font-semibold text-brand hover:underline">PDF to PowerPoint</Link></td>
                  <td className="p-4">A PPTX presentation with one page image per slide and selectable text in speaker notes when available.</td>
                  <td className="p-4">Slide artwork is an image, not separately editable PowerPoint objects.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="space-y-4" aria-labelledby="office-process">
          <h2 id="office-process" className="text-2xl font-bold">How to convert a PDF to an Office file</h2>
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

        <section className="space-y-4" aria-labelledby="office-page-limits">
          <h2 id="office-page-limits" className="text-2xl font-bold">Page limits and scanned-document support</h2>
          <p className="leading-relaxed text-muted">
            PDF to Word and PDF to Excel each support up to 200 selected pages per run. PDF to
            PowerPoint supports up to 75 slides per run. Large, complex files can still be limited
            by browser memory, text-item safety limits, and the structure of the source PDF.
          </p>
          <p className="leading-relaxed text-muted">
            These converters read selectable text. If a PDF contains only page images, run{' '}
            <Link href="/tools/ocr-pdf" className="font-semibold text-brand hover:underline">OCR PDF</Link>
            {' '}first. OCR PDF supports up to 80 pages per run, and Amharic/Ethiopic characters may
            be preserved in the UTF-8 transcript without being fully searchable in the PDF text
            layer. Verify OCR output before converting it to another format.
          </p>
        </section>

        <section className="space-y-4" aria-labelledby="office-faq">
          <h2 id="office-faq" className="text-2xl font-bold">PDF-to-Office conversion questions</h2>
          {faqItems.map((item, index) => (
            <details key={item.question} open={index === 0} className="rounded-lg border border-border bg-surface p-4">
              <summary className="cursor-pointer font-semibold">{item.question}</summary>
              <p className="pt-3 text-sm leading-relaxed text-muted">{item.answer}</p>
            </details>
          ))}
        </section>

        <footer className="border-t border-border pt-6 text-sm text-muted">
          Related tools: <Link href="/tools/pdf-to-word" className="font-semibold text-brand hover:underline">PDF to Word</Link>
          {' · '}<Link href="/tools/pdf-to-excel" className="font-semibold text-brand hover:underline">PDF to Excel</Link>
          {' · '}<Link href="/tools/pdf-to-powerpoint" className="font-semibold text-brand hover:underline">PDF to PowerPoint</Link>
        </footer>
      </article>
    </main>
  );
}
