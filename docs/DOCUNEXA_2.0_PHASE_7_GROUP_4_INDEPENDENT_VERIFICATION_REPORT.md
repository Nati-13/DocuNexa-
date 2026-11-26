# DocuNexa 2.0 — Phase 7 Group 4 Independent Verification Report
## Remove Pages + Rotate PDF AI Assistance

**Date:** November 23, 2026  
**Auditor:** Independent Quality Assurance Agent  
**Audit Target Report:** `docs/DOCUNEXA_2.0_PHASE_7_GROUP_4_IMPLEMENTATION_REPORT.md`  
**Project:** `C:\antigravity\PDF Unit Cutter`  
**Git Branch:** `feature/shared-support-ticket-system`  
**Git HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Working Tree:** Preserved (30 modified tracked files, 58 untracked files — zero uncommitted work lost or destroyed)  
**Overall Verdict:** **PASS WITH LIMITATIONS** (Deterministic, Type, Security, Privacy, and Offline Integration: PASS; Real Browser Verification: NOT VERIFIED)

---

## 1. Executive Summary

An independent, strictly read-only audit of Phase 7 Group 4 has been conducted. Group 4 adds optional natural-language assistance for **Remove Pages** (`remove-pages`) and **Rotate PDF** (`rotate-pdf`).

The audit confirms that the implementation strictly preserves the architectural principles established in Phase 7 Group 1 and Group 3:
- Natural-language commands parse deterministically offline with zero latency.
- Boundary validation strictly rejects out-of-bounds pages, total page deletion, and non-orthogonal angles.
- Privacy guardrails enforce zero document binary/text transmission, fail-closed rejection of `%PDF-` and base64 streams, and clear privacy disclosures.
- User confirmation remains strictly mandatory: AI proposals only stage visual selections or orientation previews; the user must explicitly confirm before deterministic `pdfEngine.ts` functions execute.
- Manual tool workflows operate 100% independently of AI.

| Audit Area | Status | Evidence / Notes |
| :--- | :--- | :--- |
| **Git Baseline & Integrity** | **PASS** | Branch `feature/shared-support-ticket-system`, HEAD `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`. Preserved working tree intact. |
| **Remove Pages Implementation** | **PASS** | Mounted in `page.tsx`; 1-based indexing synchronized with `selectedPageNumbers`; fails closed on 100% deletion; user confirmation required. |
| **Rotate PDF Implementation** | **PASS** | Mounted in `RotatePdfTool.tsx`; orthogonal angles `{0, 90, 180, 270}` enforced; live canvas preview in `PdfWorkspace`; user confirmation required. |
| **AI Gateway & Privacy Invariants** | **PASS** | Strict whitelist (`remove-pages`, `rotate-pdf`); kill switches honored; `%PDF-` rejected; 0 document bytes transmitted; local deterministic priority. |
| **Test Suite & Type Checking** | **PASS** | Dedicated suite 44/44 PASS; Combined planners 3/3 PASS (120 tests); TypeScript 0 errors; Full regression 47/47 PASS. E2E tests use real `PDFDocument`. |
| **Browser Verification** | **NOT VERIFIED** | No real browser process was run during Group 4 implementation. Statically verified only. |
| **Phase 8 Scope Preservation** | **PASS** | Owner-approved Phase 8 requirements in planning documents remain intact and untouched. |

---

## 2. Git Baseline & Working-Tree Integrity

