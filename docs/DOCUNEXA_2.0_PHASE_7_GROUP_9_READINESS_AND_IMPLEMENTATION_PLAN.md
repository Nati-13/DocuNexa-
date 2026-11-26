# DocuNexa 2.0 — Phase 7 Group 9 Readiness & Implementation Plan
## Natural-Language Assistance for PDF to PowerPoint (`pdf-to-powerpoint`) & Scan to PDF (`scan-to-pdf`)

**Document Revision:** REV 2.7.21  
**Date:** November 24, 2026  
**Status:** **READINESS PLANNING COMPLETED — AWAITING PRODUCT OWNER AUTHORIZATION BEFORE IMPLEMENTATION**  
**Project Workspace:** `c:\antigravity\PDF Unit Cutter`  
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
- **Group 5 (Add Page Numbers & Add Watermark):** **FORMALLY CLOSED (PASS WITH LIMITATIONS).** 6-position pagination with Roman numerals and 0°/45° watermark stamping integrated and verified (36/36 tests, 48/48 master harness). Limitation preserved: Real browser process NOT VERIFIED.
- **Group 6 (Crop PDF & Compress PDF):** **FORMALLY CLOSED (PASS WITH LIMITATIONS).** Viewport boundary cropping via `setCropBox()` and structural object stream compaction via `useObjectStreams` integrated and verified (34/34 dedicated tests, 49/49 master suites). Limitations preserved: Real browser process NOT VERIFIED; cropping does not delete underlying data; compression does not perform image downsampling.
- **Group 7 (JPG to PDF & PDF to JPG):** **FORMALLY CLOSED (PASS WITH LIMITATIONS).** Multi-image sequencing for JPG to PDF and selective page extraction with viewport scale presets for PDF to JPG integrated and verified (37/37 dedicated tests, 51/51 master suites). Limitations preserved: Real browser process NOT VERIFIED; resolution based on viewport multiplier, not fixed print DPI.
- **Group 8 (PDF to Word & PDF to Excel):** **FORMALLY CLOSED (PASS WITH LIMITATIONS).** Selective page filtering for OpenXML DOCX paragraph generation and SheetJS XLSX workbook generation integrated and verified (44/44 dedicated tests, 79/79 conversion regressions, 51/51 master suites, zero TypeScript errors). Limitations preserved: Real browser process NOT VERIFIED; scanned PDFs without OCR produce empty fallbacks.

### 1.2 Objective of Phase 7 Group 9
To formulate a disciplined, low-risk, metadata-minimized readiness assessment and implementation specification for the next two eligible document tools:
1. **PDF to PowerPoint** (`pdf-to-powerpoint`) — Selective slide/page conversion to Microsoft PowerPoint `.pptx` presentations.
2. **Scan to PDF** (`scan-to-pdf`) — Natural-language document scan/photo reordering and compilation into clean PDF documents.

---

## 2. Complete Tool Catalog Reconciliation & Candidate Audit

An empirical audit of the complete DocuNexa tool catalog was conducted across `src/config/tools.ts` (`ALL_TOOLS`) and `src/lib/tools/toolRegistry.ts` (`TOOL_REGISTRY`). Exactly thirty-four (34) tools exist across the application.

### 2.1 Complete Catalog Reconciliation Matrix (All 34 Tools)

