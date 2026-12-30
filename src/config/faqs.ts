import { getPublicToolCount } from '@/config/tools';

export interface FaqItem {
  question: string;
  answer: string;
}

export function getFaqs(): FaqItem[] {
  const toolCount = getPublicToolCount();
  return [
    {
      question: 'Are my files processed locally in the browser?',
      answer:
        'Core PDF splitting, merging, compression, conversion, and inspection run locally in your browser using WebAssembly and JavaScript without uploading your document to DocuNexa servers. Account sign-in, usage quota checks, payments, and support requests use our backend APIs, and first-time OCR downloads Tesseract language data from external CDNs.',
    },
    {
      question: 'How is PDF Unit Cutter different from Split PDF?',
      answer:
        'Split PDF divides a document by fixed page numbers or intervals. PDF Unit Cutter is built for textbooks, workbooks, and manuals: it detects table-of-contents bookmarks, lets you preview and adjust chapter boundaries, and exports each unit as its own named PDF or a single ZIP archive.',
    },
    {
      question: 'Is DocuNexa free to use?',
      answer: `DocuNexa offers a Free tier across all ${toolCount} public tools. Free allowances are 15 light-text, 5 standard-PDF, 3 conversion, or 1 resource-intensive run per tool per day. Standard subscriptions (Weekly and Monthly, with provisional Yearly pricing) provide higher daily allowances. Pro subscriptions (Weekly Pro and Monthly Pro, with provisional Yearly Pro pricing) add Pro access and early access to eligible beta features. Every plan remains subject to per-tool workload limits.`,
    },
    {
      question: 'Can PDF Unit Cutter split a scanned textbook into chapters?',
      answer:
        'Yes. For image-only or scanned textbooks, PDF Unit Cutter uses browser-based OCR to read the table of contents and likely chapter-opening pages before suggesting physical page ranges. OCR language models are downloaded on demand, and recognition accuracy depends on scan quality and page layout. Review the suggested ranges and confirm uncertain boundaries before exporting.',
    },
    {
      question: 'Do printed textbook page numbers match the page numbers in a PDF?',
      answer:
        'Not always. A textbook may have printed page numbers that start after its cover or front matter. When the table of contents and physical headings provide enough evidence, PDF Unit Cutter calibrates the printed-page offset and shows the corresponding physical PDF page ranges. Always review the physical ranges before cutting.',
    },
    {
      question: 'Can I edit the chapter boundaries before exporting?',
      answer:
        'Yes. You can change the start and end page of a detected unit, split or merge sections, reorder parts, and create custom parts in Manual Split mode. If automatic detection is uncertain, review and confirm the boundaries before running the cut.',
    },
    {
      question: 'Can I download every textbook chapter at once?',
      answer:
        'Yes. After cutting, you can download the completed unit PDFs individually or package the completed files into one ZIP archive. On supported desktop browsers, you can also save the files to a folder you choose. Review the output filenames and page ranges before sharing them.',
    },
    {
      question: 'Does PDF-to-PowerPoint create editable text slides?',
      answer:
        'No. PDF-to-PowerPoint renders each PDF page as a high-resolution image slide inside a .pptx presentation so layout, equations, and diagrams stay visually accurate. It does not convert PDF paragraphs into editable PowerPoint text boxes.',
    },
    {
      question: 'What are the limits on OCR PDF?',
      answer:
        'OCR PDF extracts scanned-page text in your browser using Tesseract.js and provides a UTF-8 transcript when recognition completes. When recognized text contains Ethiopic/Amharic characters, it attempts to embed the bundled Noto Sans Ethiopic font in the PDF and independently verifies that the Ethiopic character sequence extracted from the generated PDF exactly matches the sequence recognized by OCR. If the Ethiopic text layer cannot be verified, use the transcript download for complete text search and copying. OCR accuracy still depends on scan quality and language support.',
    },
  ];
}
