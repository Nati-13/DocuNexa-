# DocuNexa 2.0 — Phase 7 Group 3 Independent Verification Report
## Natural-Language Assistance for Merge PDF & Organize PDF

**Audit Date:** November 23, 2026  
**Auditor:** Independent Quality & Security Audit Agent (DeepMind Antigravity)  
**Primary Implementation Report:** `docs/DOCUNEXA_2.0_PHASE_7_GROUP_3_IMPLEMENTATION_REPORT.md`  
**Git Branch:** `feature/shared-support-ticket-system`  
**Git HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Repository Working Tree Status:** Preserved working tree (29 tracked modified files, 53 untracked items; zero loss of prior phase implementations)  
**TypeScript Status:** **0 Errors** (`npx tsc --noEmit` verified)  
**Dedicated Group 3 Test Suite:** **42/42 Tests Passed (100%)** (`test/merge-organize-ai-planner.test.ts`)  
**Central Offline Test Suite:** **46/46 Test Suites Passed (100%)** (`scripts/run-tests.mjs`)  

---

### Executive Verdict: PASS WITH LIMITATIONS

The backend, library, API route, privacy guardrails, and deterministic parser for Phase 7 Group 3 are **exceptionally well-engineered, strictly tested, and 100% compliant** with DocuNexa 2.0 Level 5 security and privacy invariants. 

However, an independent inspection of `src/app/tools/[slug]/page.tsx` revealed an **implementation gap in the UI route**:
While `src/lib/ai/toolPlanner.ts`, `src/app/api/ai/tool-planner/route.ts`, `src/components/tools/ToolInstructionBar.tsx`, and `test/merge-organize-ai-planner.test.ts` are fully implemented and passing all 42 tests, **the JSX component `ToolInstructionBar` was not successfully mounted inside the Merge PDF and Organize PDF sections of `src/app/tools/[slug]/page.tsx`**, and `case 'organize-pdf'` in `page.tsx` still executes legacy `extractPdfPages` rather than `organizePdfPages`. 

Because this is a read-only independent audit, no code modifications have been made. A targeted closeout correction will be required to wire `src/app/tools/[slug]/page.tsx`.

---

### 1. Git Baseline & Working-Tree Audit

| Audit Property | Expected Value | Observed Value | Status |
| :--- | :--- | :--- | :--- |
| **Active Branch** | `feature/shared-support-ticket-system` | `feature/shared-support-ticket-system` | **PASS** |
| **Commit HEAD** | `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92` | `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92` | **PASS** |
| **Working Tree Classification** | Preserved Working Tree | Preserved Working Tree (29 modified, 53 untracked) | **PASS** |
| **Phase 1–6 Integrity** | Fully Intact | All security kill switches, usage ledger, support ticket system, Telegram constant-time webhook secret check intact | **PASS** |
| **Group 1 Integrity** | Fully Intact | Split PDF & Extract Pages deterministic planner, route, and UI bar intact | **PASS** |
| **Group 2 Integrity** | Fully Intact | 10 weak tools remediated with Beta badges; Redact PDF strictly hidden (`isHidden: true`); Text Annotation Stamp Beta; 25-language matrix | **PASS** |

> **Note on Working Tree:** The working tree is **preserved**, not clean. It intentionally retains uncommitted changes across Phases 1–6 and Phase 7 Groups 1–3 without branch switching, stashing, resetting, or merging.

---

### 2. Merge PDF Correctness Audit

#### 2.1 Complete Workflow Trace: File Selection to Execution
1. **File Selection (`src/app/tools/[slug]/page.tsx:301-316`)**:
   - `handleFilesSelected(files)` stores `selectedFiles: File[]` and extracts `fileBuffers: ArrayBuffer[]` via `Promise.all(files.map(f => f.arrayBuffer()))`.
   - The array index `idx` accurately maintains 1-to-1 association between each `File` and its `ArrayBuffer`.
2. **Metadata Anonymization (`src/lib/ai/toolPlanner.ts:28-33`)**:
   - `MergeFileMetadata` defines `{ fileIndex: number, pageCount: number, sizeBytes: number, orientation?: 'portrait' | 'landscape' }`.
   - File names, file paths, and PDF contents are completely excluded from payloads.
3. **Local Deterministic Parsing (`src/lib/ai/toolPlanner.ts:650-815`)**:
   - **Reversal**: Parses "reverse", "reverse order", "flip", Amharic "ተገላቢጦሽ", Afaan Oromo "tartiba boodatti" -> outputs `[N, N-1, ..., 1]`.
   - **Order Preservation**: Parses "keep current order", "original order", "as is" -> outputs `[1, 2, ..., N]`.
   - **Size-based**: Parses "smallest file first", "by size ascending", "largest file first" -> sorts `files` metadata by `sizeBytes`.
   - **Page count-based**: Parses "fewest pages first", "most pages first" -> sorts `files` metadata by `pageCount`.
   - **Positional**: Parses "put file X first", "start with file X", "ፋይል X መጀመሪያ", "put file X last", "ፋይል X መጨረሻ" -> shifts target to index 0 or N-1.
   - **Explicit sequence**: Parses "file 3, 1, 2", "3, 1, 2", Ge'ez numerals "ፋይል ፫፣ ፩፣ ፪" -> maps to `[3, 1, 2]`.
   - **Boundary enforcement**: Rejects inputs when fewer than 2 files are present.