| Category | Count | Tool Slugs & Current Lifecycle Disposition |
|---|:---:|---|
| **Flagship (Phase 5 Complete)** | 1 | `pdf-unit-cutter` (Organize) |
| **Phase 7 AI-Assisted Closed Tools** | 14 | `split-pdf` (Group 1), `extract-pages` (Group 1), `merge-pdf` (Group 3), `organize-pdf` (Group 3), `remove-pages` (Group 4), `rotate-pdf` (Group 4), `add-page-numbers` (Group 5), `add-watermark` (Group 5), `crop-pdf` (Group 6), `compress-pdf` (Group 6), `jpg-to-pdf` (Group 7), `pdf-to-jpg` (Group 7), `pdf-to-word` (Group 8), `pdf-to-excel` (Group 8) |
| **Phase 7 Group 2 Remediated Weak Tools** | 10 | **1 Hidden:** `redact-pdf` (Security)<br>**1 Renamed Beta:** `edit-pdf` -> `Text Annotation Stamp (Beta)` (Edit)<br>**8 Labeled Beta:** `word-to-pdf`, `excel-to-pdf`, `powerpoint-to-pdf`, `repair-pdf`, `pdf-to-pdfa`, `ocr-pdf`, `ai-summarizer`, `translate-pdf` |
| **Level 3 Document Intelligence** | 1 | `pdf-to-markdown` (Assigned to Level 3 Document Intelligence alongside `ai-summarizer` and `translate-pdf`) |
| **Remaining Deferred Candidates Evaluated** | 8 | **2 Selected for Group 9:** `pdf-to-powerpoint`, `scan-to-pdf`<br>**6 Formally Deferred:** `protect-pdf`, `unlock-pdf`, `pdf-forms`, `sign-pdf`, `compare-pdf`, `html-to-pdf` |
| **Total Reconciled Catalog** | **34** | **34 Unique Tools Total (100% Accounted For, Zero Discrepancies)** |

---

## 3. Forensic Evaluation of All Remaining Candidate Tools

Each of the candidate tools listed in the user authorization mandate was systematically evaluated against actual codebase implementations, technical dependencies, privacy risks, operational hazards, and customer utility.

```
+---------------------------------------------------------------------------------------------------------+
|                                    PHASE 7 GROUP 9 CANDIDATE AUDIT MATRIX                               |
+---------------------+-------------------+-----------------+-----------------------+---------------------+
| Tool ID             | Category          | Security/Privacy| Implementation Effort | Final Disposition   |
+---------------------+-------------------+-----------------+-----------------------+---------------------+
| pdf-to-powerpoint   | Convert from PDF  | Zero Leak       | Low (Group 8 Parity)  | RECOMMENDED (#1)    |
| scan-to-pdf         | Organize/Convert  | Zero Leak       | Low (Group 7 Parity)  | RECOMMENDED (#2)    |
| protect-pdf         | PDF Security      | CRITICAL RISK   | Medium                | EXPLICITLY DEFERRED |
| unlock-pdf          | PDF Security      | CRITICAL RISK   | Medium                | EXPLICITLY DEFERRED |
| pdf-forms           | Edit PDF          | HIGH PII RISK   | High                  | EXPLICITLY DEFERRED |
| sign-pdf            | PDF Security      | HIGH LEGAL RISK | High                  | EXPLICITLY DEFERRED |
| compare-pdf         | PDF Security      | HIGH CONTENT LEAK| High                 | EXPLICITLY DEFERRED |
| html-to-pdf         | Convert to PDF    | SSRF / LEAK RISK| Medium                | EXPLICITLY DEFERRED |
| pdf-to-markdown     | Intelligence      | Out of Scope    | High                  | LEVEL 3 ROADMAP     |
+---------------------+-------------------+-----------------+-----------------------+---------------------+
```

### 3.1 Detailed Tool-by-Tool Evaluation & Deferral Justifications

#### 1. `protect-pdf` & `unlock-pdf` — EXPLICITLY DEFERRED (Critical Security / Credential Exfiltration Risk)
- **Engine Reality:** Uses `@pdfsmaller/pdf-encrypt` (AES-256 standard encryption) and `@pdfsmaller/pdf-decrypt` in `src/lib/pdfEngine.ts`.
- **Security & Privacy Analysis:**
  - `protect-pdf` requires the user to create a secret password. Entering a password into a natural-language instruction bar creates severe credential exposure: passwords could be stored in server logs, captured in telemetry, or forwarded to external AI providers.
  - `unlock-pdf` requires an existing document password. Natural-language "unlock this file without password" is mathematically impossible under AES-256 and functionally equivalent to password cracking, which violates ethical software boundaries.
  - Furthermore, transmitting passwords over an AI planner payload violates DocuNexa's fundamental zero-leak principle.
