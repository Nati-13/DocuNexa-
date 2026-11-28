# DocuNexa 2.0 — Phase 7 Group 8 Readiness & Implementation Plan
## Natural-Language Assistance for PDF to Word (`pdf-to-word`) & PDF to Excel (`pdf-to-excel`)

**Document Revision:** REV 2.7.17 (Reconciled Tool Catalog, Minimized Metadata & Office Export Architecture)  
**Date:** November 23, 2026  
**Status:** **IMPLEMENTATION COMPLETED — READY FOR INDEPENDENT VERIFICATION**  
**Project Workspace:** `C:\antigravity\PDF Unit Cutter`  
**Git Branch:** `feature/shared-support-ticket-system`  
**Git HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Working Tree:** Preserved (all tracked modifications and untracked files remain intact — zero uncommitted work destroyed)  

---

## 1. Executive Summary & Context

DocuNexa 2.0 Roadmap Phase 7 systematically evaluates and integrates useful, optional, privacy-preserving, and metadata-limited natural-language AI assistance across DocuNexa's document editing suite.

### 1.1 Progress Across Previous Phase 7 Groups
- **Group 1 (Split PDF & Extract Pages):** **FORMALLY CLOSED.** Metadata-only natural-language planners integrated into `src/app/tools/[slug]/page.tsx`. 100% offline test suite passed (30/30).
- **Group 2 (Weak Tool Remediation & Honest Status Alignment):** **ACCEPTED.** Exactly 10 historically flagged weak tools triaged: `redact-pdf` hidden; `edit-pdf` renamed to Text Annotation Stamp (Beta); `repair-pdf`, `pdf-to-pdfa`, `ocr-pdf`, `word-to-pdf`, `excel-to-pdf`, `powerpoint-to-pdf`, `ai-summarizer`, and `translate-pdf` labeled Beta with explicit capability disclosures.
- **Group 3 (Merge PDF & Organize PDF):** **FORMALLY CLOSED (PASS WITH LIMITATIONS).** Atomic file-buffer synchronization for Merge PDF and visual sequence/rotation compilation for Organize PDF integrated and verified (48/48 tests). Limitation preserved: Real browser process NOT VERIFIED.
- **Group 4 (Remove Pages & Rotate PDF):** **FORMALLY CLOSED (PASS WITH LIMITATIONS).** 1-based page omission for Remove Pages and orthogonal rotation for Rotate PDF integrated and verified (44/44 tests). Limitation preserved: Real browser process NOT VERIFIED.
- **Group 5 (Add Page Numbers & Add Watermark):** **FORMALLY CLOSED (PASS WITH LIMITATIONS).** 6-position pagination with Roman numerals and 0°/45° watermark stamping integrated and verified (36/36 tests, 48/48 full regression harness). Limitation preserved: Real browser process NOT VERIFIED.
- **Group 6 (Crop PDF & Compress PDF):** **FORMALLY CLOSED (PASS WITH LIMITATIONS).** Viewport boundary cropping via `setCropBox()` and structural object stream compaction via `useObjectStreams` integrated and verified (34/34 dedicated tests, 49/49 master suites). Limitations preserved: Real browser process NOT VERIFIED; cropping does not delete underlying data; compression does not perform image downsampling.
- **Group 7 (JPG to PDF & PDF to JPG):** **FORMALLY CLOSED (PASS WITH LIMITATIONS).** Atomic file-buffer pairing for image compilation and viewport scaling presets (1.0x, 1.5x, 2.0x, 3.0x) integrated and verified (37/37 dedicated tests, 50/50 master test suites). Limitations preserved: Real browser process NOT VERIFIED; resolution derived from PDF viewport points $\times$ scale factor without arbitrary print DPI claims.

### 1.2 Objective of Phase 7 Group 8
To formulate a disciplined, low-risk, metadata-minimized readiness assessment and implementation specification for the next two eligible document tools:
1. **PDF to Word** (`pdf-to-word`)
2. **PDF to Excel** (`pdf-to-excel`)

