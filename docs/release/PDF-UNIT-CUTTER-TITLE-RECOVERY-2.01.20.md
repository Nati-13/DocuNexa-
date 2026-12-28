# PDF Unit Cutter 2.01.20 — TOC-backed OCR title recovery

**Date:** 2026-12-28  
**Scope:** Scanned textbook unit-title recovery in the PDF Unit Cutter OCR workflow.

## Problem observed

A 290-page Grade 11 English textbook completed OCR and returned the expected ten physical unit ranges, but two titles were not usable: Unit 2 appeared as `UNIT 2 – )`, and Unit 5 appeared only as `UNIT 5`. The page ranges were correct; the physical heading text was not.

## Correction

The contents-guided OCR flow already predicts each unit opening from the book's contents pages and checks the physical page for a Unit Objectives / Learning Outcomes marker. Previously, a matching unit numeral caused the page to be accepted immediately, even when the rest of its heading was only punctuation or absent.

Version 2.01.20 now checks title quality before accepting that matching heading. When fewer than three letters or numbers are present, and the physical Unit Objectives / Learning Outcomes marker confirms the predicted opening, the detector replaces the damaged heading with that unit's matching contents title. Meaningful physical titles are preserved. Conflicting unit numbers still require the existing independent TOC-title evidence before they can be removed.

The repair is deliberately limited to contents-predicted physical openings; it does not guess titles from arbitrary nearby paragraph text.

## Regression coverage

`test/pdf-unit-cutter-scanned-ocr.test.ts` now covers:
- Unit 2 with punctuation-only OCR title, expected to recover **Civilization**.
- Unit 5 with a missing title, expected to recover **Irrigation**.
- A meaningful physical Unit 2 title, which must remain unchanged.
- The existing conflicting-numeral case, which still requires matching TOC-title evidence.

## Validation status

- The integrated offline regression suite passed on the detector-fix commit before the version-only update.
- TypeScript, ESLint, production build, and hosted browser checks are being re-run on the versioned commit.
- The original 290-page / 139.43 MiB Preview run already demonstrated the expected ten unit ranges and a 33-second OCR/detection duration, but its Unit 2 and Unit 5 title issues still need rechecking against the updated Preview.
- Cutting and inspecting all ten actual output PDFs, confirming the front-matter handling, and checking the output ZIP remain outstanding. The OCR duration is not evidence of export integrity.

**Release safety:** PR #41 remains Draft and unmerged. Production remains unchanged until the full-size Preview re-run, export inspection, authenticated Pro/Admin acceptance, and independent review are complete.