4. **Boundary Validation (`src/lib/ai/toolPlanner.ts:247-300`)**:
   - Validates that every index is an integer in `1..fileCount`.
   - Rejects duplicate indices (e.g., `[1, 2, 2]`).
   - If files are omitted (e.g., user says "put file 3 first"), automatically appends unmentioned files in original order with a warning notice.
5. **Merge Execution (`src/app/tools/[slug]/page.tsx:473-495`)**:
   - On clicking the Process button, fresh buffers are generated by mapping over `selectedFiles`:
     ```ts
     const freshBuffers = await Promise.all(
       selectedFiles.map(async (f) => {
         const norm = await normalizePdfInput(f, { requirePdfHeader: true, toolName: tool.name });
         return norm.arrayBuffer;
       })
     );
     const mergedBytes = await mergePdfs(freshBuffers);
     ```
   - Passes `freshBuffers` into `mergePdfs` in [pdfEngine.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/src/lib/pdfEngine.ts#L485-L495).
   - Incompatible, corrupt, or encrypted PDFs fail safely during `normalizePdfInput` or `mergePdfs`.
   - Final user confirmation remains mandatory.
6. **UI Integration Gap (`src/app/tools/[slug]/page.tsx:1030-1088`)**:
   - In Section A ("Arrange Merge Order"), the manual Up and Down buttons work properly to swap `selectedFiles` and `fileBuffers`.
   - **Finding:** `<ToolInstructionBar toolId="merge-pdf" ... />` is **not rendered** in `page.tsx`. The component `ToolInstructionBar.tsx` supports `merge-pdf`, but the JSX tag was omitted from `page.tsx` during the implementation turn due to an exact-string-match replacement failure.

---

### 3. Organize PDF Correctness Audit

#### 3.1 Supported Operations in Planner Engine
- **Reordering**: Supported locally and in mock AI. Pages can be placed in any permutation (`5, 4, 3, 2, 1` or `3, 1, 2, 5, 4`).
- **Rotations**: Restricted strictly to `0, 90, 180, 270` in `validateToolPlannerProposal` (`src/lib/ai/toolPlanner.ts:337`). Invalid rotations like 45° fail closed.
- **Page Removal**: Filters out target pages (e.g., `remove page 2` drops page 2; `delete first page`, `delete last page`).
- **Page Duplication**: Duplicates target page (e.g., `duplicate page 2` yields `[1, 2, 2, 3, 4, 5]`). Intentionally supports repeated source-page references.
- **Out-of-range bounds**: Rejects page numbers < 1 or > totalPages.
- **Deterministic Engine (`src/lib/pdfEngine.ts:187-203`)**:
  `organizePdfPages(buffer, pageConfigs: { pageIndex: number; rotation: number }[])` correctly copies each page from `srcDoc`, applies `copied.setRotation(degrees(finalRot))`, and adds it to `newDoc`.

#### 3.2 UI Route Disconnect in `src/app/tools/[slug]/page.tsx`
- **Finding 1 (Missing JSX Bar):** Line 1164 only renders `ToolInstructionBar` when `tool.id === 'extract-pages'`. It is NOT rendered when `tool.id === 'organize-pdf'`.
- **Finding 2 (Missing Sequence Preview):** No visual sequence pills are rendered in the Organize PDF UI.
- **Finding 3 (Legacy Execution Route):** Lines 574-584 in `page.tsx`:
  ```typescript
  // 5. ORGANIZE PDF
  case 'organize-pdf': {
    setProgress(50);
    setProcessingStatus('Reordering and compiling pages...');
    const orderedPages = Array.from({ length: totalPages }, (_, i) => i + 1);
    const organizedBytes = await extractPdfPages(primaryBuf, orderedPages);
    setProgress(100);
    ...
  ```
  `case 'organize-pdf'` in `page.tsx` does not call `organizePdfPages`! It calls `extractPdfPages` with default `1..totalPages`, ignoring reordering, page removal, duplication, and rotations.

---

### 4. AI Gateway & Privacy Audit

| Privacy / Security Check | Implementation Details | Status |
| :--- | :--- | :--- |
| **Accepted Tool IDs** | Strictly limited to `'split-pdf'`, `'extract-pages'`, `'merge-pdf'`, `'organize-pdf'` in `route.ts:85-101`. Any other ID returns HTTP 400. | **PASS** |
| **AI Disabled by Default** | `isAiEnabled()` requires explicit affirmative `DOCUNEXA_AI_ENABLED === 'true'`. Fails closed. | **PASS** |
| **Kill Switch Enforcement** | `DOCUNEXA_KILL_SWITCH_AI === 'true'` or `DOCUNEXA_KILL_SWITCH_TOOL_AI === 'true'` immediately returns HTTP 503 (`AI_KILL_SWITCH_ACTIVE`). | **PASS** |
| **Deterministic Pre-Flight** | `parseToolInstructionLocally` executes before any external call; returns HTTP 200 with `source: 'local_deterministic'`. | **PASS** |
| **No Document Content Leakage** | ZERO binary bytes, extracted text, page thumbnails, filenames, or file paths are accepted or transmitted. | **PASS** |
| **Content Injection Defense** | Rejects instructions containing `%PDF-` binary headers or base64 blobs (`/[A-Za-z0-9+/]{180,}={0,2}/`) with HTTP 400 (`DOCUMENT_CONTENT_REJECTED`). | **PASS** |
| **Instruction vs Metadata Disclosure** | Privacy notice explicitly clarifies: "structural metadata (page counts or anonymous file indices) and your user-entered instruction may be sent to a remote AI provider." | **PASS** |
| **Gateway & Ledger Integration** | Uses server-side `AiGateway.getInstance().executeChat` with `planId: 'free'`. No credentials in client. | **PASS** |

---

### 5. Test History & Evidence Audit

1. **Initial TypeScript Failures**:
   - `src/lib/ai/toolPlanner.ts(845,51)`: `rotateAllMatch` possibly null in `isUpsideDown || rotateAllMatch`. Fixed with `(rotateAllMatch ? parseInt(rotateAllMatch[1], 10) : 90)`.
   - `src/app/api/ai/tool-planner/route.ts`: `payload` possibly null from `readBoundedJson`. Fixed with `if (!rawPayload) return ...` and strongly typed variables.
2. **Initial Group 3 Test Suite Failure**:
   - `test/merge-organize-ai-planner.test.ts`: Initial run failed with HTTP 503 because `DOCUNEXA_AI_ENABLED` was unset. Setting `DOCUNEXA_AI_ENABLED = 'true'` in the test harness allowed the test suite to pass.
3. **Final TypeScript Compilation (`npx tsc --noEmit`)**:
   - **Result:** Exited with code 0. Zero errors.
4. **Dedicated Group 3 Test Suite (`test/merge-organize-ai-planner.test.ts`)**:
   - **Result:** **42/42 Tests Passed (100%)**.
   - Section 1 (Merge PDF Deterministic): 12/12 PASS
   - Section 2 (Organize PDF Deterministic): 12/12 PASS
   - Section 3 (Boundary Validation): 7/7 PASS
   - Section 4 (Mock Planner & Privacy): 2/2 PASS
   - Section 5 (API Route Integration): 5/5 PASS
   - Section 6 (End-to-End Execution with pdfEngine): 4/4 PASS
5. **Regression Verification (`scripts/run-tests.mjs`)**:
   - Group 1 (`tool-ai-planner.test.ts`): 30/30 PASS
   - Group 2 (`weak-tools-remediation.test.ts`): 31/31 PASS
   - Central Test Suite: **46/46 Passed (100%)**. Zero skipped suites. Zero excluded tests.

---

### 6. UI Integration & Browser Verification Status

- **Browser UI Testing Status:** **NOT PERFORMED**. No browser dev server was started and no headless browser was run during Group 3. Static code inspection was used.
- **Interface Findings:**
  1. `ToolInstructionBar` component exists and is fully functional in isolation.
  2. The JSX integration in `src/app/tools/[slug]/page.tsx` was not applied to `merge-pdf` or `organize-pdf`.
  3. The manual workflow for Merge PDF (Up/Down buttons) remains fully operational.
  4. The manual workflow for Organize PDF renders the thumbnail grid, but execution only performs default page extraction.

---

### 7. Remaining Limitations

1. **`src/app/tools/[slug]/page.tsx` Merge PDF UI**: `<ToolInstructionBar toolId="merge-pdf" ... />` must be added inside the "Arrange Merge Order" card (lines 1030-1045) to allow users to trigger merge reordering from natural language.
2. **`src/app/tools/[slug]/page.tsx` Organize PDF UI**: `<ToolInstructionBar toolId="organize-pdf" ... />` and visual sequence preview pills must be added inside Section C (lines 1163-1185).
3. **`src/app/tools/[slug]/page.tsx` Organize PDF Execution**: Lines 574-584 must be updated to call `organizePdfPages(primaryBuf, configsToRun)` instead of `extractPdfPages(primaryBuf, orderedPages)`.

---

### 8. Final Conclusion & Stop Gate Status

- **Verdict:** **PASS WITH LIMITATIONS**
- **Read-Only Compliance:** Zero application files modified during this audit.
- **Stop Gate:** Phase 7 Group 3 verification is complete. **Group 4 has not been started.** Awaiting owner instructions for targeted closeout corrections before proceeding to Group 4.