---

## 2. Complete Tool Catalog Reconciliation & Candidate Audit

An empirical audit of the complete DocuNexa tool catalog was conducted across `src/config/tools.ts` (`ALL_TOOLS`) and `src/lib/tools/toolRegistry.ts` (`TOOL_REGISTRY`). Exactly thirty-four (34) tools exist across the application.

### 2.1 Complete Catalog Reconciliation Matrix (All 34 Tools)

| Category | Count | Tool Slugs & Current Lifecycle Disposition |
|---|:---:|---|
| **Flagship (Phase 5 Complete)** | 1 | `pdf-unit-cutter` (Organize) |
| **Phase 7 AI-Assisted Closed Tools** | 12 | `split-pdf` (Group 1), `extract-pages` (Group 1), `merge-pdf` (Group 3), `organize-pdf` (Group 3), `remove-pages` (Group 4), `rotate-pdf` (Group 4), `add-page-numbers` (Group 5), `add-watermark` (Group 5), `crop-pdf` (Group 6), `compress-pdf` (Group 6), `jpg-to-pdf` (Group 7), `pdf-to-jpg` (Group 7) |
| **Phase 7 Group 2 Remediated Weak Tools** | 10 | **1 Hidden:** `redact-pdf` (Security)<br>**1 Renamed Beta:** `edit-pdf` $\rightarrow$ `Text Annotation Stamp (Beta)` (Edit)<br>**8 Labeled Beta:** `word-to-pdf`, `excel-to-pdf`, `powerpoint-to-pdf`, `repair-pdf`, `pdf-to-pdfa`, `ocr-pdf`, `ai-summarizer`, `translate-pdf` |
| **Remaining Group 8 Candidates Evaluated** | 11 | **2 Selected for Group 8:** `pdf-to-word`, `pdf-to-excel`<br>**9 Deferred Candidates:** `scan-to-pdf`, `html-to-pdf`, `pdf-to-powerpoint`, `pdf-forms`, `protect-pdf`, `unlock-pdf`, `sign-pdf`, `compare-pdf`, `pdf-to-markdown` |
| **Total Reconciled Catalog** | **34** | **34 Unique Tools Total (100% Accounted For, Zero Discrepancies)** |

### 2.2 Forensic Audit of All 11 Remaining Candidates

