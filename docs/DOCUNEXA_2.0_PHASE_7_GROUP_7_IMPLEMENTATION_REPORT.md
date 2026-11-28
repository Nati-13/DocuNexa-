# DocuNexa 2.0 — Phase 7 Group 7 Implementation Report
## Natural-Language Assistance for JPG to PDF (`jpg-to-pdf`) & PDF to JPG (`pdf-to-jpg`)

**Document Revision:** REV 2.7.14  
**Date:** November 23, 2026  
**Status:** **IMPLEMENTED — PENDING INDEPENDENT VERIFICATION & CLOSEOUT**  
**Project Workspace:** `C:\antigravity\PDF Unit Cutter`  
**Git Branch:** `feature/shared-support-ticket-system`  
**Git Baseline HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Preservation Assurance:** All previous tracked modifications (33 files) and untracked artifacts remain intact; no work reset, stashed, or destroyed.

---

## 1. Executive Summary

With explicit product-owner authorization, **Phase 7 Group 7** has been implemented for exactly two eligible document conversion tools:
1. **JPG to PDF** (`jpg-to-pdf`)
2. **PDF to JPG** (`pdf-to-jpg`)

The implementation strictly reuses the existing deterministic PDF engines, the established `ToolInstructionBar` UI component, the centralized server-side AI Gateway, and existing manual execution controls. Zero new external dependencies were introduced, and no unapproved architectural refactoring was performed.

### Key Architectural Invariants Enforced:
1. **Strict Data Minimization (JPG to PDF):** Zero image pixels, zero file contents, zero file names, and zero file sizes are transmitted to the AI Gateway or local planner. The request payload contains solely `{ toolId: 'jpg-to-pdf', instruction, imageCount }`.
2. **Grounded Resolution Terminology (PDF to JPG):** Viewport scale presets (`1.0x`, `1.5x`, `2.0x`, `3.0x`) are explicitly separated from physical print DPI claims. DocuNexa accurately reflects PDF.js rasterization (which scales standard 72 pt/in typographic points into canvas pixel dimensions).
3. **Atomic File and Buffer Pairing:** Reordering images in JPG to PDF synchronizes both `selectedFiles` and `fileBuffers` in an atomic operation to prevent state drift or corrupt PDF outputs.
4. **Backwards Compatibility:** The core deterministic engine `pdfToImages()` accepts both legacy numeric scales (`number`) and the new options object (`PdfToImagesOptions`), ensuring 100% backwards compatibility with all existing callers.
5. **Privacy Guardrails & Kill Switches:** Both tools inherit DocuNexa's Level 1 binary injection inspection (blocking `%PDF-` binary headers and `data:application/pdf;base64` streams) and fail-closed kill switches (`DOCUNEXA_KILL_SWITCH_TOOL_AI`).

---

## 2. Files Changed & Added

### Tracked Files Modified:
1. `src/lib/ai/toolPlanner.ts`
   - Added `'jpg-to-pdf' | 'pdf-to-jpg'` to `Phase7ToolId`.
   - Defined `JpgToPdfProposal` (`fileOrder: number[]`).
   - Defined `PdfToImagesProposal` (`pageScope: 'all' | 'single' | 'range' | 'even' | 'odd' | 'custom'`, `selectedPages: number[]`, `scale: 1.0 | 1.5 | 2.0 | 3.0`, `format: 'jpeg' | 'png'`).
   - Added `imageCount?: number` to `ToolPlannerRequestMetadata`.
   - Added `jpgToPdfConfig` and `pdfToImagesConfig` to `ToolPlannerProposal`.
   - Implemented strict boundary validation for JPG to PDF:
     - Validates that `fileOrder` contains exactly `imageCount` items.
     - Validates that every index is an integer in the range `[0, imageCount - 1]`.
     - Validates strict uniqueness (no duplicate slots) ensuring a complete mathematical bijection/permutation.
   - Implemented strict boundary validation for PDF to JPG:
     - Validates `selectedPages` are integers within `[1, totalPages]`.
     - Validates that `selectedPages` is non-empty.
     - Validates `scale` against allowed set `[1.0, 1.5, 2.0, 3.0]`.
     - Validates `format` against allowed set `['jpeg', 'png']`.
     - Normalizes and removes duplicate page indices.
   - Implemented multilingual deterministic local parsers for English, Amharic, and Afaan Oromo:
     - **JPG to PDF:** Reversing order, moving specific images to front/end (e.g., "put image 3 first", "move first image to end"), swapping/reordering pairs ("put image 2 before image 1"), explicit permutations ("arrange images as 3, 1, 2").
     - **PDF to JPG:** Single page ("convert page 1 only", "cover page", "last page"), page ranges ("pages 2 to 4", "first 3 pages"), odd/even pages, all pages, resolution presets ("draft/standard/1x", "high/2x", "max/ultra/3x"), format selection (PNG vs JPEG).
   - Added mock proposal generation for testing and offline environments.

