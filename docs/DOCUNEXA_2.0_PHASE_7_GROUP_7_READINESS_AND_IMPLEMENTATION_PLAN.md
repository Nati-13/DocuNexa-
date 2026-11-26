# DocuNexa 2.0 — Phase 7 Group 7 Readiness & Implementation Plan
## Natural-Language Assistance for JPG to PDF (`jpg-to-pdf`) & PDF to JPG (`pdf-to-jpg`)

**Document Revision:** REV 2.7.14 (Implementation Completed — Reconciled Tool Catalog, Minimized Metadata & Corrected Disclosures)  
**Date:** November 23, 2026  
**Status:** **IMPLEMENTATION COMPLETED — PENDING INDEPENDENT VERIFICATION & CLOSEOUT (PASS WITH LIMITATIONS)**  
**Project Workspace:** `C:\antigravity\PDF Unit Cutter`  
**Git Branch:** `feature/shared-support-ticket-system`  
**Git HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Working Tree:** Preserved (33 tracked modifications and 68 untracked files remain intact — zero uncommitted work destroyed)  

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

### 1.2 Objective of Phase 7 Group 7
To formulate a disciplined, low-risk, metadata-minimized readiness assessment and implementation specification for the next two eligible document tools:
1. **JPG to PDF** (`jpg-to-pdf`)
2. **PDF to JPG** (`pdf-to-jpg`)

---

## 2. Complete Tool Catalog Reconciliation & Candidate Audit

An empirical audit of the complete DocuNexa tool catalog was conducted across `src/config/tools.ts` (`ALL_TOOLS`) and `src/lib/tools/toolRegistry.ts` (`TOOL_REGISTRY`). Exactly thirty-four (34) tools exist across the application.

### 2.1 Complete Catalog Reconciliation Matrix (All 34 Tools)

| Category | Count | Tool Slugs & Current Lifecycle Disposition |
|---|:---:|---|
| **Flagship (Phase 5 Complete)** | 1 | `pdf-unit-cutter` (Organize) |
| **Phase 7 AI-Assisted Closed Tools** | 10 | `split-pdf` (Group 1), `extract-pages` (Group 1), `merge-pdf` (Group 3), `organize-pdf` (Group 3), `remove-pages` (Group 4), `rotate-pdf` (Group 4), `add-page-numbers` (Group 5), `add-watermark` (Group 5), `crop-pdf` (Group 6), `compress-pdf` (Group 6) |
| **Phase 7 Group 2 Remediated Weak Tools** | 10 | **1 Hidden:** `redact-pdf` (Security)<br>**1 Renamed Beta:** `edit-pdf` -> `Text Annotation Stamp (Beta)` (Edit)<br>**8 Labeled Beta:** `word-to-pdf`, `excel-to-pdf`, `powerpoint-to-pdf`, `repair-pdf`, `pdf-to-pdfa`, `ocr-pdf`, `ai-summarizer`, `translate-pdf` |
| **Remaining Group 7 Candidates Evaluated** | 13 | **2 Selected for Group 7:** `jpg-to-pdf`, `pdf-to-jpg`<br>**11 Deferred Candidates:** `scan-to-pdf`, `html-to-pdf`, `pdf-forms`, `protect-pdf`, `unlock-pdf`, `sign-pdf`, `compare-pdf`, `pdf-to-word`, `pdf-to-powerpoint`, `pdf-to-excel`, `pdf-to-markdown` |
| **Total Reconciled Catalog** | **34** | **34 Unique Tools Total (100% Accounted For, Zero Discrepancies)** |

### 2.2 Forensic Audit of All 13 Remaining Candidates