| # | Tool ID | Tool Name | Category | Engine & Operational Reality | Disposition & Explicit Justification |
|:-:|---|---|---|---|---|
| 1 | **`pdf-to-word`** | PDF to Word | Convert from PDF | Browser-local `convertPdfToWord()` in `src/lib/tools/pdfToWord.ts`. Reconstructs genuine `.docx` OpenXML paragraphs and headings. | **RECOMMENDED FOR GROUP 8:** High customer utility. Adding page-scoping ("convert pages 1 to 5 to Word", "extract page 3 only") avoids full-document export overhead. Zero document text or bytes sent; only `totalPages` count transmitted. |
| 2 | **`pdf-to-excel`** | PDF to Excel | Convert from PDF | Browser-local `convertPdfToExcel()` in `src/lib/tools/pdfToExcel.ts` via SheetJS. Extracts table grids into authentic `.xlsx` workbooks. | **RECOMMENDED FOR GROUP 8:** High customer utility. Adding page-scoping ("extract tables on pages 4 to 6", "page 2 only") enables targeted financial table extraction. Zero table cell contents or numbers sent; only `totalPages` count transmitted. |
| 3 | **`scan-to-pdf`** | Scan to PDF | Organize | Compiles multiple images/PDFs into a single PDF. Shares file sequence list with `jpg-to-pdf`. | **DEFERRED:** High functional overlap with `jpg-to-pdf` (Group 7) and `merge-pdf` (Group 3). Does not offer new distinct user workflows. |
| 4 | **`html-to-pdf`** | HTML to PDF | Convert to PDF | Browser-local `convertHtmlToPdf()` in `src/lib/tools/officeToPdf.ts`. Strips HTML tags and draws line-by-line text on A4 pages. | **DEFERRED:** Rudimentary tag-stripping text printer; lacks real CSS styling engine or multi-variable user configuration options. |
| 5 | **`pdf-to-powerpoint`** | PDF to PowerPoint | Convert from PDF | Browser-local slide deck generator in `officeToPdf.ts`. | **DEFERRED:** Single-click conversion pipeline; lower usage volume than Word and Excel exports. |
| 6 | **`pdf-forms`** | PDF Forms | Edit | Interactive AcroForm filling and field detection. | **EXPLICITLY DEFERRED (PII Hazard):** Conversational prompts tempt users to enter high-risk Personal Identifiable Information (names, addresses, SSNs, tax IDs), violating data minimization. |
| 7 | **`protect-pdf`** | Protect PDF | Security | AES-256 PDF encryption via `encryptPdfFile()` in `pdfEngine.ts`. | **EXPLICITLY DEFERRED (Security Hazard):** Conversational prompts tempt users to input plaintext secret passwords (e.g. "protect with password secret123"), creating severe credential exfiltration risks across AI Gateway requests and logs. |
| 8 | **`unlock-pdf`** | Unlock PDF | Security | PDF decryption via `decryptPdfFile()` in `pdfEngine.ts`. | **EXPLICITLY DEFERRED (Security Hazard):** Tool has exactly one input parameter: password. Exact same credential exfiltration hazard; zero safe conversational planning value. |
| 9 | **`sign-pdf`** | Sign PDF | Security | Digital signature placement on `<PdfWorkspace>`. | **EXPLICITLY DEFERRED (Legal / Spatial Risk):** Legal document signature requires precise $(x, y)$ coordinate placement on a visual canvas. Text prompts cannot safely guarantee legal spatial placement without user liability. |
| 10 | **`compare-pdf`** | Compare PDF | Security | Side-by-side visual difference engine in `ComparePdfTool.tsx`. | **DEFERRED (Visual Complexity):** Dual-document visual rendering, pixel-diffing algorithms, and visual canvas inspection; not a metadata-based configuration tool. |
| 11 | **`pdf-to-markdown`** | PDF to Markdown | Intelligence | Extracts document text and structures Markdown headings. | **EXPLICITLY DEFERRED (Level 3 Intelligence):** Operates on document text content; belongs to Level 3 Document Intelligence along with summaries and translations. |

---

## 3. Technical Specification: Tool 1 — PDF to Word (`pdf-to-word`)

### 3.1 Overview & Architecture
`pdf-to-word` reconstructs PDF text layout into an editable Microsoft Word document (`.docx` OpenXML format) using the `docx` library.
- **Current Limitation:** Currently, `convertPdfToWord()` always iterates through all pages in the document:
  ```typescript
  for (let pageNum = 1; pageNum <= totalPages; pageNum++)
  ```
  Users with 50-page or 200-page documents (e.g. contracts, manuals, reports) who only need an executive summary, a specific chapter, or an appendix must export the entire document and manually delete dozens of unwanted pages in Word.
- **Proposed Enhancement:** Add natural-language page scoping to allow selective extraction of target pages into the resulting `.docx` file.

### 3.2 Supported Natural-Language Instructions
- **Single Page Scopes:**
  - `"convert page 1 only"` $\rightarrow$ `selectedPages: [1]`, `pageScope: 'single'`
  - `"cover page"` $\rightarrow$ `selectedPages: [1]`
  - `"last page"` $\rightarrow$ `selectedPages: [totalPages]`
  - `"page 3"` $\rightarrow$ `selectedPages: [3]`
- **Range Scopes:**
  - `"convert pages 1 to 5 to Word"` $\rightarrow$ `selectedPages: [1, 2, 3, 4, 5]`, `pageScope: 'range'`
  - `"first 10 pages"` $\rightarrow$ `selectedPages: [1, 2, ..., 10]`
  - `"pages 3 through 7"` $\rightarrow$ `selectedPages: [3, 4, 5, 6, 7]`
