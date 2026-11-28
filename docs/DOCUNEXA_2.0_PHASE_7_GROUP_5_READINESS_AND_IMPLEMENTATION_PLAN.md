# DocuNexa 2.0 — Phase 7 Group 5 Readiness & Implementation Plan
## Natural-Language Assistance for Add Page Numbers & Add Watermark

**Document Revision:** REV 2.7.04  
**Date:** November 23, 2026  
**Status:** **PLANNING ONLY — NOT APPROVED FOR IMPLEMENTATION**  
**Project:** `C:\antigravity\PDF Unit Cutter`  
**Git Branch:** `feature/shared-support-ticket-system`  
**Git HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Working Tree:** Preserved (30 modified tracked files, 60 untracked files — zero uncommitted work lost or destroyed)  

---

## 1. Executive Summary & Context

DocuNexa 2.0 Roadmap Phase 7 systematically integrates useful, optional, privacy-preserving, and metadata-limited natural-language AI assistance across DocuNexa's document editing suite.

### 1.1 Progress Across Previous Phase 7 Groups
- **Group 1 (Split PDF & Extract Pages):** **CLOSED.** Metadata-only natural-language planners integrated into `src/app/tools/[slug]/page.tsx`. 100% offline test suite passed (30/30).
- **Group 2 (Weak Tool Remediation & Honest Status Alignment):** **ACCEPTED.** 10 historically flagged weak tools triaged: Redact PDF hidden; Edit PDF renamed to Text Annotation Stamp (Beta); Word, Excel, PowerPoint converters, Repair PDF, PDF/A, OCR, Document Summarizer, and Translate PDF labeled Beta with explicit capability disclosures.
- **Group 3 (Merge PDF & Organize PDF):** **CLOSED (PASS WITH LIMITATIONS).** Atomic file-buffer synchronization for Merge PDF and visual sequence/rotation compilation for Organize PDF integrated and verified (46/46 tests). Limitation preserved: Real browser process NOT VERIFIED.
- **Group 4 (Remove Pages & Rotate PDF):** **CLOSED (PASS WITH LIMITATIONS).** 1-based page omission for Remove Pages and orthogonal rotation for Rotate PDF integrated and verified (44/44 tests). Limitation preserved: Real browser process NOT VERIFIED.

### 1.2 Objective of Phase 7 Group 5
To formulate a disciplined, low-risk, metadata-only readiness and implementation specification for the next two eligible document editing tools, strictly maintaining:
1. Client-side deterministic execution precedence (`src/lib/pdfEngine.ts`).
2. Absolute privacy: 0 document binary bytes, text strings, images, or filenames sent over the wire.
3. Mandatory user confirmation: AI proposals only configure visual controls; the user must review and click the primary action button to execute document mutations.
4. Independent manual operation: tools function completely without AI.
5. Fail-closed kill switch enforcement (`DOCUNEXA_KILL_SWITCH_AI`, `DOCUNEXA_KILL_SWITCH_TOOL_AI`).

---

## 2. Tool Selection & Comparative Justification

### 2.1 Complete Catalog Status
DocuNexa features 34 total tools. The current Phase 7 status across all tools is:
- **Flagship (1):** `pdf-unit-cutter` (Phase 5 AI pilot complete).
- **Completed in Phase 7 (6):** `split-pdf`, `extract-pages`, `merge-pdf`, `organize-pdf`, `remove-pages`, `rotate-pdf`.
- **Triaged / Beta / Hidden in Group 2 (10):** `redact-pdf` (hidden), `edit-pdf` (Beta), `word-to-pdf` (Beta), `excel-to-pdf` (Beta), `powerpoint-to-pdf` (Beta), `repair-pdf` (Beta), `pdf-to-pdfa` (Beta), `ocr-pdf` (Beta), `ai-summarizer` (Beta), `translate-pdf` (Beta).
- **Remaining Active Tools (17):**
  - Organize: `scan-to-pdf`.
  - Optimize: `compress-pdf`.
  - Convert to: `jpg-to-pdf`, `html-to-pdf`.
  - Convert from: `pdf-to-jpg`, `pdf-to-word`, `pdf-to-powerpoint`, `pdf-to-excel`.
  - Edit: `add-page-numbers`, `add-watermark`, `crop-pdf`, `pdf-forms`.
  - Security: `protect-pdf`, `unlock-pdf`, `sign-pdf`.

### 2.2 Recommended Next Two Tools for Group 5
We recommend selecting:
1. **Add Page Numbers** (`add-page-numbers`)
2. **Add Watermark** (`add-watermark`)

### 2.3 Selection Criteria Evaluation