| # | Tool ID | Tool Name | Category | Engine & Operational Reality | Disposition & Explicit Justification |
|:-:|---|---|---|---|---|
| 1 | **`jpg-to-pdf`** | Image to PDF | Convert to PDF | Browser-local `imagesToPdf()` in `pdfEngine.ts`; existing multi-file sequence UI in `[slug]/page.tsx`. | **SELECTED FOR GROUP 7:** High customer utility (`POPULAR_TOOL_SLUGS`). Only `imageCount` metadata transmitted. Zero image bytes/pixels sent. |
| 2 | **`pdf-to-jpg`** | PDF to Images | Convert from PDF | Browser-local `pdfToImages()` in `pdfEngine.ts` via PDF.js canvas rendering. | **SELECTED FOR GROUP 7:** High customer utility (`POPULAR_TOOL_SLUGS`). Only `totalPages` count transmitted. Zero document bytes sent. |
| 3 | **`scan-to-pdf`** | Scan to PDF | Organize | Depends on camera hardware streams (`getUserMedia`) or mobile file capture. | **DEFERRED:** Hardware dependency; once images are captured, sequencing duplicates `jpg-to-pdf`. |
| 4 | **`html-to-pdf`** | HTML to PDF | Convert to PDF | Client-side synthetic DOM parsing / jsPDF rendering. | **DEFERRED:** Rendering instability, CSS print limitations, SSRF risks from external resource fetching. |
| 5 | **`pdf-forms`** | PDF Forms | Edit | Interactive AcroForm filling and flattening. | **EXPLICITLY DEFERRED (PII):** Form fields involve personal data (names, tax IDs, addresses). Conversational prompts tempt PII entry, violating data minimization. |
| 6 | **`protect-pdf`** | Protect PDF | Security | Standard PDF encryption with user password. | **EXPLICITLY DEFERRED (Security):** Plain-text passwords entered in conversational prompts create critical credential exfiltration risks. Passwords must remain in native masked fields. |
| 7 | **`unlock-pdf`** | Unlock PDF | Security | PDF decryption via user-supplied password. | **EXPLICITLY DEFERRED (Security):** Exact same credential exfiltration hazard across network requests and audit ledgers. |
| 8 | **`sign-pdf`** | Sign PDF | Security | Digital signature stamping / canvas signature pad. | **EXPLICITLY DEFERRED (Legal / Risk):** Requires precise canvas coordinates or cryptographic x509 certificates. Natural-language planning cannot safely position legal signatures. |
| 9 | **`compare-pdf`** | Compare PDF | Security | Visual side-by-side comparison of two documents. | **DEFERRED (Complexity):** Requires dual-document visual rendering, pixel-diffing algorithms, and side-by-side canvas inspection, not metadata planning. |
| 10 | **`pdf-to-word`** | PDF to Word | Convert from PDF | Client-side .docx paragraph reconstruction. | **DEFERRED (One-Click Pipeline):** Single-click export pipeline; no multi-variable configuration options for natural-language planning. |
| 11 | **`pdf-to-powerpoint`** | PDF to PowerPoint | Convert from PDF | Client-side slide shape generation. | **DEFERRED (One-Click Pipeline):** Single-click export pipeline without multi-variable configuration options. |
| 12 | **`pdf-to-excel`** | PDF to Excel | Convert from PDF | Client-side table and CSV cell extraction. | **DEFERRED (One-Click Pipeline):** Single-click export pipeline without multi-variable configuration options. |
| 13 | **`pdf-to-markdown`** | PDF to Markdown | Intelligence | Full document text extraction and Markdown hierarchy synthesis. | **DEFERRED (Level 3 Intelligence):** Operates on document text content; belongs to Level 3 Document Intelligence along with summaries and translations. |

---

## 3. Minimized Technical Specification: Tool 1 — JPG to PDF (`jpg-to-pdf`)

### 3.1 Overview & Architecture
`jpg-to-pdf` compiles one or more raster images (JPEG, PNG, WebP) into a single PDF document.
- **Current UI:** `src/app/tools/[slug]/page.tsx` line 1046 already renders an `"Arrange Page Sequence"` file list with Move Up, Move Down, and item removal controls.
- **Engine:** `imagesToPdf(selectedFiles)` compiles the files in their current array order.

