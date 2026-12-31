/**
 * DocuNexa — Grade 11 English scanned-textbook boundary acceptance.
 *
 * Reference source: grade-11-english.pdf (290 physical pages, 146,206,485 bytes).
 * SHA-256: e4c2a0b2385ff013357c350d515ba62b482ee3c8cdddcbfd3db89ac29a6998ee
 *
 * OCR spot-checks of the source PDF confirmed these physical unit openings:
 * 8, 40, 71, 98, 123, 148, 172, 211, 232, 260.
 * Appendix I begins on physical page 279; appendices are not part of Unit 10.
 *
 * The copyrighted PDF is intentionally not committed. This test uses the
 * extracted structural labels as deterministic synthetic OCR text.
 */
import assert from 'node:assert/strict';
import { detectDocumentUnits } from '../src/lib/detector';
import { PageTextData } from '../src/types';

const TOTAL_PAGES = 290;

const EXPECTED_UNITS = [
  { unit: 1, title: 'Environmental Hazards', startPage: 8, endPage: 39 },
  { unit: 2, title: 'Civilization', startPage: 40, endPage: 70 },
  { unit: 3, title: 'Causes of Road Traffic Accidents', startPage: 71, endPage: 97 },
  { unit: 4, title: 'People and Natural Resources', startPage: 98, endPage: 122 },
  { unit: 5, title: 'Irrigation', startPage: 123, endPage: 147 },
  { unit: 6, title: 'Global Warming', startPage: 148, endPage: 171 },
  { unit: 7, title: 'Patriotism', startPage: 172, endPage: 210 },
  { unit: 8, title: 'Efficiency of Health Services', startPage: 211, endPage: 231 },
  { unit: 9, title: 'Indigenous Conflict Resolution', startPage: 232, endPage: 259 },
  { unit: 10, title: 'Artificial Intelligence', startPage: 260, endPage: 278 },
] as const;

function createPageText(pageNumber: number, lines: string[]): PageTextData {
  return {
    pageNumber,
    rawText: lines.join('\n'),
    lines,
    hasSubstantialText: lines.some((line) => line.trim().length > 0),
  };
}

function runGrade11EnglishAcceptance() {
  const pages: PageTextData[] = Array.from({ length: TOTAL_PAGES }, (_, index) =>
    createPageText(index + 1, [`Ordinary textbook body content on page ${index + 1}`])
  );

  for (const expected of EXPECTED_UNITS) {
    pages[expected.startPage - 1] = createPageText(expected.startPage, [
      `UNIT ${expected.unit}`,
      expected.title,
    ]);
  }

  // The source PDF repeats "UNIT 10" as a running header on Appendix I/II.
  // The appendix label appears below that header, so deduplication alone must
  // not cause those reference pages to be included in Unit 10.
  pages[278] = createPageText(279, [
    'UNIT 10',
    '(Appendix I: Regular and Irregular Verb Forms)',
  ]);
  pages[283] = createPageText(284, [
    'UNIT 10',
    '(Appendix II: Phrasal Verbs)',
  ]);

  const result = detectDocumentUnits(pages, TOTAL_PAGES, 'grade-11-english.pdf');

  assert.equal(result.parts.length, EXPECTED_UNITS.length, 'detects exactly 10 top-level units');

  for (let index = 0; index < EXPECTED_UNITS.length; index++) {
    const expected = EXPECTED_UNITS[index];
    const actual = result.parts[index];
    assert.equal(actual.startPage, expected.startPage, `Unit ${expected.unit} starts on physical page ${expected.startPage}`);
    assert.equal(actual.endPage, expected.endPage, `Unit ${expected.unit} ends on physical page ${expected.endPage}`);
    assert.ok(actual.title.toLowerCase().includes(expected.title.toLowerCase()), `Unit ${expected.unit} title includes ${expected.title}`);
  }

  assert.equal(result.parts[9].endPage, 278, 'Unit 10 excludes Appendix I and all trailing reference pages');
  assert.equal(result.unassignedPagesCount, 19, 'front matter and appendix/reference pages remain explicitly unassigned');
  assert.deepEqual(result.frontMatterRange, { start: 1, end: 7 }, 'preserves seven physical front-matter pages');

  console.log('✓ Grade 11 English acceptance: 10 unit starts and all 10 physical ranges match.');
  console.log('✓ Grade 11 English acceptance: Unit 10 stops before Appendix I on page 279.');
}

runGrade11EnglishAcceptance();
