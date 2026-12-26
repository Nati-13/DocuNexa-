# DocuNexa 2.01.01 — Single-PDF Unit Cutter Accuracy & Excel-to-PDF Report

**Date:** 2026-12-26  
**Worktree:** `C:\DocuNexa-perf-20101` (`perf/docunexa-2.01.01-batch1`)

---

## 1. Scope & Tool Versions

- **`pdf-unit-cutter` (`2.01.03`):** Restored the single-PDF workflow (no multi-PDF batch queue). Hardened printed-to-physical TOC offset calibration so at least two agreeing physical-heading matches with no tie are required before trusting an offset; unverified TOC-only boundaries remain uncertain. Added OCR-first handling for image-only scans, filename-based language hints with an explicit English fallback when Auto is left selected, split/wrapped TOC-row parsing, OCR-typo-tolerant matching of TOC titles to physical unit-opening pages, cooperative cancellation, retry retention after weak recognition, and progress through the boundary-detection phase.
- **`excel-to-pdf` (`2.01.02`):** Preserved batched main-thread yielding (every 150 rows), `onProgress` callback, `AbortSignal` / `AbortError` cancellation, and lightweight `%PDF-` + `getPageCount()` verification.
- **All other registered tools:** Remain at `2.01.01`.

---

## 2. Focused & Full Regression Tests

- `test/pdf-unit-cutter-accuracy.test.ts` — verifies `>=2`-match TOC offset, 1-match uncertainty, conflicting offsets, `executeCutPlan` page counts, and an OCR-shaped 237-page Grade 9 fixture with ten unit starts `[14, 45, 73, 99, 119, 136, 154, 173, 193, 216]`, ten matching end boundaries, and the printed-to-physical `+13` offset. The fixture models OCR output and does not itself invoke Tesseract on all 237 scanned pages.
- `test/pdf-unit-cutter-scanned-ocr.test.ts` — verifies the 38-code OCR catalogue, language inference/configuration, bilingual selection, cancellation and failed-model handling. It does not prove all 38 traineddata models have been downloaded and quality-tested.
- `test/excel-to-pdf-progress-cancel.test.ts` — verifies `toolVersions` (`pdf-unit-cutter` `2.01.03`; `excel-to-pdf` `2.01.02`), `convertExcelToPdf` progress, and mid-conversion `AbortError` cancellation.
- `test/tool-versioning.test.ts` & `node scripts/run-tests.mjs` — full offline suite.


## 3. Validation boundary

The OCR-shaped Grade 9 fixture is based on the supplied 237-page scanned textbook's contents-page layout and selected OCR-style unit-opening text. It validates parser and boundary-calibration behavior against known physical ranges. It is not a full browser/Tesseract run over every page. Actual worker/model downloads, live recognition quality on the whole 78.72 MB scan, interactive retry/cancellation, mobile behavior, and end-to-end Preview acceptance still require browser verification before release.
