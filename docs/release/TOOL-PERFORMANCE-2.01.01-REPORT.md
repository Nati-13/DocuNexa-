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
- **Completed & Verified Tests:**
  - `test/batch1-performance-and-multi-pdf.test.ts` (`npx tsx test/batch1-performance-and-multi-pdf.test.ts`, exit `0`):
    - Tool versions: 43 public tools, `DEFAULT_TOOL_VERSION === '2.01.01'`, `pdf-unit-cutter === '2.02.00'`, `excel-to-pdf === '2.01.02'`, `merge-pdf === '2.01.01'`.
    - Denied batch access: `assertToolExecutionAccess('pdf-unit-cutter')` failing closed (`429` / `TOOL_DAILY_LIMIT_REACHED` and network error) blocks batch processing (`0` jobs processed).
    - Concurrency & pool isolation: `computeRecommendedConcurrency` caps at `3`; `runBatchPool` respects concurrency cap `<= 3` and isolates failures.
    - `convertExcelToPdf` (200 rows): `247 ms`, `10 pages`, `15,771 bytes`, `onProgress` fires, pre-aborted & mid-conversion `AbortSignal` throw `AbortError`.
    - Real E2E 3, 5, and 10 PDF batches (`analyzeBatchJob` + `cutBatchJob` + `buildCombinedBatchZip`): collision-free ZIP entries, every generated PDF slice verified for `%PDF-` header and `PDFDocument.load` page count (`>= 1`).
    - Damaged PDF isolation & cancellation: damaged PDFs fail with `error` while valid jobs finish; real mid-extraction (`analyzeBatchJob`, abort inside progress callback after `>=1` page) and mid-cutting (`cutBatchJob`, abort inside progress callback after `>=1` chapter) cancellations set `status = 'cancelled'`, clear `slices = []`, and exclude partial outputs from `buildCombinedBatchZip` while other valid jobs finish with exact page counts.
  - `test/tool-versioning.test.ts`: Verifies `getToolVersion('pdf-unit-cutter') === '2.02.00'` and `getToolVersion('excel-to-pdf') === '2.01.02'`.
  - `test/phase5-tools-browser.mjs`: Real browser e2e coverage across tool routes.

---

## 3. Unmeasured Speedup Claims (Qualitative / Not Benchmarked Before-vs-After)

- Removing `15ms + 10ms + 10ms` artificial per-part sleeps in `src/lib/cutter.ts` and replacing them with `setTimeout(r, 0)` is expected to reduce per-part overhead, but no before/after speedup ratio was measured.
- Adding `setTimeout(r, 0)` yielding every 150 rows and removing double `PDFDocument.load` in `src/lib/tools/officeToPdf.ts` improves responsiveness, but no before/after speedup ratio was measured.
- Concurrent worker pool execution (`<= 3` workers) in `src/lib/batchUnitCutter.ts` parallelizes multi-PDF batches, but no serial-vs-concurrent speedup ratio was benchmarked.