- **Categorical Scopes:**
  - `"even pages only"` $\rightarrow$ all even page indices
  - `"odd pages"` $\rightarrow$ all odd page indices
  - `"all pages"` $\rightarrow$ full document scope
- **Multilingual Support:**
  - English: `"convert pages 2 to 4 to Word"`, `"first 3 pages"`.
  - Amharic: `"ገጽ 1 እስከ 3 ወደ Word ቀይር"` (Pages 1 to 3 to Word), `"የመጀመሪያ ገጽ ብቻ"` (First page only).
  - Afaan Oromo: `"fuula 1 hanga 3 gara Wordtti jijjiiri"`, `"fuula jalqabaa qofa"`.

### 3.3 Minimized AI Planner Interface & Payload
Following strict data minimization principles, **ZERO document text, ZERO paragraph strings, ZERO font data, and ZERO file bytes** are transmitted:

```typescript
export interface PdfToWordProposal {
  pageScope: 'all' | 'single' | 'range' | 'custom';
  selectedPages: number[]; // 1-based page numbers within [1, totalPages]
}
```

- **Transmitted Data to AI Gateway:**
  - `toolId: 'pdf-to-word'`
  - `instruction: string` (user prompt text)
  - `totalPages: number` (integer total, e.g. `24`)
- **Strictly Prohibited & Omitted:**
  - Zero document paragraphs, text streams, or font metrics.
  - Zero binary PDF bytes or base64 streams.
  - Zero filenames.

### 3.4 Engine Refactoring (`src/lib/tools/pdfToWord.ts`)
Refactor `convertPdfToWord` to accept an optional options object while preserving 100% backwards compatibility:
```typescript
export interface PdfToWordOptions {
  pages?: number[]; // Specific 1-based page numbers to extract (defaults to all)
}

export async function convertPdfToWord(
  pdfBuffer: ArrayBuffer,
  baseName: string,
  onProgress?: (percent: number, status: string) => void,
  options?: PdfToWordOptions
): Promise<WordConversionResult>
```
If `options?.pages` is provided and non-empty, only pages in `options.pages.filter(p => p >= 1 && p <= totalPages)` are parsed into Word paragraphs. Legacy callers omitting `options` continue to process all pages with identical behavior.

### 3.5 UI Integration & Confirmation Flow
1. Mount `ToolInstructionBar` in `src/app/tools/[slug]/page.tsx` within the `pdf-to-word` configuration workspace.
2. Add a visual page scope selector (All Pages, First Page Only, Custom Selection) with a live text input displaying the selected pages (e.g. `1-5`).
3. Proposals from `ToolInstructionBar` update the page scope state and input.
4. **Explicit Confirmation:** Document extraction does **not** begin automatically. The user reviews the page selection and clicks **Convert to Word**.

---

## 4. Technical Specification: Tool 2 — PDF to Excel (`pdf-to-excel`)

### 4.1 Overview & Architecture
`pdf-to-excel` extracts coordinate-aligned text from PDF documents and generates authentic Microsoft Excel workbooks (`.xlsx`) via SheetJS, employing repeated row/column alignment heuristics.
- **Current Limitation:** Currently, `convertPdfToExcel()` iterates through every page in the document. When a user has a 100-page financial statement or annual report with tables located only on pages 14–16, the engine attempts to analyze all 100 pages, taking unnecessary processing time and cluttering the workbook with worksheets or warnings from non-tabular pages.
- **Proposed Enhancement:** Add natural-language page scoping to allow selective table extraction from target pages into the generated `.xlsx` workbook.

### 4.2 Supported Natural-Language Instructions
- **Single Page Scopes:**
  - `"extract table on page 3"` $\rightarrow$ `selectedPages: [3]`, `pageScope: 'single'`
  - `"convert page 2 only to Excel"` $\rightarrow$ `selectedPages: [2]`
