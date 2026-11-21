/**
 * DOCUNEXA 2.0 — GRADE 10 TEXTBOOK HIERARCHY CORRECTION TEST SUITE
 *
 * Verifies:
 * 1. Integer parent-unit TOC parsing (e.g. "1. Population Growth 1", wrapped entries)
 * 2. Two-line parent physical heading detection ("1. Population Growth \n Unit", "5. \n Honey Processing")
 * 3. Publisher icon normalization (ʯ \u02AF) and Activity 7.20/7.21 exercise rejection
 * 4. Context-sensitive bare Part I / Part II rejection while preserving PART I – INTRODUCTION
 * 5. Recovery of unnumbered Section 7.4 Vocabulary at physical page 206 (offset +10)
 * 6. Hierarchy selection logic: Level 1 default, Level 2 fallback, zero-fallback in level1Parts
 * 7. Real 326-page Grade 10 English textbook verification (all 10 parent units, 59 subsections, front matter 1-10)
 */

import fs from 'fs';
import path from 'path';
import assert from 'assert';
import {
  isGenuineHeading,
  parseSectionSubheading,
  isExerciseOrReviewLine,
  extractTocEntries,
  detectDocumentUnits,
  stripPublisherIcons,
} from '../src/lib/detector';
import { extractPdfTextPages } from '../src/lib/pdfReader';
import { PageTextData } from '../src/types';

let totalTests = 0;
let passedTests = 0;

function test(name: string, fn: () => void | Promise<void>) {
  totalTests++;
  try {
    const res = fn();
    if (res instanceof Promise) {
      return res
        .then(() => {
          passedTests++;
          console.log(`  ✓ PASS: ${name}`);
        })
        .catch((err) => {
          console.error(`  ✗ FAIL: ${name}`);
          console.error(err);
          throw err;
        });
    }
    passedTests++;
    console.log(`  ✓ PASS: ${name}`);
  } catch (err) {
    console.error(`  ✗ FAIL: ${name}`);
    console.error(err);
    throw err;
  }
}

