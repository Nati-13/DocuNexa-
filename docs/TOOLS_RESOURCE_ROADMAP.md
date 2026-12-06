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

**Release requirement:** the production project currently has the original `check_rate_limit` function. The version-controlled `20261121000000_atomic_rate_limits.sql` migration hardens the first-use concurrency path but is not recorded as applied in the live project. Apply and verify that migration in a staging database before releasing subscription quota enforcement. Do not apply it directly to Production as part of this PR.

## Acceptance gates before expanding claims

- Every published tool has a registered execution record and a workload class.
- Every execution path calls the shared server-side daily quota guard.
- Quota tests cover free, standard, pro, expired, and lifetime profiles.
- Browser acceptance confirms a successful run reduces the visible per-tool allowance and a denied run does not start document processing.
- PDF output is reopened and checked for meaningful content, not merely a non-empty download.
- Resource-heavy tools have documented file, page, pixel, CPU, and memory bounds.
- Standards claims are backed by independent validation and human review where required.
- AI claims are enabled only after the approved provider, data-processing controls, persistent token accounting, and model-quality tests are in place.