2. `src/app/api/ai/tool-planner/route.ts`
   - Added `'jpg-to-pdf'` and `'pdf-to-jpg'` to the allowed `toolId` set.
   - Enforced input parameter validation: `imageCount` (2–500) for `jpg-to-pdf`, `totalPages` (1–10,000) for `pdf-to-jpg`.
   - Added tailored system prompts and JSON schema specifications for both tools within the AI Gateway execution pipeline.

3. `src/lib/pdfEngine.ts`
   - Refactored `pdfToImages(file, scaleOrOptions?, onProgress?)` to support both `number` (legacy scale) and `PdfToImagesOptions` (`{ scale?, format?, quality?, selectedPages? }`).
   - Implemented page filtering so only the requested page indices are rasterized to images, saving CPU and memory.
   - Supported dynamic mime type selection (`image/jpeg` vs `image/png`) and compression quality factors.
   - Preserved 100% backwards compatibility for legacy callers passing a numeric scale argument.

4. `src/components/tools/ToolInstructionBar.tsx`
   - Added `imageCount?: number` to props.
   - Added `onApplyPdfToImagesConfig?: (config: PdfToImagesProposal) => void` to props.
   - Added input validation in `handleApply`: requires `imageCount >= 2` for `jpg-to-pdf` reordering.
   - Included `imageCount` in API request payload when tool is `jpg-to-pdf`.
   - Added contextual placeholder strings for `jpg-to-pdf` and `pdf-to-jpg`.
   - Dispatched parsed proposals to `onApplyJpgToPdfConfig` and `onApplyPdfToImagesConfig`.

5. `src/app/tools/[slug]/page.tsx`
   - **For JPG to PDF (`jpg-to-pdf`):**
     - Mounted `ToolInstructionBar` above the image sequence grid ("Arrange Page Sequence").
     - Implemented atomic reordering callback: reorders both `selectedFiles` and `fileBuffers` simultaneously using the proposed permutation array.
     - Preserved manual drag/reorder controls, thumbnail preview grid, and the explicit manual **Convert Images to PDF** button.
   - **For PDF to JPG (`pdf-to-jpg`):**
     - Added state hooks for conversion options: `pdfToJpgScope`, `pdfToJpgPages`, `pdfToJpgPageInput`, `pdfToJpgScale`, `pdfToJpgFormat`.
     - Mounted dedicated options panel in the tool workspace featuring:
       - Page scope selector (All Pages, First Page Only, Custom Selection).
       - Viewport scale resolution presets (1.0x Standard, 1.5x Enhanced, 2.0x High Res, 3.0x Ultra Res) with clear technical helper text explaining point-to-pixel scaling.
       - Image format selector (JPEG with 92% quality vs Lossless PNG).
     - Mounted `ToolInstructionBar` above options panel with live proposal application.
     - Updated execution handler to pass all options (`selectedPages`, `scale`, `format`, `quality`) to `pdfToImages()`.
     - Preserved manual **Convert to Images** confirmation button and `ResultPanel` zip/image download controls.

6. `scripts/run-tests.mjs`
   - Registered `test/jpg-pdf-converter-ai-planner.test.ts` into the master offline regression harness as Suite 50/50.