| Selection Criterion | Add Page Numbers (`add-page-numbers`) | Add Watermark (`add-watermark`) |
| :--- | :--- | :--- |
| **Existing Deterministic Function** | `addPageNumbersToPdf(buffer, options)` in `src/lib/pdfEngine.ts` | `addWatermarkToPdf(buffer, options)` in `src/lib/pdfEngine.ts` |
| **Customer Usefulness** | Very High: Users frequently need specific numbering formats, roman numerals, position adjustments, or custom start numbers. | Very High: Users frequently need quick watermarking ("DRAFT", "CONFIDENTIAL", "SAMPLE") with varying opacities and page scopes. |
| **Implementation Risk** | Ultra-Low: Purely structural parameter configuration. | Ultra-Low: Purely text string, opacity, and angle configuration. |
| **Metadata Requirements** | Only `totalPages: number`. Zero document content required. | Only `totalPages: number`. Zero document content required. |
| **Document Privacy** | 100% Protected: No document bytes or text extracted. | 100% Protected: No document bytes or text extracted. |
| **UI Integration Pattern** | Dedicated component: `src/components/tools/PageNumbersTool.tsx` using `PdfWorkspace`. | Dedicated component: `src/components/tools/WatermarkPdfTool.tsx` using `PdfWorkspace`. |
| **Confirmation Safety** | Visual preview in workspace; requires explicit apply click. | Visual canvas stamp in workspace; requires explicit apply click. |

### 2.4 Why Alternative Candidates Are Deferred

1. **`protect-pdf` / `unlock-pdf` (Security) — DEFERRED:**
   - *Reason:* A natural-language interface would encourage users to type passwords into prompt fields (e.g. "set password to Secret2026!"). Transmitting plain-text credentials to an AI endpoint or logging them in prompt ledgers creates severe credential exfiltration and privacy risks.
2. **`sign-pdf` (Security) — DEFERRED:**
   - *Reason:* Signing requires manual visual signature drawing or image stamp placement. It is a tactile visual workflow that does not benefit from natural-language command planning.
3. **`crop-pdf` (Edit) — DEFERRED:**
   - *Reason:* Cropping is fundamentally spatial and coordinate-dependent. It requires interactive visual handles on the canvas rather than conversational prompt interpretation.
4. **`compress-pdf` (Optimize) — DEFERRED:**
   - *Reason:* Compression offers 3 simple preset buttons (Extreme, Recommended, Less). Prompt planning adds unnecessary complexity for a simple 3-way toggle.
5. **Format Converters (`pdf-to-word`, `pdf-to-jpg`, `jpg-to-pdf`, etc.) — DEFERRED:**
   - *Reason:* File converters are binary input-output pipelines with no multi-variable configuration parameters. A conversational prompt would only redundantize the primary "Convert" button.

---

## 3. Proposed Group 5 Scope & Specifications

### 3.1 Tool 1: Add Page Numbers (`add-page-numbers`)

#### A. Supported Natural-Language Instructions
The deterministic local parser and optional AI Gateway will interpret standard numbering configurations:
- **Positions:**
  - `"put numbers at bottom right"` / `"bottom center"` / `"bottom left"` / `"top right"` / `"top center"` / `"top left"`
  - Amharic: `"ቁጥሩን ከታች ቀኝ አድርግ"`, `"ከታች መሃል"`
  - Afaan Oromo: `"lakkoofsa jala mirgaatti godhi"`, `"jala gidduutti"`
- **Number Formats:**
  - Standard decimal: `"use standard numbers"` -> `'number'`
  - Formal / Page of Total: `"format as page X of Y"` / `"page 1 of 10"` -> `'page-of-total'`
  - Roman numerals: `"use roman numerals"` / `"roman numbers"` -> `'roman'`
- **Start Numbers:**
  - `"start from page 5"` / `"start numbering at 3"` -> `startNumber: 5`
  - Multilingual numerals: `"ከገጽ ፩ ጀምር"` -> `startNumber: 1`
- **Offset & Typography:**
  - Font size: `"small font"` (8pt), `"large font"` (14pt), `"font size 12"`
  - Margin: `"margin 20"`, `"close to edge"`, `"wide margin"`

#### B. Deterministic Engine Function
- Function: `addPageNumbersToPdf(buffer: ArrayBuffer, options: PageNumberOptions): Promise<Uint8Array>` in `src/lib/pdfEngine.ts`.
- Parameters:
  ```typescript
  export interface PageNumberOptions {
    position: 'bottom-center' | 'bottom-right' | 'bottom-left' | 'top-right' | 'top-center' | 'top-left';
    startNumber: number;
    format: 'number' | 'page-of-total' | 'roman';
    fontSize: number;
    colorHex?: string;
    margin?: number;
  }
  ```

