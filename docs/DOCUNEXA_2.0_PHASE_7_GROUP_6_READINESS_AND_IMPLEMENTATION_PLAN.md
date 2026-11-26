# DocuNexa 2.0 — Phase 7 Group 6 Readiness & Implementation Plan
## Natural-Language Assistance for Crop PDF & Compress PDF (Reviewed & Corrected)

**Document Revision:** REV 2.7.11  
**Date:** November 23, 2026  
**Status:** **PHASE 7 GROUP 6 FORMALLY CLOSED (PASS WITH LIMITATIONS)**  
**Project Workspace:** `C:\antigravity\PDF Unit Cutter`  
**Git Branch:** `feature/shared-support-ticket-system`  
**Git HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Working Tree:** Preserved (all tracked modifications and untracked files remain intact — zero uncommitted work destroyed)  

---

## 1. Executive Summary & Context

DocuNexa 2.0 Roadmap Phase 7 systematically integrates useful, optional, privacy-preserving, and metadata-limited natural-language AI assistance across DocuNexa's document editing suite.

### 1.1 Progress Across Previous Phase 7 Groups
- **Group 1 (Split PDF & Extract Pages):** **CLOSED.** Metadata-only natural-language planners integrated into `src/app/tools/[slug]/page.tsx`. 100% offline test suite passed (30/30).
- **Group 2 (Weak Tool Remediation & Honest Status Alignment):** **ACCEPTED.** 10 historically flagged weak tools triaged: Redact PDF hidden; Edit PDF renamed to Text Annotation Stamp (Beta); Word, Excel, PowerPoint converters, Repair PDF, PDF/A, OCR, Document Summarizer, and Translate PDF labeled Beta with explicit capability disclosures.
- **Group 3 (Merge PDF & Organize PDF):** **CLOSED (PASS WITH LIMITATIONS).** Atomic file-buffer synchronization for Merge PDF and visual sequence/rotation compilation for Organize PDF integrated and verified (48/48 tests). Limitation preserved: Real browser process NOT VERIFIED.
- **Group 4 (Remove Pages & Rotate PDF):** **CLOSED (PASS WITH LIMITATIONS).** 1-based page omission for Remove Pages and orthogonal rotation for Rotate PDF integrated and verified (44/44 tests). Limitation preserved: Real browser process NOT VERIFIED.
- **Group 5 (Add Page Numbers & Add Watermark):** **CLOSED (PASS WITH LIMITATIONS).** 6-position pagination with Roman numerals and 0°/45° watermark stamping integrated and verified (36/36 tests, 48/48 full regression harness). Limitation preserved: Real browser process NOT VERIFIED.

### 1.2 Objective of Phase 7 Group 6
To formulate a disciplined, low-risk, metadata-only readiness assessment and implementation specification for the next two eligible document tools:
1. **Crop PDF** (`crop-pdf`)
2. **Compress PDF** (`compress-pdf`)

---

## 2. Technical Code Audit & Operational Reality

A forensic code audit of the underlying engine implementations was conducted to ensure all claims, capabilities, and AI planner descriptions reflect actual technical behavior.

### 2.1 Crop PDF (`crop-pdf`): Viewport Boundary vs Content Retention

#### A. Verified Engine Behavior
In `src/lib/pdfEngine.ts` (lines 973–1025) and `src/components/tools/CropPdfTool.tsx`:
```typescript
page.setCropBox(x, y, w, h);
```
- **PDF Standard Specification (ISO 32000-1):** In PDF architecture, `setCropBox()` modifies the `/CropBox` entry in the page dictionary. This defines the clipping boundary displayed by standard PDF viewers and printers.
- **Critical Architectural Invariant:** `setCropBox()` **DOES NOT** delete, discard, or truncate the underlying content streams, vectors, text objects, or embedded raster images outside the crop boundary. The original page dimensions (`/MediaBox`) and all underlying elements remain physically present in the PDF file binary.
- Any viewer or parser that ignores `/CropBox` (or an editor that resets the crop box) can completely expose the cropped-out content.