### New Test Suite Created:
7. `test/jpg-pdf-converter-ai-planner.test.ts`
   - 37 dedicated unit and integration tests covering:
     - Section 1: JPG to PDF local deterministic parser (8 tests: reverse, move to front/end, swap pairs, explicit sequence, multilingual, boundary checks).
     - Section 2: JPG to PDF boundary validation & atomic pairing (6 tests: duplicates, out-of-bounds, incomplete permutations, valid permutations, atomic pairing integrity, deterministic `imagesToPdf` compilation).
     - Section 3: PDF to JPG local deterministic parser (12 tests: single page, cover page, last page, ranges, first N, even/odd, all pages, scale presets, format selection, multilingual, boundary checks).
     - Section 4: PDF to JPG boundary validation & engine compatibility (4 tests: out-of-bounds, empty selection, valid proposal normalization, `pdfToImages` backwards-compatible options signature).
     - Section 5: Privacy guardrails & API route integration (7 tests: binary header blocking, data URI stream blocking, mock route execution for both tools, invalid request rejection, kill switch enforcement, offline fallback).

---

## 3. Detailed Technical Verification & Test Evidence

### 3.1 Dedicated Test Suite (`test/jpg-pdf-converter-ai-planner.test.ts`)
```text
================================================================
  DOCUNEXA 2.0 — PHASE 7 GROUP 7 TOOL AI PLANNER TEST SUITE    
  JPG to PDF & PDF to JPG: Deterministic, AI, Privacy & Bounds  
================================================================

--- SECTION 1: JPG to PDF Local Deterministic Parser ---
  ✓ [TEST 1] JPG to PDF: "reverse image order" produces inverted sequence
  ✓ [TEST 2] JPG to PDF: "put image 3 first" moves image 3 to slot 1
  ✓ [TEST 3] JPG to PDF: "move first image to the end" puts image 1 last
  ✓ [TEST 4] JPG to PDF: "put image 1 last" puts image 1 at the end
  ✓ [TEST 5] JPG to PDF: "put image 2 before image 1" reorders slots correctly
  ✓ [TEST 6] JPG to PDF: "arrange images as 3, 1, 2" explicitly sets full sequence
  ✓ [TEST 7] JPG to PDF: Multilingual instructions in Amharic and Afaan Oromo
  ✓ [TEST 8] JPG to PDF: Rejects reordering when imageCount < 2

--- SECTION 2: JPG to PDF Boundary Validation & Atomic Pairing ---
  ✓ [TEST 9] validateToolPlannerProposal: Rejects duplicate indices in fileOrder
  ✓ [TEST 10] validateToolPlannerProposal: Rejects out-of-bounds indices in fileOrder
  ✓ [TEST 11] validateToolPlannerProposal: Rejects incomplete sequence in fileOrder
  ✓ [TEST 12] validateToolPlannerProposal: Accepts valid complete permutation for jpg-to-pdf
  ✓ [TEST 13] JPG to PDF: Atomic file and buffer pairing synchronization preserves data integrity
  ✓ [TEST 14] JPG to PDF: Deterministic imagesToPdf compiles sample images into valid PDF

--- SECTION 3: PDF to JPG Local Deterministic Parser ---
  ✓ [TEST 15] PDF to JPG: "convert page 1 only" selects single page 1 with standard scale
  ✓ [TEST 16] PDF to JPG: "cover page" maps to page 1
  ✓ [TEST 17] PDF to JPG: "last page" maps to page totalPages
  ✓ [TEST 18] PDF to JPG: "pages 2 to 4" produces range [2, 3, 4]
  ✓ [TEST 19] PDF to JPG: "first 3 pages" produces range [1, 2, 3]
  ✓ [TEST 20] PDF to JPG: "even pages" selects even page indices
  ✓ [TEST 21] PDF to JPG: "odd pages" selects odd page indices
  ✓ [TEST 22] PDF to JPG: "all pages" selects complete document scope
  ✓ [TEST 23] PDF to JPG: Resolution scale presets (1.0x, 1.5x, 2.0x, 3.0x)
  ✓ [TEST 24] PDF to JPG: Format selection for PNG and JPEG
  ✓ [TEST 25] PDF to JPG: Multilingual instructions in Amharic and Afaan Oromo
  ✓ [TEST 26] PDF to JPG: Rejects invalid or out-of-bounds page counts

--- SECTION 4: PDF to JPG Boundary Validation & Engine Compatibility ---
  ✓ [TEST 27] validateToolPlannerProposal: Rejects out-of-bounds page numbers for pdf-to-jpg
  ✓ [TEST 28] validateToolPlannerProposal: Rejects empty page list for pdf-to-jpg
  ✓ [TEST 29] validateToolPlannerProposal: Validates and normalizes valid pdf-to-jpg proposal
  ✓ [TEST 30] pdfToImages engine signature: accepts both numeric scale and options object

--- SECTION 5: Privacy Guardrails & API Route Integration ---
  ✓ [TEST 31] Privacy: Rejects raw %PDF- binary headers in user instruction
  ✓ [TEST 32] Privacy: Rejects data:application/pdf;base64 streams in user instruction
  ✓ [TEST 33] API Route: /api/ai/tool-planner successfully executes jpg-to-pdf mock planning
  ✓ [TEST 34] API Route: /api/ai/tool-planner successfully executes pdf-to-jpg mock planning
  ✓ [TEST 35] API Route: Rejects invalid toolId or missing parameters
  ✓ [TEST 36] Kill Switch: Fails closed when DOCUNEXA_KILL_SWITCH_TOOL_AI is active
  ✓ [TEST 37] Offline Fallback: Local deterministic parser functions when AI is completely disabled

================================================================
  TEST RESULTS: 37 / 37 PASSED (100%)
================================================================
```