#### C. UI Integration & Component Mount
- Mount `ToolInstructionBar` with `toolId="add-page-numbers"` directly above `PdfWorkspace` in `src/components/tools/PageNumbersTool.tsx`.
- Wire `onApplyPageNumberConfig={(config) => { ... }}`:
  - Updates component states: `setPosition`, `setFormat`, `setStartNumber`, `setFontSize`, `setMargin`.
  - `PageNumbersTool` immediately updates the live preview text in `PdfWorkspace`.

#### D. Preview & Mandatory User Confirmation
- Applying an AI proposal only stages the parameters into the sidebar configuration form and updates the live canvas text stamp.
- **AI never executes PDF generation automatically.**
- The user reviews the styled numbers on the workspace pages and must click `"Apply Page Numbers & Download"` to trigger `handleApplyPageNumbers()`.

#### E. Boundary Validation & Fail-Closed Rules
- `startNumber` must be a positive integer `1 <= startNumber <= 10000`.
- `fontSize` bounded between `6` and `36` points.
- `margin` bounded between `10` and `100` points.
- `position` restricted strictly to the 6 valid enum values.
- `format` restricted strictly to `'number' | 'page-of-total' | 'roman'`.

---

### 3.2 Tool 2: Add Watermark (`add-watermark`)

#### A. Supported Natural-Language Instructions
The deterministic local parser and optional AI Gateway will interpret standard watermarking configurations:
- **Watermark Text:**
  - `"add draft watermark"` -> `text: 'DRAFT'`
  - `"add confidential watermark"` -> `text: 'CONFIDENTIAL'`
  - `"mark as sample"` -> `text: 'SAMPLE'`
  - `"do not copy watermark"` -> `text: 'DO NOT COPY'`
  - Custom text: `"watermark with text My Company"` -> `text: 'My Company'`
- **Opacity / Visibility:**
  - `"subtle watermark"` / `"very light"` -> `opacity: 0.15`
  - `"dark watermark"` / `"high opacity"` -> `opacity: 0.50`
  - Explicit percentage: `"20% opacity"` -> `opacity: 0.20`
- **Orientation / Angle:**
  - `"diagonal watermark"` / `"45 degrees"` -> `rotation: 45`
  - `"horizontal watermark"` / `"straight across"` -> `rotation: 0`
- **Page Scope:**
  - `"watermark all pages"` -> `pageScope: 'all'`
  - `"watermark only first page"` / `"cover only"` -> `pageScope: 'first'`
  - `"watermark odd pages"` -> `pageScope: 'odd'`
  - `"watermark even pages"` -> `pageScope: 'even'`
- **Color Presets:**
  - `"red watermark"` -> Crimson Red (`#e11d48`)
  - `"blue watermark"` -> Navy Blue (`#2563eb`)
  - `"gray watermark"` / `"default gray"` -> Slate Gray (`#64748b`)

#### B. Deterministic Engine Function
- Function: `addWatermarkToPdf(buffer: ArrayBuffer, options: WatermarkOptions): Promise<Uint8Array>` in `src/lib/pdfEngine.ts`.
- Parameters:
  ```typescript
  export interface WatermarkOptions {
    text: string;
    opacity: number;
    rotation: number;
    fontSize: number;
    colorHex?: string;
    color?: { r: number; g: number; b: number };
    targetPages?: number[];
  }
  ```

#### C. UI Integration & Component Mount
- Mount `ToolInstructionBar` with `toolId="add-watermark"` directly above `PdfWorkspace` in `src/components/tools/WatermarkPdfTool.tsx`.
- Wire `onApplyWatermarkConfig={(config) => { ... }}`:
  - Updates component states: `setWatermarkText`, `setOpacity`, `setRotation`, `setFontSize`, `setSelectedColor`, `setPageScope`.
  - `WatermarkPdfTool` immediately renders the live watermark preview overlay across the document canvas in `PdfWorkspace`.

#### D. Preview & Mandatory User Confirmation
- Applying an AI proposal only stages the parameters into the sidebar configuration form and updates the live canvas overlay.
- **AI never executes PDF generation automatically.**
- The user reviews the text, angle, and opacity in the visual editor and must click `"Apply Watermark & Download"` to trigger `handleApplyWatermark()`.

