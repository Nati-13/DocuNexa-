# DocuNexa 2.0 — Phase 7 Group 4 Readiness & Implementation Plan

**Revision:** REV-2.6.99  
**Date:** 2026-11-23  
**Status:** Planning Document (Read-Only Inspection & Design)  
**Branch:** `feature/shared-support-ticket-system`  
**Git HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Working Tree:** Preserved (Contains intentional uncommitted changes from Phases 1–6 and Phase 7 Groups 1–3)

---

## 1. Executive Summary

Phase 7 of DocuNexa 2.0 adds useful, optional, and privacy-preserving natural-language AI assistance to the document tools while strictly enforcing:
1. **Metadata-only privacy:** Zero document text, page images, or PDF binary streams are transmitted over the network.
2. **Deterministic-first execution:** Local regex and rule-based parsers resolve standard instructions with 0 ms network latency and 0 token cost; trusted document engines (`pdf-lib`) execute the final operations.
3. **Mandatory user confirmation:** AI proposals stage configurations in UI state; no document is modified or downloaded without explicit user click.
4. **Offline safety & kill switch compliance:** Full functionality is retained when AI is disabled (`DOCUNEXA_AI_ENABLED=false`).

### Completed Groups to Date
- **Group 1:** Split PDF (`split-pdf`) & Extract Pages (`extract-pages`) — **Closed & Verified**.
- **Group 2:** Weak Tool Remediation & Honest Status Alignment (10 tools labeled Beta or Hidden) — **Accepted**.
- **Group 3:** Merge PDF (`merge-pdf`) & Organize PDF (`organize-pdf`) — **Accepted with Limitations** (real browser process verification outstanding).

### Proposed Group 4 Scope
This document specifies **Group 4**, selecting the next small, high-impact implementation group:
- **Primary Recommendation:** Two metadata-only page manipulation tools:
  1. **Remove Pages (`remove-pages`)**
  2. **Rotate PDF (`rotate-pdf`)**
- **Alternative 1-Tool Variant:** If an even smaller increment is desired, **Remove Pages (`remove-pages`)** alone can be implemented first.

---

## 2. Verified Tool Inventory & Candidate Reassessment

DocuNexa 2.0 contains 34 verified tools in `src/config/tools.ts`. Their current Phase 7 statuses and readiness are summarized below:

### 2.1 Completed & Remediated Tools (15 Tools)

| Tool ID | Tool Name | Phase 7 Status | Description / Capability |
| :--- | :--- | :--- | :--- |
| `pdf-unit-cutter` | PDF Unit Cutter | **Flagship (Phase 2)** | Semantic unit detection & instruction parsing (AI Pilot). |
| `split-pdf` | Split PDF | **Group 1 (Closed)** | Natural-language range splitting (`1-5, 6-10`) & every-N splitting. |
| `extract-pages` | Extract Pages | **Group 1 (Closed)** | Natural-language page extraction (`odd`, `even`, `1, 3, 5`). |
| `merge-pdf` | Merge PDF | **Group 3 (Accepted)** | Natural-language file reordering with atomic buffer pairing. |
| `organize-pdf` | Organize PDF | **Group 3 (Accepted)** | Natural-language page reordering, rotation, duplication, & removal. |
| `edit-pdf` | Text Annotation Stamp (Beta) | **Group 2 (Remediated)** | Honest naming; full vector canvas drawing deferred to 3.0. |
| `repair-pdf` | Repair PDF (Beta) | **Group 2 (Remediated)** | Structural trailer/xref rebuild advisory notice. |
| `ocr-pdf` | OCR PDF (Beta) | **Group 2 (Remediated)** | Browser Tesseract client-side OCR advisory notice. |
| `word-to-pdf` | Word to PDF (Beta) | **Group 2 (Remediated)** | OpenXML layout & styling limitation advisory. |
| `powerpoint-to-pdf`| PowerPoint to PDF (Beta) | **Group 2 (Remediated)** | Slide vector graphics & shape limitation advisory. |
| `excel-to-pdf` | Excel to PDF (Beta) | **Group 2 (Remediated)** | Spreadsheet grid reconstruction advisory. |
| `pdf-to-pdfa` | PDF to PDF/A (Beta) | **Group 2 (Remediated)** | Archival metadata notice; ISO conformance disclaimer. |
| `redact-pdf` | Redact PDF | **Group 2 (Hidden)** | Hidden from public navigation until Phase 8 security verification. |
| `ai-summarizer` | Document Summarizer (Beta) | **Group 2 (Remediated)** | Text chunking summarizer; remote AI calls disabled by default. |
| `translate-pdf` | Translate PDF (Beta) | **Group 2 (Remediated)** | Multilingual translation; remote AI calls disabled by default. |

