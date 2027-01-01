# DocuNexa Tool Resource & Quality Roadmap

## Purpose

This document records the libraries already present in DocuNexa, what each one can reliably do, where it belongs, and which improvements should be made before expanding feature claims. The roadmap intentionally distinguishes a parser/converter from a standards validator and a local heuristic from a generative AI service.

## Current resource inventory

| Resource | Present in package | Best DocuNexa use | Current boundary / engineering action |
|---|---|---|---|
| [PDF.js](https://mozilla.github.io/pdf.js/getting_started/) | `pdfjs-dist` | Read PDF structure, extract selectable text, render pages, inspect text positions and image operators. | Continue using the Display API for document processing. Keep worker, CMap, and standard-font assets pinned and same-origin. Add mixed-font, rotated-page, malformed-file, multi-column, RTL, and image-only fixtures. |
| [pdf-lib](https://pdf-lib.js.org/docs/api/classes/pdfdocument) | `pdf-lib` | Merge/split/copy pages, edit standard metadata, manipulate AcroForms, draw overlays, build PDFs. | It is not a full PDF round-trip preservation engine. Test forms, annotations, outlines, attachments, signatures, metadata, and unsupported object types separately before claiming they are preserved. |
| [Tesseract.js](https://github.com/naptha/tesseract.js) | `tesseract.js` | Browser Web Worker OCR for rendered page images. | Tesseract.js itself does not parse PDF files; DocuNexa must continue rendering PDF pages with PDF.js first. Reuse one worker for a multi-page job and terminate it after the job. Benchmark English and Amharic using a labelled corpus; show recognition quality warnings and per-page confidence where available. |
| [SheetJS Community Edition](https://docs.sheetjs.com/docs/) | `xlsx` 0.20.3 | Parse XLSX/CSV cell data and create workbook output. | Use `XLSX.read(ArrayBuffer, ...)` in browsers; `readFile` is not a browser API. CE should be treated as raw data extraction, not complete Excel rendering: styling, charts, images, and PivotTable fidelity are not assured. Add formula, date, merged-cell, hidden-sheet, wide-sheet, and large-workbook tests. |
| [Mammoth.js](https://github.com/mwilliamson/mammoth.js) | `mammoth` | Semantic DOCX paragraph, heading, list, table-text, and image extraction for an improved Word-to-PDF pipeline. | Mammoth aims for clean semantic HTML, not exact Word layout reproduction. It does not sanitize the resulting HTML. Sanitize before rendering, keep external file access disabled, cap size and processing time, and run parsing in a worker or isolated process for untrusted files. |
| [PptxGenJS](https://gitbrent.github.io/PptxGenJS/docs/introduction/) | `pptxgenjs` | Create editable PowerPoint output from structured text, tables, images, and generated charts/slides. | It is a presentation-generation library, not a general importer or faithful renderer for arbitrary input PPTX files. Keep “PPTX to PDF” claims aligned to the actual input parser; use a dedicated, isolated Office renderer if faithful import rendering becomes a requirement. |
| [veraPDF](https://docs.verapdf.org/validation/) | Not installed | Independent PDF/A and PDF/UA preflight validation in CI or an isolated validation worker. | Best candidate for validating PDF/A output before claiming conformance. For PDF/UA, veraPDF performs machine-verifiable checks only; human checkpoints remain necessary. It is a Java application and must be deployed in an isolated, resource-limited environment—not blindly bundled into the Next.js browser runtime. |

## Improvements by tool family

### Read, organize, and edit

1. Keep PDF.js as the read/render/extraction engine and pdf-lib as the write/modify engine. Do not assume that a file which reopens will preserve every unsupported PDF feature.
2. Build regression fixtures covering encrypted files, object streams, embedded fonts, non-Latin fonts, rotated/cropped pages, transparency, annotations, AcroForms, outlines, attachments, and digital signatures.
3. For text stamps, test the actual PDF text transform, coordinates, opacity, and selected-page scope—not only that the output file exists.
4. Keep compression claims tied to measured byte output. Do not promise raster downsampling unless the current compression path actually performs it.

### OCR and multilingual documents

1. Continue rendering PDF pages through PDF.js before passing page images to Tesseract.js.
2. Keep one worker alive during a multi-page run and terminate it in a `finally` block.
3. Benchmark English and Amharic independently. The Amharic OCR path should not be described as reliable until it passes a human-labelled test corpus across scan quality, font, rotation, skew, and resolution.
4. Preserve the original transcript even if the searchable text layer cannot faithfully represent every Ethiopic glyph. Report transcript and searchable-PDF status separately.
5. Measure worker memory, language-model download size, page render time, and OCR time. Enforce page, file-size, pixel, and timeout budgets before raising the current limits.

### Office conversion

1. DOCX-to-PDF should use a semantic conversion pipeline for headings, paragraphs, lists, and tables, with HTML sanitization before rendering. It should not claim exact Word pagination or typography unless those are independently reproduced.
2. XLSX-to-PDF should report unsupported formulas, images, charts, pivot tables, merged cells, and styles rather than silently dropping them.
3. PPTX-to-PDF should make a clear distinction between an editable slide reconstruction and a faithful rendering of the original presentation. PptxGenJS is useful for creating new slides; it does not solve arbitrary PPTX import fidelity.
4. PDF-to-Word/PowerPoint/Excel should expose source-confidence and conversion warnings, and tests should inspect the downloaded package contents, text, page/slide counts, and the supported structure.

### PDF security, metadata, and accessibility

1. Secure redaction needs tests for selected-page text, vector content, images, hidden text, attachments, annotations, optional content, metadata, and unaffected pages. Keep the “not a certified legal/forensic redaction service” disclosure.
2. Metadata editing is limited to the standard PDF Info dictionary unless XMP and embedded metadata are deliberately handled and verified.
3. Accessibility checks should report each automated finding and distinguish it from human review. Do not issue a PDF/UA or WCAG conformance badge from metadata/tag presence alone.
4. Add a veraPDF validation step to a controlled CI/isolated runner for the PDF/A candidate output. Store the machine-readable report with the test artifact; never label a file compliant when preflight does not pass.

### Search and local text assistance

1. Search Inside PDF should use page-aware text extraction, token normalization, phrase matching, and a transparent ranking explanation. It must identify image-only pages and recommend OCR.
2. Text Clarity Improver and Writing Pattern Analyzer are local deterministic/statistical tools today. Keep their names and disclosures accurate; do not advertise them as generative AI or AI-authorship detectors.
3. The Amharic translator currently performs bounded glossary substitutions, not general translation. A larger glossary may improve terminology coverage, but it does not make it a full sentence-translation engine.
4. A future generative workflow requires an explicitly approved server-side AI provider, privacy and retention rules, a persistent token ledger, model spend caps, and measured language-quality evaluations.

## Subscription usage accounting

The current public tools execute locally in the browser and do not consume Nemotron inference tokens. Therefore the plan allowance is **per-tool processing runs per UTC day**, not fictitious AI tokens. One accepted processing start uses one run; a retry after a failed processing attempt is another run. Each tool has its own cap; there is no shared pool across tools. The values are declared centrally in `src/lib/tools/toolUsagePolicy.ts`.

| Plan tier | Light text tool | Standard PDF tool | Conversion tool | Resource-intensive tool |
|---|---:|---:|---:|---:|
| Free | 15/day | 5/day | 3/day | 1/day |
| Standard (Weekly/Monthly/Yearly) | 60/day | 25/day | 15/day | 8/day |
| Pro (Weekly/Monthly/Yearly Pro) | 120/day | 60/day | 30/day | 15/day |
| Lifetime Ad-Free (grandfathered) | 60/day | 25/day | 15/day | 8/day |

All allowances reset at 00:00 UTC. Limits apply separately to each tool. The current daily counter uses the persistent `public.rate_limits` store and fails closed when the limiter service cannot verify a run.

**Release requirement:** Staging already has the earlier `20261121000000` atomic UPSERT migration, while Production still has the older `SELECT ... FOR UPDATE` implementation. The new additive `20261206090000_harden_atomic_rate_limit_function.sql` migration hardens both with an empty search_path, bounded arguments/counters, and service-role-only execution. It is not applied to either environment in this PR. Apply and concurrency-test it in Staging first; only then schedule Production migration after explicit release approval.

## Acceptance gates before expanding claims

- Every published tool has a registered execution record and a workload class.
- Every execution path calls the shared server-side daily quota guard.
- Quota tests cover free, standard, pro, expired, and lifetime profiles.
- Browser acceptance confirms a successful run reduces the visible per-tool allowance and a denied run does not start document processing.
- PDF output is reopened and checked for meaningful content, not merely a non-empty download.
- Resource-heavy tools have documented file, page, pixel, CPU, and memory bounds.
- Standards claims are backed by independent validation and human review where required.
- AI claims are enabled only after the approved provider, data-processing controls, persistent token accounting, and model-quality tests are in place.

## Registered tool-by-tool implementation map (44 registered tools: 41 public, 3 hidden or safety-held)

This map includes internal implementation notes for hidden or safety-held registry entries. The two glossary-based translation routes and the safety-held Redact PDF entry are excluded from public navigation, sitemap, manual, and AI-readable catalogues until their respective release requirements pass.

This is the source-level execution map for the current public catalogue. “Current path” describes the engine the code calls today; it does not imply exact round-trip fidelity for every PDF or Office feature.

| Public tool | Current processing resources | Honest boundary / next improvement |
|---|---|---|
| PDF Unit Cutter | PDF.js, pdf-lib, document structure detection, local hierarchy heuristics | Continue benchmarking textbook TOCs, mixed heading styles, duplicate page numbers, and Amharic/English mixed text. Review uncertain hierarchy matches before splitting. |
| Split PDF | pdf-lib page copying | Verify valid page ranges, reversed ranges, encrypted files, and output page order. |
| Merge PDF | pdf-lib page copying | Test mixed page sizes, rotation, bookmarks, forms, annotations, and digital signatures; unsupported metadata may not survive. |
| Remove Pages | pdf-lib page selection/copy | Verify deleting first/last/all pages is rejected safely and retained pages preserve order. |
| Extract Pages | pdf-lib page selection/copy | Test duplicate, reverse, and sparse page selections; verify output page count. |
| Organize PDF | PDF.js thumbnails plus pdf-lib page reorder/rotation | Test rotation and reorder together, duplicate pages, and removed-page behavior. |
| Scan to PDF | Browser image selection/capture, image normalization, pdf-lib image embedding | Test camera formats, EXIF orientation, multi-image ordering, and very large photos. |
| Compress PDF | pdf-lib structural serialization/object-stream compaction | This is not image-DPI downsampling. Report measured output size, and do not promise every file becomes smaller. |
| Repair PDF | PDF.js/pdf-lib parse and normalization checks, secondary-parser verification | Current recovery is conservative; it cannot reconstruct missing page streams or arbitrary broken XREF/object graphs. |
| OCR PDF | PDF.js page rendering, Tesseract.js Web Worker, pdf-lib searchable text-layer output | Up to 80 PDF pages. Keep transcript and searchable-layer verification separate, especially for Amharic/Ethiopic glyphs. Benchmark language/scan quality. |
| JPG to PDF | Browser image decode/canvas, pdf-lib | Test PNG/JPEG/WEBP/BMP signatures, image rotation, page dimensions, and memory limits. |
| Word to PDF | DOCX ZIP/XML parsing, pdf-lib | Current output reconstructs supported text/paragraphs; it is not a full Microsoft Word renderer. Evaluate Mammoth for semantic HTML extraction with sanitization before any HTML rendering. |
| PowerPoint to PDF | PPTX ZIP/XML parsing and pdf-lib layout reconstruction | Does not reproduce all native slide layout, SmartArt, media, charts, transitions, or animations. PptxGenJS is a slide-authoring library, not an arbitrary PPTX importer. |
| Excel to PDF | SheetJS CE cell parsing, pdf-lib table pagination | Reconstructs supported cell data, not all Excel styles, charts, images, pivots, or formula calculations. Add workbook edge-case tests. |
| HTML to PDF | Browser HTML parsing/rendering and PDF generation | Sanitize untrusted markup, prevent remote resource fetches, and bound DOM/image complexity. Test fonts, SVG, tables, page breaks, and long pages. |
| PDF to JPG | PDF.js canvas renderer | Bound page count, output scale, pixel count, and total browser memory. Test transparency, rotation, and mixed page dimensions. |
| PDF to Word | PDF.js text/coordinate extraction, docx package | Reconstructs editable text, not original Word layout. Test multi-column order, RTL text, tables, fonts, and page breaks. |
| PDF to PowerPoint | PDF.js page/text extraction, PptxGenJS | Creates a new editable/reconstructed presentation. It is not a pixel-perfect or original-object recovery path. Test slide order and large content. |
| PDF to Excel | PDF.js text-position extraction, SheetJS CE workbook generation | Table detection is heuristic; expose confidence and warnings for narrative layouts, merged cells, irregular columns, and scans. |
| PDF to PDF/A | Custom PDF/A preparation and internal preflight engine; XMP/ICC handling | Internal preflight is not independent ISO certification. Add veraPDF to an isolated validation pipeline before making conformance claims. |
| Rotate PDF | pdf-lib page rotation | Test mixed inherited page rotation and visible orientation after saving/reopening. |
| Add Page Numbers | pdf-lib vector text placement | Test page ranges, existing rotations, margins, and number formats. |
| Add Watermark | pdf-lib vector text/image overlay | Test 0°/45° rotation, opacity, placement, page scope, and embedded-font limitations. |
| Crop PDF | pdf-lib crop-box manipulation | Verify MediaBox/CropBox interaction and visible rendered page dimensions. |
| Text Annotation Stamp | pdf-lib vector text stamping | It is a text stamp, not general freehand drawing or text reflow. Current explicit 0° rotation default bug has been fixed and regression-tested in source. |
| PDF Forms | pdf-lib AcroForm detection and field updates | Supports interactive AcroForms, not scanned visual form lines or XFA forms. Verify values and flattened appearance. |
| Protect PDF | pdf-encrypt library | Test encrypted output with independent readers, password handling, and unsupported encryption variants. |
| Unlock PDF | pdf-decrypt library | Only for documents the user is authorized to unlock; verify the output opens without the source password. |
| Sign PDF | Signature drawing/embedding and signpdf signing stack where configured | A visual signature image is not the same as a cryptographic certificate-backed signature. UI must distinguish these modes and validate certificate trust separately. |
| Compare PDF | PDF text/page extraction and local difference analysis | Reports detected differences; it is not a forensic proof of all visual/object changes. Add image-only, rotated, font, and annotation fixtures. |
| Document Summarizer | PDF.js extraction plus local rule-based sentence/heading heuristics | Not Nemotron or generative AI today. Improve evidence-grounded section extraction and explicit sparse-text/scanned-page handling. |
| Translate PDF | PDF.js extraction plus local English/Amharic glossary rules | Terminology substitution only; not full translation. Unsupported languages must stay clearly marked and must not silently fall back to English. |
| PDF to Markdown | PDF.js extraction plus local heading/list reconstruction | Structural reconstruction is heuristic. Test multi-column, tables, code, RTL, and heading hierarchy. |
| Batch PDF Processing | pdf-lib merge/split, compression engine, JSZip packaging | Bounded to 10 files, 20 MB each, 50 MB total in the current component. ZIP contents must reopen independently. |
| English–Amharic Glossary Translator | PDF.js extraction plus local Amharic terminology table | Glossary replacement only and 25-page inspection cap. Expand a reviewed glossary and add terminology QA; do not call it general machine translation. |
| Text Clarity Improver | Browser-local deterministic phrase rules | Limited known-phrase substitutions. To add generative rewriting, integrate the approved server AI gateway with real token metering and privacy controls; do not turn on inference implicitly. |
| Writing Pattern Analyzer | Browser-local tokenization and text statistics | Word/sentence/paragraph statistics are descriptive. It cannot identify authorship or produce an academic misconduct score. |
| Search Inside PDF | PDF.js text extraction and page-aware keyword ranking | Local retrieval, not chat. Improve phrase/Boolean/diacritic normalization and disclose when pages have no selectable text. |
| Secure PDF Redaction | PDF.js page render, canvas rasterization, pixel masks, pdf-lib PDF rebuild | Review all pages and every output channel; not certified legal/forensic redaction. Maintain security regressions for underlying text and untouched content. |
| PDF Metadata Editor | pdf-lib Info dictionary setters and output reopen verification | Six standard Info fields only; XMP/custom/embedded metadata are not fully scrubbed. |
| Flatten PDF | pdf-lib AcroForm appearance generation and flattening | Interactive AcroForms only; not XFA, comments, stamps, or every annotation subtype. |
| PDF Accessibility Checker | PDF.js metadata and available tagged-structure indicators | Advisory report, not PDF/UA or WCAG certification. Pair automated checks with human review. |
| Extract Images from PDF | PDF.js operator list/object pools, image decode/canvas, JSZip | Supported embedded raster image objects only. Vector artwork, some masks and image encodings are not exported. Respect page/pixel/archive budgets. |

## Current allowance by workload class

The quota policy assigns one independent cap to **each tool** in its workload class. For example, the Free account can start 5 Merge PDF runs and 5 Split PDF runs on the same UTC day; those are separate counters. It does not share one pool of 5 runs across all standard tools.

- Free: Light text 15/day; Standard PDF 5/day; Conversions 3/day; Resource-intensive 1/day.
- Standard subscription: Light text 60/day; Standard PDF 25/day; Conversions 15/day; Resource-intensive 8/day.
- Pro subscription: Light text 120/day; Standard PDF 60/day; Conversions 30/day; Resource-intensive 15/day.
- Grandfathered Lifetime Ad-Free: same processing caps as Standard; lifetime describes ad-free entitlement, not unlimited compute.

The allowance is a count of accepted processing starts, not token consumption. Local browser processing does not send model tokens to NVIDIA. If an AI tool is later integrated with Nemotron, its model tokens must be metered independently from these run counters using the actual provider usage response and a durable token ledger.

### Enforcement boundary (important)

The guard counts normal DocuNexa application starts on the server before the browser begins each tool operation. The document bytes and transformations still run in the user's browser. This is a per-account/per-IP product fair-use gate for the supported app workflow; it is **not a tamper-proof compute meter**. A technically capable visitor who bypasses the website's JavaScript can run browser-local PDF code outside the app and avoid the counter. Anonymous users are keyed to the trusted Vercel client IP; people sharing a NAT/public IP share that guest allowance.

Do not market these counters as cryptographic enforcement, GPU-token billing, or a guarantee that every possible offline copy of client code is blocked. If DocuNexa needs strictly enforceable contractual quotas, the relevant processing must move to a server-side/worker job service that authenticates each job, records a signed/idempotent job ID, reserves quota atomically before execution, settles measured work after execution, and rejects replay. That architecture is a separate product/infra change, not implied by this browser-side processing gate.


### Daily run caps by registered tool (public tools plus hidden internal entries)

These are the exact independent counters used by the code. “Standard / Lifetime” means Weekly, Monthly, Yearly and grandfathered Lifetime Ad-Free plans. All counters reset at 00:00 UTC.

| Tool | Workload | Free | Standard / Lifetime | Pro |
|---|---|---:|---:|---:|
| PDF Unit Cutter | standard | 5/day | 25/day | 60/day |
| Split PDF | standard | 5/day | 25/day | 60/day |
| Merge PDF | standard | 5/day | 25/day | 60/day |
| Remove Pages | standard | 5/day | 25/day | 60/day |
| Extract Pages | standard | 5/day | 25/day | 60/day |
| Organize PDF | standard | 5/day | 25/day | 60/day |
| Scan to PDF | conversion | 3/day | 15/day | 30/day |
| Compress PDF | standard | 5/day | 25/day | 60/day |
| Repair PDF | standard | 5/day | 25/day | 60/day |
| OCR PDF | heavy | 1/day | 8/day | 15/day |
| JPG to PDF | conversion | 3/day | 15/day | 30/day |
| Word to PDF | conversion | 3/day | 15/day | 30/day |
| PowerPoint to PDF | conversion | 3/day | 15/day | 30/day |
| Excel to PDF | conversion | 3/day | 15/day | 30/day |
| HTML to PDF | conversion | 3/day | 15/day | 30/day |
| PDF to JPG | heavy | 1/day | 8/day | 15/day |
| PDF to Word | conversion | 3/day | 15/day | 30/day |
| PDF to PowerPoint | conversion | 3/day | 15/day | 30/day |
| PDF to Excel | conversion | 3/day | 15/day | 30/day |
| PDF to PDF/A | conversion | 3/day | 15/day | 30/day |
| Rotate PDF | standard | 5/day | 25/day | 60/day |
| Add Page Numbers | standard | 5/day | 25/day | 60/day |
| Add Watermark | standard | 5/day | 25/day | 60/day |
| Crop PDF | standard | 5/day | 25/day | 60/day |
| Text Annotation Stamp (Beta) | standard | 5/day | 25/day | 60/day |
| PDF Forms | standard | 5/day | 25/day | 60/day |
| Protect PDF | standard | 5/day | 25/day | 60/day |
| Unlock PDF | standard | 5/day | 25/day | 60/day |
| Sign PDF | standard | 5/day | 25/day | 60/day |
| Compare PDF | heavy | 1/day | 8/day | 15/day |
| Document Summarizer | standard | 5/day | 25/day | 60/day |
| Translate PDF | standard | 5/day | 25/day | 60/day |
| PDF to Markdown | standard | 5/day | 25/day | 60/day |
| Batch PDF Processing | heavy | 1/day | 8/day | 15/day |
| English–Amharic Glossary Translator | standard | 5/day | 25/day | 60/day |
| Text Clarity Improver | light | 15/day | 60/day | 120/day |
| Writing Pattern Analyzer | light | 15/day | 60/day | 120/day |
| Search Inside PDF | standard | 5/day | 25/day | 60/day |
| Secure PDF Redaction | heavy | 1/day | 8/day | 15/day |
| PDF Metadata Editor | standard | 5/day | 25/day | 60/day |
| Flatten PDF | standard | 5/day | 25/day | 60/day |
| PDF Accessibility Checker | standard | 5/day | 25/day | 60/day |
| Extract Images from PDF | heavy | 1/day | 8/day | 15/day |


## Additional resources to evaluate (do not install without a measured comparison)

| Tool gap | Candidate | What it adds | Adoption condition |
|---|---|---|---|
| OCR of PDFs and complex scans | [Scribe.js](https://github.com/scribeocr/scribe.js/) | JavaScript OCR/text extraction for images and PDFs; its guide also describes searchable PDF, text, hOCR, Word and Excel outputs. | Prototype beside Tesseract.js using the same labelled English and Amharic document corpus. Compare accuracy, memory, model download size, bundle impact, and output preservation. Do not replace the current engine based on a feature list alone. |
| Independent PDF/A and PDF/UA preflight | [veraPDF](https://docs.verapdf.org/validation/) | Formalized validation profiles for PDF/A and PDF/UA; produces machine-readable validation results. | Run as an isolated Java validation worker or CI sidecar. For PDF/UA, machine checks do not replace the required human checkpoints. |
| PDF table extraction | [pdfplumber](https://github.com/jsvine/pdfplumber) | Geometry-aware character/line/rectangle inspection, text extraction, and table detection for machine-generated PDFs. | Evaluate in a sandboxed Python worker against the current PDF.js coordinate pipeline for PDF-to-Excel. It is not the scan/OCR solution and should not be embedded in the Next.js browser bundle. |
| High-fidelity Office rendering | LibreOffice headless conversion in an isolated worker | A full Office-compatible document renderer is a stronger path for preserving DOCX/XLSX/PPTX layouts than rebuilding every file from XML/text. | Prototype as a resource-limited server worker with timeouts, no network access from document conversion, per-job filesystem isolation, and malicious-document tests. It is a separate infrastructure feature, not a browser dependency. |

The official project documentation confirms these are different classes of resources: Tesseract.js itself does not parse PDF files; Scribe.js documents direct image/PDF text extraction; Mammoth intentionally preserves semantic structure rather than exact Word styling and warns that source HTML needs sanitization; PptxGenJS creates presentations; and veraPDF reports machine-checkable conformance findings. Keep each library assigned to the job it actually supports.