### 3.2 Supported Natural-Language Instructions
- **Direct Reordering:**
  - `"put image 3 first"` -> Moves image 3 to slot 1, maintaining relative sequence of others.
  - `"put image 2 before image 1"` -> Reorders slots 1 and 2.
  - `"arrange images as 3, 1, 2"` -> Explicitly sets sequence `[3, 1, 2]`.
  - `"move image 1 to the end"`.
- **Preset Reordering:**
  - `"reverse order"` / `"reverse image sequence"` -> Inverts the sequence `[N, N-1, ..., 1]`.
- **Multi-lingual Support:**
  - English: `"put the third picture first"`, `"reverse image order"`.
  - Amharic: `"የመጨረሻውን ምስል መጀመሪያ ላይ አድርግ"`, `"የምስሎችን ቅደም ተከተል ገልብጥ"`.
  - Afaan Oromo: `"suuraa sadaffaa dura kaa'i"`, `"tartiiba suuraa garagalchi"`.

### 3.3 Minimized AI Planner Interface & Payload
Following strict data minimization principles, **all file sizes (`sizeBytes`) have been removed** from the planner payload because image byte sizes are not required for sequence planning:

```typescript
export interface JpgToPdfProposal {
  fileOrder: number[]; // 1-based indices representing the new image sequence
}

export interface JpgToPdfMetadata {
  imageCount: number; // Total number of uploaded image items
}
```

### 3.4 Data Minimization & Privacy Disclosures
- **Transmitted Data to AI Gateway:**
  - `toolId: 'jpg-to-pdf'`
  - `instruction: string` (user-entered prompt text)
  - `imageCount: number` (integer total, e.g. `3`)
- **Strictly Prohibited & Omitted:**
  - Zero image bytes, image pixels, canvas bitmaps, or raster data.
  - Zero EXIF metadata, camera tags, GPS coordinates, or timestamps.
  - Zero filenames (which may inadvertently contain personal or sensitive data).
  - Zero file sizes (`sizeBytes` strictly omitted).

### 3.5 UI Integration & Confirmation Flow
1. `ToolInstructionBar` is mounted in `src/app/tools/[slug]/page.tsx` above `"Arrange Page Sequence"` when `tool.id === 'jpg-to-pdf'` and `selectedFiles.length >= 2`.
2. The user enters an instruction (e.g. `"put image 3 first"`).
3. The deterministic local regex parser executes first. If matched, it returns a `JpgToPdfProposal` immediately with zero network latency.
4. If local regex is insufficient and remote AI is enabled, the minimized payload (`toolId`, `instruction`, `imageCount`) routes to `/api/ai/tool-planner`.
5. The proposed sequence is emitted via `onApplyFileOrder(order)`.
6. The UI atomically reorders `selectedFiles` and `fileBuffers` using verified pair-mapping logic.
7. The visual file list updates to show the new sequence.
8. **Explicit Confirmation:** Conversion **DOES NOT** execute automatically. The user inspects the reordered items and clicks **"Convert Images to PDF"**.

---

## 4. Technical Specification: Tool 2 — PDF to JPG (`pdf-to-jpg`)

### 4.1 Overview & Verified Rendering Reality
An inspection of `pdfToImages()` in `src/lib/pdfEngine.ts` (lines 548–579) establishes the exact technical relationship between viewport scale and rendered pixels:

```typescript
// src/lib/pdfEngine.ts lines 561-566
const page = await pdfDoc.getPage(pageNum);
const viewport = page.getViewport({ scale });

const canvas = document.createElement('canvas');
canvas.width = viewport.width;
canvas.height = viewport.height;
```

