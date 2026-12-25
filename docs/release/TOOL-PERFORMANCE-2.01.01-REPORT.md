# DocuNexa 2.01.01 — Single-PDF Unit Cutter Accuracy & Excel-to-PDF Report

**Date:** 2026-12-25  
**Worktree:** `C:\DocuNexa-perf-20101` (`perf/docunexa-2.01.01-batch1`)

---

## 1. Scope & Tool Versions

- **`pdf-unit-cutter` (`2.01.02`):** Restored single-PDF upload experience (removed multi-PDF batch queue and `src/lib/batchUnitCutter.ts`). Repaired `src/lib/detector.ts` TOC offset calibration so `>=2` agreeing physical-heading matches without a tie are required before trusting a TOC offset, and unverified TOC-only boundaries mark `isUncertain = true` instead of guessing physical pages. Added offline scanned-OCR regression coverage (38 languages, 237-page textbook, bilingual OCR, cancellation, failed model download).
- **`excel-to-pdf` (`2.01.02`):** Preserved batched main-thread yielding (every 150 rows), `onProgress` callback, `AbortSignal` / `AbortError` cancellation, and lightweight `%PDF-` + `getPageCount()` verification.
- **All other registered tools:** Remain at `2.01.01`.

---

## 2. Focused & Full Regression Tests

- `test/pdf-unit-cutter-accuracy.test.ts` — verifies `>=2`-match TOC offset, 1-match uncertainty, conflicting offset uncertainty, and real `executeCutPlan` page counts.
- `test/pdf-unit-cutter-scanned-ocr.test.ts` — verifies all 38 OCR language codes, 237-page scanned textbook OCR->`detectDocumentUnits`, bilingual OCR, mid-OCR cancellation, and failed model download handling.
- `test/excel-to-pdf-progress-cancel.test.ts` — verifies `toolVersions` (`2.01.01` / `2.01.02`), `convertExcelToPdf` progress, and mid-conversion `AbortError` cancellation.
- `test/tool-versioning.test.ts` & `node scripts/run-tests.mjs` — full offline suite.