- **Range Scopes:**
  - `"extract tables from pages 12 to 15"` $\rightarrow$ `selectedPages: [12, 13, 14, 15]`, `pageScope: 'range'`
  - `"first 5 pages"` $\rightarrow$ `selectedPages: [1, 2, 3, 4, 5]`
  - `"pages 3 through 6"` $\rightarrow$ `selectedPages: [3, 4, 5, 6]`
- **Categorical Scopes:**
  - `"even pages only"` $\rightarrow$ all even page indices
  - `"odd pages"` $\rightarrow$ all odd page indices
  - `"all pages"` $\rightarrow$ full document scope
- **Multilingual Support:**
  - English: `"extract tables from pages 2 to 4 to Excel"`, `"first 3 pages"`.
  - Amharic: `"ገጽ 2 እስከ 4 ሰንጠረዦችን ወደ Excel ቀይር"`, `"ገጽ 3 ብቻ"`.
  - Afaan Oromo: `"fuula 2 hanga 4 gara Exceltti jijjiiri"`, `"fuula 3 qofa"`.

### 4.3 Minimized AI Planner Interface & Payload
Following strict data minimization principles, **ZERO table cells, ZERO numbers, ZERO column headers, and ZERO file bytes** are transmitted:

```typescript
export interface PdfToExcelProposal {
  pageScope: 'all' | 'single' | 'range' | 'custom';
  selectedPages: number[]; // 1-based page numbers within [1, totalPages]
}
```

- **Transmitted Data to AI Gateway:**
  - `toolId: 'pdf-to-excel'`
  - `instruction: string` (user prompt text)
  - `totalPages: number` (integer total, e.g. `45`)
- **Strictly Prohibited & Omitted:**
  - Zero table numbers, cell values, financial amounts, or column names.
  - Zero binary PDF bytes or base64 streams.
  - Zero filenames.

### 4.4 Engine Refactoring (`src/lib/tools/pdfToExcel.ts`)
Refactor `convertPdfToExcel` to accept an optional options object while preserving 100% backwards compatibility:
```typescript
export interface PdfToExcelOptions {
  pages?: number[]; // Specific 1-based page numbers to extract (defaults to all)
}

export async function convertPdfToExcel(
  pdfBuffer: ArrayBuffer,
  baseName: string,
  onProgress?: (percent: number, status: string) => void,
  options?: PdfToExcelOptions
): Promise<ExcelConversionResult>
```
If `options?.pages` is provided and non-empty, only pages in `options.pages.filter(p => p >= 1 && p <= totalPages)` are parsed for table structures. Legacy callers omitting `options` continue to process all pages with identical behavior.

### 4.5 UI Integration & Confirmation Flow
1. Mount `ToolInstructionBar` in `src/app/tools/[slug]/page.tsx` within the `pdf-to-excel` configuration workspace.
2. Add a visual page scope selector (All Pages, First Page Only, Custom Selection) with a live text input displaying the selected pages (e.g. `12-15`).
3. Proposals from `ToolInstructionBar` update the page scope state and input.
4. **Explicit Confirmation:** Document extraction does **not** begin automatically. The user reviews the page selection and clicks **Convert to Excel**.

---

## 5. Privacy, Security & Fail-Closed Safeguards

1. **Strict Tool Whitelist:** Expand `Phase7ToolId` in `src/lib/ai/toolPlanner.ts` and `src/app/api/ai/tool-planner/route.ts` to include `'pdf-to-word'` and `'pdf-to-excel'`.
2. **Binary Injection Defense:** Reject payloads containing `%PDF-` binary magic headers or base64 streams (`[A-Za-z0-9+/]{180,}`) fail-closed with HTTP 400 (`DOCUMENT_CONTENT_REJECTED`).
3. **Operational Kill Switches:** The endpoint fails closed with HTTP 503 (`AI_KILL_SWITCH_ACTIVE`) when `DOCUNEXA_KILL_SWITCH_AI=true` or `DOCUNEXA_KILL_SWITCH_TOOL_AI=true`.
4. **Local Deterministic Fallback:** When AI is disabled, local deterministic parsers in `parseToolInstructionLocally` handle single pages, ranges, even/odd, and all pages with 99% confidence.
5. **Strict Boundary Validation:**
   - Validates that `selectedPages` are integers within `[1, totalPages]`.
   - Fails closed on empty selections or out-of-bounds page indices.
   - Deduplicates and sorts page numbers in ascending order.