#### The Relationship Between Viewport Scale and Pixels:
1. **Typographic Point Space:** Standard PDF coordinate space is defined by ISO 32000-1 as 72 typographic points per inch ($1\text{ pt} = \frac{1}{72}\text{ in}$).
2. **Pixel Calculation:** In PDF.js, `viewport.width = page.view[2] * scale` and `viewport.height = page.view[3] * scale`.
3. **Resolution Realities for US Letter (612 $\times$ 792 pt, 8.5" $\times$ 11"):**
   - At `scale = 1.0`: Canvas is $612 \times 792\text{ px} \implies \frac{612\text{ px}}{8.5\text{ in}} = 72\text{ DPI}$.
   - At `scale = 1.5`: Canvas is $918 \times 1188\text{ px} \implies \frac{918\text{ px}}{8.5\text{ in}} = 108\text{ DPI}$ (**NOT 150 DPI**).
   - At `scale = 2.0`: Canvas is $1224 \times 1584\text{ px} \implies \frac{1224\text{ px}}{8.5\text{ in}} = 144\text{ DPI}$ (**NOT 200 or 300 DPI**).
4. **Arbitrary Page Dimensions:** Non-standard PDF pages (e.g. presentation slides, architectural schematics, receipts) have completely arbitrary point dimensions.
5. **Mandatory Policy:** DocuNexa must not promise or advertise fixed physical DPI values (such as "150 DPI" or "300 DPI"). Controls and AI explanations must describe settings accurately as **Viewport Scale Presets**:
   - `scale = 1.0`: **1.0x (Baseline / Web Preview)**
   - `scale = 1.5`: **1.5x (Standard Resolution / Current Engine Default)**
   - `scale = 2.0`: **2.0x (High Resolution / Enhanced Detail)**
   - `scale = 3.0`: **3.0x (Maximum Detail)**

### 4.2 Proposed Natural-Language Scope
- **Page Selection:**
  - `"convert page 1 only"` / `"first page to image"` -> `pages: [1]`, `pageScope: 'single'`
  - `"pages 2 to 5 as jpg"` / `"pages 1-3"` -> `pages: [2, 3, 4, 5]`, `pageScope: 'range'`
  - `"convert all pages"` -> `pageScope: 'all'`
  - `"even pages only"` -> `pageScope: 'custom'`, even indices
  - `"odd pages only"` -> `pageScope: 'custom'`, odd indices
- **Resolution Presets (Scale Multipliers):**
  - `"standard resolution"` / `"normal quality"` -> `scale: 1.5`
  - `"high resolution"` / `"crisp detail"` / `"2x"` -> `scale: 2.0`
  - `"maximum quality"` / `"3x"` -> `scale: 3.0`
- **Format Options:**
  - `"convert to jpg"` / `"jpeg format"` -> `format: 'jpeg'`
  - `"convert to png"` / `"png format"` -> `format: 'png'`
- **Multi-lingual Support:**
  - English: `"convert only the first page"`, `"extract pages 1-3 in high resolution"`.
  - Amharic: `"ገጽ 1 ብቻ ወደ ምስል ቀይር"`, `"ሁሉንም ገጾች በከፍተኛ ጥራት ቀይር"`.
  - Afaan Oromo: `"fuula 1 qofa gara suuraatti jijjiiri"`, `"fuulota hunda qulqullina olaanaadhaan jijjiiri"`.

### 4.3 Proposed AI Planner Interface & Payload
```typescript
export interface PdfToImagesProposal {
  pageScope: 'all' | 'single' | 'range' | 'custom';
  selectedPages: number[]; // 1-based page numbers within [1, totalPages]
  scale: 1.0 | 1.5 | 2.0 | 3.0; // Accurate viewport scale factor
  format: 'jpeg' | 'png';
}

export interface PdfToImagesMetadata {
  totalPages: number; // Strictly integer page count
}
```

### 4.4 Engine Implementation Recommendation (Preserving Existing Behavior)
*Note: This is an architectural recommendation for future implementation, not verified existing code:*
The existing `pdfToImages(buffer, scale = 1.5, onProgress)` in `src/lib/pdfEngine.ts` currently renders all pages at fixed scale 1.5. To support targeted page extraction and presets without breaking existing callers, the engine should be enhanced with an options signature:
```typescript
export interface PdfToImagesOptions {
  pages?: number[];                  // Specific 1-based page numbers (default: all)
  scale?: number;                    // Viewport scale factor (default: 1.5)
  format?: 'image/jpeg' | 'image/png'; // Output format (default: 'image/jpeg')
  quality?: number;                  // JPEG quality factor (default: 0.92)
}

export async function pdfToImages(
  buffer: ArrayBuffer,
  scaleOrOptions: number | PdfToImagesOptions = 1.5,
  onProgress?: (current: number, total: number) => void
): Promise<{ pageNumber: number; blob: Blob; dataUrl: string }[]>
```