#### B. Mandatory Policy & Accurate Description
> [!WARNING]
> ### Cropping Is Not Redaction or Secure Deletion
> - Under **NO circumstances** may DocuNexa claim, imply, or advertise that cropping "deletes", "removes", "purges", or "redacts" sensitive or private information.
> - The proposed AI assistant must describe the operation accurately:
>   - Correct: *"Adjust visible page margins to 5%"*, *"Set display crop boundary to trim top 15% header"*.
>   - Prohibited: *"Deleted margins"*, *"Removed sensitive header from document"*, *"Sanitized outside bounds"*.
> - The UI must retain an honest notice: *"Cropping adjusts visible page boundaries. It does not permanently remove underlying document data outside the crop box."*

---

### 2.2 Compress PDF (`compress-pdf`): Structural Optimization vs Image Recompression

#### A. Verified Engine Behavior
An audit of `src/lib/tools/compressPdf.ts` (the actual production compression engine invoked by `src/app/tools/[slug]/page.tsx` line 660) reveals:
```typescript
// src/lib/tools/compressPdf.ts lines 40-42
const newBytes = await doc.save({
  useObjectStreams: level !== 'low',
});
```
1. **What the Engine Actually Does:**
   - **Structural Optimization:** Normalizes cross-reference tables and standardizes PDF dictionary syntax.
   - **Object Stream Compaction:** When `useObjectStreams: true`, loose PDF objects are packed into compressed object streams (PDF 1.5+ feature), reducing cross-reference table overhead.
   - **Metadata Optimization:** `src/lib/pdfEngine.ts: compressPdf()` additionally strips empty metadata fields (Title, Author, Subject, Keywords).
2. **What the Engine DOES NOT Do:**
   - **Zero Image Recompression:** The engine does **not** downsample raster images, decode/re-encode JPEGs, reduce DPI, or apply lossy image transformations.
   - **No Distinct Output Between `balanced` and `strong`:**
     - For `level === 'low'`: `useObjectStreams` is `false`.
     - For `level === 'balanced'`: `useObjectStreams` is `true`.
     - For `level === 'strong'`: `useObjectStreams` is `true`.
     - Functionally, `balanced` and `strong` execute the identical `pdf-lib` serialization option. There are only **two** actual structural output states in the current code, not three.
3. **No Guaranteed Size Reduction:**
   - If an input PDF was already generated with object streams (common in modern PDF generators), re-saving with `pdf-lib` achieves **0% reduction** or may even slightly increase file size (e.g. by rewriting xref tables).
   - `performPdfCompression()` already includes honest diagnostic messaging: `Output is X% larger than the original (original document was already pre-compressed)` or `Document is already optimal. No significant size reduction achievable.`

#### B. Safe Scope Adjustment & Honest Capabilities
> [!IMPORTANT]
> ### Accurate Representation of Compression
> - **Prohibited Claims:** DocuNexa must not claim "image quality degradation controls", "DPI downsampling (e.g. 150 DPI vs 72 DPI)", or "guaranteed percentage reductions".
> - **Accurate Description:** The tool must be documented as **Structural Compaction & Object Stream Optimization**.
> - **Safe Scope Adjustment:**
>   - The natural-language planner will map user compaction instructions (`"maximum compression"`, `"standard"`, `"gentle"`) to the existing UI's 3 preset states (`strong`, `balanced`, `low`).
>   - However, the explanation returned to the user must be technically honest: e.g. *"Applied object stream compaction preset"* rather than claiming distinct image compression or guaranteed byte savings.

---

## 3. Tool Catalog Audit & Candidate Assessment

DocuNexa features 34 total tools in `src/config/tools.ts`. The complete Phase 7 status breakdown is:

### 3.1 Complete Tool Inventory Breakdown