- **Active Branch:** `feature/shared-support-ticket-system`
- **Current HEAD Commit:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`
- **Working Tree State:** Intentionally preserved. 30 modified tracked files and 58 untracked files are present. No destructive operations (`git reset`, `git clean`, `git stash`, branch checkout, commit, push, or merge) were performed.
- **Environment:** Strictly isolated (`DOCUNEXA_TEST_ENV=true`). No remote database access, migrations, or external AI API calls were made.

---

## 3. Remove Pages (`remove-pages`) Audit

### A. Workflow Tracing
1. **User Instruction Input:** Handled by `ToolInstructionBar` mounted in `src/app/tools/[slug]/page.tsx` (lines 1221–1227) inside the `PAGE SELECTION` container.
2. **Local Parsing:** Handled by `parseToolInstructionLocally('remove-pages', instruction, totalPages)` in `src/lib/ai/toolPlanner.ts`:
   - Odd pages (`remove odd pages`, `odd`, `delete odd pages`) -> `[1, 3, 5, ...]`.
   - Even pages (`remove even pages`, `even`, `delete even pages`) -> `[2, 4, 6, ...]`.
   - First / Last page (`remove first page`, `delete last`) -> `[1]` or `[totalPages]`.
   - Specific lists (`remove pages 2 and 4`, `delete 1, 3, 5`) -> `[2, 4]` or `[1, 3, 5]`.
   - Ranges (`remove pages 2 through 4`, `delete 2-4`) -> `[2, 3, 4]`.
   - Multilingual: Amharic (`ገጽ 2 አስወግድ`) and Afaan Oromo (`fuula 3 balleessi`).
   - Ge'ez numerals (`ገጾች ፩, ፫ አስወግድ` -> `[1, 3]`).
3. **Boundary Validation:** Handled by `validateToolPlannerProposal(proposal, totalPages)`:
   - Validates `1 <= pageNumber <= totalPages`.
   - Rejects empty page numbers.
   - Rejects removing all pages (`validPageSet.size >= totalPages` -> `"Cannot remove all pages: at least one page must remain in the document."`).
   - Deduplicates page numbers via `Set<number>`.
4. **UI Selection & Staging:**
   - `ToolInstructionBar` triggers `onApplySelectedPages={(pages) => setSelectedPageNumbers(pages)}`.
   - `selectedPageNumbers` updates the React state, directly binding to `PdfThumbnailGrid` (`selectedPages={selectedPageNumbers}`).
   - Pages targeted for removal are highlighted with destructive borders/styling in the visual grid.
5. **User Confirmation & Execution:**
   - The AI assistant **never** executes page removal automatically.
   - The user visually verifies the highlighted thumbnails and must explicitly click the primary "Process Document" button.
   - When clicked, `case 'remove-pages'` in `src/app/tools/[slug]/page.tsx` executes deterministic `await removePdfPages(primaryBuf, selectedPageNumbers)`.
6. **PDF Engine Invariants:**
   - `removePdfPages()` in `src/lib/pdfEngine.ts` accepts 1-based page numbers in `pagesToRemove`.
   - Translates to 0-based indices `p - 1` for pages to keep.
   - If `indicesToKeep.length === 0`, throws `"Cannot remove all pages: at least one page must remain."`.
   - Creates a new PDF copying only the kept pages, preserving document integrity.
7. **Manual Operation Independence:**
   - The user can click any thumbnail in `PdfThumbnailGrid` to toggle individual pages manually without using AI.

**Verdict: PASS**

---

## 4. Rotate PDF (`rotate-pdf`) Audit

### A. Workflow Tracing
1. **User Instruction Input:** Handled by `ToolInstructionBar` mounted in `src/components/tools/RotatePdfTool.tsx` (lines 166–172) directly above `PdfWorkspace`.
2. **Local Parsing:** Handled by `parseToolInstructionLocally('rotate-pdf', instruction, totalPages)` in `src/lib/ai/toolPlanner.ts`:
   - Clockwise 90° (`rotate all 90 clockwise`, `turn right`) -> all pages `90°`.
   - Counter-clockwise 270° (`rotate 90 counter-clockwise`, `turn left`) -> all pages `270°`.
   - 180° Flip (`flip upside down`, `rotate 180`) -> all pages `180°`.
   - 0° Reset (`reset rotation`, `set to 0`) -> all pages `0°`.
   - Selective rotation: Odd pages (`rotate odd pages 90`), even pages (`rotate even pages 180`), single page (`rotate page 2 by 90 degrees`).
   - Multilingual: Amharic (`ሁሉንም ገጾች በ 90 ዲግሪ አዙር`) and Afaan Oromo (`gara mirgaatti 90 naannessi`).
3. **Orthogonal Angle Enforcement:**
   - Non-orthogonal angles (`30°`, `45°`, `60°`, etc.) are caught and rejected immediately in both the parser and validator with: `"Unsupported rotation angle. Only orthogonal rotations of 0°, 90°, 180°, and 270° are allowed."`.
4. **UI Preview & Staging:**
   - `ToolInstructionBar` triggers `onApplyRotations={(newRots) => setRotations((prev) => ({ ...prev, ...newRots }))}`.
   - Updates `rotations: Record<number, number>` in `RotatePdfTool.tsx`.
   - `PdfWorkspace` receives `rotations={rotations}`, immediately rotating the live PDF canvas for the active page and updating the thumbnail rail.
   - The apply button label updates to `"Apply Rotations (X pages modified) & Download"`.
5. **User Confirmation & Execution:**
   - The AI assistant **never** executes PDF rotation automatically.
   - The user visually verifies the page orientations in the workspace and must explicitly click the "Apply Rotations & Download" button.
   - When clicked, `handleApplyRotate()` executes deterministic `await rotatePdf(norm.arrayBuffer, hasAnyRotations ? rotations : 90)`.
6. **PDF Engine Invariants:**
   - `rotatePdf()` in `src/lib/pdfEngine.ts` accepts `degreesDelta: number | Record<number, number>`.
   - Computes new angle as `(current + delta + 360) % 360` via `pdf-lib` degrees.
   - Page dimensions and vector contents are cleanly re-oriented and saved.
7. **Manual Operation Independence:**
   - Manual batch buttons ("All +90° Right", "All -90° Left", "All 180° Flip", "Reset to 0°") and individual thumbnail rotation controls remain fully functional with zero AI dependencies.

**Verdict: PASS**

---

## 5. AI Gateway & Privacy Audit

1. **Tool Whitelist:**
   - `/api/ai/tool-planner/route.ts` strictly enforces:
     `'split-pdf' | 'extract-pages' | 'merge-pdf' | 'organize-pdf' | 'remove-pages' | 'rotate-pdf'`.
   - Unsupported tool IDs return HTTP 400 (`INVALID_TOOL_ID`).
2. **Fail-Closed Kill Switches:**
   - `DOCUNEXA_KILL_SWITCH_AI` and `DOCUNEXA_KILL_SWITCH_TOOL_AI` are evaluated at the top of the route handler. If either is active or if affirmative flags are missing, the route returns HTTP 503 (`AI_KILL_SWITCH_ACTIVE`).
3. **Zero Document Content Transmission:**
   - Request payload only contains `{ toolId, instruction, totalPages }`.
   - No PDF bytes, extracted text, page renders, thumbnails, filenames, or file paths are sent.
4. **Binary & Base64 Payload Rejection:**
   - Payloads containing `%PDF-` binary headers or base64 streams are rejected with HTTP 400 (`DOCUMENT_CONTENT_REJECTED`).
   - `parseToolInstructionLocally` also enforces this check locally, preventing injection into offline parsing rules.
5. **Local Deterministic Priority:**
   - The route executes `parseToolInstructionLocally` as a pre-flight check. High-confidence interpretations (>= 95%) return immediately as `local_deterministic` without calling external AI providers.
6. **Transparent Privacy Disclosure:**
   - `ToolInstructionBar.tsx` displays an accessible notice:
     `Privacy Notice: PDF files, images, and document text are never uploaded or extracted. When remote AI assistance is enabled, structural metadata (page counts or anonymous file indices) and your user-entered instruction may be sent to a remote AI provider. Do not paste confidential document text, passwords, personal IDs, or sensitive information into the instruction field.`
   - Accurately distinguishes structural metadata from user-entered instructions.

**Verdict: PASS**

---

## 6. Test Evidence & Investigation of Earlier Failures

### A. Test Execution Evidence
- **Dedicated Suite (`test/remove-rotate-ai-planner.test.ts`):** **44/44 PASS** (0 failures, ~7.8s).
- **Combined Planner Runner (`node scripts/run-tests.mjs planner`):** **3/3 PASS** (120 individual tests across Group 1, Group 3, and Group 4 suites).
- **TypeScript Type Check (`npx tsc --noEmit`):** **0 errors** (Exit code 0).
- **Full Offline Regression (`node scripts/run-tests.mjs`):** **47/47 PASS** (Exit code 0).
- **Registration:** Confirmed present in `scripts/run-tests.mjs` at line 71.
- **Engine Verification:** Inspected tests in Sections 7 and 8 of `test/remove-rotate-ai-planner.test.ts`. Confirmed tests use actual `PDFDocument.create()`, pass generated buffers to `removePdfPages()` and `rotatePdf()`, and reload resulting byte arrays with `PDFDocument.load()` to assert page count and `page.getRotation().angle`. Tests do **not** rely on mocked engine responses.

### B. Investigation of Earlier Failures During Implementation
During implementation, 7 specific failure points were encountered and systematically resolved:

1. **Rotate PDF 0° Reset Fallback:**
   - *Failure:* `parseToolInstructionLocally` returned `false` for `'reset rotation to 0'`.
   - *Root Cause:* The angle detector only checked for 90, 180, and 270; the `rotateAll` trigger did not include `reset`.
   - *Resolution:* Added `/(?:reset|clear|original|\b0(?:\s*(?:deg|degrees|°))?\b)/` to set `detectedAngle = 0`, and added `reset|clear|original` to the `rotateAll` regex.
2. **Word Boundary Mismatch on Degree '0':**
   - *Failure:* `'rotate all 90 clockwise'` detected angle `0` instead of `90`.
   - *Root Cause:* The unescaped regex `0` matched the zero digit inside `90`.
   - *Resolution:* Added `\b` word boundaries to all angle regex patterns (`\b0\b`, `\b90\b`, `\b180\b`, `\b270\b`).
3. **Orthogonal Wording in Parser Error:**
   - *Failure:* `assert.ok(res45.error?.includes('orthogonal'))` failed.
   - *Root Cause:* Parser returned `"Only 0°, 90°, 180°, and 270° are allowed."` without the keyword `'orthogonal'`.
   - *Resolution:* Updated the error message to specify `"Only orthogonal rotations of 0°, 90°, 180°, and 270° are allowed."`.
4. **Afaan Oromo Rotation Trigger:**
   - *Failure:* Oromo instruction `'gara mirgaatti 90 naannessi'` returned `false`.
   - *Root Cause:* The phrase used `naannessi` ("rotate") without `hunda` ("all").
   - *Resolution:* Added `naannessi`, `አዙር`, and `አሽከርክር` to the rotation trigger.
5. **Orthogonal Wording in Proposal Validator:**
   - *Failure:* Validation error for 45° lacked the word `'orthogonal'`.
   - *Root Cause:* `validateToolPlannerProposal` used an earlier phrasing.
   - *Resolution:* Updated validation messages for both `rotationAngle` and `rotations` map to include `"Only orthogonal rotations..."`.
6. **API Route Status & Error Code Mismatches:**
   - *Failure:* Route returned HTTP 503 instead of 400 on invalid toolId; returned `'INVALID_PAGE_COUNT'` instead of `'INVALID_METADATA'`; returned `'DOCUMENT_CONTENT_REJECTED'` instead of `'PRIVACY_VIOLATION'`.
   - *Root Cause:* Kill switch checks in test harness ran before affirmative flags were set; route returns specific error codes.
   - *Resolution:* Explicitly enabled test environment AI flags before route testing, and updated test assertions to match the route's exact error codes.
7. **TypeScript Partial Proposal Type:**
   - *Failure:* `npx tsc --noEmit` failed with TS2739 on missing `ToolPlannerProposal` properties.
   - *Root Cause:* Test input objects were typed as full `ToolPlannerProposal` rather than `Partial<ToolPlannerProposal>`.
   - *Resolution:* Annotated variables as `Partial<ToolPlannerProposal>`, matching the signature of `validateToolPlannerProposal`.

All 7 root causes were completely addressed, resulting in clean, zero-error test and TypeScript runs.

**Verdict: PASS**

---

## 7. Real Browser Verification Status

- **Status:** **NOT VERIFIED (Real Browser Process)**
- **Audit Findings:** No live Chromium/Playwright process was launched during Group 4 implementation. All UI verifications were conducted via React component analysis, static prop verification, and TypeScript type checking.
- In accordance with established project standards, static verification is not represented as browser verification. Real browser E2E interaction remains an open item for the browser verification phase.

---

## 8. Remaining Limitations & Recommendations

1. **Non-Standard Rotation Angles:** Rotations are restricted to orthogonal 90° increments. Free-angle rotation (e.g. skew correction by 2° or 5°) is not supported by the underlying engine.
2. **Browser Verification:** Real browser testing across modern browsers (Chrome, Firefox, Safari) remains outstanding to verify visual layout responsiveness of `ToolInstructionBar` on mobile screen widths.
3. **Phase 8 Scope Boundaries:** Accessibility audits (ARIA attributes, screen reader compliance), privacy policy updates, and cookie consent disclosures remain part of Phase 8.

---

## 9. Final Conclusion & Stop Gate

- **Branch:** `feature/shared-support-ticket-system`
- **HEAD Commit:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`
- **Working Tree:** Intentionally preserved.
- **Phase 8 Protection:** Mandatory Phase 8 requirements remain fully preserved.
- **Overall Verdict:** **PASS WITH LIMITATIONS** (Deterministic processing, type safety, security invariants, and offline regression: PASS; Real browser process: NOT VERIFIED).
- **Stop Gate:** Phase 7 Group 4 independent verification is complete. Group 5 has NOT been started.
