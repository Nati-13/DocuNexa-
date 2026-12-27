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


---

## 4. OCR workload optimization follow-up — 2026-12-27

**PDF Unit Cutter version:** `2.01.12`

The page-only Unit Cutter OCR path has been changed to avoid full-page recognition work on every page:

- Physical pages 1–40 retain full-page OCR at the existing 2.0x render scale. This protects front matter and multi-page contents tables.
- Physical pages 41 onward use a 1.6x render and first recognize only the upper 65% of the page.
- If that upper region contains a likely chapter/unit-opening heading (including numbered, Chinese, Korean, and supported African-language heading forms), the same page is recognized again across its full area. This gives the detector lower-page corroboration on likely chapter starts while keeping ordinary body pages on the lighter first pass.
- Searchable-PDF OCR remains full-page and retains its original 2.0x render path. The reduced scan strategy is confined to Unit Cutter heading detection.

For the supplied 237-page example, the first-pass recognition pixel workload is approximately **48.5% lower** than full-page 2.0x recognition on every page, before adding full-page confirmation passes for candidate chapter-opening pages. This is a pixel-work estimate, not a measured wall-clock speedup.

Focused regression assertions cover the region boundary, the upper-page crop dimensions, positive and negative heading-candidate detection, and retention of the monotonic progress behavior.

**Validation limitation:** These source changes and assertions are committed, but the focused test, typecheck, lint, production build, and real browser run against the complete 237-page scan have not yet been executed. Runtime improvement and heading-detection accuracy must be confirmed on Preview before claiming the optimization is accepted. Production remains unchanged.


---

## 5. Real Grade 9 chapter-opening confirmation hardening — 2026-12-27

**PDF Unit Cutter version:** `2.01.13`

The actual `grade-9-english.pdf` file (237 pages, 82,548,708 bytes) was inspected for the nine non-front-matter chapter-opening pages after Unit 1: physical pages **45, 73, 99, 119, 136, 154, 173, 193, and 216**.

The upper-65% first-pass OCR was run locally with Tesseract 5.5.0, English, sparse-text mode. All nine chapter-opening pages contain the standard “At the end of this unit, learners are expected to:” marker in the first-pass text. Several numbered headings are also OCR-damaged (for example, a leading equals sign before a number or an extra letter after the numeral). The candidate detector now treats that Learning Outcomes lead and those OCR-damaged number prefixes as reasons to re-recognize the full page.

- Real-sample check: **9/9 known chapter-opening pages trigger full-page confirmation** from their upper-region OCR text.
- Regression tests include leading OCR punctuation, a substituted character in a numbered heading, and the Learning Outcomes lead.
- The full-page confirmation continues to use the lighter 1.6x render for candidate body pages; contents pages 1–40 remain full-page 2.0x.

A local native Tesseract CLI timing comparison was also sampled on eight of those chapter-opening pages. It used Tesseract 5.5.0 with `OMP_THREAD_LIMIT=1` to avoid host CPU oversubscription. The upper-region pass was generally faster than full-page 2.0x recognition, but the candidate pages also incur a second full-page confirmation in the application. These CLI timings are not a browser Tesseract.js benchmark and are not represented as an end-to-end runtime improvement.

**Still not claimed:** a complete 237-page Tesseract.js browser run, measured customer-browser wall-clock improvement, mobile/low-memory acceptance, or Preview readiness. The current branch must pass its Preview build and then undergo the complete interactive scan before Production release. Production remains unchanged.


---

## 6. Contents-guided parallel OCR path — 2026-12-27

**PDF Unit Cutter version:** `2.01.14`

The page-only Unit Cutter OCR path now uses a contents-guided scan for textbooks with a readable multi-page contents section:

- A bounded discovery pass recognizes the first 20 pages at a full-page 1.6x scale using up to three Tesseract.js workers (one WASM thread per worker; one hardware thread is reserved for the browser interface).
- The detector extracts Level 1 contents entries and proposes a printed-to-physical page offset from the first matching physical chapter opening.
- It then recognizes only the contents-predicted physical chapter-opening pages. Every proposed boundary must have a genuine physical heading or the independent physical-page “At the end of this unit” / learning-outcomes marker; at least two non-inferred entries must independently corroborate the offset.
- Only after every candidate boundary is confirmed does it return the sparse OCR transcript for the detector. If the contents plan or any physical confirmation fails, it falls back to the all-page OCR path rather than trusting unverified TOC numbers.
- The new regression fixture reproduces the supplied Grade 9 English scan’s +13 offset and its ten physical unit starts: `[14, 45, 73, 99, 119, 136, 154, 173, 193, 216]`.

For that known 237-page layout, the fast path targets 20 discovery pages plus the ten contents-listed unit pages (some are already in the discovery pass), rather than recognizing all 237 pages. This is a **target-page reduction estimate**, not a measured wall-clock duration. The requested under-45-second browser runtime remains unclaimed until the complete 82.5 MB PDF is measured in the deployed browser on representative hardware. Searchable-PDF OCR is unchanged. Production remains unchanged.


## Integration addendum — Ethiopic searchable OCR and document-tool fixes — 2026-12-27

The current candidate also includes the compatible repair set previously tracked separately:
- Noto Sans Ethiopic searchable text layer for OCR-generated PDFs, with `@pdf-lib/fontkit` and the bundled base64 font asset in `public/fonts/NotoSansEthiopic-Regular.ttf.b64`.
- Numeric/currency text normalization for PDF-to-Excel spreadsheet cells.
- Print-intent rendering for PDF-to-PowerPoint and searchable PDF OCR.
- Non-mutating PDF metadata verification and normalized keyword joining.
- Integration regression coverage for embedded Ethiopic font output, metadata round-trip, Excel cell data types, and valid PPTX output.

Tool-specific versions: OCR PDF, PDF-to-Excel, PDF-to-PowerPoint and PDF Metadata Editor **2.01.02**; PDF Unit Cutter remains **2.01.16**.

This integration was applied to the Draft candidate on branch `perf/docunexa-2.01.01-batch1`, now based directly on `main`. The exact integrated head still requires a clean CI/build and READY Preview. Earlier separate PR #38 tests and the prior timer-only PR #41 test results are not substituted for exact-head validation.