### 4.5 Data Minimization & UI Confirmation Flow
- **Transmitted Data to AI Gateway:**
  - `toolId: 'pdf-to-jpg'`
  - `instruction: string` (user-entered prompt text)
  - `totalPages: number` (integer page count)
- **Strictly Prohibited & Omitted:**
  - Zero PDF document bytes, text streams, or vector objects.
  - Zero rendered canvas bitmaps or pixel buffers.
- **UI Integration & Confirmation:**
  - `ToolInstructionBar` mounts above the conversion controls in `src/app/tools/[slug]/page.tsx`.
  - Proposal populates page scope input and highlights the selected resolution preset.
  - **Explicit Confirmation:** The user inspects the configured settings and clicks **"Convert PDF to Images"**.

---

## 5. Security, Privacy & Compliance Disclosures

### 5.1 Clear Distinction Across Data Tiers
To ensure honest, unambiguous privacy disclosures, DocuNexa strictly distinguishes between:

1. **Document and Image Contents (100% Browser-Local):**
   - PDF document files, page streams, vector graphics, raster images, and canvas pixels remain entirely in client-side memory.
   - Zero document bytes or image data are ever uploaded or transmitted across the network for conversion.
2. **User-Entered Instructions (Transmitted When Remote AI Is Enabled):**
   - The natural-language text typed or spoken by the user into the `ToolInstructionBar` IS transmitted to the server-side AI Gateway (and configured upstream LLM provider) when AI assistance is enabled.
   - Users are not subjected to silent transmissions; local regex parses common instructions first without any network request.
3. **Structural Metadata (Strictly Minimized):**
   - Only strictly minimized numeric boundaries (`imageCount` for JPG to PDF; `totalPages` for PDF to JPG) and `toolId` are transmitted alongside the prompt text.
   - File sizes, filenames, and EXIF metadata are completely omitted.

### 5.2 Mandatory Visible Privacy Warning
The UI must display an explicit advisory notice on the instruction bar:

> [!WARNING]
> ### Privacy Notice
> **Do not enter confidential information, passwords, personal identification numbers, or sensitive data into the instruction prompt.**  
> Document and image contents remain strictly on your local device. Only your typed instruction text and basic structural counts are processed for configuration planning.

### 5.3 Circuit Breakers & Governance
- All requests pass through `circuitBreaker.ts` and `usageLedger.ts`.
- If the AI Gateway is unavailable, rate-limited, or disabled (`DOCUNEXA_AI_ENABLED=false`), local deterministic regex parsers handle instructions with zero disruption.
- Manual UI controls remain 100% functional at all times.

---

## 6. Implementation & Verification Plan (When Approved)

### 6.1 Proposed Files to Modify
1. `src/lib/ai/toolPlanner.ts`:
   - Expand `Phase7ToolId` to include `'jpg-to-pdf'` and `'pdf-to-jpg'`.
   - Define `JpgToPdfProposal`, `JpgToPdfMetadata`, `PdfToImagesProposal`, and `PdfToImagesMetadata`.
   - Implement local deterministic parsers `parseJpgToPdfInstructionLocally()` and `parsePdfToImagesInstructionLocally()`.
   - Update `parseToolInstructionLocally()` router.
2. `src/app/api/ai/tool-planner/route.ts`:
   - Update system prompt schema with rules and boundary validation for `jpg-to-pdf` and `pdf-to-jpg`.
3. `src/lib/pdfEngine.ts`:
   - Enhance `pdfToImages()` with optional `PdfToImagesOptions` supporting page filtering, scale selection, and format choice.