---

### 2.2 Reassessment of Remaining Candidates (19 Tools)

| Candidate Tool | Existing Engine & Component | AI Value | Metadata-Only Feasibility | Privacy Risk | Recommendation / Justification |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **`remove-pages`** | `removePdfPages()` in `pdfEngine.ts`; shares UI in `page.tsx` | **High** | **100% Yes** (`totalPages`) | **Zero** | **SELECTED FOR GROUP 4.** High customer demand ("delete odd pages", "remove first page"). Shares state with `extract-pages`. |
| **`rotate-pdf`** | `rotatePdf()` in `pdfEngine.ts`; `RotatePdfTool.tsx` | **High** | **100% Yes** (`totalPages`) | **Zero** | **SELECTED FOR GROUP 4.** High customer demand ("rotate page 2 90°", "rotate upside down 180°"). Clean per-page state. |
| `add-page-numbers`| `addPageNumbersToPdf()` in `pdfEngine.ts`; `PageNumbersTool.tsx` | Moderate | Yes | Low | **DEFER.** UI has 6 intuitive position buttons and dropdown format. Styling prompts are ambiguous. |
| `add-watermark` | `addWatermarkToPdf()` in `pdfEngine.ts`; `WatermarkPdfTool.tsx` | Moderate | Partial | Low/Med | **DEFER.** Visual positioning canvas already exists. Watermark text risks user entering proprietary content. |
| `crop-pdf` | `cropPdfPages()` in `pdfEngine.ts`; `CropPdfTool.tsx` | Low | Partial | Low | **DEFER.** Inherently visual canvas operation. Natural language for 2D margins has coordinate ambiguities. |
| `compress-pdf` | `performPdfCompression()` in `compressPdf.ts` | Very Low | N/A | Zero | **DEFER / NO AI NEEDED.** Only 3 presets (`low`, `balanced`, `strong`). Natural language adds negligible value. |
| `scan-to-pdf` | Browser camera capture & image compilation | Low | Yes | Zero | **DEFER.** Similar to JPG-to-PDF. Image ordering already handled by standard upload list. |
| `jpg-to-pdf` | `imagesToPdf()` in `pdfEngine.ts` | Very Low | N/A | Zero | **DEFER / NO AI NEEDED.** Single-click deterministic conversion. |
| `pdf-to-jpg` | `pdfToImages()` in `pdfEngine.ts` | Very Low | N/A | Zero | **DEFER / NO AI NEEDED.** Single-click deterministic rendering. |
| `html-to-pdf` | `convertHtmlToPdf()` in `officeToPdf.ts` | Very Low | N/A | Zero | **DEFER / NO AI NEEDED.** Deterministic HTML DOM print rendering. |
| `pdf-to-word` | `convertPdfToWord()` in `pdfToWord.ts` | Moderate | No | Medium | **DEFER.** Requires text content extraction. Remote AI calls disabled by default. |
| `pdf-to-powerpoint`| `convertPdfToPowerPoint()` in `pdfToPowerPoint.ts` | Moderate | No | Medium | **DEFER.** Requires text content extraction. |
| `pdf-to-excel` | `convertPdfToExcel()` in `pdfToExcel.ts` | Moderate | No | Medium | **DEFER.** Table structure heuristics already implemented. Text extraction requires opt-in AI. |
| `pdf-to-markdown` | `convertPdfToMarkdown()` in `pdfToMarkdown.ts` | Moderate | No | Medium | **DEFER.** Content-dependent text extraction. Deferred pending Phase 8 privacy review. |
| `compare-pdf` | `ComparePdfTool.tsx` | High | No | Medium | **DEFER.** Diffing requires extracting and comparing full document text from two documents. |
| `pdf-forms` | `PdfFormsTool.tsx` | High | Partial | High | **DEFER.** AcroForm filling involves personal PII (names, SSN, addresses). Requires strict privacy gate. |
| `protect-pdf` | `ProtectPdfTool.tsx` | Inappropriate | N/A | Critical | **NO AI EVER.** Cryptographic password encryption must NEVER involve AI or transmit user credentials. |
| `unlock-pdf` | `UnlockPdfTool.tsx` | Inappropriate | N/A | Critical | **NO AI EVER.** Cryptographic password decryption must NEVER involve AI. |
| `sign-pdf` | `SignPdfTool.tsx` | Inappropriate | N/A | Critical | **NO AI EVER.** Legal signature stamps and biometric signatures must NEVER involve AI generation. |

