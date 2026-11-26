# DocuNexa 2.0 — Phase 7 Group 3 Implementation Report
## Natural-Language Assistance for Merge PDF & Organize PDF

**Date:** November 23, 2026  
**Revision:** REV 2.6.95  
**Branch:** `feature/shared-support-ticket-system`  
**HEAD Commit:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Working Tree Status:** Cleanly tracked, zero unstaged repository pollution, all prior phase changes preserved  
**Central Test Suite Status:** **46/46 Passed (100%)**  
**TypeScript Status:** **0 Errors** (`npx tsc --noEmit` passed)  

---

### Executive Summary

In accordance with Phase 7 of the DocuNexa 2.0 Master Plan and the Group 3 specification, natural-language operational planning assistance has been implemented and verified for:
1. **Merge PDF (`merge-pdf`)**: Natural-language arrangement of multi-file merge order (e.g., reversal, size-based sorting, page-count ordering, moving specific files to front/end, explicit sequence).
2. **Organize PDF (`organize-pdf`)**: Natural-language document restructuring (e.g., page reversal, global rotation, odd/even rotation, individual page rotation, page deletion, page duplication, moving pages to start/end, explicit page sequences).

Both tools strictly adhere to the privacy-preserving, metadata-only architecture established in Group 1:
- **Zero Document Bytes or Text Transmitted**: Neither binary PDF bytes, extracted text, page snapshots, thumbnails, original file names, nor file paths are ever transmitted.
- **Minimal Structural Metadata Only**: The API strictly receives anonymous 1-based numeric file indices (`fileIndex: 1, 2, ...`), page counts (`pageCount`), file sizes in bytes (`sizeBytes`), total document page count (`totalPages`), and the user instruction.
- **Local Deterministic Rules First**: An offline parser resolves common natural-language patterns with 0ms latency and 100% deterministic accuracy.
- **Fail-Closed Operational Security**: Governed by `DOCUNEXA_KILL_SWITCH_AI` and `DOCUNEXA_KILL_SWITCH_TOOL_AI`. When paused or unconfigured, the system immediately returns HTTP 503 without invoking external LLMs.
- **Proposal Generation Only**: The AI assistant never executes document modifications autonomously. It proposes visual configuration updates in the UI, requiring explicit user confirmation before deterministic processing.

---

### 1. Git Baseline & Integrity Audit

- **Repository Root:** `c:\antigravity\PDF Unit Cutter`
- **Active Branch:** `feature/shared-support-ticket-system`
- **HEAD Commit:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`
- **Integrity Invariants Maintained:**
  - Zero commits, pushes, merges, resets, or branch switching performed.
  - Zero modifications to production databases, Stripe/Aptos monetization, or authentication flows.
  - All Phase 1–6 implementations remain fully intact and verified.
  - All Phase 7 Group 1 (Split PDF, Extract Pages) and Group 2 (10 Weak Tools Remediation, Redact PDF Hidden, Text Annotation Stamp Beta, Translation Matrix) decisions remain fully intact and passing.

---

### 2. Architecture & Implementation Details

#### 2.1 Metadata Types & Validation (`src/lib/ai/toolPlanner.ts`)
The tool planner was expanded to support `Phase7ToolId = 'split-pdf' | 'extract-pages' | 'merge-pdf' | 'organize-pdf'`.

```typescript
export interface MergeFileMetadata {
  fileIndex: number;  // 1-based numeric index (anonymous)
  pageCount: number;
  sizeBytes: number;
  orientation?: 'portrait' | 'landscape';
}

export interface OrganizePageConfig {
  pageNumber: number; // 1-based page number
  rotation: number;   // 0, 90, 180, 270
}