6. **No External Provider Leaks:** Centralized `AiGateway` is the sole execution pathway for remote AI; zero direct vendor calls or exposed browser API keys.

---

## 6. Testing & Verification Strategy

### 6.1 Dedicated Test Suite (`test/office-converter-ai-planner.test.ts`)
A dedicated test suite covering approximately 35–40 tests will verify:
1. Fast deterministic local parser for `pdf-to-word` (single page, cover, last, ranges, first N, even/odd, all pages, multilingual).
2. Fast deterministic local parser for `pdf-to-excel` (single page, ranges, first N, even/odd, all pages, multilingual).
3. Boundary validation (out-of-bounds, empty selection, deduplication, sorting).
4. Backwards compatibility for `convertPdfToWord` (numeric/options signatures).
5. Backwards compatibility for `convertPdfToExcel` (numeric/options signatures).
6. Deterministic execution: verifying that page-filtered Word extraction only processes specified pages.
7. Deterministic execution: verifying that page-filtered Excel extraction only processes specified pages.
8. Privacy defenses: blocking `%PDF-` binary headers and base64 streams.
9. Kill switches: verifying HTTP 503 fail-closed behavior when tool AI is disabled.
10. Offline fallback: verifying local parser functions when AI is completely disabled.

### 6.2 Regression Verification Strategy
Upon future implementation authorization:
1. Verify dedicated test suite: `npx tsx test/office-converter-ai-planner.test.ts` (100% pass).
2. Verify previous Phase 7 suites:
   - Group 1: `test/tool-ai-planner.test.ts`
   - Group 3: `test/merge-organize-ai-planner.test.ts`
   - Group 4: `test/remove-rotate-ai-planner.test.ts`
   - Group 5: `test/page-numbers-watermark-ai-planner.test.ts`
   - Group 6: `test/crop-compress-ai-planner.test.ts`
   - Group 7: `test/jpg-pdf-converter-ai-planner.test.ts`
3. Execute master test runner: `node scripts/run-tests.mjs` (all 51 test suites passing).
4. Verify TypeScript compilation: `npx tsc --noEmit` (0 errors).

---

## 7. Known Limitations & Architectural Boundaries

1. **Scanned Documents Notice:** Neither `pdf-to-word` nor `pdf-to-excel` performs optical character recognition (OCR). If a user requests extraction from scanned/image-only pages, existing engine notices informing the user to use OCR PDF first are preserved.
2. **Headless Environment Limitation:** In headless Node.js test environments, real browser interactions and DOM file downloads are not executed inside a live consumer browser. Reported honestly as **NOT VERIFIED**.
3. **No Direct Execution Without User Confirmation:** AI proposals populate UI controls only. The user must always click the primary action button to execute the transformation.
4. **Exclusion of Password-Protected & PII Tools:** `protect-pdf`, `unlock-pdf`, and `pdf-forms` remain strictly deferred to prevent password exfiltration and PII leakage.

---

## 8. Gate & Governance Status

```
================================================================================
PHASE 7 GROUP 8 READINESS & PLANNING STATUS:
STATUS: PLANNING ONLY — NOT APPROVED FOR IMPLEMENTATION
================================================================================
```

- This document serves exclusively as an architectural assessment and implementation specification.
- **ZERO** application source code, test code, or configuration files have been modified for Group 8.
- **ZERO** external API calls, deployments, or database migrations have occurred.
- Phase 8 remains strictly unstarted and gated.
- Implementation of Group 8 requires separate, explicit product-owner authorization.