- **Disposition:** **PERMANENTLY DEFERRED FROM NATURAL-LANGUAGE AI ASSISTANCE.** All password operations must remain strictly inside native, masked HTML password fields (`<input type="password" />`).

#### 2. `pdf-forms` — EXPLICITLY DEFERRED (High PII & Privacy Leakage Risk)
- **Engine Reality:** Uses `pdf-lib` AcroForm API in `src/lib/tools/pdfForms.ts` (`detectPdfFormFields`, `fillPdfForm`).
- **Security & Privacy Analysis:**
  - Interactive PDF forms are primarily used for government, tax, legal, medical, and financial documents (W-9, 1040, employment applications, patient intake).
  - Conversational natural-language prompts tempt users to input highly sensitive PII (Full Names, Social Security Numbers, Tax IDs, Home Addresses, Bank Details, Dates of Birth).
  - In addition, AcroForm field schemas vary wildly across documents (`Field_1`, `topmostSubform[0]`, etc.), making deterministic client-side schema mapping unreliable without sending field names and context to an LLM, which would violate data minimization.
- **Disposition:** **EXPLICITLY DEFERRED.** Form filling must remain an explicit, manual user interaction via the dedicated `PdfFormsTool` component.

#### 3. `sign-pdf` — EXPLICITLY DEFERRED (Legal Validity & Biometric/Graphic Credential Risk)
- **Engine Reality:** Uses canvas drawing pad, typed font stamping, and visual drag-and-drop placement coordinates in `src/components/tools/SignPdfTool.tsx`.
- **Security & Privacy Analysis:**
  - Signatures are legally binding identity marks governed by eIDAS, the US ESIGN Act, and UETA.
  - Legal validity requires unambiguous user intent and precise physical placement on specific signature lines. AI estimation of signature coordinates introduces legal ambiguity, risk of non-enforceability, or placing signatures on unintended clauses.
  - Signature vector/raster data is personal biometric/graphic identity information that must never be processed by or shared with an AI planner.
- **Disposition:** **EXPLICITLY DEFERRED.** Signature placement must remain strictly manual via user drag-and-drop.

#### 4. `compare-pdf` — EXPLICITLY DEFERRED (Dual-Document Complexity & Document Content Transmission Risk)
- **Engine Reality:** Takes two separate files (`fileA`, `fileB`) and performs visual/structural page comparisons via `comparePdfs` in `src/lib/pdfEngine.ts`.
- **Security & Privacy Analysis:**
  - The DocuNexa tool planner architecture is strictly single-payload: `{ toolId, instruction, totalPages }`.
  - Comparing two documents requires semantic text diffing or dual-document visual analysis. Performing this via AI would necessitate transmitting document contents or extracted text from both files over the network, completely violating the zero-document-content transmission principle.
  - The tool already provides a comprehensive browser-local visual comparison interface.
- **Disposition:** **EXPLICITLY DEFERRED.**

#### 5. `html-to-pdf` — EXPLICITLY DEFERRED (Rendering Instability & Missing Pagination Grounding)
- **Engine Reality:** Uses a simple regex-based tag-stripping heuristic (`cleanLines = htmlText.replace(/<[^>]+>/g, '')`) in `src/lib/tools/officeToPdf.ts`.
- **Security & Privacy Analysis:**
  - Raw HTML does not have a fixed `totalPages` count prior to browser rendering; layout depends on client viewport width, font rendering, and CSS print media rules.
  - Passing HTML markup to an AI planner transmits user-authored code and document text over the wire.
  - External HTML rendering introduces SSRF (Server-Side Request Forgery) and XSS risks if external resources are resolved.
- **Disposition:** **EXPLICITLY DEFERRED.**