#### E. Boundary Validation & Fail-Closed Rules
- `text` sanitized to printable ASCII/safe Unicode, maximum length 60 characters.
- `opacity` bounded strictly between `0.05` and `1.0`.
- `rotation` restricted strictly to `0` (horizontal) or `45` (diagonal). Arbitrary angles (e.g. 17°) fail closed.
- `fontSize` bounded between `12` and `120` points.
- `pageScope` restricted strictly to `'all' | 'first' | 'even' | 'odd'`.

---

## 4. AI Gateway & Privacy Governance

### 4.1 Strict Privacy Invariants
- **Zero Document Bytes:** PDF binary data, canvas renders, extracted text, or page images are **never** uploaded or sent to any server or LLM endpoint.
- **Structural Metadata Only:** The API route receives only:
  ```json
  {
    "toolId": "add-page-numbers",
    "totalPages": 10,
    "instruction": "put numbers at bottom right starting at 1"
  }
  ```
- **Fail-Closed Payload Defense:** Payloads containing raw PDF headers (`%PDF-`) or base64 streams (`data:application/pdf;base64`) are immediately rejected with HTTP 400 (`DOCUMENT_CONTENT_REJECTED`) both in the API route and in the local deterministic parser.
- **Transparent Privacy Notice:** `ToolInstructionBar.tsx` displays an accessible notice distinguishing structural metadata from user instructions, warning users not to paste confidential text into the prompt.

### 4.2 Local Deterministic Parser Precedence
- `parseToolInstructionLocally` executes before any network call.
- Standard positional, format, opacity, and text patterns resolve locally in $< 1\text{ ms}$ with 100% offline accuracy.
- When local confidence is $\ge 95\%$, the API route returns immediately with `source: 'local_deterministic'`, generating zero external API calls, zero token consumption, and zero ledger cost.

### 4.3 Operational Kill Switches
- If `DOCUNEXA_KILL_SWITCH_AI === 'true'` or `DOCUNEXA_KILL_SWITCH_TOOL_AI === 'true'`, the server endpoint fails closed with HTTP 503 (`AI_KILL_SWITCH_ACTIVE`).
- The client-side local parser and manual UI controls remain 100% operational when kill switches are active.

---

## 5. Verification & Testing Strategy

### 5.1 Dedicated Test Suite
Create `test/page-numbers-watermark-ai-planner.test.ts` registered in `scripts/run-tests.mjs`:
1. **Section 1: Deterministic Local Parser — Add Page Numbers** (positions, formats, startNumber, roman numerals, multilingual).
2. **Section 2: Deterministic Local Parser — Add Watermark** (standard text, opacity percentages, diagonal/horizontal angles, page scopes, colors).
3. **Section 3: Proposal Validation & Mocking** (bounds checking, sanitized proposals, invalid position/rotation rejection).
4. **Section 4: Metadata Privacy Guardrails** (rejection of `%PDF-` and base64 streams).
5. **Section 5: Kill Switch Resiliency** (`DOCUNEXA_KILL_SWITCH_AI`, `DOCUNEXA_KILL_SWITCH_TOOL_AI`).
6. **Section 6: Server API Route Integration** (`/api/ai/tool-planner` POST).
7. **Section 7: End-to-End Execution with `pdfEngine.ts`** (create synthetic PDFs with `PDFDocument.create()`, apply proposals to `addPageNumbersToPdf()` and `addWatermarkToPdf()`, reload with `PDFDocument.load()`, and verify text/numbering placement).
8. **Section 8: Offline Manual Operation** (manual operations verified with zero AI environment variables).

### 5.2 Real Browser Verification Scope
- Following project governance standards, real browser automation (Chromium/Playwright) is explicitly decoupled from offline unit/E2E test runs.
- Browser interaction status will be tracked honestly as `NOT VERIFIED (Real Browser Process)` until the formal browser verification stage is executed.

---

## 6. Implementation Checklist & Approval Gate

### 6.1 Pre-Implementation Checklist
- [x] Group 1–4 closeout verified and recorded.
- [x] Master plan updated with Group 4 closed (with limitations) and Group 5 in planning.
- [x] Tool selection evaluated and justified (Add Page Numbers and Add Watermark).
- [x] Deterministic engine functions verified in `src/lib/pdfEngine.ts`.
- [x] UI component mount locations verified in `PageNumbersTool.tsx` and `WatermarkPdfTool.tsx`.
- [x] Privacy invariants and fail-closed validation rules specified.
- [ ] **Owner Approval Gate:** Formal product owner authorization required before code implementation begins.

### 6.2 Strict Stop Gate
- **Group 5 is currently in PLANNING ONLY.**
- **Zero application code has been modified.**
- **Implementation is strictly prohibited until explicit owner approval.**
- **Phase 8 remains strictly unstarted and gated.**
