# DocuNexa 2.0 — Phase 7 Group 6 Implementation Report
## Natural-Language Configuration for Crop PDF & Compress PDF

**Document Revision:** REV 2.7.10  
**Date:** November 23, 2026  
**Status:** **IMPLEMENTED — PENDING INDEPENDENT VERIFICATION & CLOSEOUT**  
**Project Workspace:** `C:\antigravity\PDF Unit Cutter`  
**Git Branch:** `feature/shared-support-ticket-system`  
**Git Baseline HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Preservation Assurance:** All existing tracked modifications (32 files) and untracked artifacts remain intact; no work reset or stashed.

---

## 1. Executive Summary

With explicit product-owner approval, **Phase 7 Group 6** was implemented for exactly two eligible document processing tools:
1. **Crop PDF** (`crop-pdf`)
2. **Compress PDF** (`compress-pdf`)

The implementation strictly reuses the existing deterministic PDF engines, the established `ToolInstructionBar` UI component, the centralized server-side AI Gateway, and existing manual execution controls. Zero new dependencies were introduced, and no unapproved architectural refactoring was performed.

---

## 2. Files Changed & Added

### Tracked Files Modified:
1. `src/lib/ai/toolPlanner.ts`
   - Added `'crop-pdf' | 'compress-pdf'` to `Phase7ToolId`.
   - Defined `CropPresetType`, `CropScopeType`, `CropBoxRect`, `CropConfig`, `CompressLevel`, and `CompressConfig`.
   - Expanded `ToolPlannerProposal` with optional `cropConfig` and `compressConfig`.
   - Implemented strict boundary validation for Crop PDF:
     - Validates presets (`custom`, `margins-5`, `margins-10`, `header`, `footer`) and scopes (`all`, `current`).
     - Validates percentage boundaries (margin: 1–40%, trimTop: 1–50%, trimBottom: 1–50%).
     - Enforces non-redaction invariant: sanitizes any claims of redaction, permanent deletion, or secure erasure into honest viewport boundary adjustment language.
     - Enforces mandatory security warning in `warnings` array.
   - Implemented strict boundary validation for Compress PDF:
     - Validates compression levels (`low`, `balanced`, `strong`).
     - Enforces non-guarantee invariant: sanitizes any claims of image downsampling, DPI lossy reduction, or guaranteed percentage file size savings.
     - Accurately details engine behavior (disclosing that `balanced` and `strong` execute identical object stream optimization).
     - Appends identical execution warning for `balanced` and `strong`.
   - Added multilingual deterministic local parsers for English, Amharic, and Afaan Oromo:
     - Crop: header trimming, footer trimming, 5% margins, 10% margins, custom % margins, and page scopes (`all`, `current`).
     - Compress: gentle/low, balanced/standard, and high compaction/strong/email presets.
   - Added mock proposal generation for testing environments.

2. `src/app/api/ai/tool-planner/route.ts`
   - Added `'crop-pdf'` and `'compress-pdf'` to allowed `toolId` set.
   - Added tailored system prompts and schema enforcement for `crop-pdf` and `compress-pdf` within the centralized AI Gateway live execution pathway.

3. `src/components/tools/ToolInstructionBar.tsx`
   - Added `onApplyCropConfig` and `onApplyCompressConfig` props.
   - Added contextual placeholder strings for `crop-pdf` and `compress-pdf`.
   - Dispatched proposals to `onApplyCropConfig` and `onApplyCompressConfig`.

4. `src/components/tools/CropPdfTool.tsx`
   - Integrated `ToolInstructionBar` above `PdfWorkspace`.
   - Added prominent security disclosure warning:
     > **Security Notice:** *Cropping adjusts visible page boundaries. It does not permanently remove underlying document data outside the crop box.*
   - Added manual button for "Trim 10% Margins" alongside existing presets (`custom`, `margins-5`, `header`, `footer`).
   - Mapped `CropConfig` to visual preview coordinates (`cropRect`), active preset state, and page scope (`targetPagesMode`).
   - Preserved manual **Apply Crop & Download PDF** confirmation button.

5. `src/app/tools/[slug]/page.tsx`
   - Mounted `ToolInstructionBar` inside the `compress-pdf` configuration section.
   - Mapped `CompressConfig` to the active `compressLevel` state.
   - Added technical capability disclosure note detailing structural stream compaction and identical balanced/strong behavior.
   - Preserved manual **Compress PDF** confirmation button.
   - Maintained verified before-and-after file size display via `ResultPanel`.

6. `scripts/run-tests.mjs`
   - Registered `test/crop-compress-ai-planner.test.ts` into the master offline regression harness (Suite 49/49).

### New Test Suite Created:
7. `test/crop-compress-ai-planner.test.ts`
   - 34 dedicated unit and integration tests covering deterministic parsing, boundary validation, invariant enforcement, metadata privacy, kill switches, API routes, `pdfEngine` execution, and offline manual operation.