#### 6. `pdf-to-markdown` — LEVEL 3 DOCUMENT INTELLIGENCE ROADMAP (Out of Phase 7 Scope)
- **Status:** Firmly assigned to **Level 3 Document Intelligence** alongside `ai-summarizer` and `translate-pdf`.
- **Justification:** `pdf-to-markdown` performs full AST document restructuring (extracting headings, code blocks, tables, and lists) rather than simple procedural tool configuration. In accordance with explicit product owner instructions, it remains in Level 3 Document Intelligence and is not double-counted or pulled into Phase 7 procedural tool groups.

---

## 4. Recommended Group 9 Candidates

Based on the rigorous audit above, exactly two tools are safe, useful, and fully mature for Group 9:
1. **PDF to PowerPoint** (`pdf-to-powerpoint`)
2. **Scan to PDF** (`scan-to-pdf`)

---

## 5. Specification for Candidate 1: PDF to PowerPoint (`pdf-to-powerpoint`)

### 5.1 Current Implementation State
- Located in `src/lib/tools/pdfToPowerPoint.ts`.
- Uses `pdfjs-dist` to render pages onto canvas and `pptxgenjs` to create standard 16:9 `.pptx` presentations with high-fidelity slide images and embedded accessible notes.
- In `src/app/tools/[slug]/page.tsx`, `convertPdfToPowerPoint(primaryBuf, baseName, onProgress)` is called on single-click conversion.
- Currently converts all pages in the PDF sequentially without page selection controls.

### 5.2 Proposed AI Scope
Add optional, metadata-only natural-language slide/page selection:
- Full document: `"convert all slides"`, `"convert entire presentation"`.
- Single page / slide: `"slide 1 only"`, `"first slide"`, `"cover slide"`, `"last slide"`.
- Explicit ranges: `"slides 1 to 5"`, `"first 4 slides"`, `"slides 2, 4, 6"`.
- Parity scopes: `"odd slides"`, `"even slides"`.
- Multilingual natural language support:
  - English: `"convert slides 1 to 3 to powerpoint"`
  - Amharic: `"ስላይድ 1 እስከ 3 ወደ ፓወርፖይንት ቀይር"`, `"ሁሉንም ስላይዶች ቀይር"`
  - Afaan Oromo: `"fuula 1 hanga 3 gara powerpointitti jijjiiri"`, `"fuula hunda"`

### 5.3 Engine Changes
- Extend `src/lib/tools/pdfToPowerPoint.ts`:
  ```typescript
  export interface PdfToPowerPointOptions {
    pages?: number[];
  }

  export async function convertPdfToPowerPoint(
    pdfBuffer: ArrayBuffer,
    baseName: string,
    onProgress?: (percent: number, status: string) => void,
    options?: PdfToPowerPointOptions
  ): Promise<PowerPointConversionResult>
  ```
- Implementation details:
  - Derive `pagesToProcess`:
    ```typescript
    const pagesToProcess = options?.pages && Array.isArray(options.pages) && options.pages.length > 0
      ? options.pages.filter((p) => p >= 1 && p <= totalPages)
      : Array.from({ length: totalPages }, (_, i) => i + 1);
    ```
  - Iterate strictly over `pagesToProcess` instead of `1..totalPages`.
  - When `options` is omitted, defaults to full document conversion, ensuring 100% backward compatibility for existing callers.

### 5.4 Data Minimization & Privacy Invariant
- **Transmitted Payload:** Strictly `{ toolId: 'pdf-to-powerpoint', instruction, totalPages }`.
- **Zero Document Leakage:** Zero PDF bytes, slide text, presentation notes, rendered images, or filenames leave the browser.
- **Fail-Closed Protection:** Rejects payloads containing `%PDF-` binary headers or base64 streams (`DOCUMENT_CONTENT_REJECTED`, HTTP 400).

### 5.5 UI & Manual Confirmation Requirements
- Mount `ToolInstructionBar` on `pdf-to-powerpoint` tool view in `src/app/tools/[slug]/page.tsx`.
- Add slide selection configuration panel:
  - Quick buttons: "All Slides", "First Slide Only".
  - Custom slide range input field synchronized with proposal state.
  - Client-side privacy disclosure: *"Natural-language parsing runs locally on slide count metadata only. Document contents never leave your device."*
