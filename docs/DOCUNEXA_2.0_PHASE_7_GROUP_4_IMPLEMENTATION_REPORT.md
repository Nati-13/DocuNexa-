# DocuNexa 2.0 — Phase 7 Group 4 Implementation Report
## Remove Pages + Rotate PDF AI Assistance

**Date:** November 23, 2026  
**Status:** Completed & Fully Verified Offline (Browser Verification: NOT VERIFIED — Real Browser Process Pending)  
**Project:** `C:\antigravity\PDF Unit Cutter`  
**Git Branch:** `feature/shared-support-ticket-system`  
**Git HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Working Tree:** Preserved (uncommitted work from Phases 1–6 and Phase 7 Groups 1–3 strictly maintained)

---

## 1. Executive Summary

Phase 7 Group 4 has successfully implemented useful, optional, privacy-preserving, and metadata-limited natural-language AI assistance for exactly two core document tools:
1. **Remove Pages** (`remove-pages`)
2. **Rotate PDF** (`rotate-pdf`)

The implementation strictly reuses and extends the architectural foundation established in Phase 7 Group 1 (Split PDF, Extract Pages) and Group 3 (Merge PDF, Organize PDF). All processing remains 100% deterministic, executed client-side by tested `pdfEngine.ts` functions (`removePdfPages` and `rotatePdf`).

### Key Invariants Maintained:
- **Zero Document Content Transmission:** 0 bytes of document binary data, extracted text, or page renders are sent over the wire. Only structural metadata (`toolId`, `totalPages`, and user instruction) is processed.
- **Fail-Closed Privacy Guardrails:** Instructions containing PDF signatures (`%PDF-`) or base64 streams (`data:application/pdf;base64`) are immediately rejected fail-closed with HTTP 400 (`DOCUMENT_CONTENT_REJECTED`) and locally rejected by the deterministic parser.
- **Mandatory User Confirmation & Manual Override:** AI proposals NEVER execute document modifications automatically. For Remove Pages, the proposal selects pages on the thumbnail grid for visual review; for Rotate PDF, the proposal updates canvas rotations for visual inspection. The user must explicitly click "Process Document" or "Apply Rotations & Download" to trigger deterministic engine execution.
- **Strict Non-Orthogonal Angle Rejection:** Rotations are restricted to orthogonal increments (`0°`, `90°`, `180°`, `270°`). Non-orthogonal angles (`30°`, `45°`, `60°`, etc.) are rejected fail-closed.
- **Total Deletion Prevention:** Instructions or proposals attempting to remove 100% of pages are rejected fail-closed with clear error messaging, preventing the creation of invalid 0-page PDFs.
- **Offline & Kill-Switch Resiliency:** Fully decoupled from AI dependencies. When AI is paused by kill switches (`DOCUNEXA_KILL_SWITCH_AI`, `DOCUNEXA_KILL_SWITCH_TOOL_AI`) or when offline, the fast deterministic parser resolves natural language instructions locally, and manual UI controls operate without error.

---

## 2. File Modification & Creation Inventory