---

## 3. Recommended Group 4 Tools & Justification

### Selected Tools:
1. **Remove Pages (`remove-pages`)**
2. **Rotate PDF (`rotate-pdf`)**

### Justification:
1. **Metadata-Only Invariant Guaranteed:**
   Neither tool requires or accepts any document text, paragraph content, or binary bytes. The only input parameters are:
   - `toolId: 'remove-pages' | 'rotate-pdf'`
   - `totalPages: number` (an anonymous integer)
   - `instruction: string` (the user's typed command)
2. **Existing Stable Deterministic Engines in `src/lib/pdfEngine.ts`:**
   - `removePdfPages(buffer, pagesToRemove)`: Pure `pdf-lib` implementation. Safely copies only kept pages into a new document. Throws an error if the user attempts to remove 100% of pages.
   - `rotatePdf(buffer, degreesDelta | rotations, targetPages)`: Pure `pdf-lib` implementation. Accepts a `Record<number, number>` mapping `pageNumber -> rotationDegrees` and modifies page rotation attributes in place.
3. **High Practical Customer Value:**
   - **Remove Pages:** Solves tedious manual clicking when deleting ranges or patterns (e.g. "delete pages 1, 3, 5", "remove all odd pages", "drop the cover page and the last 2 pages", "remove pages 10 to 25").
   - **Rotate PDF:** Instantly fixes orientation errors across large documents (e.g. "rotate all upside-down pages 180°", "rotate odd pages 90 degrees clockwise", "rotate page 4 by 90°").
4. **Architectural Isolation & Component Reuse:**
   - `remove-pages` already shares the `selectedPageNumbers` state and `PdfThumbnailGrid` in `src/app/tools/[slug]/page.tsx` right next to `extract-pages`. Mounting `ToolInstructionBar` requires minimal JSX changes.
   - `rotate-pdf` has a clean dedicated component (`src/components/tools/RotatePdfTool.tsx`) with an existing `rotations: Record<number, number>` state.
5. **Deterministic Parser Reuse:**
   `src/lib/ai/toolPlanner.ts` already parses ranges, odd/even patterns, and rotation angles for `organize-pdf` and `extract-pages`. Extending this logic to `remove-pages` and `rotate-pdf` requires zero new architectural patterns.

---

## 4. Alternatives Considered & Why Deferred

1. **`add-page-numbers`:**
   - *Why deferred:* Page numbering involves multiple visual styling parameters (position, format, starting number, font size, margins, font color). The UI already provides immediate 1-click preset buttons for all 6 standard positions. Natural-language prompt parsing for typography adds negligible value compared to page reordering/removal.
2. **`add-watermark`:**
   - *Why deferred:* Watermarking requires input of the watermark string itself (e.g. "CONFIDENTIAL"). Passing user-specified text into the instruction bar risks users accidentally typing proprietary text into prompt fields. The interactive visual preview canvas in `WatermarkPdfTool.tsx` is already intuitive.
3. **`crop-pdf`:**
   - *Why deferred:* Cropping is a 2D spatial coordinate task (left, top, right, bottom margins). Natural language instructions like "crop 1 inch off top" require coordinate normalization across varying PDF MediaBoxes and point dimensions. Visual bounding box dragging is vastly more accurate.
4. **Cryptographic Tools (`protect-pdf`, `unlock-pdf`, `sign-pdf`):**
   - *Why excluded permanently:* Involving AI in cryptographic key management, passwords, or legal signatures creates unacceptable security and liability risks. These tools must remain strictly deterministic and air-gapped.
5. **Content-Dependent Intelligence (`ai-summarizer`, `translate-pdf`, `pdf-to-markdown`, `compare-pdf`):**
   - *Why deferred:* The product owner has explicitly approved keeping live external AI disabled (`DOCUNEXA_AI_ENABLED=false`) and deferred commercial quota allocations. Full text extraction and remote AI transmission must remain blocked until Phase 8 security verification.

---

## 5. Detailed Group 4 Implementation Plan

### 5.1 Tool 1: Remove Pages (`remove-pages`)

#### User Experience & Flow:
1. User drops a PDF document into Remove Pages.
2. The page count (`totalPages`) is detected and thumbnails are rendered in `PdfThumbnailGrid`.
3. The `ToolInstructionBar` is displayed above the grid with placeholder:
   `"e.g. 'remove odd pages', 'delete page 3', 'remove first page', 'pages 1 to 5'"`
4. When user submits an instruction:
   - Local deterministic parser checks instruction. If matched, immediately selects the pages to remove.
   - Selected pages are highlighted with red removal badges in `PdfThumbnailGrid`.
   - The disabled state on "Remove Pages →" button is cleared.
5. User clicks "Remove Pages →":
   - Calls `removePdfPages(primaryBuf, selectedPageNumbers)`.
   - Output PDF with specified pages omitted is generated and download panel is shown.

#### Supported Natural-Language Instructions:
- **English:** `"remove odd pages"`, `"delete even pages"`, `"remove first page"`, `"delete last page"`, `"remove page 2, 4, 6"`, `"delete pages 1 to 5"`, `"remove last 3 pages"`.
- **Amharic:** `"ጎዶሎ ገጾችን አስወግድ"`, `"የመጀመሪያውን ገጽ ሰርዝ"`, `"ገጽ ፫ እና ፭ አስወግድ"`.
- **Afaan Oromo:** `"fuulota qeenxee balleessi"`, `"fuula duraa haqii"`.
- **Ge'ez Numerals:** `"ገጽ ፩፣ ፫፣ ፭ ሰርዝ"`.

#### Schemas:
- **Request Payload:**
  ```typescript
  {
    toolId: 'remove-pages',
    instruction: string,
    totalPages: number // e.g. 10
  }
  ```
- **Response / Proposal Schema:**
  ```typescript
  {
    success: boolean,
    toolId: 'remove-pages',
    source: 'local_deterministic' | 'ai_gateway',
    pageNumbers: number[], // 1-based page numbers to REMOVE, e.g. [1, 3, 5]
    explanation: string,
    confidence: number,
    warnings?: string[],
    error?: string
  }
  ```

#### Validation & Boundary Rules:
- All numbers in `pageNumbers` must be integers: `1 <= p <= totalPages`.
- Deduplication: `Array.from(new Set(pageNumbers))`.
- **Safety Invariant (Prevent Empty Output):**
  If `pageNumbers.length === totalPages` (user requested to remove all pages), **REJECT** the proposal with:
  `"Cannot remove all pages: at least one page must remain in the document."`

---

### 5.2 Tool 2: Rotate PDF (`rotate-pdf`)

#### User Experience & Flow:
1. User drops a PDF document into Rotate PDF (`src/components/tools/RotatePdfTool.tsx`).
2. Document loads and `RotatePdfTool` displays the page thumbnails.
3. `ToolInstructionBar` is mounted above the workspace with placeholder:
   `"e.g. 'rotate all 90° clockwise', 'rotate upside down (180°)', 'rotate page 2 by 90°', 'rotate odd pages 90°'"`
4. When user submits an instruction:
   - Local deterministic parser checks instruction.
   - Proposal returns `rotations: Record<number, number>` (or `rotationAngle: number` for all pages).
   - `setRotations(proposal.rotations)` updates component state.
   - Page thumbnails in the workspace visually rotate to reflect the planned rotation.
5. User reviews the rotated previews and clicks "Rotate Document →":
   - Calls `rotatePdf(norm.arrayBuffer, rotations)`.
   - Rotated document is compiled and download panel appears.

#### Supported Natural-Language Instructions:
- **English:** `"rotate all 90 degrees"`, `"rotate 90 degrees clockwise"`, `"rotate upside down"`, `"rotate 180 degrees"`, `"rotate odd pages 90 degrees"`, `"rotate even pages 180 degrees"`, `"rotate page 2 by 90 degrees"`, `"counterclockwise" / "270 degrees"`.
- **Amharic:** `"ሁሉንም በ 90 ዲግሪ አሽከርክር"`, `"ተገልብጦ (180 ዲግሪ)"`, `"ገጽ ፪ በ 90 ዲግሪ አሽከርክር"`.
- **Afaan Oromo:** `"fuulota hundumaa gara mirgaatti naannessi"`.

#### Schemas:
- **Request Payload:**
  ```typescript
  {
    toolId: 'rotate-pdf',
    instruction: string,
    totalPages: number // e.g. 5
  }
  ```
- **Response / Proposal Schema:**
  ```typescript
  {
    success: boolean,
    toolId: 'rotate-pdf',
    source: 'local_deterministic' | 'ai_gateway',
    rotationAngle?: number, // e.g. 90, 180, 270 (if applying to all pages)
    rotations?: Record<number, number>, // e.g. { 1: 90, 2: 180 } (1-based page -> degrees)
    explanation: string,
    confidence: number,
    warnings?: string[],
    error?: string
  }
  ```

#### Validation & Boundary Rules:
- All rotation values must be multiples of 90: `rotation % 90 === 0`.
- Normalized rotation: `((rot % 360) + 360) % 360` in `{ 0, 90, 180, 270 }`.
- Target page numbers must satisfy: `1 <= pageNumber <= totalPages`.
- Invalid angles (e.g. 45°, 30°, freehand angles) must be rejected with:
  `"PDF standard page rotation only supports 90°, 180°, and 270° angles."`

---

## 6. Privacy, Security & AI Gateway Invariants

1. **Zero Document Text Transmission:**
   Only `totalPages: number` and `instruction: string` are ever transmitted. Document binary buffers, text chunks, and images are never sent.
2. **Privacy Notice Compliance:**
   `ToolInstructionBar` visibly displays the established privacy warning:
   `"Privacy Notice: PDF files, images, and document text are never uploaded or extracted. When remote AI assistance is enabled, structural metadata (page counts or anonymous file indices) and your user-entered instruction may be sent to a remote AI provider. Do not paste confidential document text, passwords, personal IDs, or sensitive information into the instruction field."`
3. **Payload Inspection & Prompt Injection Defense:**
   The API route (`/api/ai/tool-planner`) strictly enforces:
   - Rejection of binary headers (`%PDF-`, `\x00`).
   - Rejection of Base64 encoded strings (`data:application/pdf`).
   - 16 KB request body limit.
   - Per-IP rate limiting (30 requests/min).
4. **Kill Switch Compliance:**
   If `DOCUNEXA_KILL_SWITCH_AI='true'` or `DOCUNEXA_KILL_SWITCH_TOOL_AI='true'`, the server immediately returns `503 Service Unavailable`. The client falls back to local deterministic parsing with zero disruption.
5. **No Commercial Quota Commitments:**
   No new quota tiers, pricing, or billing structures are introduced.

---

## 7. Proposed Files to Modify & Create

### 7.1 Existing Files to Update (When Authorized):
1. **`src/lib/ai/toolPlanner.ts`:**
   - Update `Phase7ToolId` type to include `'remove-pages'` and `'rotate-pdf'`.
   - Update `ToolPlannerProposal` interface with `rotations?: Record<number, number>`.
   - Add deterministic parsing logic for `remove-pages` (ranges, odd/even, single page removal).
   - Add deterministic parsing logic for `rotate-pdf` (angles, odd/even, single page rotation).
   - Add boundary validation rules for both tools in `validateToolPlannerProposal()`.
2. **`src/app/api/ai/tool-planner/route.ts`:**
   - Add `'remove-pages'` and `'rotate-pdf'` to permitted tool IDs.
   - Update system prompt instructions for Gemini/Claude models to cover removal and rotation.
3. **`src/components/tools/ToolInstructionBar.tsx`:**
   - Add placeholder text for `remove-pages` and `rotate-pdf`.
   - Add `onApplyRotations?: (rotations: Record<number, number>) => void` prop.
4. **`src/app/tools/[slug]/page.tsx`:**
   - Mount `<ToolInstructionBar toolId="remove-pages" ... />` inside the page selection container when `tool.id === 'remove-pages'`.
5. **`src/components/tools/RotatePdfTool.tsx`:**
   - Mount `<ToolInstructionBar toolId="rotate-pdf" ... />` in `RotatePdfTool`.
   - Wire `onApplyRotations` callback to `setRotations()`.

### 7.2 New Test Files:
1. **`test/remove-rotate-ai-planner.test.ts`:**
   - Dedicated synthetic test suite covering unit parsing, boundary checks, API route security, and end-to-end PDF manipulation with `removePdfPages()` and `rotatePdf()`.
2. **`scripts/run-tests.mjs`:**
   - Register `test/remove-rotate-ai-planner.test.ts` in `TEST_SUITES`.

---

## 8. Focused Test & Acceptance Criteria

### 8.1 Dedicated Test Suite Scope (`test/remove-rotate-ai-planner.test.ts`):
1. **Deterministic Local Parser — Remove Pages:**
   - Remove odd/even pages.
   - Remove single page, first page, last page.
   - Remove page range (`pages 1-5`).
   - Multilingual commands (Amharic, Afaan Oromo, Ge'ez numerals).
2. **Deterministic Local Parser — Rotate PDF:**
   - Rotate all pages by 90°, 180°, 270°.
   - Rotate odd/even pages.
   - Rotate single page by angle.
   - Rejection of invalid angles (e.g. 45°).
3. **Boundary & Safety Validation:**
   - Rejection of out-of-bounds page numbers (`p > totalPages` or `p < 1`).
   - Rejection of "remove all pages" proposal (`pageNumbers.length === totalPages`).
   - Rejection of non-integer rotations.
4. **Privacy & Security Invariants:**
   - Rejection of embedded `%PDF-` binary headers in instruction payload.
   - Rejection of base64 data URIs.
   - Fail-closed behavior on kill switch activation.
5. **End-to-End Processing Verification:**
   - Real `removePdfPages()` invocation verifying output document page count.
   - Real `rotatePdf()` invocation verifying output page rotation angles.
   - 100% offline manual operation with AI disabled.

### 8.2 Acceptance Criteria:
- `npx tsx test/remove-rotate-ai-planner.test.ts` passes 100% (target: >= 30 test assertions).
- `npx tsc --noEmit` exits with 0 errors.
- Central regression runner (`scripts/run-tests.mjs`) passes 100% (47/47 suites).
- Browser verification status explicitly recorded.

---

## 9. Dependencies, Risks & Unresolved Blockers

1. **Live External AI Remains Inactive:**
   - Production AI provider calls remain disabled (`DOCUNEXA_AI_ENABLED=false`).
   - All tests run strictly offline with synthetic models and deterministic parsers.
2. **Browser Verification Outstanding from Group 3:**
   - As recorded in `DOCUNEXA_2.0_PHASE_7_GROUP_3_FINAL_VERIFICATION_REPORT.md`, real browser UI process testing is pending. Group 4 code will be tested via Node.js runtime and TypeScript compilation.
3. **Zero Database Migrations:**
   - No database schema changes, migrations, or Supabase queries are required for Group 4.

---

## 10. Owner-Approved Phase 8 Requirements & Authorization Gate

> [!IMPORTANT]
> ### Owner-Approved Phase 8 Requirements Formalized
> The product owner has supplied and approved additional mandatory requirements for **Phase 8: Privacy, Security, Legal Compliance, Transparency, and Accessibility**.
>
> **Mandatory Authorization Gate:**
> These requirements are mandatory inputs to Phase 8. **Do NOT start Phase 8 planning execution or implementation yet.** Phase 8 remains strictly gated until Phase 7 completion and separate explicit owner authorization.

### 10.1 Privacy and Data Protection
- **Accurate Privacy Policy:** Comprehensive and truthful privacy disclosures detailing actual local-browser processing, minimal metadata transmission, and third-party data flows.
- **Data Minimization:** Do not collect or store unnecessary personal or document data. Documents remain in client-side memory by default; telemetry and logs must avoid collecting PII or document text.
- **Third-Party SDK Audit:** Audit every third-party SDK and client/server dependency for purpose, permissions, data access, transmission, retention, and software licensing.
- **User Data Deletion Option:** Provide users with an accessible data deletion option and a documented, verifiable deletion request process.
- **Clear Consent & Data-Use Disclosures:** Provide clear consent and transparent data-use disclosures on all applicable forms, input fields, and interaction endpoints.

### 10.2 Legal and Business Transparency
- **Core Legal Policies:** Legally grounded, comprehensive Terms of Service, Refund Policy, and Cookie Policy.
- **Accurate & Verifiable Business Details:** Authentic corporate identity, verifiable business location, and verified support contact details.
- **Honest Pricing:** No hidden fees, recurring surprises, or misleading pricing statements (harmonize all free vs Pro public text).
- **Zero Unsupported Marketing Claims:** Eliminate unsupported product, privacy, security, performance, or compliance claims across all pages (e.g. no uncertified PDF/A claims, no unverified redaction guarantees).
- **Ethical Design:** Strictly prohibit deceptive design patterns (dark patterns) or manipulative consent flows.

### 10.3 Cookies and Communications
- **Cookie Consent Banner:** Implement an appropriate, accessible cookie consent banner.
- **Cookie & Tracking Categorization:** Identify and document actual cookie and tracking categories (strictly necessary, analytical, functional, marketing).
- **Consent Respect & Pre-Consent Blocking:** Respect user consent choices and prevent non-essential tracking before consent where required by applicable laws.
- **Marketing Communications Unsubscribe:** Provide accessible, functional unsubscribe mechanisms for all applicable marketing communications.

### 10.4 Accessibility (a11y)
- **Alternative Text:** Meaningful, descriptive alternative text for all informational images, icons, and diagrams.
- **Color Contrast:** Sufficient WCAG-compliant color contrast ratios across light and dark modes.
- **Keyboard Navigation:** Full keyboard-accessible navigation, logical focus order, and accessible interactive controls throughout all tools and modals.
- **Accessibility Statement:** Publish an accessibility statement describing actual platform support and known limitations honestly.

### 10.5 Intellectual Property
- **Asset License Verification:** Verify licenses and usage rights for all fonts, images, icons, illustrations, and third-party assets used in the application.
- **Attribution & License Conditions:** Accurately record and publish required third-party attributions and license conditions.

### 10.6 Important Implementation Rules
- **No Hallucinated Legal/Business Data:** Do not invent company registration details, business addresses, legal corporate identity, refund terms, or contact information. Mark missing owner information clearly for confirmation.
- **No Unsubstantiated Compliance Proofs:** Do not draft legal policies that claim compliance without verifiable evidence and appropriate review.
- **Contextual Cookie Evaluation:** Do not assume every cookie requires identical consent behavior; inspect actual application usage and applicable legal requirements.
- **Formal Deletion Workflow Definition:** Define the deletion workflow, affected database tables, retention exceptions (e.g. security logs, financial ledgers), verification mechanisms, and completion reporting before implementing deletion pipelines.
- **Retention Protection:** Do not silently delete records required for legitimate security, financial, or legal recordkeeping.

### 10.7 Phase 8 Authorization Gate
These requirements are mandatory inputs to Phase 8.
- **Do not start Phase 8 planning execution or implementation yet.**
- **Do not modify application source code, cookie behavior, legal pages, databases, or production settings in this task.**
- **Preserve all existing uncommitted work.**
- **Group 4 implementation must remain a separate authorization.**

---

## 11. Next Implementation Step

1. **Stop and wait for owner review and authorization.**
2. Upon separate owner authorization, proceed with implementing Phase 7 Group 4 (`remove-pages` and `rotate-pdf`) in accordance with the specifications in this plan.
3. Phase 8 planning remains strictly blocked until Phase 7 completion and subsequent Phase 8 authorization.