| Tool Status | Count | Tool Slugs |
|---|---|---|
| **Flagship (Phase 5 Complete)** | 1 | `pdf-unit-cutter` |
| **Phase 7 Closed (Groups 1, 3, 4, 5)** | 8 | `split-pdf`, `extract-pages`, `merge-pdf`, `organize-pdf`, `remove-pages`, `rotate-pdf`, `add-page-numbers`, `add-watermark` |
| **Phase 7 Group 2 Triaged / Beta / Hidden** | 10 | `redact-pdf` (hidden), `edit-pdf` (Beta), `repair-pdf` (Beta), `pdf-to-pdfa` (Beta), `ocr-pdf` (Beta), `word-to-pdf` (Beta), `excel-to-pdf` (Beta), `powerpoint-to-pdf` (Beta), `pdf-to-word` (Beta), `pdf-to-excel` (Beta), `pdf-to-powerpoint` (Beta) |
| **PDF Intelligence (Level 3 - Separate Phase)** | 3 | `ai-summarizer`, `translate-pdf`, `pdf-to-markdown` |
| **Remaining Candidates Evaluated for Group 6** | 12 | `crop-pdf`, `compress-pdf`, `protect-pdf`, `unlock-pdf`, `sign-pdf`, `compare-pdf`, `pdf-forms`, `scan-to-pdf`, `jpg-to-pdf`, `pdf-to-jpg`, `html-to-pdf` |

---

### 3.2 Candidate Justification Summary

| Criterion | Candidate 1: Crop PDF (`crop-pdf`) | Candidate 2: Compress PDF (`compress-pdf`) |
|---|---|---|
| **Existing Deterministic Engine** | `cropPdf` in `src/lib/pdfEngine.ts` | `performPdfCompression` in `src/lib/tools/compressPdf.ts` |
| **Operational Reality** | Viewport clipping via `setCropBox()`; underlying data retained. | Object stream structural compaction; no image downsampling. |
| **Customer Usefulness** | High: Voice/text preset margin trimming (5%, 10%) and header/footer stripping without dragging handles. | High: Natural-language selection of compaction goals (email, max compaction, gentle). |
| **Metadata Transmitted** | Only `toolId`, `instruction`, `totalPages`. 0 content bytes. | Only `toolId`, `instruction`, `totalPages`. 0 content bytes. |
| **UI Integration** | Mount `ToolInstructionBar` above `PdfWorkspace` in `CropPdfTool.tsx`. | Mount `ToolInstructionBar` above preset cards in `[slug]/page.tsx`. |
| **Confirmation Safety** | Visual bounding box preview; user must click `"Apply Crop & Download PDF"`. | Highlighted preset card; user must click `"Compress PDF"`. |

---

### 3.3 Explicit Deferral of Unsuitable Tools

In accordance with strict risk and privacy boundaries, the remaining 10 candidate tools are explicitly deferred:

1. **`protect-pdf` / `unlock-pdf` (Security) — EXPLICITLY DEFERRED:**
   - *Reason:* Involves user passwords. Natural language prompts encourage typing plain-text credentials into conversational fields, creating severe credential exfiltration, prompt injection, and log leakage hazards. Passwords must remain confined to masked native input fields.
2. **`sign-pdf` (Security) — EXPLICITLY DEFERRED:**
   - *Reason:* Signing requires legal signature placement, drawing on a canvas signature pad, or selecting cryptographic certificates. Conversational planning introduces legal ambiguity and liability risk without utility.
3. **`redact-pdf` (Security) — EXPLICITLY DEFERRED & HIDDEN:**
   - *Reason:* Triaged in Group 2 as hidden until verified byte removal is implemented. Parsing redaction queries conversational would require searching or transmitting sensitive PII, directly violating zero-content privacy invariants.
4. **`edit-pdf` (Text Annotation Stamp Beta) — EXPLICITLY DEFERRED:**
   - *Reason:* Freehand coordinate annotation stamping. Users visually click the canvas to position stamps; conversational planning without visual coordinates produces poor UX.