---

## 3. Exact Engine Behavior & Technical Invariants

### 3.1 Crop PDF (`crop-pdf`)
- **Underlying Call:** `page.setCropBox(x, y, w, h)` via `cropPdf()` in `src/lib/pdfEngine.ts` (lines 973–1025).
- **Behavioral Reality (ISO 32000-1):** Modifies the `/CropBox` entry in the page dictionary, which establishes the viewing and printing clipping boundary.
- **Physical Content Retention:** Vector paths, text character streams, and raster image data outside the `/CropBox` boundary remain physically present in the PDF binary file.
- **Enforced Non-Redaction Policy:**
  - Neither DocuNexa nor the AI assistant may describe cropping as redaction, secure deletion, or permanent removal of sensitive data.
  - The UI displays an explicit security disclosure above the workspace.
  - The deterministic local parser and proposal validator sanitize or disallow false redaction claims.

### 3.2 Compress PDF (`compress-pdf`)
- **Underlying Call:** `src/lib/tools/compressPdf.ts` lines 40–42 and `src/lib/pdfEngine.ts` lines 584–615.
- **Behavioral Reality:**
  - `low`: `useObjectStreams: false`. Standard PDF dictionary saving without stream compaction.
  - `balanced`: `useObjectStreams: true`. Packs loose PDF objects into compressed object streams.
  - `strong`: `useObjectStreams: true`. Packs loose PDF objects into compressed object streams.
- **Identical Behavior Disclosure:**
  - Functionally, `balanced` and `strong` evaluate to identical `pdf-lib` binary serialization options.
  - Zero image downsampling, zero JPEG transcoding, and zero DPI reductions are performed by this engine.
  - File size reduction is not guaranteed on modern pre-compressed PDFs (can result in 0% delta or minor byte increases due to cross-reference table normalization).
  - The assistant explanations and UI disclosures transparently inform the user of these exact constraints.
  - The before-and-after byte count is displayed via `ResultPanel`.

---

## 4. Privacy & Security Safeguards

1. **Zero Document Content Transmission:**
   - The AI assistant receives only `toolId`, `instruction`, and `totalPages`.
   - Never transmits PDF bytes, page images, canvas snapshots, extracted text, or original filenames.
2. **Security Guardrails:**
   - Instructions containing `%PDF-` binary headers or base64 data URLs (`data:application/pdf;base64`) are immediately rejected by both the local parser and the `/api/ai/tool-planner` API route.
3. **Fail-Closed Kill Switches:**
   - `DOCUNEXA_KILL_SWITCH_AI` and `DOCUNEXA_KILL_SWITCH_TOOL_AI` instantly disable AI assistance.
   - Core tools continue operating 100% locally and deterministically even when AI is disabled.
4. **Deterministic Local Parser First:**
   - Standard instructions resolve client-side in 0ms without network overhead.
5. **Mandatory User Confirmation:**
   - AI proposals only update form state and preview bounding boxes; the user must manually click **Apply Crop & Download PDF** or **Compress PDF** to execute.

---

## 5. Verification & Test Evidence

### 5.1 Dedicated Group 6 Test Suite
Command: `npx tsx test/crop-compress-ai-planner.test.ts`
- **Result:** **34/34 PASSED (100%)**
- **Sections Verified:**
  - Section 1: Deterministic Local Parser — Crop PDF (8/8)
  - Section 2: Deterministic Local Parser — Compress PDF (6/6)
  - Section 3: Proposal Validation & Mocking (7/7)
  - Section 4: Metadata Privacy & Security Guardrails (2/2)
  - Section 5: Kill Switches & Resiliency (3/3)
  - Section 6: Server API Route Integration (3/3)
  - Section 7: End-to-End Execution with pdfEngine (4/4)
  - Section 8: Offline Manual Operation (1/1)

### 5.2 TypeScript Verification
Command: `npx tsc --noEmit`
- **Result:** **0 errors (Clean compilation)**

### 5.3 Full Regression Master Test Harness
Command: `node scripts/run-tests.mjs`
- **Result:** **49/49 TEST SUITES PASSED (100%)**
- Included all legacy, cryptographic, security, AI benchmark, and Phase 7 Group 1–6 test suites.

---

## 6. Known Limitations & Verification Status

1. **Real Browser Headless Interaction:**
   - All tests executed in Node.js / `tsx` test harnesses simulating browser Web Worker and API request environments.
   - Direct interactive mouse-dragging in a live browser DOM was not executed in this offline turn.
2. **Compress PDF Engine Equality:**
   - `balanced` and `strong` execute identical `pdf-lib` stream compaction. This is an engine architectural trait preserved per explicit product-owner instructions (not modified merely to appear different).
3. **Verification Status:**
   - Status: **IMPLEMENTATION COMPLETE — PENDING INDEPENDENT AUDIT**.
   - This report does NOT mark Phase 7 Group 6 formally verified or closed.
