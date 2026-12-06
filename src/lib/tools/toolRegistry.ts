import { convertPdfToExcel, ExcelConversionResult } from './pdfToExcel';
import { convertPdfToWord, WordConversionResult } from './pdfToWord';
import { convertPdfToPowerPoint, PowerPointConversionResult } from './pdfToPowerPoint';
import { preparePdfA, PdfAResult } from './pdfToPdfA';
import { repairPdf, RepairPdfResult } from './repairPdf';
import { performPdfOcr, OcrResult } from './ocrPdf';
import { performPdfCompression, CompressResult } from './compressPdf';
import { detectPdfFormFields, fillPdfForm, DetectFormFieldsResult } from './pdfForms';
import { convertExcelToPdf, convertWordToPdf, convertPowerPointToPdf, convertHtmlToPdf, OfficeConversionResult } from './officeToPdf';
import { summarizePdfDocument, ChunkedSummaryResult } from './aiSummarizer';
import { translatePdfDocument, TranslationResult } from './translatePdf';
import { convertPdfToMarkdown, MarkdownResult } from './pdfToMarkdown';
import {
  mergePdfs,
  splitPdfByRanges,
  splitPdfEveryNPages,
  removePdfPages,
  extractPdfPages,
  rotatePdf,
  addPageNumbersToPdf,
  addWatermarkToPdf,
  imagesToPdf,
  pdfToImages,
} from '../pdfEngine';

export type ToolClassification =
  | 'FULLY WORKING'
  | 'PARTIALLY WORKING'
  | 'LIMITED BY TECHNICAL CONSTRAINT'
  | 'NOT IMPLEMENTED';

export interface ToolDefinition {
  id: string;
  name: string;
  category: string;
  inputType: string[];
  outputType: string;
  classification: ToolClassification;
  limitations?: string;
  verificationMethod: string;
}