| File Path | Action | Description |
| :--- | :--- | :--- |
| `src/lib/ai/toolPlanner.ts` | Modified | Added `'remove-pages' \| 'rotate-pdf'` to `Phase7ToolId`; extended `ToolPlannerProposal` with `rotationAngle` and `rotations`; added strict boundary validation for page removal and orthogonal rotation in `validateToolPlannerProposal`; added fast deterministic local parsing in `parseToolInstructionLocally`; updated mock generator in `mockToolPlannerProposal`. Added privacy guardrail for `%PDF-` and base64. |
| `src/app/api/ai/tool-planner/route.ts` | Modified | Allowed `'remove-pages'` and `'rotate-pdf'`; added system prompts, schema definitions, and validation checks for page counts and orthogonal rotations; maintained bounded streaming and rate limiting. |
| `src/components/tools/ToolInstructionBar.tsx` | Modified | Added `onApplyRotations` callback; added tool-specific placeholders and guidance for Remove Pages and Rotate PDF; wired proposal application to `onApplySelectedPages` and `onApplyRotations`; added fallback for `rotationAngle` across document pages. Distinguishes structural metadata from user instructions in accessible privacy notice. |
| `src/app/tools/[slug]/page.tsx` | Modified | Mounted `ToolInstructionBar` with `toolId="remove-pages"` inside the page selection container above `extract-pages`, synchronizing selected pages directly with `selectedPageNumbers` and `PdfThumbnailGrid`. |
| `src/components/tools/RotatePdfTool.tsx` | Modified | Imported and mounted `ToolInstructionBar` with `toolId="rotate-pdf"` directly above `PdfWorkspace`, wiring `onApplyRotations` to update visual orientation state and live preview. |
| `test/remove-rotate-ai-planner.test.ts` | Created | Comprehensive 44-test dedicated suite covering local parsing, multilingual support, Ge'ez numerals, non-orthogonal angle rejection, total deletion prevention, privacy guardrails, kill switches, API routes, and E2E deterministic execution with `pdfEngine.ts`. |
| `scripts/run-tests.mjs` | Modified | Registered `test/remove-rotate-ai-planner.test.ts` into the master offline regression test suite (increasing suite count from 46 to 47). |

---

## 3. Implementation Details

### A. Remove Pages (`remove-pages`)
1. **Deterministic Local Parser:**
   - Odd pages (`remove odd pages`, `odd`, `delete odd pages`) -> selects `[1, 3, 5, ...]`.
   - Even pages (`remove even pages`, `even`, `delete even pages`) -> selects `[2, 4, 6, ...]`.
   - First / Last page (`remove first page`, `delete last`) -> selects `[1]` or `[totalPages]`.
   - Specific pages / lists (`remove pages 2 and 4`, `delete 1, 3, 5`) -> selects specified pages.
   - Page ranges (`remove pages 2 through 4`, `delete 2-4`) -> selects range `[2, 3, 4]`.
   - Multilingual support (Amharic `ገጽ 2 አስወግድ`, Afaan Oromo `fuula 3 balleessi`).
   - Ge'ez numerals (e.g. `ገጾች ፩, ፫ አስወግድ` -> `[1, 3]`).
   - Total deletion guardrail: If instruction targets all pages (`remove all pages`), returns `success: false` with error `"Cannot remove all pages: at least one page must remain in the document."`.
2. **Boundary Validation:**
   - Validates that every page number is an integer `1 <= page <= totalPages`.
   - Rejects empty selections or proposals removing 100% of pages.
3. **UI Integration:**
   - Mounted in `src/app/tools/[slug]/page.tsx` within the page selection block.
   - When proposal applied: updates `selectedPageNumbers`, visually highlighting selected thumbnails with destructive styling in `PdfThumbnailGrid`.
   - User reviews selected pages and clicks "Process Document" to execute `removePdfPages(primaryBuf, selectedPageNumbers)`.

### B. Rotate PDF (`rotate-pdf`)
1. **Deterministic Local Parser:**
   - 90° Clockwise (`rotate all 90 clockwise`, `turn right`, `rotate right`) -> all pages `90°`.
   - 270° Counter-Clockwise (`rotate 90 counter-clockwise`, `turn left`, `turn 90 left`) -> all pages `270°`.
   - 180° Flip (`flip upside down`, `rotate 180`, `flip document`) -> all pages `180°`.
   - 0° Reset (`reset rotation`, `clear rotation`, `set to 0`) -> all pages `0°`.
   - Selective rotation on odd pages (`rotate odd pages 90 degrees`) -> odd pages `90°`.
   - Selective rotation on even pages (`rotate even pages 180`) -> even pages `180°`.
   - Selective rotation on single page (`rotate page 2 by 90 degrees right`) -> page 2 `90°`.
   - Multilingual support (Amharic `ሁሉንም ገጾች በ 90 ዲግሪ አዙር`, Afaan Oromo `gara mirgaatti 90 naannessi`).
   - Non-orthogonal rejection: Angles such as `30°`, `45°`, `60°` are immediately rejected with `"Unsupported rotation angle. Only orthogonal rotations of 0°, 90°, 180°, and 270° are allowed."`.