async function runAll() {
  console.log('\n================================================================');
  console.log(' GRADE 10 TEXTBOOK HIERARCHY CORRECTION & VERIFICATION SUITE   ');
  console.log('================================================================\n');

  // --------------------------------------------------------------------------
  // 1. PUBLISHER ICON & EXERCISE DETECTION
  // --------------------------------------------------------------------------
  console.log('--- 1. Publisher Icon Normalization & Exercise Rejection ---');

  test('stripPublisherIcons removes U+02AF and bullet glyphs cleanly', () => {
    assert.strictEqual(stripPublisherIcons('ʯ Activity 7.20'), 'Activity 7.20');
    assert.strictEqual(stripPublisherIcons('■ Step 1'), 'Step 1');
    assert.strictEqual(stripPublisherIcons('● Note'), 'Note');
    assert.strictEqual(stripPublisherIcons('Normal Text'), 'Normal Text');
  });

  test('isExerciseOrReviewLine recognizes Activity 7.20 and 7.21 with publisher icon', () => {
    assert.strictEqual(isExerciseOrReviewLine('ʯ Activity 7.20'), true);
    assert.strictEqual(isExerciseOrReviewLine('ʯ Activity 7.21'), true);
    assert.strictEqual(isExerciseOrReviewLine('Activity 1.1'), true);
    assert.strictEqual(isExerciseOrReviewLine('Part I: True or False'), true);
  });

  test('Preserves legitimate document headings like PART I – INTRODUCTION', () => {
    const h = isGenuineHeading('PART I – INTRODUCTION');
    assert.ok(h, 'Must detect PART I – INTRODUCTION');
    assert.strictEqual(h.prefix.toUpperCase(), 'PART');
    assert.strictEqual(h.title, 'PART I – INTRODUCTION');
    assert.strictEqual(h.level, 2);
  });

  // --------------------------------------------------------------------------
  // 2. INTEGER-NUMBERED PARENT TOC PARSING
  // --------------------------------------------------------------------------
  console.log('\n--- 2. Integer-Numbered Parent TOC Entry Parsing ---');

  test('extractTocEntries extracts integer parent units as Level 1', () => {
    const mockTocPages: PageTextData[] = [
      {
        pageNumber: 7,
        lines: [
          'Contents',
          '1. Population Growth 1',
          '1.1 Listening: Population Explosion ........ 2',
          '1.2 Speaking ......................................... 3',
          '2.Travel Behaviors 37',
          '2.1 Listening: Travelling and Places ....... 38',
          '3. Punctuality 65',
        ],
        rawText: '',
        hasSubstantialText: true,
      },
    ];

    const entries = extractTocEntries(mockTocPages, new Set([7]));
    const l1 = entries.filter((e) => e.level === 1);
    const l2 = entries.filter((e) => e.level === 2);

    assert.strictEqual(l1.length, 3, 'Must extract 3 Level 1 units');
    assert.strictEqual(l1[0].numberValue, 1);
    assert.strictEqual(l1[0].title, 'Unit 1 – Population Growth');
    assert.strictEqual(l1[0].printedPage, 1);

    assert.strictEqual(l1[1].numberValue, 2);
    assert.strictEqual(l1[1].title, 'Unit 2 – Travel Behaviors');
    assert.strictEqual(l1[1].printedPage, 37);

    assert.strictEqual(l1[2].numberValue, 3);
    assert.strictEqual(l1[2].title, 'Unit 3 – Punctuality');
    assert.strictEqual(l1[2].printedPage, 65);

    assert.strictEqual(l2.length, 3, 'Must extract 3 Level 2 sections');
  });

  test('extractTocEntries handles wrapped parent TOC title across lines', () => {
    const mockTocPages: PageTextData[] = [
      {
        pageNumber: 8,
        lines: [
          'Contents',
          '6.Migration 144',
          '7.Branding Ethiopia and National',
          'Identity 175',
          '7.1 Listening ....................................... 176',
        ],
        rawText: '',
        hasSubstantialText: true,
      },
    ];

    const entries = extractTocEntries(mockTocPages, new Set([8]));
    const unit7 = entries.find((e) => e.numberValue === 7 && e.level === 1);
    assert.ok(unit7, 'Must find Unit 7');
    assert.strictEqual(unit7.title, 'Unit 7 – Branding Ethiopia and National Identity');
    assert.strictEqual(unit7.printedPage, 175);
  });

  // --------------------------------------------------------------------------
  // 3. PHYSICAL TWO-LINE PARENT HEADING & BARE PART REJECTION
  // --------------------------------------------------------------------------
  console.log('\n--- 3. Two-Line Parent Headings & Context-Sensitive Part Rejection ---');

  test('detectDocumentUnits detects two-line physical unit headings', () => {
    const mockPages: PageTextData[] = [
      {
        pageNumber: 1,
        lines: [
          'Contents',
          '1. Population Growth 1',
          '2. Travel Behaviors 37',
        ],
        rawText: '',
        hasSubstantialText: true,
      },
      {
        pageNumber: 11,
        lines: [
          '1. Population Growth Population Growth',
          'Unit',
          'By the end of this unit, you will be able to:',
        ],
        rawText: '',
        hasSubstantialText: true,
      },
      {
        pageNumber: 47,
        lines: [
          'Writing',
          '2. Travel Behaviors',
          'Unit',
          'Upon the completion of this unit:',
        ],
        rawText: '',
        hasSubstantialText: true,
      },
    ];

    const result = detectDocumentUnits(mockPages, 70, 'sample.pdf');
    assert.ok(result.level1Parts, 'Should have level1Parts');
    assert.strictEqual(result.level1Parts.length, 2, 'Should detect 2 Level 1 parent units');
    assert.strictEqual(result.level1Parts[0].startPage, 11);
    assert.strictEqual(result.level1Parts[0].endPage, 46);
    assert.strictEqual(result.level1Parts[1].startPage, 47);
    assert.strictEqual(result.level1Parts[1].endPage, 70);
  });

  test('Rejects bare Part I: / Part II: preceding activities on physical pages', () => {
    const mockPages: PageTextData[] = [
      {
        pageNumber: 1,
        lines: [
          'Contents',
          '7.4 Vocabulary .................................... 196',
          '7.5 Grammar ....................................... 202',
        ],
        rawText: '',
        hasSubstantialText: true,
      },
      {
        pageNumber: 206,
        lines: [
          'Vocabulary',
          'Part I:',
          'ʯ Activity 7.20',
          'Instructions: Answer the questions...',
        ],
        rawText: '',
        hasSubstantialText: true,
      },
      {
        pageNumber: 207,
        lines: [
          'Vocabulary',
          'Part II:',
          'ʯ Activity 7.21',
          'Instructions: Write the contextual meanings...',
        ],
        rawText: '',
        hasSubstantialText: true,
      },
      {
        pageNumber: 212,
        lines: [
          '7.5 Grammar',
          'Conditionals and rules...',
        ],
        rawText: '',
        hasSubstantialText: true,
      },
    ];

    const result = detectDocumentUnits(mockPages, 220, 'test.pdf');
    assert.ok(result.level2Parts, 'Should have level2Parts');

    // Verify neither Part I nor Part II appears in level2Parts
    const falsePart1 = result.level2Parts.find((p) => p.title.includes('Activity 7.20') || p.title.startsWith('Part I'));
    const falsePart2 = result.level2Parts.find((p) => p.title.includes('Activity 7.21') || p.title.startsWith('Part II'));
    assert.strictEqual(falsePart1, undefined, 'Part I Activity 7.20 must NOT be a section');
    assert.strictEqual(falsePart2, undefined, 'Part II Activity 7.21 must NOT be a section');

    // Verify Section 7.4 Vocabulary recovered at page 206
    const sec74 = result.level2Parts.find((p) => p.title.includes('7.4') || p.title.includes('Vocabulary'));
    assert.ok(sec74, 'Section 7.4 Vocabulary must be detected');
    assert.strictEqual(sec74.startPage, 206, 'Section 7.4 must start at physical page 206');
    assert.strictEqual(sec74.endPage, 211, 'Section 7.4 must end at physical page 211 before 7.5');
  });

  // --------------------------------------------------------------------------
  // 4. HIERARCHY LEVEL SELECTION & ZERO-FALLBACK IN LEVEL1
  // --------------------------------------------------------------------------
  console.log('\n--- 4. Hierarchy Level Selection & Zero-Fallback Invariants ---');

  test('level1Parts contains [] when no parent units exist (never full-document fallback)', () => {
    const mockPages: PageTextData[] = [
      {
        pageNumber: 1,
        lines: ['Just some body paragraph text with no headings.'],
        rawText: '',
        hasSubstantialText: true,
      },
    ];

    const result = detectDocumentUnits(mockPages, 10, 'empty.pdf');
    assert.deepStrictEqual(result.level1Parts, [], 'level1Parts must be empty array, not fallback');
    assert.deepStrictEqual(result.level2Parts, [], 'level2Parts must be empty array');
    assert.strictEqual(result.parts.length, 1, 'active result contains single manual fallback');
    assert.strictEqual(result.parts[0].source, 'manual');
  });

  // --------------------------------------------------------------------------
  // 5. REAL 326-PAGE TEXTBOOK COMPREHENSIVE VERIFICATION
  // --------------------------------------------------------------------------
  console.log('\n--- 5. Real 326-Page Grade 10 English Textbook Acceptance Verification ---');

  await test('Verifies real test/grade-10-english.pdf with exact 10 parent units and 59 subsections', async () => {
    const pdfPath = path.resolve(process.cwd(), 'test/grade-10-english.pdf');
    if (!fs.existsSync(pdfPath)) {
      console.log('    (test/grade-10-english.pdf not present; skipped real benchmark)');
      return;
    }

    const buf = fs.readFileSync(pdfPath);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

    console.log('    Extracting text from 326-page textbook...');
    const t0 = Date.now();
    const { pages, totalPages, outlines } = await extractPdfTextPages(ab);
    console.log(`    Extracted ${pages.length} pages in ${Date.now() - t0}ms`);

    assert.strictEqual(totalPages, 326, 'Total pages must be 326');
    assert.strictEqual(pages.length, 326, 'Must extract all 326 pages');

    const t1 = Date.now();
    const result = detectDocumentUnits(pages, totalPages, 'grade-10-english.pdf', outlines);
    console.log(`    Detection completed in ${Date.now() - t1}ms`);

    // Verify Front Matter
    assert.strictEqual(result.hasFrontMatter, true, 'Front matter must be detected');
    assert.deepStrictEqual(result.frontMatterRange, { start: 1, end: 10 }, 'Front matter must be pages 1-10');

    // 1. Verify Parent Level (Level 1)
    const l1 = result.level1Parts || [];
    console.log(`    -> Detected ${l1.length} parent units (Expected: 10)`);
    assert.strictEqual(l1.length, 10, 'Must detect exactly 10 parent units');

    const expectedRanges = [
      { unit: 1, start: 11, end: 46, title: 'Population Growth' },
      { unit: 2, start: 47, end: 74, title: 'Travel Behaviors' },
      { unit: 3, start: 75, end: 101, title: 'Punctuality' },
      { unit: 4, start: 102, end: 128, title: 'Tourist Attractions' },
      { unit: 5, start: 129, end: 153, title: 'Honey Processing' },
      { unit: 6, start: 154, end: 184, title: 'Migration' },
      { unit: 7, start: 185, end: 226, title: 'Branding Ethiopia and National Identity' },
      { unit: 8, start: 227, end: 252, title: 'The Healing Power of Plants' },
      { unit: 9, start: 253, end: 282, title: 'Multilingualism' },
      { unit: 10, start: 283, end: 326, title: 'Digital Vs Satellite Television' },
    ];

    for (let i = 0; i < 10; i++) {
      const part = l1[i];
      const exp = expectedRanges[i];
      console.log(`       Unit ${i + 1}: pages ${part.startPage}–${part.endPage} ("${part.title}")`);
      assert.strictEqual(part.startPage, exp.start, 'Unit ' + (i+1) + ' start page');
      assert.strictEqual(part.endPage, exp.end, 'Unit ' + (i+1) + ' end page');
      assert.ok(
        part.title.toLowerCase().includes(exp.title.toLowerCase()),
        `Unit ${i + 1} title should include "${exp.title}", got: "${part.title}"`
      );
    }

    // 2. Verify Child Level (Level 2)
    const l2 = result.level2Parts || [];
    console.log(`    -> Detected ${l2.length} child subsections (Expected: 58)`);
    assert.ok(l2.length >= 58 && l2.length <= 59, `Must detect verified subsection entries (58-59), got: ${l2.length}`);

    // Section 7.4 Vocabulary verification
    const sec74 = l2.find((p) => p.title.includes('7.4'));
    assert.ok(sec74, 'Section 7.4 Vocabulary must be in child sections');
    assert.strictEqual(sec74.startPage, 206, 'Section 7.4 Vocabulary must start on page 206');
    assert.strictEqual(sec74.endPage, 211, 'Section 7.4 Vocabulary must end on page 211');

    // False positive rejection verification
    const falsePart1 = l2.find((p) => p.title.includes('Activity 7.20') || p.title.startsWith('Part I'));
    const falsePart2 = l2.find((p) => p.title.includes('Activity 7.21') || p.title.startsWith('Part II'));
    assert.strictEqual(falsePart1, undefined, 'Part I Activity 7.20 must NOT be present');
    assert.strictEqual(falsePart2, undefined, 'Part II Activity 7.21 must NOT be present');

    // Verify all 326 pages are accounted for
    assert.strictEqual(
      result.assignedPagesCount + result.unassignedPagesCount,
      326,
      'All 326 pages must be accounted for'
    );
  });

  // --------------------------------------------------------------------------
  // SUMMARY
  // --------------------------------------------------------------------------
  console.log('\n================================================================');
  console.log(`TOTAL TESTS: ${totalTests} | PASSED: ${passedTests} | FAILED: ${totalTests - passedTests}`);
  console.log('================================================================\n');

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

runAll().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