5. **`compare-pdf` (Security) — EXPLICITLY DEFERRED:**
   - *Reason:* Visual diffing between two entire documents requires pixel comparison and side-by-side visual inspection. It does not map to lightweight structural metadata planning.
6. **`pdf-forms` (Edit) — EXPLICITLY DEFERRED:**
   - *Reason:* Interactive AcroForm filling requires document inspection and entering personal data into prompt fields, violating data minimization.
7. **`scan-to-pdf` / `html-to-pdf` (Convert) — EXPLICITLY DEFERRED:**
   - *Reason:* `scan-to-pdf` is a webcam/mobile camera capture tool; `html-to-pdf` takes web URLs or raw HTML. Neither operates on standard input PDF metadata.
8. **`pdf-to-jpg` / `jpg-to-pdf` (Convert) — EXPLICITLY DEFERRED:**
   - *Reason:* `pdf-to-jpg` unconditionally exports all pages without filtering options in the engine; `jpg-to-pdf` takes image files as input rather than a PDF document.
9. **Office Converters (`word-to-pdf`, `excel-to-pdf`, `powerpoint-to-pdf`, `pdf-to-word`, etc.) — EXPLICITLY DEFERRED:**
   - *Reason:* Triaged as Beta in Group 2 with explicit disclaimers. They are one-click conversion pipelines with no multi-variable configuration options.
10. **`repair-pdf`, `ocr-pdf`, `pdf-to-pdfa` — EXPLICITLY DEFERRED:**
    - *Reason:* Triaged as Beta in Group 2. Fully automated diagnostics (`repair-pdf`), heavyweight raster character recognition (`ocr-pdf`), or rigid ISO profile checks (`pdf-to-pdfa`).
11. **PDF Intelligence (`ai-summarizer`, `translate-pdf`, `pdf-to-markdown`) — EXPLICITLY DEFERRED:**
    - *Reason:* Level 3 features requiring document text extraction, outside the Phase 7 scope of zero-content document tools.

---

## 4. Proposed Group 6 Scope & Technical Specifications

### 4.1 Tool 1: Crop PDF (`crop-pdf`)

#### A. Supported Natural-Language Instructions
- **Preset Margin Trimming:**
  - `"trim 5% margins"` / `"5 percent margin trim"` -> `preset: 'margins-5'`, `marginPercent: 5`
  - `"trim 10% margins"` / `"crop 10% all around"` -> `preset: 'margins-10'`, `marginPercent: 10`
  - Custom percentage: `"trim 8% margin"` -> `marginPercent: 8`
- **Header Trimming:**
  - `"trim header"` / `"trim top 15%"` / `"cut header"` -> `preset: 'header'`, `trimTopPercent: 15`
  - Custom header: `"trim top 20%"` -> `trimTopPercent: 20`
- **Footer Trimming:**
  - `"trim footer"` / `"trim bottom 15%"` / `"cut footer"` -> `preset: 'footer'`, `trimBottomPercent: 15`
  - Custom footer: `"trim bottom 12%"` -> `trimBottomPercent: 12`
- **Page Scoping:**
  - `"on all pages"` / `"crop all"` -> `targetPagesMode: 'all'`
  - `"on first page only"` / `"first page"` -> `targetPagesMode: 'current'`, `targetPages: [1]`
  - `"odd pages"` -> `targetPagesMode: 'odd'`
  - `"even pages"` -> `targetPagesMode: 'even'`
- **Multilingual Support:**
  - Amharic: `"የላይኛውን 15% ቁረጥ"` (trim top 15%), `"ጠርዙን 5% ቁረጥ"` (trim 5% margins), `"ሁሉንም ገጾች"` (all pages).
  - Afaan Oromo: `"gara olii 15% murii"` (trim top 15%), `"qarqara 5% murii"` (trim 5% margins), `"fuula hunda"` (all pages).

