import { ALL_TOOLS, getToolBySlug } from './tools';
import { ToolCategory } from '@/types';
import { SUPPORTED_LANGUAGES, SUPPORTED_OCR_LANGUAGES } from '@/lib/multilingual';

export interface ToolSeoRecord {
  slug: string;
  name: string;
  category: ToolCategory;
  title: string;
  description: string;
  h1: string;
  canonicalUrl: string;
  inputFormat: string;
  outputFormat: string;
  whatItDoes: string;
  capabilities: string[];
  limitations: string[];
  howToSteps: string[];
  keywords: string[];
  isFlagship?: boolean;
}

export const CANONICAL_BASE = 'https://docunexa.pro.et';

const OCR_MODEL_NAMES = SUPPORTED_OCR_LANGUAGES.map((code) => SUPPORTED_LANGUAGES[code].name);
const OCR_UNSUPPORTED_LANGUAGE_NOTES = Object.values(SUPPORTED_LANGUAGES)
  .filter((language) => !language.ocrSupported)
  .map((language) => language.name + ' has no official Tesseract OCR model.')
  .join(' ');
const OCR_MODEL_CAPABILITY =
  SUPPORTED_OCR_LANGUAGES.length + ' verified Tesseract OCR models are available on demand: ' +
  OCR_MODEL_NAMES.join(', ') +
  (OCR_UNSUPPORTED_LANGUAGE_NOTES ? '; ' + OCR_UNSUPPORTED_LANGUAGE_NOTES : '');