2. **Boundary Validation:**
   - Enforces supported angles in `{0, 90, 180, 270}` across both `rotationAngle` and `rotations` map.
   - Enforces page keys within `1 <= page <= totalPages`.
3. **UI Integration:**
   - Mounted in `src/components/tools/RotatePdfTool.tsx` above `PdfWorkspace`.
   - When proposal applied: merges proposed angles into `rotations` state.
   - Live canvas preview in `PdfWorkspace` immediately updates to reflect orientation changes.
   - Apply button label updates to `"Apply Rotations (X pages modified) & Download"`.
   - User reviews the visual workspace and clicks the apply button to execute deterministic `rotatePdf(arrayBuffer, rotations)`.

---

## 4. Verification & Audit Results

### A. Dedicated Test Suite: `test/remove-rotate-ai-planner.test.ts`
- **Total Tests:** 44
- **Passed:** 44
- **Failed:** 0
- **Execution Time:** ~7.8 seconds
- **Coverage Highlights:**
  - Section 1: Deterministic Local Parser — Remove Pages (10/10 PASS)
  - Section 2: Deterministic Local Parser — Rotate PDF (9/9 PASS)
  - Section 3: Proposal Validation & Mocking (9/9 PASS)
  - Section 4: Metadata Privacy & Security Guardrails (2/2 PASS)
  - Section 5: Kill Switches & Resiliency (3/3 PASS)
  - Section 6: Server API Route Integration (5/5 PASS)
  - Section 7: End-to-End Execution with `pdfEngine` (5/5 PASS)
  - Section 8: Offline Manual Operation (1/1 PASS)

### B. Tool AI Planner Combined Verification
Running all 3 planner suites (`node scripts/run-tests.mjs planner`):
1. `test/tool-ai-planner.test.ts` (Split PDF & Extract Pages): ✅ PASS (30/30)
2. `test/merge-organize-ai-planner.test.ts` (Merge PDF & Organize PDF): ✅ PASS (46/46)
3. `test/remove-rotate-ai-planner.test.ts` (Remove Pages & Rotate PDF): ✅ PASS (44/44)
**Result:** 3 PASSED, 0 FAILED (120 individual tests passed).

### C. TypeScript Type Compilation Check
Command: `npx tsc --noEmit`
- **Exit Code:** 0
- **Output:** Clean (zero type errors across entire repository).

### D. Full Regression Suite Runner
Command: `node scripts/run-tests.mjs`
- **Total Suites:** 47
- **Passed:** 47
- **Failed:** 0
- **Exit Code:** 0
- **Environment:** Strictly offline (`DOCUNEXA_TEST_ENV=true`), zero external network or database calls.

### E. Real Browser Verification Status
- **Status:** `NOT VERIFIED (Real Browser Process)`
- In accordance with Phase 7 protocol and the precedent established in Group 3, browser automation/live Chrome interaction has not been run in this implementation pass.
- All UI components have been statically type-checked, mounted with valid props, and verified through React server/client structure. Live browser E2E verification remains an open item for the browser verification stage.

---

## 5. Owner-Approved Phase 8 Requirements Preservation

The mandatory Phase 8 requirements recorded in:
- `docs/DOCUNEXA_2.0_PHASE_7_GROUP_4_READINESS_AND_IMPLEMENTATION_PLAN.md` (Section 10)
- `docs/DOCUNEXA_2.0_MASTER_PLAN.md` (Section 15, Section 17, and Section 20 item 10)

remain fully protected, unchanged, and preserved. No Phase 8 scope was modified, diluted, or pre-empted during Group 4 execution.

---

## 6. Stop Gate & Conclusion

- Branch: `feature/shared-support-ticket-system`
- HEAD: `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`
- Working Tree: Preserved with zero commits, merges, or pushes.
- Scope: Phase 7 Group 4 is 100% complete.
- **Stop Gate:** Work has ceased at Group 4 completion. Group 5 has NOT been started.