export const REGISTERED_TOOLS: Record<string, ToolDefinition> = {
  // 1. Organize PDF (7 tools)
  'pdf-unit-cutter': {
    id: 'pdf-unit-cutter',
    name: 'PDF Unit Cutter',
    category: 'organize',
    inputType: ['.pdf'],
    outputType: '.pdf / .zip / folder',
    classification: 'FULLY WORKING',
    verificationMethod: 'Automated 23-part unit detector suite & page boundary check',
  },
  'merge-pdf': {
    id: 'merge-pdf',
    name: 'Merge PDF',
    category: 'organize',
    inputType: ['.pdf'],
    outputType: '.pdf',
    classification: 'FULLY WORKING',
    verificationMethod: 'Target page count equals sum of input page counts',
  },
  'split-pdf': {
    id: 'split-pdf',
    name: 'Split PDF',
    category: 'organize',
    inputType: ['.pdf'],
    outputType: '.pdf / .zip',
    classification: 'FULLY WORKING',
    verificationMethod: 'All split chunks parse cleanly with expected page ranges',
  },
  'remove-pages': {
    id: 'remove-pages',
    name: 'Remove Pages',
    category: 'organize',
    inputType: ['.pdf'],
    outputType: '.pdf',
    classification: 'FULLY WORKING',
    verificationMethod: 'Output page count equals total minus removed count',
  },
  'extract-pages': {
    id: 'extract-pages',
    name: 'Extract Pages',
    category: 'organize',
    inputType: ['.pdf'],
    outputType: '.pdf',
    classification: 'FULLY WORKING',
    verificationMethod: 'Output page count equals selected page count',
  },
  'organize-pdf': {
    id: 'organize-pdf',
    name: 'Organize PDF',
    category: 'organize',
    inputType: ['.pdf'],
    outputType: '.pdf',
    classification: 'FULLY WORKING',
    verificationMethod: 'Thumbnail reorder, page rotation, and deletion verified',
  },
  'scan-to-pdf': {
    id: 'scan-to-pdf',
    name: 'Scan to PDF',
    category: 'organize',
    inputType: ['image/*', '.pdf'],
    outputType: '.pdf',
    classification: 'FULLY WORKING',
    verificationMethod: 'Browser tests verify mixed PDFs/images preserve selection order, every image creates one page, and merged output page count matches source content.',
  },

  // 2. Optimize PDF (3 tools)
  'compress-pdf': {
    id: 'compress-pdf',
    name: 'Compress PDF',
    category: 'optimize',
    inputType: ['.pdf'],
    outputType: '.pdf',
    classification: 'FULLY WORKING',
    limitations: 'Lossless object-stream re-serialization only; embedded images are not recompressed and the output can be the same size or larger. The exact byte delta is reported.',
    verificationMethod: 'Byte size comparison and parseable PDF output check',
  },
  'repair-pdf': {
    id: 'repair-pdf',
    name: 'Repair PDF',
    category: 'optimize',
    inputType: ['.pdf'],
    outputType: '.pdf',
    classification: 'LIMITED BY TECHNICAL CONSTRAINT',
    limitations: 'Repair PDF (Beta): Diagnoses and reconstructs supported structural corruptions (XREF tables, trailers). Severely damaged files missing raw page stream binaries cannot be reconstructed.',
    verificationMethod: 'Diagnostic report across 4 states: Healthy, Repaired, Partially Recovered, Unrecoverable',
  },
  'ocr-pdf': {
    id: 'ocr-pdf',
    name: 'OCR PDF',
    category: 'optimize',
    inputType: ['.pdf', '.jpg', '.png'],
    outputType: '.pdf',
    classification: 'PARTIALLY WORKING',
    limitations: 'OCR PDF (Beta): In-browser WebAssembly OCR. Supports up to 80 pages, 20 million rendered pixels per page and 100 million pixels per run at 2x scale. Recognition accuracy depends on scan DPI, skew and contrast; Amharic is preserved in the transcript but is not fully searchable in the generated PDF.',
    verificationMethod: 'Re-opens output with PDF.js and asserts extractable text characters exist',
  },

  // 3. Convert to PDF (5 tools)
  'jpg-to-pdf': {
    id: 'jpg-to-pdf',
    name: 'JPG to PDF',
    category: 'convert-to',
    inputType: ['.jpg', '.jpeg', '.png', '.webp', '.bmp'],
    outputType: '.pdf',
    classification: 'FULLY WORKING',
    verificationMethod: 'Verifies embedded JPEG dimensions and valid PDF stream',
  },
  'word-to-pdf': {
    id: 'word-to-pdf',
    name: 'Word to PDF',
    category: 'convert-to',
    inputType: ['.docx'],
    outputType: '.pdf',
    classification: 'LIMITED BY TECHNICAL CONSTRAINT',
    limitations: 'Word to PDF (Beta): Reconstructs text, basic formatting, and paragraphs from .docx XML. Exact Microsoft Word typography, multicolumn layouts, and desktop pagination may vary.',
    verificationMethod: 'Text extraction from docx and PDF layout pagination check',
  },
  'powerpoint-to-pdf': {
    id: 'powerpoint-to-pdf',
    name: 'PowerPoint to PDF',
    category: 'convert-to',
    inputType: ['.pptx'],
    outputType: '.pdf',
    classification: 'LIMITED BY TECHNICAL CONSTRAINT',
    limitations: 'PowerPoint to PDF (Beta): Reconstructs slide shapes and text from .pptx XML. Complex animations, 3D vector graphics, and slide transitions are not supported.',
    verificationMethod: 'Verifies slide count and generated landscape pages',
  },
  'excel-to-pdf': {
    id: 'excel-to-pdf',
    name: 'Excel to PDF',
    category: 'convert-to',
    inputType: ['.xlsx', '.xls', '.csv'],
    outputType: '.pdf',
    classification: 'LIMITED BY TECHNICAL CONSTRAINT',
    limitations: 'Excel to PDF (Beta): Converts spreadsheet data and simple table grids. Pivot tables, complex multi-cell merges, macros, and very wide sheets are not fully supported.',
    verificationMethod: 'Spreadsheet cell reading and paginated table drawing check',
  },
  'html-to-pdf': {
    id: 'html-to-pdf',
    name: 'HTML to PDF',
    category: 'convert-to',
    inputType: ['.html', '.htm'],
    outputType: '.pdf',
    classification: 'LIMITED BY TECHNICAL CONSTRAINT',
    limitations: 'Extracts and wraps readable HTML text only. CSS, layout, images, SVG, links, scripts, and external resources are not rendered or executed; unsupported font glyphs are rejected.',
    verificationMethod: 'HTML tag stripping and readable page pagination check',
  },

  // 4. Convert from PDF (5 tools)
  'pdf-to-jpg': {
    id: 'pdf-to-jpg',
    name: 'PDF to JPG',
    category: 'convert-from',
    inputType: ['.pdf'],
    outputType: '.jpg / .zip',
    classification: 'FULLY WORKING',
    verificationMethod: 'Canvas JPEG rasterization for each page verified',
  },
  'pdf-to-word': {
    id: 'pdf-to-word',
    name: 'PDF to Word',
    category: 'convert-from',
    inputType: ['.pdf'],
    outputType: '.docx',
    classification: 'PARTIALLY WORKING',
    limitations: 'Generates genuine Open XML (.docx) with headings and paragraphs. Exact visual styling may require manual adjustment.',
    verificationMethod: 'Verifies PK ZIP header and presence of word/document.xml in package',
  },
  'pdf-to-powerpoint': {
    id: 'pdf-to-powerpoint',
    name: 'PDF to PowerPoint',
    category: 'convert-from',
    inputType: ['.pdf'],
    outputType: '.pptx',
    classification: 'PARTIALLY WORKING',
    limitations: 'Each selected PDF page is rendered as one full-slide image; slide content is not editable as native PowerPoint objects. Extracted selectable text is placed in speaker notes. Requires browser canvas support, supports up to 75 slides and 100 MB output.',
    verificationMethod: 'Verifies PK ZIP header and presence of ppt/presentation.xml in package',
  },
  'pdf-to-excel': {
    id: 'pdf-to-excel',
    name: 'PDF to Excel',
    category: 'convert-from',
    inputType: ['.pdf'],
    outputType: '.xlsx',
    classification: 'PARTIALLY WORKING',
    limitations: 'Infers rows and columns from text coordinates. Merged or borderless complex tables may require manual adjustment.',
    verificationMethod: 'Re-reads workbook with SheetJS: asserts sheet count >= 1 and cell count > 0',
  },
  'pdf-to-pdfa': {
    id: 'pdf-to-pdfa',
    name: 'PDF to PDF/A',
    category: 'convert-from',
    inputType: ['.pdf'],
    outputType: '.pdf',
    classification: 'LIMITED BY TECHNICAL CONSTRAINT',
    limitations: 'PDF to PDF/A (Beta): Injects archival XMP metadata packet and sRGB ICC profile. Conformance is NOT certified without independent validation (e.g. veraPDF validator). Strict PDF/A compliance requires font subset embedding and pre-press validation not guaranteed client-side.',
    verificationMethod: 'Verifies XMP metadata packet and catalog registration',
  },

  // 5. Edit PDF (6 tools)
  'rotate-pdf': {
    id: 'rotate-pdf',
    name: 'Rotate PDF',
    category: 'edit',
    inputType: ['.pdf'],
    outputType: '.pdf',
    classification: 'FULLY WORKING',
    verificationMethod: 'Verifies page rotation angle metadata updated by specified degrees',
  },
  'add-page-numbers': {
    id: 'add-page-numbers',
    name: 'Add Page Numbers',
    category: 'edit',
    inputType: ['.pdf'],
    outputType: '.pdf',
    classification: 'FULLY WORKING',
    verificationMethod: 'Embeds pagination text at specified coordinates on each page',
  },
  'add-watermark': {
    id: 'add-watermark',
    name: 'Add Watermark',
    category: 'edit',
    inputType: ['.pdf'],
    outputType: '.pdf',
    classification: 'FULLY WORKING',
    verificationMethod: 'Embeds vector text stamp with specified opacity and rotation',
  },
  'crop-pdf': {
    id: 'crop-pdf',
    name: 'Crop PDF',
    category: 'edit',
    inputType: ['.pdf'],
    outputType: '.pdf',
    classification: 'FULLY WORKING',
    verificationMethod: 'Lossless page.setCropBox dimension validation',
  },
  'edit-pdf': {
    id: 'edit-pdf',
    name: 'Text Annotation Stamp (Beta)',
    category: 'edit',
    inputType: ['.pdf'],
    outputType: '.pdf',
    classification: 'PARTIALLY WORKING',
    limitations: 'Text Annotation Stamp (Beta): Supports text annotation stamping only. Does not provide general vector drawing, freehand drawing, or text reflow.',
    verificationMethod: 'Canvas text annotations and stamp overlays embedded into PDF',
  },
  'pdf-forms': {
    id: 'pdf-forms',
    name: 'PDF Forms',
    category: 'edit',
    inputType: ['.pdf'],
    outputType: '.pdf',
    classification: 'PARTIALLY WORKING',
    limitations: 'Requires interactive AcroForm fields. Static scanned documents cannot be converted into interactive forms automatically. Text-field appearance depends on the font embedded in the source form; unsupported scripts are rejected without discarding characters.',
    verificationMethod: 'pdf-lib getForm() detection and field update verification',
  },

  // 6. PDF Security (5 tools)
  'protect-pdf': {
    id: 'protect-pdf',
    name: 'Protect PDF',
    category: 'security',
    inputType: ['.pdf'],
    outputType: '.pdf',
    classification: 'FULLY WORKING',
    verificationMethod: 'AES-256 standard encryption; verified that unauthenticated loads strictly fail',
  },
  'unlock-pdf': {
    id: 'unlock-pdf',
    name: 'Unlock PDF',
    category: 'security',
    inputType: ['.pdf'],
    outputType: '.pdf',
    classification: 'FULLY WORKING',
    verificationMethod: 'AES-256 decryption; verifies decrypted file opens cleanly without password',
  },
  'sign-pdf': {
    id: 'sign-pdf',
    name: 'Sign PDF',
    category: 'security',
    inputType: ['.pdf'],
    outputType: '.pdf',
    classification: 'FULLY WORKING',
    verificationMethod: 'Signature canvas PNG embedded directly into PDF page',
  },
  'redact-pdf': {
    id: 'redact-pdf',
    name: 'Redact PDF',
    category: 'security',
    inputType: ['.pdf'],
    outputType: '.pdf',
    classification: 'LIMITED BY TECHNICAL CONSTRAINT',
    limitations: 'Redact PDF (Hidden): Hidden from public navigation pending Phase 8 independent security audit. Rasterization alone does not guarantee secure redaction.',
    verificationMethod: 'Verifies text operator removal from content streams + visual blackout rendering',
  },
  'compare-pdf': {
    id: 'compare-pdf',
    name: 'Compare PDF',
    category: 'security',
    inputType: ['.pdf'],
    outputType: 'report / .md',
    classification: 'FULLY WORKING',
    verificationMethod: 'Dual-PDF text and page count difference auditor',
  },

  // 7. PDF Intelligence (3 tools)
  'ai-summarizer': {
    id: 'ai-summarizer',
    name: 'Document Summarizer',
    category: 'intelligence',
    inputType: ['.pdf'],
    outputType: 'summary / .md',
    classification: 'PARTIALLY WORKING',
    limitations: 'Document Summarizer (Beta): Uses in-browser rule-based sentence ranking and heading heuristics. Does not connect to external AI API; does not provide generative abstraction.',
    verificationMethod: 'Progressive 10-page chunking with live progress reporting',
  },
  'translate-pdf': {
    id: 'translate-pdf',
    name: 'Translate PDF',
    category: 'intelligence',
    inputType: ['.pdf'],
    outputType: 'text / .txt',
    classification: 'PARTIALLY WORKING',
    limitations: 'Translate PDF (Beta): Uses in-memory glossary and phrase lookup. English is primary; Amharic is Beta; Afaan Oromo and Tigrinya are Experimental. Translation quality is not certified.',
    verificationMethod: 'Extracts text pages, checks for scanned status, applies language transformation',
  },
  'pdf-to-markdown': {
    id: 'pdf-to-markdown',
    name: 'PDF to Markdown',
    category: 'intelligence',
    inputType: ['.pdf'],
    outputType: '.md',
    classification: 'FULLY WORKING',
    verificationMethod: 'Generates structured Markdown with headings, lists, and word count',
  },
  // Open-beta workspaces and batch processing (10 tools)
  'batch-pdf-processing': {
    id: 'batch-pdf-processing',
    name: 'Batch PDF Processing',
    category: 'optimize',
    inputType: [".pdf"],
    outputType: '.pdf / .zip',
    classification: 'FULLY WORKING',
    limitations: 'Processes up to 10 PDFs per batch with documented 20 MB per-file and 50 MB combined limits. Compression, split, and merge actions are browser-local; a run counts once per batch submission.',
    verificationMethod: 'Browser acceptance downloads compressed, split, and merged outputs; reopens PDFs and verifies page content and ordering.',
  },
  'ai-pdf-translator': {
    id: 'ai-pdf-translator',
    name: 'English–Amharic Glossary Translator',
    category: 'intelligence',
    inputType: [".pdf"],
    outputType: '.txt',
    classification: 'PARTIALLY WORKING',
    limitations: 'Local English-to-Amharic terminology substitution only. It does not translate full sentences, does not call an AI model, and inspects at most 25 pages.',
    verificationMethod: 'Browser acceptance checks page accounting, supported glossary replacements, unmatched-page preservation, and downloaded TXT content.',
  },
  'ai-humanizer': {
    id: 'ai-humanizer',
    name: 'Text Clarity Improver',
    category: 'intelligence',
    inputType: ["text"],
    outputType: 'text',
    classification: 'PARTIALLY WORKING',
    limitations: 'Deterministic browser-local phrase substitutions only. It does not generate new prose, change writing style freely, or assess authorship.',
    verificationMethod: 'Browser acceptance verifies selected phrase replacements and capitalization preservation.',
  },
  'ai-writing-detector': {
    id: 'ai-writing-detector',
    name: 'Writing Pattern Analyzer',
    category: 'intelligence',
    inputType: ["text"],
    outputType: 'analysis report',
    classification: 'PARTIALLY WORKING',
    limitations: 'Reports text statistics and writing-pattern indicators. It cannot reliably determine human or AI authorship and must not be used as an academic misconduct verdict.',
    verificationMethod: 'Browser acceptance verifies minimum-length validation, word/sentence metrics, and the explicit no-authorship-verdict disclosure.',
  },
  'chat-with-pdf': {
    id: 'chat-with-pdf',
    name: 'Search Inside PDF',
    category: 'intelligence',
    inputType: [".pdf","text query"],
    outputType: 'ranked passages',
    classification: 'PARTIALLY WORKING',
    limitations: 'Local keyword-ranked retrieval over selectable PDF text with page references. It is not conversational AI; scanned documents require OCR first.',
    verificationMethod: 'Browser acceptance verifies second-page retrieval, no-match queries, stopword-only queries, and image-only PDF handling.',
  },
  'secure-pdf-redaction': {
    id: 'secure-pdf-redaction',
    name: 'Secure PDF Redaction',
    category: 'security',
    inputType: [".pdf"],
    outputType: '.pdf',
    classification: 'LIMITED BY TECHNICAL CONSTRAINT',
    limitations: 'Rasterizes selected page regions and checks that selected-page text is no longer extractable. It is not certified legal/forensic redaction; users must inspect output, including metadata, attachments, links, signatures, and all pages.',
    verificationMethod: 'Independent redaction regression plus browser download/reopen check for marked-content removal and preservation of unaffected pages.',
  },
  'pdf-metadata-editor': {
    id: 'pdf-metadata-editor',
    name: 'PDF Metadata Editor',
    category: 'edit',
    inputType: [".pdf"],
    outputType: '.pdf',
    classification: 'PARTIALLY WORKING',
    limitations: 'Edits the six standard PDF document information fields. It does not guarantee removal or editing of XMP packets, embedded-file metadata, or custom application metadata.',
    verificationMethod: 'Browser acceptance downloads and reopens the PDF and compares saved title and author values with the values entered.',
  },
  'flatten-pdf': {
    id: 'flatten-pdf',
    name: 'Flatten PDF',
    category: 'edit',
    inputType: [".pdf"],
    outputType: '.pdf',
    classification: 'PARTIALLY WORKING',
    limitations: 'Flattens supported interactive AcroForm fields only. XFA forms, comments, stamps, and other annotation types are not covered.',
    verificationMethod: 'Browser acceptance verifies no AcroForm fields remain, page count is unchanged, and field appearance remains extractable/visible.',
  },
  'pdf-accessibility-checker': {
    id: 'pdf-accessibility-checker',
    name: 'PDF Accessibility Checker',
    category: 'intelligence',
    inputType: [".pdf"],
    outputType: '.txt report',
    classification: 'LIMITED BY TECHNICAL CONSTRAINT',
    limitations: 'Produces advisory findings from metadata and available tagged-structure indicators. It is not a PDF/UA or WCAG conformance certification and some checks require human review.',
    verificationMethod: 'Browser acceptance downloads and checks the report for an untagged fixture and the explicit non-certification disclosure.',
  },
  'extract-images-from-pdf': {
    id: 'extract-images-from-pdf',
    name: 'Extract Images from PDF',
    category: 'convert-from',
    inputType: [".pdf"],
    outputType: '.zip of .png files',
    classification: 'PARTIALLY WORKING',
    limitations: 'Exports supported embedded raster image objects from PDF pages. Vector artwork, some masks and unsupported image encodings are not exported; bounded per-image/page/pixel limits apply.',
    verificationMethod: 'Browser acceptance downloads/unzips PNG output, checks signatures and dimensions, verifies repeated page instances, and checks no-image error handling.',
  },
};

export function getToolDefinition(id: string): ToolDefinition | undefined {
  return REGISTERED_TOOLS[id];
}

export function getTotalRegisteredToolsCount(): number {
  return Object.keys(REGISTERED_TOOLS).length;
}