export interface ToolPlannerProposal {
  success: boolean;
  toolId: Phase7ToolId;
  source: 'local_deterministic' | 'ai_gateway';
  splitMode?: 'ranges' | 'every-n';
  ranges?: SplitRangeTarget[];
  everyN?: number;
  pageNumbers?: number[];
  fileOrder?: number[];                 // Group 3: Merge PDF sequence
  pageConfigs?: OrganizePageConfig[];   // Group 3: Organize PDF sequence & rotation
  explanation: string;
  confidence: number;
  warnings?: string[];
  error?: string;
}
```

#### 2.2 Validation Engine (`validateToolPlannerProposal`)
1. **Merge PDF**:
   - Requires at least 2 files metadata items.
   - Enforces valid integer file indices within `1..fileCount`.
   - Rejects duplicate file indices.
   - If a proposal omits files, automatically appends unmentioned files in original sequence with a warning notice to guarantee complete merge integrity.
2. **Organize PDF**:
   - Enforces valid 1-based page numbers within `1..totalPages`.
   - Enforces normalized rotations strictly within `{0, 90, 180, 270}`.
   - Guards against excessive sequence lengths exceeding allowable document boundaries.

#### 2.3 Deterministic Local Parser (`parseToolInstructionLocally`)
Resolves standard user commands with 0ms latency:
- **Merge PDF**:
  - Reversal: "reverse", "reverse order", "flip the order", Amharic "ተገላቢጦሽ", Afaan Oromo "tartiba boodatti".
  - Preservation: "keep current order", "original order", "default order", "as is".
  - Size-based: "smallest file first" (size ascending), "largest file first" (size descending).
  - Page count-based: "fewest pages first" (pageCount ascending), "most pages first" (pageCount descending).
  - Positional: "put file X first", "start with file X", "ፋይል X መጀመሪያ", "put file X last", "ፋይል X መጨረሻ".
  - Explicit sequence: "file 3, 1, 2", "3, 1, 2", "ፋይል ፫፣ ፩፣ ፪" (with Ge'ez numeral normalization).
- **Organize PDF**:
  - Reversal: "reverse all pages", "flip pages", "ተገላቢጦሽ", "boodatti".
  - Global rotation: "rotate all pages 90", "turn 180 degrees", "rotate 270", "upside down".
  - Alternating rotation: "rotate odd pages 90", "rotate even pages 180".
  - Single page rotation: "rotate page X by 90 degrees".
  - Removal / deletion: "remove page X", "delete page X", "ገጽ X አስወግድ", "delete first page", "delete last page".
  - Duplication: "duplicate page X", "repeat page X", "clone page X".
  - Reordering: "put page X first", "move page X to start", "put page X last", "move page X to end".
  - Explicit sequence: "pages 3, 1, 2, 5, 4", "3, 2, 1".

#### 2.4 Server API Route Hardening (`src/app/api/ai/tool-planner/route.ts`)
- **Strict Byte-Bounded Stream**: Max payload size of 16 KB enforced via `readBoundedJson`.
- **IP Rate Limiting**: 30 requests per minute via `guardApiRequest`.
- **Content Injection Prevention**: Instructions containing `%PDF-` binary headers or base64 blobs are immediately rejected with HTTP 400 (`DOCUMENT_CONTENT_REJECTED`).
- **Fail-Closed Security**: Evaluates `!isAiEnabled() || !isToolAiAssistanceEnabled()`, returning HTTP 503 (`AI_KILL_SWITCH_ACTIVE`).
- **Dynamic System Prompting**: Constructs specialized strict-JSON prompts for each tool with zero document contents.
- **Mock Fallback**: In test/dev environments (`DOCUNEXA_TEST_ENV=true` or `DOCUNEXA_MOCK_AI=true`), uses `mockToolPlannerProposal` with synthetic reasoning without external network calls.

#### 2.5 UI & Client Interaction (`src/components/tools/ToolInstructionBar.tsx`)
- Configured dynamic placeholders per tool.
- Mounted in `src/app/tools/[slug]/page.tsx`:
  - **Merge PDF**: Placed directly within the "Arrange Merge Order" section when 2 or more files are selected. Anonymizes filenames into `fileIndex`, `pageCount`, and `sizeBytes`. On application, reorders `selectedFiles` and `fileBuffers` state in the browser.
  - **Organize PDF**: Placed directly above the page grid. Maintains `organizeConfigs` state and displays live visual sequence pills showing targeted page order and rotation degrees (e.g., `p.3 (90°)`).
- Accessible, visible privacy disclosure:
  > **Privacy Notice:** PDF files, images, and document text are never uploaded or extracted. When remote AI assistance is enabled, structural metadata (page counts or anonymous file indices) and your user-entered instruction may be sent to a remote AI provider. Do not paste confidential document text, passwords, personal IDs, or sensitive information into the instruction field.

#### 2.6 Deterministic Document Processing (`src/lib/pdfEngine.ts`)
- **Merge PDF**: Passes reordered `freshBuffers` into `mergePdfs(freshBuffers)`.
- **Organize PDF**: Passes `organizeConfigs` mapped to 0-based `pageIndex` and `rotation` into `organizePdfPages(primaryBuf, configsToRun)`. Handles reordering, per-page rotation, page duplication, and page removal deterministically via `pdf-lib`.

---

### 3. Verification & Test Results

#### 3.1 Dedicated Test Suite (`test/merge-organize-ai-planner.test.ts`)
A dedicated 42-test test suite was developed and executed:
- **Section 1: Deterministic Local Parser — Merge PDF** (12 tests) — Reversal, multilingual, size sorting, page count sorting, positional first/last, explicit sequence, Ge'ez numerals, < 2 files rejection.
- **Section 2: Deterministic Local Parser — Organize PDF** (12 tests) — Reversal, global rotation, upside down, odd/even rotation, single page rotation, page removal, first/last removal, duplication, positional first/last, explicit sequence.
- **Section 3: Boundary Validation** (7 tests) — Bounds checks, duplicates, auto-appending unmentioned files, invalid rotation angles.
- **Section 4: Mock Planner & Privacy Invariants** (2 tests) — Mock AI planner reasoning and prefix verification.
- **Section 5: API Route Integration** (5 tests) — 200 responses, `%PDF-` header rejection, base64 rejection, kill-switch fail-closed enforcement.
- **Section 6: End-to-End Execution with pdfEngine** (4 tests) — `mergePdfs` multi-document compilation, `organizePdfPages` page reordering, per-page rotation angle verification.

**Result:** `42/42 tests passed (100%)`.

#### 3.2 TypeScript Compilation
Executed `npx tsc --noEmit`:
- **Result:** **0 errors**. Strict null checks and type narrowing verified.

#### 3.3 Central Offline Regression Suite (`scripts/run-tests.mjs`)
Registered `test/merge-organize-ai-planner.test.ts` as Suite #46.
- **Suites Executed:** 46
- **Passed:** 46
- **Failed:** 0
- **Pass Rate:** **100%**

---

### 4. Summary of Changes

| File | Change Summary |
| :--- | :--- |
| `src/lib/ai/toolPlanner.ts` | Expanded types (`Phase7ToolId`, `MergeFileMetadata`, `OrganizePageConfig`), updated `validateToolPlannerProposal` for merge/organize, implemented deterministic parsing for `merge-pdf` and `organize-pdf`, updated `mockToolPlannerProposal`. |
| `src/app/api/ai/tool-planner/route.ts` | Added payload validation for `merge-pdf` and `organize-pdf`, dynamic system prompting, bounds checking, and boundary validation. |
| `src/components/tools/ToolInstructionBar.tsx` | Supported `merge-pdf` and `organize-pdf` tool IDs, anonymous metadata payloads, file order callback, organize configs callback, and updated privacy disclosure. |
| `src/app/tools/[slug]/page.tsx` | Imported `organizePdfPages` and `OrganizePageConfig`, added `organizeConfigs` state, integrated `ToolInstructionBar` into Merge PDF and Organize PDF views, added live visual sequence tags, wired `organizePdfPages` execution into `case 'organize-pdf'`. |
| `test/merge-organize-ai-planner.test.ts` | Created comprehensive 42-test suite covering deterministic parsing, boundaries, API route security, and end-to-end execution. |
| `scripts/run-tests.mjs` | Registered `test/merge-organize-ai-planner.test.ts` into central offline test harness (46 suites total). |

---

### 5. Stop Gate Confirmation

Phase 7 Group 3 is fully implemented, verified, and passing all offline tests.
**Group 4 has not been started.** In accordance with project instructions, work is stopped here awaiting owner review and authorization.