export const SEO_TOOL_RECORDS: ToolSeoRecord[] = [
  // 1. PDF Unit Cutter (Flagship)
  {
    slug: 'pdf-unit-cutter',
    name: 'PDF Unit Cutter',
    category: 'organize',
    isFlagship: true,
    title: 'PDF Unit Cutter — Split Textbooks into Chapters | DocuNexa',
    description:
      'Split scanned or searchable textbook PDFs into units. OCR images, detect contents and headings, review page ranges, and export chapter PDFs or ZIPs.',
    h1: 'PDF Unit Cutter',
    canonicalUrl: `${CANONICAL_BASE}/tools/pdf-unit-cutter`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'PDF (.pdf), ZIP bundle (.zip), Project (.json)',
    whatItDoes:
      'PDF Unit Cutter splits textbooks, syllabi, and course packs into reviewable chapter or unit PDFs. It analyzes selectable text, PDF bookmarks, contents pages, and physical headings; for image-only scans, its built-in browser OCR recognizes page text before suggesting unit boundaries. You can edit and confirm the physical page ranges before exporting individual PDFs or a ZIP.',
    capabilities: [
      'Built-in client-side OCR for scanned/image-only PDFs, with 38 on-demand Tesseract language choices and optional bilingual English recognition',
      'When initial text extraction identifies a scan, client-side OCR is automatically started by Analyze & Detect Units; users can retry recognition with Run OCR Recognition or Run OCR & Detect Units.',
      OCR_MODEL_CAPABILITY,
      'Multi-engine structure detection: embedded PDF outline/bookmarks, Table of Contents parsing, and heading heuristics',
      'Automatic printed-page to physical PDF page offset calibration when corroborating evidence is available',
      'Title-based recovery for scan OCR errors, corroborated by physical-page learning-outcomes markers',
      'Confidence indicators (High, Medium, Low) and explicit boundary confirmation before cutting',
      'Page-by-page OCR progress, cancellation, and per-page canvas cleanup for long scans',
      'Side-by-side Visual Structure Workspace with live PDF page preview',
      'Interactive section boundary editing: split, merge, adjust start/end page numbers',
      'Manual section creation for custom splits without pre-existing headings',
      'Export individual chapters as separate PDFs or as a packaged ZIP archive',
      'Save and restore cutting plans via lightweight JSON project files',
    ],
    limitations: [
      'When initial text extraction identifies a scanned or low-text PDF, Analyze & Detect Units automatically starts browser OCR; language models are downloaded on demand and require an internet connection on first use. Recognition quality depends on language, scan quality, and page layout',
      'Long scans are processed page-by-page, but total runtime and practical file size remain limited by the user device and browser memory',
      'OCR-derived boundaries must be reviewed; ambiguous scans or non-standard heading schemes may require manual page-range adjustment',
    ],
    howToSteps: [
      'Upload your textbook or course PDF document into the workspace.',
      'For a scanned/image-only PDF, confirm the Document Language and click "Analyze & Detect Units"; when initial text extraction identifies the scan, the tool automatically starts browser OCR before detecting chapter boundaries. If recognition is uncertain, choose another supported language and use "Run OCR Recognition" or "Run OCR & Detect Units" to retry recognition and detection.',
      'For a searchable PDF, click "Analyze & Detect Units" to run multi-engine structure detection.',
      'Review detected units, confidence scores, and physical page boundaries in the visual workspace.',
      'Adjust, split, or merge sections as needed, confirm the displayed page ranges, then click "CUT PDF" to export.',
    ],
    keywords: [
      'PDF Unit Cutter',
      'PDF chapter splitter',
      'PDF unit splitter',
      'split textbook PDF',
      'split a textbook PDF into chapters',
      'split PDF by chapters',
      'split PDF by table of contents',
      'split textbook PDF into separate files',
      'split PDF textbook into units',
      'split course PDF into lessons',
      'extract chapters from PDF',
      'PDF book chapter extractor',
      'textbook splitter',
      'syllabus PDF splitter',
    ],
  },

  // 2. Split PDF
  {
    slug: 'split-pdf',
    name: 'Split PDF',
    category: 'organize',
    title: 'Split PDF by Page Range | DocuNexa',
    description:
      'Split PDF files into custom page ranges or equal page intervals. Review page numbers before exporting separate PDF files; free-tier daily allowances apply.',
    h1: 'Split PDF',
    canonicalUrl: `${CANONICAL_BASE}/tools/split-pdf`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'PDF (.pdf)',
    whatItDoes:
      'Split PDF divides a single document into multiple distinct PDF files based on custom page ranges or equal page increments.',
    capabilities: [
      'Split by arbitrary comma-separated ranges (e.g. 1-5, 6-10, 15)',
      'Split document into equal intervals of every N pages',
      'Visual thumbnail grid for quick page number reference',
      'Lossless page extraction preserving fonts, vector graphics, and metadata',
    ],
    limitations: [
      'Page numbers must be within valid document range',
      'Password-protected documents must be unlocked before splitting',
    ],
    howToSteps: [
      'Upload your PDF document into the dropzone.',
      'Select your preferred splitting mode: custom page ranges or every N pages.',
      'Enter the target page ranges or interval.',
      'Click "Process Document" to generate and download the split PDF parts.',
    ],
    keywords: [
      'split pdf',
      'cut pdf',
      'separate pdf pages',
      'divide pdf',
      'pdf page range splitter',
      'split PDF by page numbers',
      'split one PDF into multiple files',
      'split PDF every N pages',
      'divide a PDF into smaller parts',
      'extract PDF page ranges',
    ],
  },

  // 3. Merge PDF
  {
    slug: 'merge-pdf',
    name: 'Merge PDF',
    category: 'organize',
    title: 'Merge PDF Online — Combine Multiple PDFs into One | DocuNexa',
    description:
      'Combine multiple PDF documents into one file in your chosen order. Arrange the source files before exporting the merged PDF.',
    h1: 'Merge PDF',
    canonicalUrl: `${CANONICAL_BASE}/tools/merge-pdf`,
    inputFormat: 'PDF (.pdf, 2 or more files)',
    outputFormat: 'PDF (.pdf)',
    whatItDoes:
      'Merge PDF joins two or more separate PDF files into a single, cohesive document arranged in the order you specify.',
    capabilities: [
      'Combine multiple PDF documents in a custom sequence, subject to browser memory and workload limits',
      'Interactive file list with move-up, move-down, and removal controls',
      'Preserves original page orientations, vector graphics, and embedded fonts',
      'Fast client-side assembly using pdf-lib',
    ],
    limitations: [
      'Requires at least 2 PDF documents to perform a merge',
      'Encrypted or password-protected files must be unlocked prior to merging',
      'Very large multi-file batches are limited by client device memory',
    ],
    howToSteps: [
      'Select or drop two or more PDF files into the upload zone.',
      'Arrange files in your preferred sequence using the up/down controls.',
      'Click "Merge PDF" to compile documents into a single unified file.',
      'Download your merged PDF immediately.',
    ],
    keywords: [
      'merge pdf',
      'combine pdf files',
      'join pdf',
      'concatenate pdf',
      'put pdfs together',
      'combine PDF documents online',
      'join multiple PDFs into one file',
      'merge PDFs in a chosen order',
      'combine PDF pages into one document',
    ],
  },

  // 4. Remove Pages
  {
    slug: 'remove-pages',
    name: 'Remove Pages',
    category: 'organize',
    title: 'Remove PDF Pages Online | DocuNexa',
    description:
      'Remove selected, blank, or duplicate pages from a PDF, then export a new document with the remaining pages in order.',
    h1: 'Remove Pages',
    canonicalUrl: `${CANONICAL_BASE}/tools/remove-pages`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'PDF (.pdf)',
    whatItDoes:
      'Remove Pages lets you visually select unwanted, redundant, or blank pages from a PDF document and delete them permanently.',
    capabilities: [
      'Visual thumbnail grid showing every page of your document',
      'Click-to-select page deletion workflow with clear visual highlighting',
      'Delete multiple non-contiguous or contiguous pages in a single operation',
      'Preserves remaining page quality, text layers, and embedded media',
    ],
    limitations: [
      'At least one page must remain in the document; cannot delete all pages',
      'Initial thumbnail generation requires brief client-side rendering for long documents',
    ],
    howToSteps: [
      'Upload your PDF to view generated page thumbnails.',
      'Click the page thumbnails you wish to remove from the document.',
      'Review your selection and click "Remove Pages".',
      'Download the trimmed PDF document.',
    ],
    keywords: [
      'remove pages from pdf',
      'delete pdf pages',
      'cut pages out of pdf',
      'remove blank pages pdf',
      'delete pages from PDF',
      'remove blank pages from PDF',
      'delete selected PDF pages',
      'remove unwanted PDF pages',
    ],
  },

  // 5. Extract Pages
  {
    slug: 'extract-pages',
    name: 'Extract Pages',
    category: 'organize',
    title: 'Extract PDF Pages Online | DocuNexa',
    description:
      'Extract selected PDF pages or page ranges into a separate PDF file. Choose the page numbers, review the selection, and export.',
    h1: 'Extract Pages',
    canonicalUrl: `${CANONICAL_BASE}/tools/extract-pages`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'PDF (.pdf)',
    whatItDoes:
      'Extract Pages isolates chosen pages from an existing PDF file and packages them into a fresh, standalone document.',
    capabilities: [
      'Interactive visual thumbnail grid for pinpoint page selection',
      'Extract any combination of contiguous or non-contiguous pages',
      'Retains exact resolution, vector paths, and searchable text of selected pages',
      'Quick single-click extraction directly in the browser',
    ],
    limitations: [
      'Must select at least one page to extract',
      'Original outline links pointing outside the extracted subset may become inactive',
    ],
    howToSteps: [
      'Upload your PDF file to populate the page thumbnail preview.',
      'Click each page you want to include in your extracted document.',
      'Click "Extract Pages" to compile the chosen sheets.',
      'Download your extracted PDF.',
    ],
    keywords: [
      'extract pages from pdf',
      'save specific pdf pages',
      'pull pages from pdf',
      'isolate pdf pages',
      'extract selected pages from PDF',
      'save chosen PDF pages as a new file',
      'extract a PDF page range',
      'download selected PDF pages',
    ],
  },

  // 6. Organize PDF
  {
    slug: 'organize-pdf',
    name: 'Organize PDF',
    category: 'organize',
    title: 'Organize PDF Online — Reorder and Arrange Pages | DocuNexa',
    description:
      'Rearrange PDF pages using a visual thumbnail workspace. Drag pages into the order you need, then export the reorganized PDF.',
    h1: 'Organize PDF',
    canonicalUrl: `${CANONICAL_BASE}/tools/organize-pdf`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'PDF (.pdf)',
    whatItDoes:
      'Organize PDF provides a visual workspace to review, reorder, and restructure the page flow of your PDF documents.',
    capabilities: [
      'Visual thumbnail grid displaying all document pages in sequence',
      'Rearrange and compile pages into an updated order',
      'Re-indexing and page-order updates using pdf-lib without rasterizing page artwork',
      'Instant preview and quick document export',
    ],
    limitations: [
      'Documents with hundreds of pages require device memory to render all thumbnails simultaneously',
    ],
    howToSteps: [
      'Upload your PDF document to load page thumbnails.',
      'Review and arrange the page order to your desired sequence.',
      'Click "Process Document" to compile the restructured file.',
      'Download your organized PDF.',
    ],
    keywords: [
      'organize pdf',
      'reorder pdf pages',
      'rearrange pdf pages',
      'sort pdf pages',
      'rearrange pages in a PDF',
      'move PDF pages into a new order',
      'organize PDF page thumbnails',
    ],
  },

  // 7. Scan to PDF
  {
    slug: 'scan-to-pdf',
    name: 'Scan to PDF',
    category: 'organize',
    title: 'Scan to PDF Online | DocuNexa',
    description:
      'Combine selected PDF documents and scanned images in their original selection order. Each image becomes a PDF page and existing PDF pages are preserved.',
    h1: 'Scan to PDF',
    canonicalUrl: `${CANONICAL_BASE}/tools/scan-to-pdf`,
    inputFormat: 'PDF files and image files (JPG, PNG, WEBP, BMP, GIF, TIFF)',
    outputFormat: 'PDF (.pdf)',
    whatItDoes:
      'Scan to PDF compiles a mixed, ordered selection of PDF files and scanned images into a single PDF document.',
    capabilities: [
      'Import existing PDFs and supported scan images in one selection',
      'Preserves selection order: existing PDF pages stay together and each image becomes one page',
      'Normalizes image orientation before embedding; retains PNG transparency where supported',
      'Verifies the final merged page count against every selected input file',
    ],
    limitations: [
      'Camera capture requires granting camera permissions in your browser',
      'Document clarity depends on device camera sensor and ambient lighting',
      'Up to 100 selected files and 100 MB combined input; each image is limited to 20 MB and 16 million decoded pixels',
      'Does not perform automatic optical deskewing or edge cropping',
    ],
    howToSteps: [
      'Select PDFs and/or scanned image files in the intended order.',
      'Review the selected file sequence.',
      'Click "Compile Scanned PDF" to generate and verify the merged document.',
      'Download your newly scanned PDF.',
    ],
    keywords: [
      'scan to pdf',
      'camera to pdf',
      'photo to pdf scanner',
      'convert scan to pdf',
      'scan documents to PDF',
      'combine photos into one PDF',
      'convert scanned images to PDF',
      'make a PDF from multiple pictures',
    ],
  },

  // 8. Compress PDF
  {
    slug: 'compress-pdf',
    name: 'Compress PDF',
    category: 'optimize',
    title: 'Compress PDF Online | DocuNexa',
    description:
      'Re-serialize PDF objects to optimize structure; compare parser checks and output size. Some files may become larger rather than smaller.',
    h1: 'Compress PDF',
    canonicalUrl: `${CANONICAL_BASE}/tools/compress-pdf`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'PDF (.pdf)',
    whatItDoes:
      'Compress PDF re-serializes the PDF structure without downsampling embedded images. It measures the exact byte delta and may produce a smaller, unchanged, or larger file.',
    capabilities: [
      'Two selectable lossless serialization profiles: standard PDF serialization and object-stream compaction with measured byte delta reporting',
      'PDF object-stream compaction without rasterizing pages or downsampling embedded images',
      'Dual-parser verification (PDF.js + pdf-lib) ensuring structural document validity',
      'Measured original and output byte counts; reports when the file is unchanged or becomes larger',
    ],
    limitations: [
      'This browser engine does not recompress or downsample embedded images; image-heavy PDFs may see little or no savings',
      'Lossless re-serialization may produce an output file that is larger than the input; the measured byte delta is shown',
    ],
    howToSteps: [
      'Upload your PDF file into the dropzone.',
      'Select Standard Serialization or Object-Stream Compaction.',
      'Click "Compress Document" to optimize streams and dictionaries.',
      'Inspect the authentic size reduction report and download the optimized PDF.',
    ],
    keywords: [
      'compress pdf',
      'reduce pdf size',
      'shrink pdf',
      'optimize pdf',
      'make pdf smaller',
      'reduce PDF file size',
      'shrink a large PDF',
      'optimize PDF object structure',
      'check whether PDF compression reduced file size',
    ],
  },

  // 9. Repair PDF
  {
    slug: 'repair-pdf',
    name: 'Repair PDF',
    category: 'optimize',
    title: 'Repair PDF Online | DocuNexa',
    description:
      'Diagnose damaged PDFs in your browser and normalize supported files. This beta cannot rebuild damaged XREF tables or recover missing page streams.',
    h1: 'Repair PDF',
    canonicalUrl: `${CANONICAL_BASE}/tools/repair-pdf`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'PDF (.pdf) or Diagnostic Report',
    whatItDoes:
      'Repair PDF checks whether a damaged or unreadable file can still be opened by its PDF parsers, then creates a normalized copy for supported cases. It can strip leading preamble bytes or restore a missing EOF marker, but it does not rebuild damaged cross-reference tables.',
    capabilities: [
      'Dual-parser cross-validation testing with both PDF.js and pdf-lib engines',
      'Supported normalization of leading preamble bytes and a missing end-of-file marker',
      'Four honest diagnostic states: Healthy, Repaired, Partially Recovered, or Corrupt/Unrecoverable',
      'Reports when the file remains unreadable instead of claiming to recover missing page content',
    ],
    limitations: [
      'Repair PDF (Beta): Does not rebuild damaged XREF tables or recover missing page streams. Completely destroyed or zero-byte files cannot be reconstructed.',
      'Password-encrypted corrupted files cannot be repaired without the decryption key',
    ],
    howToSteps: [
      'Upload the damaged or unreadable PDF document.',
      'Click "Diagnose & Repair" to run dual-parser stream inspection.',
      'Review the diagnostic state and parser results.',
      'Download a normalized PDF when the diagnostic confirms a supported repair; otherwise review the diagnostic report.',
    ],
    keywords: [
      'repair pdf',
      'fix corrupt pdf',
      'recover damaged pdf',
      'restore unreadable pdf',
      'diagnose a damaged PDF',
      'normalize an unreadable PDF',
      'fix a PDF end-of-file marker',
      'check whether a PDF can be reopened',
    ],
  },

  // 10. OCR PDF
  {
    slug: 'ocr-pdf',
    name: 'OCR PDF',
    category: 'optimize',
    title: 'OCR PDF Online — Extract Text from Scanned PDFs | DocuNexa',
    description:
      'Run browser-based OCR on scanned PDFs and images. Export UTF-8 text; searchable PDF layers depend on script and font support.',
    h1: 'OCR PDF',
    canonicalUrl: `${CANONICAL_BASE}/tools/ocr-pdf`,
    inputFormat: 'PDF (.pdf), Images (.jpg, .png, .webp)',
    outputFormat: 'OCR PDF (.pdf) and UTF-8 transcript (.txt)',
    whatItDoes:
      'OCR PDF applies in-browser optical character recognition to supported scanned documents and images. It exports a UTF-8 transcript and an OCR PDF; searchable PDF text depends on script and font support.',
    capabilities: [
      'Pure client-side text recognition powered by Tesseract.js in a Web Worker',
      'Dedicated language models for English (eng) and Amharic (amh)',
      'Page-by-page OCR execution with live progress reporting',
      'Embeds the bundled Noto Sans Ethiopic font when Ethiopic characters are recognized, then independently checks that the Ethiopic character sequence extracted from the generated PDF exactly matches the sequence recognized by OCR',
      'Provides a UTF-8 transcript on completed OCR runs as the complete text fallback when searchable-layer verification fails',
    ],
    limitations: [
      'OCR PDF (Beta): Supports up to 80 pages, 20 million rendered pixels per page and 100 million total rendered pixels at 2x scale; larger page dimensions are rejected before the OCR worker starts',
      'Accuracy depends on scan quality; handwritten, low-contrast, or skewed scans have lower recognition accuracy than clean typography',
      'Ethiopic/Amharic searchability depends on the bundled font loading and exact recognized Ethiopic sequence verification; use the UTF-8 transcript whenever the generated PDF cannot verify Ethiopic characters',
    ],
    howToSteps: [
      'Upload your scanned PDF document or page image.',
      'Select the document primary language (English or Amharic).',
      'Click "Start Optical Character Recognition" to process pages in the browser.',
      'Review the UTF-8 transcript and inspect the OCR PDF to confirm which recognized text is searchable.',
    ],
    keywords: [
      'ocr pdf',
      'searchable pdf',
      'extract text from scan',
      'amharic ocr',
      'tesseract pdf ocr',
      'OCR a scanned PDF',
      'extract text from PDF scans',
      'convert scanned PDF pages to text',
      'OCR JPG PNG and WebP images',
    ],
  },

  // 11. JPG to PDF
  {
    slug: 'jpg-to-pdf',
    name: 'JPG to PDF',
    category: 'convert-to',
    title: 'JPG to PDF Converter | DocuNexa',
    description:
      'Convert JPG, PNG, WEBP, and BMP images into a clean, uniform PDF document. Batch combine images with client-side browser processing.',
    h1: 'JPG to PDF',
    canonicalUrl: `${CANONICAL_BASE}/tools/jpg-to-pdf`,
    inputFormat: 'Images (.jpg, .jpeg, .png, .webp, .bmp)',
    outputFormat: 'PDF (.pdf)',
    whatItDoes:
      'JPG to PDF transforms one or multiple raster images into a clean, paginated PDF document while preserving original image aspect ratios.',
    capabilities: [
      'Supports JPG, JPEG, PNG, WEBP, and BMP image formats',
      'Batch conversion: combines multiple image files into a single multi-page PDF',
      'Preserves original color fidelity and native pixel resolutions',
      'Custom page dimensioning matching individual photo orientations',
    ],
    limitations: [
      'Does not vectorize raster graphics into scalable CAD or SVG curves',
      'Output PDF file size correlates with the combined file sizes of input images',
    ],
    howToSteps: [
      'Select or drop one or more image files (JPG, PNG, WEBP) into the upload area.',
      'Arrange image sequence if converting multiple photos.',
      'Click "Convert to PDF" to package the images into a document.',
      'Download your combined PDF file.',
    ],
    keywords: [
      'jpg to pdf',
      'image to pdf',
      'png to pdf',
      'convert photos to pdf',
      'pictures to pdf',
      'convert JPG photos to PDF',
      'convert PNG images to PDF',
      'combine pictures into a PDF',
      'make a PDF from image files',
    ],
  },

  // 12. Word to PDF
  {
    slug: 'word-to-pdf',
    name: 'Word to PDF',
    category: 'convert-to',
    title: 'Word to PDF Online | DocuNexa',
    description:
      'Convert Microsoft Word (.docx) documents into printable PDF files. Review page layout and fonts in the generated PDF before sharing.',
    h1: 'Word to PDF',
    canonicalUrl: `${CANONICAL_BASE}/tools/word-to-pdf`,
    inputFormat: 'Microsoft Word (.docx, .doc)',
    outputFormat: 'PDF (.pdf)',
    whatItDoes:
      'Word to PDF parses Microsoft Word OpenXML (.docx) files and formats text, headings, and paragraphs into a clean, paginated PDF.',
    capabilities: [
      'Client-side OpenXML document parsing via JSZip and Mammoth',
      'Extracts headings, body paragraphs, bullet lists, and tabular data',
      'Renders clean, universal vector text onto standard PDF pages',
      'Zero server-side transmission for confidential reports and resumes',
    ],
    limitations: [
      'Word to PDF (Beta): Reconstructs text, basic formatting, and paragraphs from .docx XML. Complex WordArt, macros, dynamic ActiveX controls, multicolumn layouts, and intricate nested text boxes are simplified',
      'Legacy binary .doc format has limited browser parsing compared to modern .docx OpenXML',
    ],
    howToSteps: [
      'Upload your Microsoft Word document (.docx).',
      'Verify the document page preview.',
      'Click "Convert to PDF" to render headings and paragraphs into PDF format.',
      'Download the resulting PDF file.',
    ],
    keywords: [
      'word to pdf',
      'docx to pdf',
      'convert word document to pdf',
      'word to pdf converter',
      'convert DOCX to PDF',
      'save a Word document as PDF',
      'turn Word files into printable PDF pages',
      'convert DOCX documents online',
    ],
  },

  // 13. PowerPoint to PDF
  {
    slug: 'powerpoint-to-pdf',
    name: 'PowerPoint to PDF',
    category: 'convert-to',
    title: 'PowerPoint to PDF | DocuNexa',
    description:
      'Convert PowerPoint (.pptx) presentations into landscape PDF pages. Review slide scaling and page orientation in the exported PDF.',
    h1: 'PowerPoint to PDF',
    canonicalUrl: `${CANONICAL_BASE}/tools/powerpoint-to-pdf`,
    inputFormat: 'PowerPoint (.pptx, .ppt)',
    outputFormat: 'PDF (.pdf)',
    whatItDoes:
      'PowerPoint to PDF unpacks OpenXML presentation slide decks and converts each slide into a standard landscape PDF page.',
    capabilities: [
      'Unpacks PPTX OpenXML packages client-side using JSZip',
      'Extracts slide titles, body bullet points, and text runs',
      'Creates 16:9 standard landscape PDF slides',
      'Compiles all presentation slides into a single downloadable PDF',
    ],
    limitations: [
      'PowerPoint to PDF (Beta): Slide layouts and basic shapes supported. Audio, video embeds, 3D vector graphics, and dynamic slide transition animations cannot be represented in static PDF',
      'Complex custom SmartArt graphics may be rendered as simplified text elements',
    ],
    howToSteps: [
      'Select your PowerPoint (.pptx) presentation file.',
      'Wait for slide structure and count detection.',
      'Click "Convert to PDF" to generate landscape document pages.',
      'Download the compiled PDF presentation.',
    ],
    keywords: [
      'powerpoint to pdf',
      'pptx to pdf',
      'convert slides to pdf',
      'presentation to pdf',
      'convert PPTX to PDF',
      'save PowerPoint slides as PDF',
      'export a presentation to PDF',
      'convert PowerPoint files online',
    ],
  },

  // 14. Excel to PDF
  {
    slug: 'excel-to-pdf',
    name: 'Excel to PDF',
    category: 'convert-to',
    title: 'Excel to PDF Online | DocuNexa',
    description:
      'Convert Excel (.xlsx) and CSV spreadsheets into paginated PDF tables. Review sheet layout, page scaling, and printed columns before export.',
    h1: 'Excel to PDF',
    canonicalUrl: `${CANONICAL_BASE}/tools/excel-to-pdf`,
    inputFormat: 'Excel (.xlsx, .xls, .csv)',
    outputFormat: 'PDF (.pdf)',
    whatItDoes:
      'Excel to PDF parses spreadsheet workbooks using SheetJS, extracts tabular cells and headers, and formats them into clean PDF tables.',
    capabilities: [
      'Parses modern .xlsx workbooks and CSV comma-separated data client-side',
      'Renders structured table grids with column headers and cell values',
      'Automatic column width estimation based on cell character lengths',
      'Multi-page pagination for long spreadsheet rows',
    ],
    limitations: [
      'Excel to PDF (Beta): Converts spreadsheet data and simple table grids. Interactive VBA macros, pivot tables, and dynamic chart widgets are not rendered as live graphics',
      'Extremely wide spreadsheets with dozens of columns will wrap or paginate across sheets',
    ],
    howToSteps: [
      'Upload your Excel spreadsheet (.xlsx, .xls) or CSV file.',
      'Review detected sheet data and row structure.',
      'Click "Convert to PDF" to build paginated table grids.',
      'Download your formatted PDF document.',
    ],
    keywords: [
      'excel to pdf',
      'xlsx to pdf',
      'spreadsheet to pdf',
      'csv to pdf table',
      'convert XLSX to PDF',
      'convert CSV spreadsheets to PDF',
      'print an Excel sheet to PDF',
      'export spreadsheet tables as PDF',
    ],
  },

  // 15. HTML to PDF
  {
    slug: 'html-to-pdf',
    name: 'HTML to PDF',
    category: 'convert-to',
    title: 'HTML to PDF Online — Convert Web Markup to PDF | DocuNexa',
    description:
      'Extract readable text from HTML files into wrapped PDF pages. This local tool does not render website design, CSS, images, or JavaScript.',
    h1: 'HTML to PDF',
    canonicalUrl: `${CANONICAL_BASE}/tools/html-to-pdf`,
    inputFormat: 'HTML (.html, .htm)',
    outputFormat: 'PDF (.pdf)',
    whatItDoes:
      'HTML to PDF extracts readable text from uploaded HTML files and wraps it into printable pages. It is a text extractor, not a browser-based webpage renderer.',
    capabilities: [
      'Extracts text from uploaded .html and .htm files without executing embedded code',
      'Wraps long lines and unbroken identifiers without silently truncating characters',
      'Creates searchable vector text pages directly in browser memory',
    ],
    limitations: [
      'Does not reproduce CSS styling, webpage layout, fonts, images, SVG graphics, links, scripts, or external resources',
      'Supports up to 5 MB of source HTML and 200 output PDF pages; unsupported font glyphs are rejected rather than removed',
    ],
    howToSteps: [
      'Upload an .html or .htm file.',
      'Review the extracted text-only output and any conversion warning.',
      'Click "Convert to PDF" to generate the wrapped text pages.',
      'Download your clean PDF file.',
    ],
    keywords: [
      'html to pdf',
      'webpage to pdf',
      'convert html to pdf',
      'code to pdf',
      'convert HTML files to PDF',
      'extract HTML text into PDF pages',
      'save HTML content as PDF text',
      'convert HTML source files to PDF',
    ],
  },

  // 16. PDF to JPG
  {
    slug: 'pdf-to-jpg',
    name: 'PDF to JPG',
    category: 'convert-from',
    title: 'PDF to JPG Online — Extract PDF Pages as Images | DocuNexa',
    description:
      'Convert PDF pages into JPG images. Download selected page images individually or package multiple images into a ZIP archive.',
    h1: 'PDF to JPG',
    canonicalUrl: `${CANONICAL_BASE}/tools/pdf-to-jpg`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'Images (.jpg), ZIP archive (.zip for multi-page)',
    whatItDoes:
      'PDF to JPG renders each page of a PDF document onto an HTML5 canvas using PDF.js and exports high-resolution JPEG image files.',
    capabilities: [
      'High-resolution raster rendering using PDF.js canvas pipeline',
      'Download individual page images or all pages in a single ZIP bundle',
      'Preserves fonts, vector drawings, and embedded diagrams visually',
      'Browser-based PDF page rendering and image generation with adjustable output settings',
    ],
    limitations: [
      'Generates raster pixel graphics; text in output images is no longer selectable unless OCR is applied',
      'Very large documents with hundreds of pages require device memory to render all images',
    ],
    howToSteps: [
      'Upload your PDF document into the dropzone.',
      'Select whether to extract all pages or specific page numbers.',
      'Click "Convert to JPG" to render pages as high-resolution images.',
      'Download individual images or the complete ZIP archive.',
    ],
    keywords: [
      'pdf to jpg',
      'pdf to image',
      'convert pdf to photos',
      'extract images from pdf',
      'convert PDF pages to JPG',
      'save each PDF page as an image',
      'export PDF pages as JPEG files',
      'download PDF page images in a ZIP',
    ],
  },

  // 17. PDF to Word
  {
    slug: 'pdf-to-word',
    name: 'PDF to Word',
    category: 'convert-from',
    title: 'PDF to Word Online — Convert PDF to Editable DOCX | DocuNexa',
    description:
      'Convert PDF documents into editable Microsoft Word (.docx) files client-side. Preserves headings and paragraphs with genuine OpenXML output.',
    h1: 'PDF to Word',
    canonicalUrl: `${CANONICAL_BASE}/tools/pdf-to-word`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'Microsoft Word (.docx)',
    whatItDoes:
      'PDF to Word extracts text streams, detects heading hierarchies and paragraph boundaries, and compiles a genuine Microsoft Word (.docx) OpenXML file.',
    capabilities: [
      'Extracts structured text lines and reconstructs paragraph blocks',
      'Detects header levels (Title, Heading 1, Heading 2) using font size heuristics',
      'Generates valid Microsoft Word OpenXML (.docx) packages via docx library',
      'Completely client-side conversion ensuring document confidentiality',
    ],
    limitations: [
      'Scanned image-only PDFs without selectable text cannot produce editable Word text without OCR first',
      'Complex multi-column magazine layouts may linearize into sequential paragraphs',
    ],
    howToSteps: [
      'Upload your text-based PDF document.',
      'Inspect page count and layout information.',
      'Click "Convert to Word" to extract text and construct OpenXML paragraphs.',
      'Download the editable Microsoft Word (.docx) document.',
    ],
    keywords: [
      'pdf to word',
      'pdf to docx',
      'convert pdf to editable word',
      'pdf to docx converter',
      'convert PDF to editable DOCX',
      'extract PDF text into Word',
      'turn a PDF into a Word document',
      'convert PDF paragraphs to DOCX',
    ],
  },

  // 18. PDF to PowerPoint
  {
    slug: 'pdf-to-powerpoint',
    name: 'PDF to PowerPoint',
    category: 'convert-from',
    title: 'PDF to PowerPoint | DocuNexa',
    description:
      'Convert PDF pages to PowerPoint slides. Pages are images; extracted text is added to speaker notes, not editable slide objects.',
    h1: 'PDF to PowerPoint',
    canonicalUrl: `${CANONICAL_BASE}/tools/pdf-to-powerpoint`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'PowerPoint (.pptx)',
    whatItDoes:
      'PDF to PowerPoint renders each selected source page as a single image on a 16:9 PowerPoint slide and places extracted selectable text in speaker notes.',
    capabilities: [
      'Creates a valid OpenXML presentation (.pptx) with one slide per selected source page',
      'Renders each selected PDF page as a slide image to preserve visual appearance',
      'Places extracted selectable text in speaker notes when available',
      'Compiles the image-based slide deck locally in the browser',
    ],
    limitations: [
      'Slide artwork is a single image and is not editable as separate text, vector, table, or chart objects',
      'Selectable source text is placed in speaker notes, not recreated as slide text boxes',
      'Requires browser canvas support; up to 75 slides and 100 MB generated output per run',
    ],
    howToSteps: [
      'Upload your PDF document or presentation handout.',
      'Review page count and slide preview.',
      'Click "Convert to PowerPoint" to build the PPTX presentation.',
      'Download the image-based PowerPoint deck and review extracted text in the speaker notes.',
    ],
    keywords: [
      'pdf to powerpoint',
      'pdf to ppt',
      'pdf to pptx',
      'convert pdf to slides',
      'convert PDF to PPTX',
      'turn PDF pages into PowerPoint slides',
      'export PDF pages as presentation slides',
      'create a PowerPoint from a PDF',
    ],
  },

  // 19. PDF to Excel
  {
    slug: 'pdf-to-excel',
    name: 'PDF to Excel',
    category: 'convert-from',
    title: 'PDF to Excel Converter | DocuNexa',
    description:
      'Extract structured tables and numerical data from PDFs into Excel (.xlsx) spreadsheets using SheetJS. Includes genuine table confidence scores.',
    h1: 'PDF to Excel',
    canonicalUrl: `${CANONICAL_BASE}/tools/pdf-to-excel`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'Microsoft Excel (.xlsx)',
    whatItDoes:
      'PDF to Excel analyzes text positioning coordinates, detects tabular row/column alignments, and exports structured Microsoft Excel (.xlsx) spreadsheets.',
    capabilities: [
      'Heuristic table grid detection based on horizontal and vertical text alignments',
      'Generates genuine Microsoft Excel (.xlsx) workbooks via SheetJS',
      'Provides authentic table detection confidence scores and extracted row counts',
      'Honest diagnostic reporting: warns when scanned PDFs lack tabular text streams',
    ],
    limitations: [
      'Scanned PDFs with zero selectable text return an honest 0-row diagnostic and recommend OCR first',
      'Free-form prose or unstructured narrative text cannot be reliably mapped into tabular spreadsheet columns',
    ],
    howToSteps: [
      'Upload a PDF containing financial, statistical, or tabular data.',
      'Click "Analyze & Extract Tables" to identify rows and columns.',
      'Inspect the table preview, confidence score, and extracted rows.',
      'Download your structured Microsoft Excel (.xlsx) workbook.',
    ],
    keywords: [
      'pdf to excel',
      'pdf to xlsx',
      'extract tables from pdf',
      'pdf table to spreadsheet',
      'convert PDF tables to Excel',
      'extract rows and columns from PDF',
      'export PDF table data to XLSX',
      'turn PDF data into a spreadsheet',
    ],
  },

  // 20. PDF to PDF/A
  {
    slug: 'pdf-to-pdfa',
    name: 'PDF to PDF/A',
    category: 'convert-from',
    title: 'PDF to PDF/A (Beta) | DocuNexa',
    description:
      'Prepare PDFs for long-term archiving with PDF/A-2b, an sRGB ICC profile, and XMP metadata. Conformance is not certified without veraPDF (Beta).',
    h1: 'PDF to PDF/A',
    canonicalUrl: `${CANONICAL_BASE}/tools/pdf-to-pdfa`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'PDF (.pdf)',
    whatItDoes:
      'PDF to PDF/A (Beta) prepares document metadata toward preservation standards, injecting basic archival metadata dictionaries and sRGB color profiles.',
    capabilities: [
      'Injects basic archival XMP metadata identification schemas into document trailers',
      'Standardizes document catalog and color space identifiers',
      'Maintains original vector streams, page dimensions, and text layers',
      'Processes files locally in browser memory with zero external transmission',
    ],
    limitations: [
      'PDF to PDF/A (Beta): Injects archival XMP metadata packet and sRGB ICC profile. Conformance is NOT certified without independent validation (e.g. veraPDF validator). Strict PDF/A compliance requires font subset embedding, ICC output intents, and pre-press validation not guaranteed client-side',
      'Documents with proprietary non-embedded fonts require pre-embedding',
    ],
    howToSteps: [
      'Upload your standard PDF document.',
      'Review metadata preparation options.',
      'Click "Prepare PDF/A Metadata" to inject ISO archiving schemas.',
      'Download the archival-prepared PDF document.',
    ],
    keywords: [
      'pdf to pdfa',
      'pdf archive',
      'iso 19005',
      'pdf long term archiving',
      'pdfa converter',
      'prepare a PDF for long-term archiving',
      'convert PDF to PDF/A-2b',
      'create an archival PDF copy',
      'check PDF/A metadata and profile preparation',
    ],
  },

  // 21. Rotate PDF
  {
    slug: 'rotate-pdf',
    name: 'Rotate PDF',
    category: 'edit',
    title: 'Rotate PDF Online — Rotate PDF Pages Permanently | DocuNexa',
    description:
      'Rotate PDF pages 90°, 180°, or 270° clockwise or counter-clockwise. Permanently adjust page orientation directly in your browser.',
    h1: 'Rotate PDF',
    canonicalUrl: `${CANONICAL_BASE}/tools/rotate-pdf`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'PDF (.pdf)',
    whatItDoes:
      'Rotate PDF updates the rotation metadata dictionary of all or specific pages in a PDF document to correct upside-down or sideways pages.',
    capabilities: [
      'Rotate 90° clockwise, 180° flip, or 90° counter-clockwise (270°)',
      'Apply rotation to all pages uniformly or rotate individual pages independently',
      'Permanent metadata rotation modifying PDF page dictionary /Rotate values',
      'Instant visual preview of adjusted orientations prior to export',
    ],
    limitations: [
      'Modifies page rotation dictionaries; does not crop or re-rasterize internal content streams',
    ],
    howToSteps: [
      'Upload your PDF file to view page thumbnails.',
      'Select your desired rotation angle (90°, 180°, or 270°).',
      'Click "Rotate PDF" to apply the updated orientations permanently.',
      'Download the corrected PDF file.',
    ],
    keywords: [
      'rotate pdf',
      'turn pdf pages',
      'fix upside down pdf',
      'pdf orientation change',
      'rotate PDF pages online',
      'turn PDF pages sideways',
      'change PDF page orientation',
      'rotate selected pages in a PDF',
    ],
  },

  // 22. Add Page Numbers
  {
    slug: 'add-page-numbers',
    name: 'Add Page Numbers',
    category: 'edit',
    title: 'Add Page Numbers to PDF | DocuNexa',
    description:
      'Stamp customizable page numbers onto your PDF documents. Configure positions, numbering formats, and starting offsets with client-side browser processing.',
    h1: 'Add Page Numbers',
    canonicalUrl: `${CANONICAL_BASE}/tools/add-page-numbers`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'PDF (.pdf)',
    whatItDoes:
      'Add Page Numbers inserts vector page number stamps onto document pages at your chosen position and formatting style.',
    capabilities: [
      'Configurable positions: bottom-center, bottom-right, bottom-left, top-right, top-center',
      'Flexible numbering styles: "Page X of Y" or standard single number "X"',
      'Custom starting page number and range offsets',
      'Vector text rendering ensuring crisp numbers at any print scale',
    ],
    limitations: [
      'Page numbers are stamped onto existing margins; documents with zero margins may experience text overlap with existing footers',
      'Does not remove or mask existing pre-printed page numbers in the source scan',
    ],
    howToSteps: [
      'Upload your PDF document.',
      'Select numbering position, formatting style, and starting offset.',
      'Click "Apply Page Numbers" to stamp pagination across all sheets.',
      'Download your numbered PDF document.',
    ],
    keywords: [
      'add page numbers to pdf',
      'paginate pdf',
      'number pdf pages',
      'insert page numbers pdf',
      'insert page numbering into a PDF',
      'stamp page numbers on a document',
      'number pages in a PDF automatically',
    ],
  },

  // 23. Add Watermark
  {
    slug: 'add-watermark',
    name: 'Add Watermark',
    category: 'edit',
    title: 'Add Watermark to PDF — Text Watermark Tool | DocuNexa',
    description:
      'Add text watermarks to PDF pages with adjustable opacity, angle, and position. Preview the placement and export the watermarked PDF.',
    h1: 'Add Watermark',
    canonicalUrl: `${CANONICAL_BASE}/tools/add-watermark`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'PDF (.pdf)',
    whatItDoes:
      'Add Watermark stamps customizable vector text overlays (such as CONFIDENTIAL or DRAFT) diagonally or horizontally across document pages.',
    capabilities: [
      'Custom watermark text input with adjustable opacity (10%–100%)',
      'Custom rotation angles (e.g. 45° diagonal or 0° horizontal)',
      'Vector text overlays rendered directly onto page content streams',
      'Real-time visual preview before generating the final PDF',
    ],
    limitations: [
      'Watermarks are layered onto page content streams; does not encrypt the PDF or prevent editors from removing overlay streams',
    ],
    howToSteps: [
      'Upload your PDF file.',
      'Type your desired watermark text and configure opacity and angle.',
      'Preview the watermark overlay on your document pages.',
      'Click "Stamp Watermark" and download the protected PDF.',
    ],
    keywords: [
      'add watermark to pdf',
      'watermark pdf online',
      'stamp draft on pdf',
      'confidential watermark pdf',
      'add a text watermark to PDF',
      'stamp draft or confidential text on PDF',
      'change PDF watermark opacity and angle',
      'place a watermark on PDF pages',
    ],
  },

  // 24. Crop PDF
  {
    slug: 'crop-pdf',
    name: 'Crop PDF',
    category: 'edit',
    title: 'Crop PDF Online — Trim Margins & Adjust Viewport | DocuNexa',
    description:
      'Trim unnecessary margins and adjust page dimensions in your browser. Interactive visual bounding box with client-side browser processing.',
    h1: 'Crop PDF',
    canonicalUrl: `${CANONICAL_BASE}/tools/crop-pdf`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'PDF (.pdf)',
    whatItDoes:
      'Crop PDF modifies the CropBox and MediaBox coordinates of PDF pages to trim whitespace, isolate figures, or adjust viewable margins.',
    capabilities: [
      'Visual interactive bounding box crop tool on live canvas preview',
      'Preset alignment options: Center, Top-Left, or custom bounds',
      'Applies adjusted viewport dimensions across all pages or single pages',
      'Lossless viewport modification without downsampling source vector content',
    ],
    limitations: [
      'Cropping modifies viewable CropBox bounds; content outside the crop rectangle is hidden rather than permanently purged from the raw PDF binary',
    ],
    howToSteps: [
      'Upload your PDF to display the visual cropping canvas.',
      'Drag crop handles or enter margin offsets to define the viewable area.',
      'Preview the cropped page layout.',
      'Click "Apply Crop" and download your trimmed PDF file.',
    ],
    keywords: [
      'crop pdf',
      'trim pdf margins',
      'cut pdf whitespace',
      'resize pdf pages',
      'crop PDF pages',
      'trim white margins from PDF',
      'change PDF page crop area',
      'remove extra margins from PDF pages',
    ],
  },

  // 25. Edit PDF
  {
    slug: 'edit-pdf',
    name: 'Text Annotation Stamp (Beta)',
    category: 'edit',
    title: 'PDF Text Stamp (Beta) | DocuNexa',
    description:
      'Place custom text annotations, approval stamps, and header text onto PDF pages with exact coordinates, custom colors, and opacity in your browser.',
    h1: 'Text Annotation Stamp (Beta)',
    canonicalUrl: `${CANONICAL_BASE}/tools/edit-pdf`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'PDF (.pdf)',
    whatItDoes:
      'Text Annotation Stamp (Beta) provides browser-based text annotation stamping to place custom text labels, headers, and approval marks onto PDF pages.',
    capabilities: [
      'Add customizable text annotations with font size, color, and opacity controls',
      'Live visual coordinate positioning on document canvas',
      'Apply text stamp to current page or all document pages',
      'Burns vector text stamps directly into PDF content streams',
    ],
    limitations: [
      'Supports text annotation stamping only; does not provide vector drawing, shapes, freehand drawing, or reflow of existing text',
      'Beta tool: designed for basic annotations and document stamping',
    ],
    howToSteps: [
      'Upload your PDF document into the workspace.',
      'Type your annotation or stamp text and customize font size, opacity, and color.',
      'Position text on desired page or choose page scope (current or all pages).',
      'Click "Apply Text to PDF" to stamp and download the updated file.',
    ],
    keywords: [
      'text annotation stamp',
      'stamp pdf',
      'add text overlay pdf',
      'annotate pdf text',
      'pdf text stamper',
      'add text to PDF',
      'annotate PDF pages',
      'insert a text stamp in PDF',
      'write notes on PDF pages',
    ],
  },

  // 26. PDF Forms
  {
    slug: 'pdf-forms',
    name: 'PDF Forms',
    category: 'edit',
    title: 'Fill PDF Forms Online | DocuNexa',
    description:
      'Fill interactive PDF AcroForm text boxes and checkboxes in your browser. Export completed forms; account and usage checks remain separate.',
    h1: 'PDF Forms',
    canonicalUrl: `${CANONICAL_BASE}/tools/pdf-forms`,
    inputFormat: 'PDF (.pdf with AcroForm fields)',
    outputFormat: 'PDF (.pdf)',
    whatItDoes:
      'PDF Forms scans document structures for interactive AcroForm fields, presents an in-browser form filler, and burns values into the final PDF.',
    capabilities: [
      'Automatic detection of standard AcroForm text inputs, checkboxes, and radio buttons',
      'Dynamic in-browser form inputs mapped directly to document field names',
      'Persists filled form values into standard PDF interactive field dictionaries',
      'Provides honest warning when documents contain non-interactive scanned flat forms or proprietary Adobe XFA forms',
    ],
    limitations: [
      'Proprietary Adobe XFA forms and static flat scans cannot be filled without interactive AcroForm field dictionaries (honest notice displayed)',
      'Does not create brand-new interactive form fields from scratch',
    ],
    howToSteps: [
      'Upload your interactive PDF form.',
      'The scanner automatically detects fillable AcroForm fields.',
      'Complete field values using the structured form inputs.',
      'Click "Save & Export Form" to download your filled PDF document.',
    ],
    keywords: [
      'pdf forms',
      'fill pdf form',
      'fillable pdf',
      'acroform filler',
      'complete pdf forms online',
      'fill out a PDF form online',
      'complete interactive PDF AcroForm fields',
      'type into PDF checkboxes and text fields',
      'save a filled PDF form',
    ],
  },

  // 27. Protect PDF
  {
    slug: 'protect-pdf',
    name: 'Protect PDF',
    category: 'security',
    title: 'Protect PDF Online — Encrypt PDF with Password | DocuNexa',
    description:
      'Password-protect PDF files with supported AES encryption. Set a user password, choose the available protection options, and export the encrypted PDF.',
    h1: 'Protect PDF',
    canonicalUrl: `${CANONICAL_BASE}/tools/protect-pdf`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'PDF (.pdf)',
    whatItDoes:
      'Protect PDF encrypts PDF documents using client-side cryptographic algorithms, requiring a password to open and view the content.',
    capabilities: [
      'Client-side PDF encryption using @pdfsmaller/pdf-encrypt WebAssembly',
      'Password protection restricting unauthorized document viewing',
      'The PDF encryption operation uses browser-side processing for the selected document; sign-in and daily-usage checks are separate network requests',
      'Compatible with standard PDF readers requiring password entry',
    ],
    limitations: [
      'There is no backdoor or password recovery mechanism; if you forget the password, the file cannot be recovered',
      'Encryption is performed strictly in browser memory',
    ],
    howToSteps: [
      'Upload the PDF document you want to secure.',
      'Enter and confirm a strong password.',
      'Click "Encrypt PDF" to apply password protection locally.',
      'Download your password-protected PDF.',
    ],
    keywords: [
      'protect pdf',
      'password protect pdf',
      'encrypt pdf',
      'lock pdf',
      'secure pdf file',
      'password protect a PDF',
      'encrypt a PDF with AES password protection',
      'secure a PDF against unauthorized opening',
      'add a user password to PDF',
    ],
  },

  // 28. Unlock PDF
  {
    slug: 'unlock-pdf',
    name: 'Unlock PDF',
    category: 'security',
    title: 'Unlock PDF with Password — Unencrypted PDF | DocuNexa',
    description:
      'Create an unencrypted PDF with the correct document password. DocuNexa decrypts supported files in your browser; it cannot crack unknown passwords.',
    h1: 'Unlock PDF',
    canonicalUrl: `${CANONICAL_BASE}/tools/unlock-pdf`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'Unencrypted PDF (.pdf)',
    whatItDoes:
      'Unlock PDF uses the correct document password you provide to decrypt a supported password-protected PDF and export an unencrypted copy.',
    capabilities: [
      'Client-side decryption using @pdfsmaller/pdf-decrypt',
      'Removes viewing passwords and editing restrictions when the correct password is provided and the encryption type is supported',
      'Verifies that the decrypted PDF opens and contains pages before export',
      'The PDF password and decrypted bytes are used by the browser-side unlock operation; account and usage checks remain separate',
    ],
    limitations: [
      'Requires the correct document password and authorization to create an unlocked copy',
      'Does not guess, brute-force, or crack unknown passwords',
      'Unsupported encryption structures or damaged PDFs may fail verification',
    ],
    howToSteps: [
      'Upload the password-protected PDF file.',
      'Enter the correct document password.',
      'Click "Unlock PDF" to decrypt the byte stream in browser memory.',
      'Download and verify your unencrypted PDF copy.',
    ],
    keywords: [
      'unlock pdf',
      'unlock pdf with password',
      'remove password from pdf',
      'decrypt pdf with password',
      'unencrypted PDF',
      'un-encrypted PDF',
      'convert encrypted PDF to unencrypted PDF with password',
      'remove known PDF password',
      'create an unlocked PDF copy',
      'remove PDF restrictions with the correct password',
    ],
  },

  // 29. Sign PDF
  {
    slug: 'sign-pdf',
    name: 'Sign PDF',
    category: 'security',
    title: 'Sign PDF Online | DocuNexa',
    description:
      'Draw, type, or upload your signature and place it securely on PDF contracts and documents. Fast, private client-side signature appearance stamping.',
    h1: 'Sign PDF',
    canonicalUrl: `${CANONICAL_BASE}/tools/sign-pdf`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'PDF (.pdf)',
    whatItDoes:
      'Sign PDF lets you draw a handwritten signature, type a signature appearance, or upload a signature graphic and stamp it visually onto document pages.',
    capabilities: [
      'Draw signatures smoothly using interactive touch or mouse canvas',
      'Type signatures with stylish handwritten font appearances',
      'Upload signature images (PNG, JPG) with transparent background support',
      'Position, scale, and stamp signature appearances on any page',
    ],
    limitations: [
      'Stamps a visual signature appearance onto document pages; does NOT provide cryptographic digital signatures (X.509 PKI certificates) or cryptographic tamper-proofing',
    ],
    howToSteps: [
      'Upload your contract or agreement PDF.',
      'Draw your signature on canvas, type your name, or upload an image.',
      'Drag and place the signature box onto the designated signature line.',
      'Click "Sign & Download" to burn the signature appearance into the PDF.',
    ],
    keywords: [
      'sign pdf',
      'draw signature on pdf',
      'electronic signature pdf',
      'stamp signature pdf',
      'add a visible signature to PDF',
      'draw a signature on a PDF page',
      'place a signature image on PDF',
      'stamp a contract with a signature appearance',
    ],
  },

  // 30. Redact PDF
  {
    slug: 'redact-pdf',
    name: 'Redact PDF',
    category: 'security',
    title: 'Redact PDF Online | DocuNexa',
    description:
      'Experimental blackout tool hidden from public navigation pending independent security verification. Do not use for certified redaction.',
    h1: 'Redact PDF',
    canonicalUrl: `${CANONICAL_BASE}/tools/redact-pdf`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'PDF (.pdf)',
    whatItDoes:
      'Redact PDF provides an interactive blackout rectangle tool to visually cover sensitive names, account numbers, and confidential paragraphs.',
    capabilities: [
      'Interactive canvas to draw opaque black redaction rectangles over sensitive areas',
      'Multi-page redaction support with customizable box sizing',
      'Burns solid vector blackout rectangles permanently into visual content streams',
      'Clear, honest in-app technical notice regarding visual blackout limitations',
    ],
    limitations: [
      'Redact PDF (Hidden): Hidden from public navigation pending independent security verification. Visual blackout rectangle overlay only; does NOT sanitize or strip underlying font character streams from the raw PDF binary (not suitable for certified redaction without rasterization)',
    ],
    howToSteps: [
      'Upload your PDF to view document pages.',
      'Click and drag blackout rectangles over sensitive data or figures.',
      'Review all blackout placements.',
      'Click "Apply Redactions" and download the redacted PDF.',
    ],
    keywords: [
      'redact pdf',
      'black out text in pdf',
      'hide sensitive info pdf',
      'censor pdf',
      'legacy PDF redaction route not publicly available',
      'DocuNexa Redact PDF beta status',
      'public PDF redaction tool availability',
    ],
  },

  // 31. Compare PDF
  {
    slug: 'compare-pdf',
    name: 'Compare PDF',
    category: 'security',
    title: 'Compare PDF Documents | DocuNexa',
    description:
      'Compare two PDF versions page-by-page for added and removed selectable text, page-size changes, and rotation differences. Runs in your browser.',
    h1: 'Compare PDF',
    canonicalUrl: `${CANONICAL_BASE}/tools/compare-pdf`,
    inputFormat: 'PDF (.pdf, 2 files)',
    outputFormat: 'Markdown (.md) / Text Difference Report',
    whatItDoes:
      'Compare PDF extracts selectable text from corresponding pages, reports added and removed word tokens, and detects page dimension or rotation changes.',
    capabilities: [
      'Dual-document upload comparing original vs revised PDF versions',
      'Page-by-page comparison of selectable text with snippets from both versions',
      'Added and removed word-token details for changed pages',
      'Page dimension and rotation change detection',
      'Exportable comparison difference report in Markdown format',
    ],
    limitations: [
      'Does not perform pixel-level image comparison or inspect hidden metadata, attachments, or annotations; scanned pages require OCR before their text can be compared',
    ],
    howToSteps: [
      'Upload the original PDF version and the modified PDF version.',
      'Click "Compare Documents" to run page-by-page text and geometry comparison.',
      'Review added/removed text tokens and any page dimension or rotation changes.',
      'Download the comparison Markdown summary.',
    ],
    keywords: [
      'compare pdf',
      'pdf diff',
      'compare two pdf files',
      'pdf revision comparison',
      'compare two PDF versions',
      'find text changes between PDFs',
      'check differences across PDF pages',
      'compare PDF page size and rotation',
    ],
  },

  // 32. Document Summarizer (ai-summarizer)
  {
    slug: 'ai-summarizer',
    name: 'Document Summarizer',
    category: 'intelligence',
    title: 'PDF Summarizer & Study Notes | DocuNexa',
    description:
      'Create a structured PDF overview, key takeaways, and study questions with browser-based layout heuristics. This beta is not a generative AI summarizer.',
    h1: 'Document Summarizer',
    canonicalUrl: `${CANONICAL_BASE}/tools/ai-summarizer`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'Markdown (.md), Text (.txt)',
    whatItDoes:
      'Document Summarizer analyzes document headings and text distributions using client-side heuristics to generate structured outlines and key takeaways.',
    capabilities: [
      'Progressive layout analysis in 10-page batches directly in your browser',
      'Extracts executive overviews, key conceptual points, and study review questions',
      'Identifies document reading times and structural density metrics',
      'Zero server transmission: uses local rule-based heuristic extraction without cloud LLMs',
    ],
    limitations: [
      'Document Summarizer (Beta): Uses local rule-based heuristics and sentence ranking, NOT cloud LLMs or generative AI. Does not provide generative abstraction or complete AI summarization',
      'Scanned PDFs without text layers contain no selectable text and require OCR PDF first',
    ],
    howToSteps: [
      'Upload your text-based PDF document or report.',
      'Click "Summarize Document" to begin progressive page analysis.',
      'Review generated executive summary, key points, and study questions.',
      'Copy notes to clipboard or download as Markdown/Text.',
    ],
    keywords: [
      'document summarizer',
      'pdf summary',
      'extract key points pdf',
      'pdf study questions',
      'summarize pdf privately',
      'summarize a PDF into study notes',
      'extract key points from a PDF',
      'create a PDF overview and study questions',
      'analyze PDF headings and key sentences',
    ],
  },

  // 33. Translate PDF
  {
    slug: 'translate-pdf',
    name: 'Translate PDF',
    category: 'intelligence',
    title: 'Translate PDF — Paused for Validation | DocuNexa',
    description:
      'Currently hidden from public navigation pending validation. The existing local glossary substitutes selected terms in extracted text; it does not provide full-sentence, layout-preserving PDF translation.',
    h1: 'Translate PDF',
    canonicalUrl: `${CANONICAL_BASE}/tools/translate-pdf`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'Text (.txt)',
    whatItDoes:
      'Currently unavailable pending validation of full translated-PDF output. Existing code only extracts text and applies a local English–Amharic glossary to selected terms.',
    capabilities: [
      'Rule-based educational glossary transformation between English and Amharic (amh)',
      'Extracts page text streams client-side using PDF.js',
      'Supported glossary substitutions run in the browser and do not use external translation APIs; account and usage checks may still require the network',
      'Exports translated text file with language metadata headers',
    ],
    limitations: [
      'Translate PDF (Beta): Uses in-memory glossary and phrase lookup. English is primary; Amharic is Beta; Afaan Oromo and Tigrinya are Experimental. Translation quality is not certified',
      'Local rule-based translation engine focused on educational terminology; non-supported languages are honestly reported as unsupported rather than fabricating machine translations',
    ],
    howToSteps: [
      'Upload your educational PDF document.',
      'Select target translation language (Amharic).',
      'Click "Translate Document Text" to run local glossary transformation.',
      'Review and download the translated text output.',
    ],
    keywords: [
      'translate pdf',
      'english to amharic pdf',
      'amharic translation pdf',
      'local pdf translation',
      'replace English PDF terms with Amharic glossary entries',
      'English to Amharic PDF glossary tool',
      'translate supported PDF vocabulary',
      'Amharic glossary substitution for PDF text',
    ],
  },

  // 34. PDF to Markdown
  {
    slug: 'pdf-to-markdown',
    name: 'PDF to Markdown',
    category: 'intelligence',
    title: 'PDF to Markdown Converter | DocuNexa',
    description:
      'Convert PDF document hierarchy into clean, structured Markdown for Obsidian, Notion, or GitHub. Client-side conversion in your browser.',
    h1: 'PDF to Markdown',
    canonicalUrl: `${CANONICAL_BASE}/tools/pdf-to-markdown`,
    inputFormat: 'PDF (.pdf)',
    outputFormat: 'Markdown (.md)',
    whatItDoes:
      'PDF to Markdown analyzes document text typography and spacing to convert PDF chapters, headings, and paragraphs into formatted Markdown (.md).',
    capabilities: [
      'Heuristic heading level detection (# H1, ## H2, ### H3) based on font sizes',
      'Reconstructs body paragraphs, bullet lists, and code blocks cleanly',
      'Exports standard GitHub Flavored Markdown compatible with Obsidian, Notion, and Logseq',
      'Completely client-side conversion ensuring sensitive notes remain private',
    ],
    limitations: [
      'Relies on typography and font sizing heuristics; documents without consistent font hierarchies may require manual heading level tweaks',
      'Scanned PDFs without text streams require OCR first',
    ],
    howToSteps: [
      'Upload your PDF document or textbook chapter.',
      'Click "Convert to Markdown" to parse typography and heading levels.',
      'Inspect the Markdown preview and copy or download the file.',
      'Import the clean .md file directly into Obsidian, Notion, or your notes app.',
    ],
    keywords: [
      'pdf to markdown',
      'pdf to md',
      'convert pdf to obsidian',
      'pdf to notion',
      'markdown converter',
      'convert PDF to Markdown',
      'extract PDF headings into Markdown',
      'export PDF structure as MD',
      'turn a PDF into Markdown notes',
    ],
  },

  // 35. Batch PDF Processing
  {
    slug: 'batch-pdf-processing',
    name: 'Batch PDF Processing',
    category: 'optimize',
    title: 'Batch PDF Processing | DocuNexa',
    description: 'Merge, split, or compress up to 10 PDFs in one browser session. Limits: 20 MB per file and 50 MB combined.',
    h1: 'Batch PDF Processing',
    canonicalUrl: `${CANONICAL_BASE}/tools/batch-pdf-processing`,
    inputFormat: 'PDF (.pdf), up to 10 files with 20 MB per file and 50 MB combined',
    outputFormat: 'PDF (.pdf), ZIP bundle (.zip)',
    whatItDoes: 'Batch PDF Processing applies merge, split-every-N-pages, or per-file compression to a selected group of PDF documents in browser memory.',
    capabilities: [
      'Merge selected PDFs in their chosen order',
      'Split every input PDF into groups containing a configurable number of pages',
      'Compress selected PDFs individually and report actual output sizes',
      'Download outputs individually or together in a ZIP archive',
    ],
    limitations: [
      'Maximum 10 files, 20 MB per file, and 50 MB combined in this beta workspace',
      'PDF compression depends on document contents; already-compressed files may not shrink',
      'Merged PDFs may not retain every interactive form field, bookmark, or vendor-specific feature',
    ],
    howToSteps: [
      'Choose the batch operation: merge, split into page groups, or compress',
      'Select up to 10 PDF files and review the size limits',
      'Configure the split page-group size when using the split operation',
      'Run processing and download individual results or the ZIP bundle',
    ],
    keywords: [
      'batch pdf',
      'bulk pdf processing',
      'batch merge pdf',
      'batch split pdf',
      'compress multiple pdfs',
      'batch process multiple PDF files',
      'merge several PDFs in one batch',
      'split multiple PDFs into page groups',
      'compress multiple PDF files together',
    ],
  },

  // 36. English–Amharic Glossary Translator (Hidden — Validation Pending)
  {
    slug: 'ai-pdf-translator',
    name: 'English–Amharic Glossary Translator',
    category: 'intelligence',
    title: 'English–Amharic Glossary — Paused | DocuNexa',
    description: 'Currently hidden from public navigation pending validation of a complete translated-PDF output. Existing code performs glossary word substitution only; it is not AI or full-sentence PDF translation.',
    h1: 'English–Amharic Glossary Translator',
    canonicalUrl: `${CANONICAL_BASE}/tools/ai-pdf-translator`,
    inputFormat: 'English PDF (.pdf), selectable text, up to 25 analyzed pages',
    outputFormat: 'Glossary-substituted text (.txt)',
    whatItDoes: 'Extracts selectable PDF text and replaces occurrences of terms in a limited local English-to-Amharic glossary.',
    capabilities: [
      'Reconstructs selectable PDF text in reading order where PDF.js exposes text coordinates',
      'Replaces supported terminology with Amharic glossary entries and counts actual occurrences',
      'Reports analyzed page count, text-bearing pages, skipped pages, and remaining unprocessed pages',
      'Downloads the resulting text as a UTF-8 TXT file',
    ],
    limitations: [
      'This is terminology substitution, not a neural translator or full-sentence translation engine',
      'Only words in the current glossary are replaced; unmatched English text remains English',
      'At most the first 25 pages are analyzed and the original PDF layout is not preserved',
    ],
    howToSteps: [
      'Choose an English PDF with selectable text',
      'Run the glossary replacement process',
      'Review the matched terms and page-coverage counts',
      'Download the text output and verify the Amharic terminology before reuse',
    ],
    keywords: [
      'English Amharic glossary',
      'Amharic glossary PDF',
      'local terminology replacement',
      'translate PDF terms',
      'English to Amharic PDF glossary substitution',
      'replace supported terms in PDF text',
      'PDF vocabulary translation helper',
      'Amharic glossary for English PDF terms',
    ],
  },

  // 37. Text Clarity Improver (Open Beta)
  {
    slug: 'ai-humanizer',
    name: 'Text Clarity Improver',
    category: 'intelligence',
    title: 'Text Clarity Improver — Simplify Wordy Writing | DocuNexa',
    description: 'Simplify selected wordy phrases with local rules. It does not use AI, determine authorship, or promise detector evasion.',
    h1: 'Text Clarity Improver',
    canonicalUrl: `${CANONICAL_BASE}/tools/ai-humanizer`,
    inputFormat: 'Pasted text',
    outputFormat: 'Edited text for review and copying',
    whatItDoes: 'Applies a defined set of phrase substitutions to shorten common wordy expressions and improve clarity.',
    capabilities: [
      'Simplifies selected verbose expressions using transparent local rules',
      'Preserves all text outside supported replacements and keeps replacement capitalization aligned with the source phrase',
      'Keeps processing in the current browser session and offers copying of the edited text',
    ],
    limitations: [
      'This is a rule-based text editor, not a generative writing or humanization model',
      'Only listed phrases are transformed; meaning, tone, and grammar must be reviewed by the user',
      'It does not assess authorship or promise to bypass AI-detection systems',
    ],
    howToSteps: [
      'Paste the text you want to simplify',
      'Choose Improve clarity and flow',
      'Review the revised wording and capitalization',
      'Copy the edited text after confirming the meaning is unchanged',
    ],
    keywords: [
      'text clarity improver',
      'simplify writing',
      'rewrite verbose phrases',
      'rule based editor',
      'simplify wordy text phrases',
      'improve clarity of written sentences',
      'rewrite selected phrases more simply',
      'reduce wordiness in text',
    ],
  },

  // 38. Writing Pattern Analyzer (Open Beta)
  {
    slug: 'ai-writing-detector',
    name: 'Writing Pattern Analyzer',
    category: 'intelligence',
    title: 'Writing Pattern Analyzer — Text Statistics | DocuNexa',
    description: 'Analyze word counts, sentence length, vocabulary diversity, and repetition. Statistics cannot identify whether text was written by a human or AI.',
    h1: 'Writing Pattern Analyzer',
    canonicalUrl: `${CANONICAL_BASE}/tools/ai-writing-detector`,
    inputFormat: 'Pasted text (minimum 40 words)',
    outputFormat: 'Descriptive writing statistics',
    whatItDoes: 'Reports measurable text statistics and readability indicators without assigning an AI-authorship probability.',
    capabilities: [
      'Counts words, characters, paragraphs, and sentences',
      'Reports average, median, longest, and long-sentence counts',
      'Reports vocabulary uniqueness, repeated words, and common transition phrases',
      'Runs locally without sending pasted text to an AI detector service',
    ],
    limitations: [
      'These are descriptive text statistics and cannot establish authorship',
      'Human and AI writing styles overlap; this tool does not produce an AI probability or verdict',
      'At least 40 words are required for this beta analysis',
    ],
    howToSteps: [
      'Paste at least 40 words into the review area',
      'Run the writing-pattern analysis',
      'Review sentence and vocabulary statistics as readability indicators',
      'Do not use the report as sole evidence of authorship or misconduct',
    ],
    keywords: [
      'writing pattern analyzer',
      'writing statistics',
      'sentence length analysis',
      'vocabulary diversity',
      'analyze sentence length and vocabulary',
      'check writing repetition and transitions',
      'review text statistics and word counts',
      'analyze writing patterns without authorship claims',
    ],
  },

  // 39. Search Inside PDF (Open Beta)
  {
    slug: 'chat-with-pdf',
    name: 'Search Inside PDF',
    category: 'intelligence',
    title: 'Search Inside PDF (Beta) | DocuNexa',
    description: 'Find matching passages in searchable PDFs with local keyword retrieval and page references. No conversational or generative AI model is used.',
    h1: 'Search Inside PDF',
    canonicalUrl: `${CANONICAL_BASE}/tools/chat-with-pdf`,
    inputFormat: 'PDF (.pdf), selectable text up to 25 MB',
    outputFormat: 'Up to five matching passages with source page numbers',
    whatItDoes: 'Extracts selectable PDF text, reconstructs lines from text coordinates, and ranks sentences against meaningful terms in a question.',
    capabilities: [
      'Extracts selectable PDF text locally with PDF.js',
      'Reconstructs text lines before ranking candidate passages',
      'Ignores common question stopwords, boosts matching phrases, and removes duplicate excerpts',
      'Returns up to five matching passages with source page numbers',
    ],
    limitations: [
      'This is keyword retrieval, not conversational reasoning or a generative answer system',
      'Scanned PDFs without selectable text require OCR before use',
      'Results depend on words present in the document; verify the cited source passages directly',
    ],
    howToSteps: [
      'Choose a searchable PDF',
      'Wait for local text extraction to finish',
      'Search with a specific document term, subject, or phrase',
      'Review each matching passage and its source page',
    ],
    keywords: [
      'search inside PDF',
      'search PDF text',
      'find a passage in PDF',
      'PDF page references',
      'search text inside a PDF',
      'find relevant passages in a PDF',
      'retrieve PDF passages by keyword',
      'locate information in searchable PDF pages',
    ],
  },

  // 40. Secure PDF Redaction (Open Beta)
  {
    slug: 'secure-pdf-redaction',
    name: 'Secure PDF Redaction',
    category: 'security',
    title: 'Secure PDF Redaction (Beta) | DocuNexa',
    description: 'Redact selected PDF page regions locally by rasterizing affected pages. Review every page; this beta is not certified forensic redaction.',
    h1: 'Secure PDF Redaction',
    canonicalUrl: `${CANONICAL_BASE}/tools/secure-pdf-redaction`,
    inputFormat: 'PDF (.pdf), unencrypted documents only',
    outputFormat: 'Redacted PDF (.pdf)',
    whatItDoes: 'Secure PDF Redaction lets users draw redaction regions on selected PDF pages and rebuilds affected pages as raster images within a new PDF document.',
    capabilities: [
      'Interactive page preview and redaction-region drawing',
      'Strict all-or-nothing validation of redaction coordinates',
      'Rasterizes affected pages with opaque masks to remove underlying selectable text and vectors',
      'Rebuilds output without original document metadata or form dictionaries',
      'Supports cancellation and rejects encrypted documents or failed encryption checks',
    ],
    limitations: [
      'Open beta: users must inspect the exported PDF and verify that all sensitive information is covered before sharing',
      'Unmarked sensitive content on unaffected pages is not removed; review the complete document',
      'The tool is not a legal, regulatory, or independently certified forensic redaction service',
    ],
    howToSteps: [
      'Choose an unencrypted PDF',
      'Review each page and draw a redaction region over the sensitive content',
      'Check every configured region and apply permanent redaction',
      'Download the rebuilt PDF and independently verify the output before distribution',
    ],
    keywords: [
      'secure PDF redaction',
      'permanent PDF redaction',
      'remove sensitive PDF content',
      'redact PDF',
      'rasterize selected PDF regions for redaction',
      'cover selected content in PDF pages',
      'remove visible underlying page content beneath selected regions',
      'review rasterized PDF redaction output',
    ],
  },

  // 41. PDF Metadata Editor (Open Beta)
  {
    slug: 'pdf-metadata-editor',
    name: 'PDF Metadata Editor',
    category: 'edit',
    title: 'PDF Metadata Editor (Beta) | DocuNexa',
    description: 'Edit standard PDF title, author, subject, keywords, creator, and producer fields. XMP and embedded metadata may remain.',
    h1: 'PDF Metadata Editor',
    canonicalUrl: `${CANONICAL_BASE}/tools/pdf-metadata-editor`,
    inputFormat: 'PDF (.pdf), up to 25 MB',
    outputFormat: 'Updated PDF (.pdf)',
    whatItDoes: 'PDF Metadata Editor reads and updates the standard document information dictionary using pdf-lib.',
    capabilities: [
      'Reads existing title, author, subject, keywords, creator, and producer values',
      'Edits standard document information fields',
      'Can clear the supported standard fields and create a new PDF output',
    ],
    limitations: [
      'XMP packets, embedded-file metadata, custom dictionaries, and other application-specific data are not guaranteed to be removed',
      'This beta is not a complete forensic metadata scrub',
      'Password-protected or unsupported PDFs may fail to open',
    ],
    howToSteps: [
      'Choose a PDF document',
      'Review the current standard metadata fields',
      'Edit the values or choose to clear the supported fields',
      'Save and inspect the new PDF properties before sharing',
    ],
    keywords: [
      'PDF metadata editor',
      'edit PDF properties',
      'remove PDF author',
      'document metadata',
      'edit PDF metadata',
      'change PDF title and author',
      'remove standard PDF document properties',
      'edit PDF subject and keywords',
    ],
  },

  // 42. Flatten PDF (Open Beta)
  {
    slug: 'flatten-pdf',
    name: 'Flatten PDF',
    category: 'edit',
    title: 'Flatten PDF Forms (Beta) | DocuNexa',
    description: 'Flatten supported PDF AcroForm fields into page content. XFA forms, comments, stamps, and unrelated annotations are not supported.',
    h1: 'Flatten PDF',
    canonicalUrl: `${CANONICAL_BASE}/tools/flatten-pdf`,
    inputFormat: 'Fillable PDF (.pdf), up to 25 MB',
    outputFormat: 'Flattened PDF (.pdf)',
    whatItDoes: 'Flatten PDF updates supported AcroForm field appearances and merges them into the page content so those fields are no longer interactive.',
    capabilities: [
      'Inspects supported AcroForm field count before processing',
      'Updates field appearances using an embedded standard font',
      'Flattens supported fields into page content',
    ],
    limitations: [
      'XFA forms are rejected rather than processed incorrectly',
      'Comments, stamps, and other annotation categories are not flattened by this tool',
      'If no supported interactive form fields exist, the operation is rejected',
    ],
    howToSteps: [
      'Choose a fillable PDF',
      'Review the detected interactive field count',
      'Run the flattening operation',
      'Download and inspect the PDF; flattened fields are no longer editable',
    ],
    keywords: [
      'flatten PDF',
      'flatten PDF forms',
      'AcroForm flatten',
      'make PDF fields non editable',
      'flatten PDF form fields',
      'flatten AcroForm fields into page content',
      'make PDF form fields non-interactive',
      'create a flattened PDF copy',
    ],
  },

  // 43. PDF Accessibility Checker (Open Beta)
  {
    slug: 'pdf-accessibility-checker',
    name: 'PDF Accessibility Checker',
    category: 'intelligence',
    title: 'PDF Accessibility Checker — Tags and Structure | DocuNexa',
    description: 'Review PDF metadata, tags, headings, and figure alt text. The report is advisory and does not certify PDF/UA or WCAG compliance.',
    h1: 'PDF Accessibility Checker',
    canonicalUrl: `${CANONICAL_BASE}/tools/pdf-accessibility-checker`,
    inputFormat: 'PDF (.pdf), up to 25 MB',
    outputFormat: 'Accessibility review report (.txt)',
    whatItDoes: 'PDF Accessibility Checker inspects accessible document metadata and structure-tree signals exposed by PDF.js and summarizes findings in a downloadable report.',
    capabilities: [
      'Checks document title and language metadata',
      'Inspects available page structure trees',
      'Counts heading and tagged figure elements and checks exposed figure alternative text',
      'Exports a simple text report with pass, review, and unknown indicators',
    ],
    limitations: [
      'Automated checks are indicative only and may not expose all accessibility features',
      'The report does not certify PDF/UA, WCAG, reading order, keyboard access, contrast, or assistive-technology behavior',
      'Manual testing with relevant assistive technologies remains necessary',
    ],
    howToSteps: [
      'Choose a PDF document',
      'Run the available metadata and structure checks',
      'Review pass, review, and unknown findings',
      'Download the advisory report and perform manual accessibility testing',
    ],
    keywords: [
      'PDF accessibility checker',
      'PDF tags',
      'PDF/UA',
      'WCAG PDF review',
      'alt text',
      'check PDF tags and headings',
      'review PDF accessibility structure',
      'inspect PDF figure alt text',
      'create an advisory PDF accessibility report',
    ],
  },

  // 44. Extract Images from PDF (Open Beta)
  {
    slug: 'extract-images-from-pdf',
    name: 'Extract Images from PDF',
    category: 'convert-from',
    title: 'Extract Images from PDF — Export Images as PNG | DocuNexa',
    description: 'Extract supported embedded PDF raster images as PNG files in a ZIP. Vector artwork, image masks, and unsupported encodings are excluded.',
    h1: 'Extract Images from PDF',
    canonicalUrl: `${CANONICAL_BASE}/tools/extract-images-from-pdf`,
    inputFormat: 'PDF (.pdf), up to 25 MB and 80 pages',
    outputFormat: 'Extracted raster image objects as PNG files in a ZIP archive',
    whatItDoes: 'Reads PDF.js image-paint operators, resolves embedded image XObjects and inline raster data, and converts decoded pixels to PNG files.',
    capabilities: [
      'Extracts supported embedded raster image objects rather than rendering entire pages',
      'Exports each decoded image with its source page number in the filename',
      'Reports the number of extracted and skipped image objects',
      'Applies per-image and document-wide pixel limits to bound browser memory use',
    ],
    limitations: [
      'Vector drawings, text, image masks, and unsupported PDF image encodings are not exported as raster images',
      'The tool returns an explicit no-images message instead of substituting full-page screenshots',
      'Extracted data is converted to PNG; the original compressed JPEG/JPX byte stream is not preserved',
    ],
    howToSteps: [
      'Choose a PDF that contains embedded raster images',
      'Run embedded image extraction',
      'Review the extracted/skipped object summary',
      'Download the ZIP and inspect the PNG files',
    ],
    keywords: [
      'extract embedded images from PDF',
      'PDF image XObject extraction',
      'embedded raster images',
      'PDF images to PNG',
      'extract images embedded in PDF',
      'export PDF images as PNG',
      'save PDF images in a ZIP file',
      'extract raster pictures from PDF pages',
    ],
  },

];

export function getToolSeoData(slug: string): ToolSeoRecord {
  const found = SEO_TOOL_RECORDS.find((r) => r.slug === slug);
  if (!found) {
    const tool = getToolBySlug(slug);
    if (!tool) {
      throw new Error(`Invalid tool slug requested: ${slug}`);
    }
    return {
      slug: tool.slug,
      name: tool.name,
      category: tool.category,
      title: `${tool.name} — Free In-Browser PDF Tool | DocuNexa`,
      description: tool.description,
      h1: tool.name,
      canonicalUrl: `${CANONICAL_BASE}/tools/${tool.slug}`,
      inputFormat: 'PDF (.pdf)',
      outputFormat: 'PDF (.pdf)',
      whatItDoes: tool.description,
      capabilities: [tool.description],
      limitations: ['Processing is limited by browser memory.'],
      howToSteps: ['Upload your file', 'Configure options', 'Download processed document'],
      keywords: tool.keywords,
    };
  }
  return found;
}