- Execution requires explicit user confirmation via the **Convert PDF to PowerPoint** button.

---

## 6. Specification for Candidate 2: Scan to PDF (`scan-to-pdf`)

### 6.1 Current Implementation State
- Located in `src/app/tools/[slug]/page.tsx` (lines 967-989, 1472-1500).
- Users capture photos via device camera (`<input type="file" capture="environment" />`) or upload scanned documents.
- Images are collected into `selectedFiles: File[]` and compiled into a uniform PDF via `imagesToPdf(selectedFiles)` in `src/lib/pdfEngine.ts`.
- Camera captures often arrive out of sequence (e.g. receipts photographed in reverse, book pages scanned backwards).

### 6.2 Proposed AI Scope
Add natural-language sequence reordering and page arrangement:
- Reversing sequence: `"reverse scan order"`, `"invert scanned pages"`.
- Shifting captures: `"put last scan first"`, `"move first scan to the end"`, `"move scan 3 to the beginning"`.
- Explicit permutations: `"arrange scans as 3, 1, 2"`, `"reorder scans: 2, 3, 1"`.
- Multilingual natural language support:
  - English: `"reverse scan order"`, `"put last scan first"`
  - Amharic: `"የስካን ቅደም ተከተል ገልብጥ"`, `"የመጨረሻውን ስካን መጀመሪያ ላይ አድርግ"`
  - Afaan Oromo: `"tartiiba scan garagalchi"`, `"suuraa scan dhumaa dura kaa'i"`

### 6.3 Engine & State Changes
- Reuses browser-local `imagesToPdf(selectedFiles)` in `src/lib/pdfEngine.ts` (zero modifications needed).
- Adopts the proven atomic pairing pattern from Group 7 (`jpg-to-pdf`):
  ```typescript
  const onApplyScanOrder = (order: number[]) => {
    // order is a 1-based permutation array, e.g. [3, 1, 2]
    const zipped = selectedFiles.map((file, i) => ({
      file,
      buf: fileBuffers[i],
    }));
    const reordered = order.map((idx) => zipped[idx - 1]).filter(Boolean);
    setSelectedFiles(reordered.map((item) => item.file));
    setFileBuffers(reordered.map((item) => item.buf));
  };
  ```
- Prevents any state desynchronization between file objects and binary buffers.

### 6.4 Data Minimization & Privacy Invariant
- **Transmitted Payload:** Strictly `{ toolId: 'scan-to-pdf', instruction, imageCount: selectedFiles.length }`.
- **Zero Document Leakage:** Zero camera frames, image pixels, file sizes, or filenames are transmitted over the network.
- **Fail-Closed Protection:** Rejects payloads containing raw image streams, `%PDF-` headers, or base64 data.

### 6.5 UI & Manual Confirmation Requirements
- Mount `ToolInstructionBar` on `scan-to-pdf` in `src/app/tools/[slug]/page.tsx`.
- Provide visual scan thumbnail list with move up / move down buttons and remove button.
- Reordering proposals update thumbnail sequence; compilation requires explicit user click on **Convert Scans to PDF**.
- Client-side privacy disclosure: *"Natural-language reordering runs locally on image count metadata only. Scanned images never leave your browser."*

---

## 7. Security Architecture & Operational Guardrails

Both Group 9 tools will inherit the full security architecture of Phase 7:
1. **Centralized Whitelist:** Whitelist `'pdf-to-powerpoint'` and `'scan-to-pdf'` in `/api/ai/tool-planner/route.ts` and `Phase7ToolId` type.
2. **Deterministic-First Execution:** Offline deterministic parser runs first with 0ms latency. If confidence >= 95%, external AI gateway calls are 100% bypassed.
3. **Strict Bounds & Permutation Validation:**
   - `pdf-to-powerpoint`: Validates integer arrays within `[1..totalPages]`; auto-deduplicates; empty selections fail closed.
   - `scan-to-pdf`: Validates bijective permutations of `[1..imageCount]`; invalid lengths, out-of-range indexes, or duplicates fail closed.
