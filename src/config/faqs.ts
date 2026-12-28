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
      question: 'Does PDF-to-PowerPoint create editable text slides?',
      answer:
        'No. PDF-to-PowerPoint renders each PDF page as a high-resolution image slide inside a .pptx presentation so layout, equations, and diagrams stay visually accurate. It does not convert PDF paragraphs into editable PowerPoint text boxes.',
    },
    {
      question: 'What are the limits on OCR PDF?',
      answer:
        'OCR PDF extracts text from scanned pages in your browser using Tesseract.js (downloading language models on first use). Searchable PDF text layers support standard Latin/WinAnsi characters, and Ethiopic text layers lazy-load Noto Sans Ethiopic when Ethiopic characters are detected.',
    },
  ];
}