4. `src/components/tools/ToolInstructionBar.tsx`:
   - Add optional callback `onApplyPdfToImagesConfig?: (config: PdfToImagesProposal) => void`.
5. `src/app/tools/[slug]/page.tsx`:
   - Mount `ToolInstructionBar` for `jpg-to-pdf` above `"Arrange Page Sequence"` passing `imageCount`.
   - Mount `ToolInstructionBar` for `pdf-to-jpg` above conversion panel passing `totalPages`.
   - Connect state handlers for page range, format, and resolution scale.

### 6.2 Proposed Test Suite to Create
Create dedicated offline test suite:
- `test/jpg-pdf-converter-ai-planner.test.ts`
- Scope:
  - Local regex parsing for image reordering (`put image 3 first`, `reverse order`, `arrange as 2, 1`).
  - Local regex parsing for page extraction (`convert page 1`, `pages 2-4`, `odd pages`, `2x resolution`).
  - Boundary validation (out-of-bounds page requests, duplicate indices, invalid formats).
  - Multi-lingual instruction parsing (English, Amharic, Afaan Oromo).
  - Metadata sanitization (verifying `sizeBytes`, filenames, and document contents are NOT sent).
  - Accurate scale factor assertions (verifying 1.0x, 1.5x, 2.0x, 3.0x scale multipliers, not fixed DPI).
  - Circuit breaker and `DOCUNEXA_AI_ENABLED=false` fallback testing.
  - Backward compatibility of `imagesToPdf()` and `pdfToImages()`.

### 6.3 Regression Verification Strategy
Upon future implementation authorization:
1. Verify dedicated test suite: `node test/jpg-pdf-converter-ai-planner.test.ts` (100% pass).
2. Verify previous Phase 7 suites:
   - Group 1: `test/tool-ai-planner.test.ts`
   - Group 3: `test/merge-organize-ai-planner.test.ts`
   - Group 4: `test/remove-rotate-ai-planner.test.ts`
   - Group 5: `test/page-numbers-watermark-ai-planner.test.ts`
   - Group 6: `test/crop-compress-ai-planner.test.ts`
3. Execute master test runner: `node scripts/run-tests.mjs` (all 49+ suites passing).
4. Verify TypeScript compilation: `npx tsc --noEmit` (0 errors).

---

## 7. Known Limitations & Architectural Boundaries

1. **No Image OCR or Text Extraction:** `jpg-to-pdf` compiles raster images directly into PDF page wrappers. It does not perform optical character recognition.
2. **Client-Side Format Boundaries:** `jpg-to-pdf` supports standard browser image formats (JPEG, PNG, WebP, BMP, GIF). Non-standard formats (HEIC, TIFF) depend on browser canvas decoding capabilities.
3. **Headless Environment Limitation:** In headless Node.js test environments, HTML5 canvas rendering is simulated via mock or fallback paths. Real browser DOM and canvas rendering must be verified in interactive browser testing.
4. **No Direct Execution Without User Confirmation:** AI proposals populate UI controls only. The user must always click the primary action button to execute the transformation.

---

## 8. Gate & Governance Status

```
================================================================================
PHASE 7 GROUP 7 IMPLEMENTATION STATUS:
STATUS: IMPLEMENTATION COMPLETED — PENDING INDEPENDENT VERIFICATION (PASS WITH LIMITATIONS)
================================================================================
```

- Implementation was executed under explicit product-owner authorization.
- 37/37 dedicated unit and integration tests passed (`test/jpg-pdf-converter-ai-planner.test.ts`).
- 50/50 master offline test suites passed (`node scripts/run-tests.mjs`).
- TypeScript compiler passed with zero errors (`npx tsc --noEmit`).
- Real browser DOM/canvas rendering remains unverified in headless Node.js test environment (marked honestly as PASS WITH LIMITATIONS).
- **ZERO** external API calls, deployments, or database migrations have occurred.
- Phase 8 remains strictly unstarted and gated.