#### B. Proposal Type Definition
```typescript
export type CropPresetType = 'custom' | 'margins-5' | 'margins-10' | 'header' | 'footer';
export type CropPageScope = 'all' | 'current' | 'even' | 'odd';

export interface CropConfig {
  preset: CropPresetType;
  marginPercent?: number;       // 1 to 40
  trimTopPercent?: number;      // 1 to 40
  trimBottomPercent?: number;   // 1 to 40
  targetPagesMode: CropPageScope;
  targetPages?: number[];
}
```

#### C. Validation & Boundary Enforcement
- Percentages must be numbers between 1% and 40% (percentages >= 50% would eliminate visible content, failing closed).
- Document bounds check: `totalPages >= 1`.
- Scope check: `targetPages` must fall within `1..totalPages`.
- Proposal must be validated by `validateToolPlannerProposal` before UI state dispatch.

#### D. Accurate Explanation Constraint
- The explanation must state: `"Configured visible crop boundary: trim ${pct}% (${targetPagesMode} pages). Note: cropping modifies the display viewport and does not permanently delete underlying data."`

#### E. UI Integration & Confirmation
- Mount `ToolInstructionBar` with `toolId="crop-pdf"` and `totalPages={totalPages}` in `src/components/tools/CropPdfTool.tsx` directly above `<PdfWorkspace>`.
- Wire `onApplyCropConfig` to update `cropPreset`, `targetPagesMode`, and compute updated `cropRect` in screen coordinates for live preview.
- Mandatory confirmation: user must click `"Apply Crop & Download PDF"`.

---

### 4.2 Tool 2: Compress PDF (`compress-pdf`)

#### A. Supported Natural-Language Instructions
- **Strong / Maximum Compaction:**
  - `"maximum compression"`, `"high compression"`, `"compress strongly"` -> `level: 'strong'`
  - `"make as small as possible"`, `"smallest file size"` -> `level: 'strong'`
  - `"compress for email"`, `"reduce for email attachment"` -> `level: 'strong'`
- **Balanced / Standard Compaction:**
  - `"standard compression"`, `"balanced compression"`, `"recommended compression"` -> `level: 'balanced'`
  - `"default compression"`, `"normal compression"` -> `level: 'balanced'`
- **Gentle / Low Compaction:**
  - `"gentle compression"`, `"light compression"`, `"low compression"` -> `level: 'low'`
  - `"keep high quality"`, `"preserve print quality"` -> `level: 'low'`
- **Multilingual Support:**
  - Amharic: `"ከፍተኛ ቅነሳ"` (strong), `"መካከለኛ ቅነሳ"` (balanced), `"ቀላል ቅነሳ"` (low), `"ለኢሜይል የሚሆን"` (for email).
  - Afaan Oromo: `"hir'isuu guddaa"` (strong), `"giddugaleessa"` (balanced), `"salphaa"` (low).

#### B. Proposal Type Definition
```typescript
export type CompressLevel = 'low' | 'balanced' | 'strong';

export interface CompressConfig {
  level: CompressLevel;
}
```

#### C. Validation & Boundary Enforcement
- `level` must strictly be one of `'low' | 'balanced' | 'strong'`. Any unknown value fails closed to `'balanced'`.
- Document bounds check: `totalPages >= 1`.
- Proposal must be validated by `validateToolPlannerProposal` before UI state dispatch.

#### D. Accurate Explanation Constraint
- The explanation must state: `"Configured structural optimization preset: ${level}. Compaction optimizes PDF object streams and structure; embedded raster image quality is not downscaled."`

#### E. UI Integration & Confirmation
- Mount `ToolInstructionBar` with `toolId="compress-pdf"` and `totalPages={totalPages}` in `src/app/tools/[slug]/page.tsx` directly above the Compression Preset cards container (lines 1432–1456).
- Wire `onApplyCompressConfig` to update `compressLevel` state (`setCompressLevel(cfg.level)`).
- Mandatory confirmation: user must click `"Compress PDF"` button.