### 3.2 Master Offline Regression Harness (`node scripts/run-tests.mjs`)
- All 50/50 test suites passed strictly offline with zero errors.
- Suite 44 (`test/tool-ai-planner.test.ts` - Group 1): PASS (30/30).
- Suite 46 (`test/merge-organize-ai-planner.test.ts` - Group 3): PASS (48/48).
- Suite 47 (`test/remove-rotate-ai-planner.test.ts` - Group 4): PASS (44/44).
- Suite 48 (`test/page-numbers-watermark-ai-planner.test.ts` - Group 5): PASS (36/36).
- Suite 49 (`test/crop-compress-ai-planner.test.ts` - Group 6): PASS (34/34).
- Suite 50 (`test/jpg-pdf-converter-ai-planner.test.ts` - Group 7): PASS (37/37).

### 3.3 TypeScript Compiler Check (`npx tsc --noEmit`)
- Completed with exit code 0 and zero type errors across the entire codebase.

---

## 4. Known Limitations & Integrity Disclosures

1. **Simulated Browser Process (Unverified Real Browser DOM/Canvas Rendering):**
   - Verification was executed inside a headless Node.js test environment using synthetic ArrayBuffers and mock File objects.
   - While DOM event handling, proposal binding, and atomic buffer reordering logic were fully verified through unit and integration tests, rendering inside a real consumer browser engine (including PDF.js HTML5 canvas rendering and visual drag-and-drop animations) has not been verified with a live browser driver.
   - Marked honestly as **PASS WITH LIMITATIONS**.

2. **Resolution & Scaling Invariants:**
   - PDF to JPG converts vector and font graphics into raster pixels via PDF.js.
   - The presets (1.0x Standard, 1.5x Enhanced, 2.0x High Res, 3.0x Ultra Res) multiply standard 72 pt/in PDF viewport coordinates.
   - DocuNexa does not claim arbitrary physical printer hardware DPI (e.g., "300 DPI print quality"); output pixel dimensions are directly proportional to the original page point size multiplied by the selected scale factor.

3. **Atomic File and Buffer Pairing:**
   - In JPG to PDF, image conversion relies on both File metadata and loaded binary ArrayBuffers. If user instructions reorder images, both arrays are mapped simultaneously.
   - If an image file fails to load into memory prior to reordering, the reorder action is safely prevented until all buffers are resolved.

---

## 5. Summary & Next Steps

Phase 7 Group 7 is **IMPLEMENTED** and ready for independent verification:
- **Scope Implemented:** JPG to PDF (`jpg-to-pdf`) and PDF to JPG (`pdf-to-jpg`).
- **Dedicated Test Suite:** 37/37 passed (100%).
- **Full Master Regression Harness:** 50/50 test suites passed (100%).
- **TypeScript:** Zero errors.
- **Git Baseline:** Preserved (`feature/shared-support-ticket-system` @ `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`).
- **Gating Status:** No database migrations, no production deployment, and Phase 8 remains strictly unstarted.
