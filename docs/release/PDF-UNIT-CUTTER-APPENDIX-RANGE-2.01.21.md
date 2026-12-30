# PDF Unit Cutter 2.01.21 — Terminal appendix detection and export choices

**Date:** 2026-12-30  
**Scope:** Detect terminal textbook appendices from a searchable table of contents, preserve the last unit's correct end page, and let users choose how appendices are handled.

## Problem observed

The original 290-page Grade 11 English source PDF lists Appendix I at printed page 273 and Appendix II at printed page 279. Its printed-to-physical offset is +6, so the appendices occupy physical pages 279–290. The former detector extended Unit 10 through physical page 290, silently combining the appendices with Unit 10.

## Correction

The PDF Unit Cutter now detects a terminal appendix range only when it can establish a reliable printed-to-physical page offset. The detector:

- Uses appendix rows on already identified, searchable TOC pages.
- Parses a printed page number from the appendix row or a nearby standalone page-number line.
- Calibrates the offset from multiple matching physical unit titles and TOC title/page rows when the textbook uses unnumbered unit rows.
- Requires at least two offset matches, a unique consensus and the existing 60% agreement threshold. It does not hard-code the Grade 11 +6 offset.
- Stops the last detected unit immediately before the verified appendix start.

The review UI offers three explicit choices:
1. **Create “Appendices”** as a separate output.
2. **Include with the final unit.**
3. **Exclude appendices.** These pages remain visible as excluded/unassigned in the page-coverage summary.

For the inspected Grade 11 source, expected ranges are:

| Section | Physical pages |
|---|---:|
| Front matter | 1–6 |
| Unit 1 | 7–38 |
| Unit 2 | 39–69 |
| Unit 3 | 70–96 |
| Unit 4 | 97–121 |
| Unit 5 | 122–146 |
| Unit 6 | 147–170 |
| Unit 7 | 171–209 |
| Unit 8 | 210–230 |
| Unit 9 | 231–258 |
| Unit 10 | 259–278 |
| Appendices I–II | 279–290 |

## Source document

The original Library file was inspected; it is not a synthetic fixture.

- Filename: `grade-11-english.pdf`
- Physical pages: 290
- Size: 146,206,485 bytes
- SHA-256: `e4c2a0b2385ff013357c350d515ba62b482ee3c8cdddcbfd3db89ac29a6998ee`
- Appendix I TOC entry: printed page 273 → physical page 279.
- Appendix II TOC entry: printed page 279 → physical page 285.

## Automated validation — pre-versioned code head `89fc2bf`

The exact code candidate passed:

- **137/137** offline regression tests, including the real Grade 11 OCR transcript regression.
- TypeScript and ESLint.
- Optimized Next.js production build with **89/89** static pages generated.
- Full dependency audit: **0 vulnerabilities**.
- Production dependency audit: **0 vulnerabilities**.
- Secret and complete Git-history scan.
- Integrated Playwright browser acceptance for Phases 1, 2, 4, 5 and 6.
- Separate Phase 5 tools-directory browser acceptance.
- Exact-head Vercel Preview deployment: **READY**.

The full validation workflow and integrated browser workflow passed on SHA `89fc2bfa23acd82a81e58888dd43b83ac520274c`. The shared tool-version registry update to 2.01.21 is a version-only follow-up; its exact-head CI remains required before calling the versioned candidate fully validated.

## Remaining acceptance

The 290-page source's page-boundary regression now passes, but a protected, authenticated Preview session is still required to exercise the actual original-file upload, OCR, review choice, CUT PDF action, output-PDF page counts/content, and ZIP download. The independent maintainer review is also outstanding.

**Release safety:** PR #41 remains Draft/open/unmerged. No Production deployment, migration, environment change, AI activation or payment change was made.