---

## 5. Privacy, Security & Architecture Invariants

1. **Zero Content Transmission:** No document binary bytes, extracted text paragraphs, canvas snapshots, thumbnails, filenames, or file paths are transmitted.
2. **Strict Whitelist Expansion:** Update `Phase7ToolId` in `src/lib/ai/toolPlanner.ts` and `/api/ai/tool-planner/route.ts` to include `'crop-pdf' | 'compress-pdf'`.
3. **Payload Guardrail:** Reject `%PDF-` binary magic headers and base64 streams fail-closed with HTTP 400 (`DOCUMENT_CONTENT_REJECTED`).
4. **Local Deterministic Priority:** Common patterns resolve with 0ms network latency in `parseToolInstructionLocally()`, completely bypassing external AI calls when confidence >= 95%.
5. **Operational Kill Switches:** `DOCUNEXA_KILL_SWITCH_AI` and `DOCUNEXA_KILL_SWITCH_TOOL_AI` disable the AI endpoint (HTTP 503) with seamless local deterministic fallback.
6. **Commercial Stability:** Zero pricing, quota, authentication, or ledger changes.

---

## 6. Verification & Testing Plan for Group 6

Upon owner implementation approval, Group 6 will deliver:
1. **Dedicated Test Suite (`test/crop-compress-ai-planner.test.ts`):**
   - Section 1: Deterministic Local Parser — Crop PDF (presets, percentages, headers, footers, scopes, multilingual).
   - Section 2: Deterministic Local Parser — Compress PDF (low, balanced, strong, email, quality, multilingual).
   - Section 3: Proposal Validation & Mocking (boundary validation, percentage limits 1..40%, level whitelist).
   - Section 4: Metadata Privacy Guardrails (`%PDF-` and base64 rejection).
   - Section 5: Kill Switch Enforcement (`DOCUNEXA_KILL_SWITCH_AI`, `DOCUNEXA_KILL_SWITCH_TOOL_AI`).
   - Section 6: Server API Route Integration (`/api/ai/tool-planner`).
   - Section 7: End-to-End Execution with `pdfEngine.ts` (`cropPdf` and `compressPdf` real buffer transformations).
   - Section 8: Offline Manual Operation (zero AI environment variables).
2. **Master Test Harness Registration (`scripts/run-tests.mjs`):**
   - Register as Suite #49 (increasing master harness to 49 suites).
3. **Static Type Safety:**
   - Full pass of `npx tsc --noEmit` with 0 errors.
4. **Prior Regression Pass:**
   - Full regression across all prior test suites (Groups 1–5).

---

## 7. Formal Closeout Status
 
> [!NOTE]
> ### Phase 7 Group 6 Formally Closed (Pass with Limitations)
> - **Final Verdict:** **PASS WITH LIMITATIONS — FORMALLY CLOSED** (see `docs/DOCUNEXA_2.0_PHASE_7_GROUP_6_CLOSEOUT_REPORT.md`).
> - **Verified Scope:** Crop PDF (`crop-pdf`) and Compress PDF (`compress-pdf`).
> - **Verified Evidence:**
>   - Group 6 dedicated test suite: 34/34 passing.
>   - Prior group regression suites (Groups 1, 3, 4, 5): 100% passing.
>   - Master test harness: 49/49 suites passing.
>   - Project-wide TypeScript: 0 errors.
> - **Preserved Limitations:**
>   1. Real browser interaction (DOM clicking/dragging) was **NOT VERIFIED**.
>   2. Compression engine equality (`balanced` and `strong` execute identical object stream compaction without image downsampling).
>   3. Crop security disclosure (cropping adjusts visible page boundaries and does not permanently remove underlying document data).
> - **Next Roadmap Steps:** Group 7+ remains unstarted. Phase 8 remains strictly gated and unstarted.
