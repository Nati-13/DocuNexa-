# DocuNexa 2.01.01 — Performance, Multi-PDF & Staged Release Report

**Date:** 2026-12-24  
**Worktree:** `C:\DocuNexa-perf-20101` (`perf/docunexa-2.01.01-batch1` @ `b18e25be82e753a02b5cdeee5fabd82e006de844`)

---

## 1. Swarm Assignments & Findings

- **`perf-arch`:** Identified `src/app/tools/[slug]/page.tsx` (2,991 lines) statically importing 21 specialized tool components + 14+ engines; `src/config/toolVersions.ts` was absent.
- **`unit-cutter-qa`:** Identified single-PDF state in `pdf-unit-cutter/page.tsx`, redundant `setTimeout(15/10/10)` sleeps in `src/lib/cutter.ts`, and designed `src/lib/batchUnitCutter.ts` (resource-aware worker pool up to 3 concurrent jobs, lazy `arrayBuffer()`, per-job & batch cancel, isolated failure, collision-free ZIP).
- **`excel-pdf-qa`:** Identified synchronous `convertExcelToPdf` loop without yielding, double `PDFDocument.load(outputBytes)`, and missing `onProgress`/`AbortSignal`.
- **`tools-audit-qa`:** Audited all 43 public tools (`42` sharing `[slug]/page.tsx` + `pdf-unit-cutter`).
- **`security-bench-qa`:** Defined 3/5/10 PDF batch + small/medium/large XLSX benchmarks and fail-closed access/quota invariants.

---

## 2. Batch 1 Implemented Changes & Tool Versions

- **`src/config/toolVersions.ts` (new):** Baseline `2.01.01` for all 43 public tools; `pdf-unit-cutter` → `2.02.00`; `excel-to-pdf` → `2.01.02`.
- **`src/lib/batchUnitCutter.ts` (new):** Multi-PDF worker pool (`computeRecommendedConcurrency`, `createBatchJobs`, `runBatchPool`, `analyzeBatchJob`, `cutBatchJob`, `buildCombinedBatchZip`).
- **`src/lib/cutter.ts`:** Replaced `15ms + 10ms + 10ms` artificial per-part sleeps with `setTimeout(r, 0)`.
- **`src/lib/tools/officeToPdf.ts`:** Added `onProgress`, `signal?: AbortSignal`, `setTimeout(r, 0)` yielding every 150 rows, and lightweight `%PDF-` + `getPageCount()` verification.
- **UI Integration:**
  - `src/app/tools/pdf-unit-cutter/page.tsx` integrates `batchUnitCutter.ts` for multi-PDF batch selection (`>=3` PDFs), resource-aware concurrent execution, per-file/overall progress, individual/batch cancellation, isolated failure handling, and combined ZIP download.
  - `src/app/tools/[slug]/page.tsx` wires `convertExcelToPdf` `onProgress` and `AbortSignal` into the `excel-to-pdf` UI.
- **Verification & Real E2E Coverage:**
  - `test/tool-versioning.test.ts`: Verifies `getToolVersion('pdf-unit-cutter') === '2.02.00'` and `getToolVersion('excel-to-pdf') === '2.01.02'`.
  - `test/batch1-performance-and-multi-pdf.test.ts`: Verifies `toolVersions` (43 tools), concurrency cap (`<=3`), 3/5/10 PDF collision-free job creation, isolated failure, `convertExcelToPdf` (200 rows: `1672 ms`, `10 pages`, `15,771 bytes`), and `AbortSignal` cancellation (`PASS`, exit `0`).
  - `test/phase5-tools-browser.mjs`: Real browser e2e coverage across tool routes.