4. **Body Size Enforced:** HTTP requests enforced at 16 KB maximum (`guardApiRequest`); oversized payloads return HTTP 413.
5. **Prompt Injection Defense:** Content containing `%PDF-` or base64 streams is rejected fail-closed with HTTP 400 (`DOCUMENT_CONTENT_REJECTED`).
6. **Operational Kill Switches:** `DOCUNEXA_KILL_SWITCH_AI` and `DOCUNEXA_KILL_SWITCH_TOOL_AI` return HTTP 503, triggering graceful client-side fallback to local deterministic parsing.
7. **Zero Console Logging:** Document metadata, parameters, and instructions are never written to server console logs.

---

## 8. Test Strategy & Acceptance Criteria

### 8.1 Dedicated Test Suite
Create `test/powerpoint-scan-ai-planner.test.ts` covering:
1. **PDF to PowerPoint Local Parser:**
   - Full document scopes (`"convert all slides"` -> `[1..N]`).
   - Single slide scopes (`"slide 1 only"`, `"cover slide"`, `"last slide"`).
   - Range scopes (`"slides 1 to 3"`, `"first 4 slides"`).
   - Parity scopes (`"odd slides"`, `"even slides"`).
   - Multilingual parsing across Amharic and Afaan Oromo.
2. **Scan to PDF Local Parser:**
   - Reverse sequence (`"reverse scan order"` -> `[N..1]`).
   - Move to front/end (`"put last scan first"`, `"move first scan to end"`).
   - Full permutations (`"arrange scans as 3, 1, 2"`).
   - Multilingual parsing across Amharic and Afaan Oromo.
3. **Bounds & Permutation Validation:**
   - Rejection of out-of-bounds slide numbers (`0`, `-1`, `> totalPages`).
   - Rejection of non-bijective scan permutations (duplicates, missing elements).
4. **Synthetic Engine Verification:**
   - Generate synthetic PDF and convert to PPTX using `convertPdfToPowerPoint()` with selective page options.
   - Inspect resulting PPTX ZIP package using `JSZip` to confirm exact slide count matches selected pages.
   - Verify backward compatibility when `options` is omitted (converts all pages).
   - Verify `imagesToPdf` compiles images in the exact proposed sequence.
5. **Security & Privacy Defense:**
   - Verification of 16 KB body limit (HTTP 413).
   - Verification of `%PDF-` and base64 injection rejection (HTTP 400).
   - Verification of kill switch enforcement (HTTP 503).
   - Verification of zero content transmission in request payloads.

### 8.2 Group 9 Acceptance Criteria
- [ ] Dedicated test suite passes 100%.
- [ ] Conversion regression tests pass 100% (`test/test-conversions.test.ts`).
- [ ] Static TypeScript compilation passes with zero errors (`npx tsc --noEmit`).
- [ ] Master test runner passes 100% (`node scripts/run-tests.mjs`).
- [ ] Zero document bytes, text, or images leave the browser.
- [ ] Real browser process limitation documented honestly.
- [ ] Phase 8 remains strictly unstarted and blocked.

---

## 9. Next Steps

1. Present this readiness and implementation plan to the Product Owner for review.
2. Await explicit Product Owner approval before writing any implementation code.
3. Upon approval:
   - Implement engine extension in `src/lib/tools/pdfToPowerPoint.ts`.
   - Implement proposal types and deterministic parsers in `src/lib/ai/toolPlanner.ts`.
   - Whitelist tools in `src/app/api/ai/tool-planner/route.ts`.
   - Wire `ToolInstructionBar` and UI controls in `src/app/tools/[slug]/page.tsx`.
   - Author and run dedicated test suite `test/powerpoint-scan-ai-planner.test.ts`.
   - Produce implementation report and await independent verification.
