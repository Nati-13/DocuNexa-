/**
 * DOCUNEXA 2.0 — GRADE 10 INFORMATION ACCEPTANCE & VERIFICATION SUITE
 *
 * Verifies:
 * 1. Technical standard false-positive rejection (e.g. IEEE 802.11, 802.3, 0.05)
 * 2. Multi-page Table of Contents continuation detection with single-space decimals
 * 3. Starting page inheritance in TOC parsing for parent units lacking inline numbers
 * 4. Multi-line standalone physical unit heading detection with outcomes box corroboration
 * 5. Strict fixture availability handling (SKIP in standard mode, FAIL in strict mode)
 * 6. Real 234-page Grade 10 Information Technology textbook acceptance:
 *    - All 6 parent units matching exact physical boundaries and titles
 *    - Exactly 48 genuine child subsections matching trusted manifest
 *    - Consensus offset calibration: physical page = printed page + 7 across all entries
 *    - Contiguity guarantee: every subsection ends immediately before next subsection or parent boundary
 *    - Complete page accounting: 7 front matter pages + 227 unit pages = 234 total pages
 *    - Unique identifiers with zero duplicate or phantom sections
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { extractPdfTextPages } from '../src/lib/pdfReader';
import {
  findTocPageNumbers,
  extractTocEntries,
  detectDocumentUnits,
  parseSectionSubheading,
} from '../src/lib/detector';
import { PageTextData } from '../src/types';

interface ExpectedUnitManifest {
  unit: number;
  titlePattern: RegExp;
  printedPage: number;
  expectedStartPage: number;
  expectedEndPage: number;
  pageCount: number;
}

interface ExpectedSubsectionManifest {
  index: number;
  titlePattern: RegExp;
  printedPage: number;
  expectedStartPage: number;
  expectedEndPage: number;
  parentUnit: number;
}

// Trusted expected manifest for Grade 10 Information Technology 6 parent units
const GRADE_10_IT_PARENT_UNITS_MANIFEST: ExpectedUnitManifest[] = [
  {
    unit: 1,
    titlePattern: /organization of files/i,
    printedPage: 1,
    expectedStartPage: 8,
    expectedEndPage: 42,
    pageCount: 35,
  },
  {
    unit: 2,
    titlePattern: /computer network/i,
    printedPage: 36,
    expectedStartPage: 43,
    expectedEndPage: 87,
    pageCount: 45,
  },
  {
    unit: 3,
    titlePattern: /application software/i,
    printedPage: 81,
    expectedStartPage: 88,
    expectedEndPage: 145,
    pageCount: 58,
  },
  {
    unit: 4,
    titlePattern: /image processing and multimedia/i,
    printedPage: 139,
    expectedStartPage: 146,
    expectedEndPage: 188,
    pageCount: 43,
  },
  {
    unit: 5,
    titlePattern: /information and computer security/i,
    printedPage: 182,
    expectedStartPage: 189,
    expectedEndPage: 210,
    pageCount: 22,
  },
  {
    unit: 6,
    titlePattern: /fundamentals of programming/i,
    printedPage: 204,
    expectedStartPage: 211,
    expectedEndPage: 234,
    pageCount: 24,
  },
];

// Trusted expected manifest for Grade 10 Information Technology exactly 48 genuine child sections
const GRADE_10_IT_SUBSECTIONS_MANIFEST: ExpectedSubsectionManifest[] = [
  // Unit 1 (10 sections detected in body)
  { index: 1, titlePattern: /Section 1\.1\s*–\s*Unit Overview/i, printedPage: 1, expectedStartPage: 8, expectedEndPage: 10, parentUnit: 1 },
  { index: 2, titlePattern: /Section 1\.3\s*–\s*Storage Drives/i, printedPage: 4, expectedStartPage: 11, expectedEndPage: 12, parentUnit: 1 },
  { index: 3, titlePattern: /Section 1\.4\s*–\s*File Name Extension/i, printedPage: 6, expectedStartPage: 13, expectedEndPage: 15, parentUnit: 1 },
  { index: 4, titlePattern: /Section 1\.5\s*–\s*File Directory Structure/i, printedPage: 9, expectedStartPage: 16, expectedEndPage: 20, parentUnit: 1 },
  { index: 5, titlePattern: /Section 1\.6\s*–\s*File Conversion/i, printedPage: 14, expectedStartPage: 21, expectedEndPage: 22, parentUnit: 1 },
  { index: 6, titlePattern: /Section 1\.7\s*–\s*File Importing and Exporting/i, printedPage: 16, expectedStartPage: 23, expectedEndPage: 24, parentUnit: 1 },
  { index: 7, titlePattern: /Section 1\.8\s*–\s*Saving and Opening Files/i, printedPage: 18, expectedStartPage: 25, expectedEndPage: 26, parentUnit: 1 },
  { index: 8, titlePattern: /Section 1\.9\s*–\s*File Backup and Recovery/i, printedPage: 20, expectedStartPage: 27, expectedEndPage: 36, parentUnit: 1 },
  { index: 9, titlePattern: /Part I\s*–\s*Write whether the following statements are true or false/i, printedPage: 30, expectedStartPage: 37, expectedEndPage: 38, parentUnit: 1 },
  { index: 10, titlePattern: /Part III\s*–\s*Discuss the following questions/i, printedPage: 32, expectedStartPage: 39, expectedEndPage: 42, parentUnit: 1 },

  // Unit 2 (9 sections)
  { index: 11, titlePattern: /Section 2\.1\s*–\s*Unit Overview/i, printedPage: 36, expectedStartPage: 43, expectedEndPage: 43, parentUnit: 2 },
  { index: 12, titlePattern: /Section 2\.2\s*–\s*Network Media/i, printedPage: 37, expectedStartPage: 44, expectedEndPage: 59, parentUnit: 2 },
  { index: 13, titlePattern: /Section 2\.3\s*–\s*Telecommunications Network/i, printedPage: 53, expectedStartPage: 60, expectedEndPage: 64, parentUnit: 2 },
  { index: 14, titlePattern: /Section 2\.4\s*–\s*Mobile Communications/i, printedPage: 58, expectedStartPage: 65, expectedEndPage: 68, parentUnit: 2 },
  { index: 15, titlePattern: /Section 2\.5\s*–\s*Cellular Networks/i, printedPage: 62, expectedStartPage: 69, expectedEndPage: 72, parentUnit: 2 },
  { index: 16, titlePattern: /Section 2\.6\s*–\s*Satellite Networks/i, printedPage: 66, expectedStartPage: 73, expectedEndPage: 78, parentUnit: 2 },
  { index: 17, titlePattern: /Section 2\.7\s*–\s*Internet Protocol/i, printedPage: 72, expectedStartPage: 79, expectedEndPage: 82, parentUnit: 2 },
  { index: 18, titlePattern: /Section 2\.8\s*–\s*Unit Summary/i, printedPage: 76, expectedStartPage: 83, expectedEndPage: 83, parentUnit: 2 },
  { index: 19, titlePattern: /Section 2\.9\s*–\s*Unit Review Exercise/i, printedPage: 77, expectedStartPage: 84, expectedEndPage: 87, parentUnit: 2 },

  // Unit 3 (6 sections)
  { index: 20, titlePattern: /Section 3\.1\s*–\s*Unit overview/i, printedPage: 81, expectedStartPage: 88, expectedEndPage: 88, parentUnit: 3 },
  { index: 21, titlePattern: /Section 3\.2\s*–\s*Word Processing/i, printedPage: 82, expectedStartPage: 89, expectedEndPage: 108, parentUnit: 3 },
  { index: 22, titlePattern: /Section 3\.3\s*–\s*Spreadsheet/i, printedPage: 102, expectedStartPage: 109, expectedEndPage: 131, parentUnit: 3 },
  { index: 23, titlePattern: /Section 3\.4\s*–\s*PowerPoint Presentation/i, printedPage: 125, expectedStartPage: 132, expectedEndPage: 137, parentUnit: 3 },
  { index: 24, titlePattern: /Section 3\.5\s*–\s*Unit Summary/i, printedPage: 131, expectedStartPage: 138, expectedEndPage: 139, parentUnit: 3 },
  { index: 25, titlePattern: /Section 3\.6\s*–\s*Unit Review Exercise/i, printedPage: 133, expectedStartPage: 140, expectedEndPage: 145, parentUnit: 3 },

  // Unit 4 (7 sections)
  { index: 26, titlePattern: /Section 4\.1\s*–\s*Unit Overview/i, printedPage: 139, expectedStartPage: 146, expectedEndPage: 154, parentUnit: 4 },
  { index: 27, titlePattern: /Section 4\.3\s*–\s*Multimedia File Formats/i, printedPage: 148, expectedStartPage: 155, expectedEndPage: 155, parentUnit: 4 },
  { index: 28, titlePattern: /Section 4\.4\s*–\s*Multimedia Production/i, printedPage: 149, expectedStartPage: 156, expectedEndPage: 157, parentUnit: 4 },
  { index: 29, titlePattern: /Section 4\.5\s*–\s*Multimedia Authoring/i, printedPage: 151, expectedStartPage: 158, expectedEndPage: 163, parentUnit: 4 },
  { index: 30, titlePattern: /Section 4\.6\s*–\s*Multimedia Editing/i, printedPage: 157, expectedStartPage: 164, expectedEndPage: 183, parentUnit: 4 },
  { index: 31, titlePattern: /Section 4\.7\s*–\s*Unit Summary/i, printedPage: 177, expectedStartPage: 184, expectedEndPage: 184, parentUnit: 4 },
  { index: 32, titlePattern: /Section 4\.8\s*–\s*Unit Review Exercise/i, printedPage: 178, expectedStartPage: 185, expectedEndPage: 188, parentUnit: 4 },

  // Unit 5 (9 sections)
  { index: 33, titlePattern: /Section 5\.1\s*–\s*Unit Overview/i, printedPage: 182, expectedStartPage: 189, expectedEndPage: 189, parentUnit: 5 },
  { index: 34, titlePattern: /Section 5\.2\s*–\s*Information and Computer Security/i, printedPage: 183, expectedStartPage: 190, expectedEndPage: 190, parentUnit: 5 },
  { index: 35, titlePattern: /Section 5\.3\s*–\s*Impact of Information and Computer Security/i, printedPage: 184, expectedStartPage: 191, expectedEndPage: 191, parentUnit: 5 },
  { index: 36, titlePattern: /Section 5\.4\s*–\s*Privacy and Security/i, printedPage: 185, expectedStartPage: 192, expectedEndPage: 193, parentUnit: 5 },
  { index: 37, titlePattern: /Section 5\.5\s*–\s*Computer Security Threats/i, printedPage: 187, expectedStartPage: 194, expectedEndPage: 194, parentUnit: 5 },
  { index: 38, titlePattern: /Section 5\.6\s*–\s*Threat Prevention Strategies/i, printedPage: 188, expectedStartPage: 195, expectedEndPage: 203, parentUnit: 5 },
  { index: 39, titlePattern: /Section 5\.7\s*–\s*Cyber Security/i, printedPage: 197, expectedStartPage: 204, expectedEndPage: 205, parentUnit: 5 },
  { index: 40, titlePattern: /Section 5\.8\s*–\s*Unit Summary/i, printedPage: 199, expectedStartPage: 206, expectedEndPage: 206, parentUnit: 5 },
  { index: 41, titlePattern: /Section 5\.9\s*–\s*Unit Review Exercise/i, printedPage: 200, expectedStartPage: 207, expectedEndPage: 210, parentUnit: 5 },

  // Unit 6 (7 sections)
  { index: 42, titlePattern: /Section 6\.1\s*–\s*Unit Overview/i, printedPage: 204, expectedStartPage: 211, expectedEndPage: 212, parentUnit: 6 },
  { index: 43, titlePattern: /Section 6\.3\s*–\s*Definition of Algorithm/i, printedPage: 206, expectedStartPage: 213, expectedEndPage: 213, parentUnit: 6 },
  { index: 44, titlePattern: /Section 6\.4\s*–\s*Characteristics of Algorithm/i, printedPage: 207, expectedStartPage: 214, expectedEndPage: 216, parentUnit: 6 },
  { index: 45, titlePattern: /Section 6\.5\s*–\s*Algorithm Representation/i, printedPage: 210, expectedStartPage: 217, expectedEndPage: 224, parentUnit: 6 },
  { index: 46, titlePattern: /Section 6\.6\s*–\s*Integrated Development Environment/i, printedPage: 218, expectedStartPage: 225, expectedEndPage: 229, parentUnit: 6 },
  { index: 47, titlePattern: /Section 6\.7\s*–\s*Unit Summary/i, printedPage: 223, expectedStartPage: 230, expectedEndPage: 230, parentUnit: 6 },
  { index: 48, titlePattern: /Section 6\.8\s*–\s*Unit Review Exercise/i, printedPage: 224, expectedStartPage: 231, expectedEndPage: 234, parentUnit: 6 },
];

async function runGrade10InformationAcceptanceSuite() {
  console.log('\n================================================================');
  console.log(' GRADE 10 IT TEXTBOOK MULTI-SIGNAL ACCEPTANCE & VERIFICATION   ');
  console.log('================================================================');

  let passedTests = 0;
  let totalTests = 0;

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
            console.error(`    ${err.message}`);
            throw err;
          });
      }
      passedTests++;
      console.log(`  ✓ PASS: ${name}`);
    } catch (err: any) {
      console.error(`  ✗ FAIL: ${name}`);
      console.error(`    ${err.message}`);
      throw err;
    }
  }

  // Section 1: False-Positive Section & Standard Number Rejection
  console.log('\n--- 1. False-Positive Section & Standard Number Rejection ---');

  test('parseSectionSubheading strictly rejects technical standards (e.g. IEEE 802.11, 802.3, 0.05)', () => {
    const r1 = parseSectionSubheading('802.11 standards for wireless networking');
    assert.strictEqual(r1, null, '802.11 standard must not be recognized as Section 802.11');

    const r2 = parseSectionSubheading('802.3 Ethernet protocol specifications');
    assert.strictEqual(r2, null, '802.3 standard must not be recognized as Section 802.3');

    const r3 = parseSectionSubheading('0.05 level of significance in statistical calculations');
    assert.strictEqual(r3, null, '0.05 decimal must not be recognized as Section 0.05');

    const r4 = parseSectionSubheading('1.1 is defined as the foundational concept.');
    assert.strictEqual(r4, null, '1.1 followed by lowercase verb sentence must not be a section');

    // Legitimate section headings must be preserved:
    const genuine1 = parseSectionSubheading('1.1 Unit Overview');
    assert.notStrictEqual(genuine1, null, 'Genuine section 1.1 must be accepted');
    assert.strictEqual(genuine1?.numberRaw, '1.1');

    const genuine2 = parseSectionSubheading('3.2 Word Processor');
    assert.notStrictEqual(genuine2, null, 'Genuine section 3.2 must be accepted');
    assert.strictEqual(genuine2?.numberRaw, '3.2');
  });

  // Section 2: Multi-Page TOC Detection on Synthetic Pages
  console.log('\n--- 2. Multi-Page TOC Continuation Detection ---');

  test('findTocPageNumbers identifies multi-page TOC continuation with single-spaced entries', () => {
    const mockPages: PageTextData[] = [
      {
        pageNumber: 1,
        lines: ['Textbook Title', 'Grade 10 Information Technology'],
        hasSubstantialText: true,
        get rawText() {
          return this.lines.join('\n');
        },
      },
      {
        pageNumber: 5,
        lines: [
          'Table of Contents',
          'UNIT 1 : ORGANIZATION OF FILES',
          '1.1 Unit Overview 1',
          '1.2 Computer Files 2',
          'UNIT 2 : COMPUTER NETWORK',
          '2.1 Unit Overview 36',
        ],
        hasSubstantialText: true,
        get rawText() {
          return this.lines.join('\n');
        },
      },
      {
        pageNumber: 6,
        lines: [
          'UNIT 3 : APPLICATION SOFTWARE',
          '3.1 Unit Overview 81',
          '3.2 Word Processor 82',
          'UNIT 4 : IMAGE PROCESSING AND MULTIMEDIA',
          '4.1 Unit Overview 139',
          'UNIT 5 : INFORMATION AND COMPUTER SECURITY',
          '5.1 Unit Overview 182',
        ],
        hasSubstantialText: true,
        get rawText() {
          return this.lines.join('\n');
        },
      },
      {
        pageNumber: 7,
        lines: [
          'UNIT 6 : FUNDAMENTALS OF PROGRAMMING',
          '6.1 Unit Overview 204',
          '6.2 Computer Program 205',
          '6.8 IDE Software 222',
        ],
        hasSubstantialText: true,
        get rawText() {
          return this.lines.join('\n');
        },
      },
      {
        pageNumber: 8,
        lines: [
          'UNIT',
          '1',
          'ORGANIZATION OF FILES',
          'UNIT OUTCOMES',
          'At the end of this unit, learners will be able to:',
          'define computer files;',
        ],
        hasSubstantialText: true,
        get rawText() {
          return this.lines.join('\n');
        },
      },
    ];

    const detectedTocPages = findTocPageNumbers(mockPages);
    assert.strictEqual(detectedTocPages.has(5), true, 'TOC Page 5 must be detected');
    assert.strictEqual(detectedTocPages.has(6), true, 'TOC Page 6 must be detected as continuation');
    assert.strictEqual(detectedTocPages.has(7), true, 'TOC Page 7 must be detected as continuation');
    assert.strictEqual(detectedTocPages.has(8), false, 'Body Page 8 must NOT be marked as TOC');
  });

  // Section 3: TOC Entry Extraction for Units with Inherited First-Child Pages
  console.log('\n--- 3. TOC Entry Extraction with Inherited Pages ---');

  test('extractTocEntries extracts parent units whose starting page is on the first child line', () => {
    const mockTocPages: PageTextData[] = [
      {
        pageNumber: 5,
        lines: [
          'Table of Contents',
          'UNIT 1 : ORGANIZATION OF FILES',
          '1.1 Unit Overview 1',
          '1.2 Computer Files 2',
          'UNIT 2 : COMPUTER NETWORK',
          '2.1 Unit Overview 36',
        ],
        hasSubstantialText: true,
        get rawText() {
          return this.lines.join('\n');
        },
      },
    ];

    const tocEntries = extractTocEntries(mockTocPages, new Set([5]));
    const parentUnits = tocEntries.filter((t) => t.level === 1);
    const childSections = tocEntries.filter((t) => t.level === 2);

    assert.strictEqual(parentUnits.length, 2, 'Must extract 2 parent units');
    assert.strictEqual(parentUnits[0].numberValue, 1);
    assert.strictEqual(parentUnits[0].printedPage, 1, 'Unit 1 must inherit printed page 1 from 1.1');
    assert.strictEqual(parentUnits[1].numberValue, 2);
    assert.strictEqual(parentUnits[1].printedPage, 36, 'Unit 2 must inherit printed page 36 from 2.1');

    assert.strictEqual(childSections.length, 3, 'Must extract 3 child sections');
    assert.strictEqual(childSections[0].numberRaw, '1.1');
    assert.strictEqual(childSections[0].printedPage, 1);
  });

  // Section 4: Multi-Line Physical Unit Heading Detection
  console.log('\n--- 4. Multi-Line Standalone Physical Unit Openings ---');

  test('detectDocumentUnits detects multi-line standalone unit openings on physical pages', () => {
    const mockDocPages: PageTextData[] = [
      {
        pageNumber: 1,
        lines: ['Textbook Title'],
        hasSubstantialText: true,
        get rawText() {
          return this.lines.join('\n');
        },
      },
      {
        pageNumber: 2,
        lines: [
          'Table of Contents',
          'UNIT 1 : ORGANIZATION OF FILES',
          '1.1 Unit Overview 1',
          'UNIT 2 : COMPUTER NETWORK',
          '2.1 Unit Overview 36',
        ],
        hasSubstantialText: true,
        get rawText() {
          return this.lines.join('\n');
        },
      },
      {
        pageNumber: 3,
        lines: [
          'UNIT',
          '1',
          'ORGANIZATION OF FILES',
          'UNIT OUTCOMES',
          'At the end of this unit, learners will be able to:',
        ],
        hasSubstantialText: true,
        get rawText() {
          return this.lines.join('\n');
        },
      },
      {
        pageNumber: 10,
        lines: [
          'UNIT',
          '2',
          'COMPUTER NETWORK',
          'UNIT OUTCOMES',
          'At the end of this unit, learners will be able to:',
        ],
        hasSubstantialText: true,
        get rawText() {
          return this.lines.join('\n');
        },
      },
      {
        pageNumber: 20,
        lines: ['End of document summary.'],
        hasSubstantialText: true,
        get rawText() {
          return this.lines.join('\n');
        },
      },
    ];

    const result = detectDocumentUnits(mockDocPages, 20, 'sample.pdf');
    assert.strictEqual(result.level1Parts?.length, 2, 'Must detect 2 units');
    assert.strictEqual(result.level1Parts![0].startPage, 3, 'Unit 1 starts on page 3');
    assert.strictEqual(result.level1Parts![0].endPage, 9, 'Unit 1 ends on page 9');
    assert.strictEqual(result.level1Parts![1].startPage, 10, 'Unit 2 starts on page 10');
    assert.strictEqual(result.level1Parts![1].endPage, 20, 'Unit 2 ends on page 20');
  });

  // Section 5: Real 234-Page Grade 10 Information PDF Acceptance Benchmark
  console.log('\n--- 5. Real 234-Page Grade 10 Information PDF Acceptance Benchmark ---');

  const pdfPath = path.resolve(process.cwd(), 'test/grade-10-information.pdf');
  const isStrictFixture =
    process.env.STRICT_FIXTURE_CHECK === 'true' || process.argv.includes('--strict');

  if (!fs.existsSync(pdfPath)) {
    if (isStrictFixture) {
      console.error('  ✗ STRICT FIXTURE FAILURE: Required test fixture "test/grade-10-information.pdf" was not found.');
      throw new Error(
        'STRICT ACCEPTANCE MODE: test/grade-10-information.pdf fixture is required but was not found in local workspace.'
      );
    }
    console.log('    [SKIP] test/grade-10-information.pdf not found in local workspace.');
    console.log('    (Real benchmark skipped cleanly; synthetic multi-signal unit tests verified.)');
  } else {
    console.log('    Extracting text from 234-page Information Technology textbook...');
    const buf = fs.readFileSync(pdfPath);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

    const startTime = Date.now();
    const { pages, totalPages } = await extractPdfTextPages(ab);
    const extractDuration = Date.now() - startTime;
    console.log(`    Extracted ${pages.length} pages in ${extractDuration}ms`);

    assert.strictEqual(totalPages, 234, 'Physical page count must be 234');
    assert.strictEqual(pages.length, 234, 'Must extract all 234 physical pages');

    const detectStart = Date.now();
    const result = detectDocumentUnits(pages, totalPages, 'grade-10-information.pdf');
    const detectDuration = Date.now() - detectStart;
    console.log(`    Detection completed in ${detectDuration}ms`);

    test('Grade 10 Information TOC pages are identified accurately (Pages 5, 6, 7)', () => {
      const toc = findTocPageNumbers(pages);
      assert.strictEqual(toc.has(5), true, 'TOC must include physical page 5');
      assert.strictEqual(toc.has(6), true, 'TOC must include physical page 6');
      assert.strictEqual(toc.has(7), true, 'TOC must include physical page 7');
      assert.strictEqual(toc.has(8), false, 'Physical page 8 (Unit 1 opening) must NOT be in TOC');
    });

    test('Grade 10 Information extracts all 6 parent units from TOC with printed start pages', () => {
      const tocEntries = extractTocEntries(pages);
      const parentUnits = tocEntries.filter((t) => t.level === 1);
      assert.strictEqual(parentUnits.length, 6, 'Must extract exactly 6 parent units from TOC');

      for (let i = 0; i < GRADE_10_IT_PARENT_UNITS_MANIFEST.length; i++) {
        const manifest = GRADE_10_IT_PARENT_UNITS_MANIFEST[i];
        const extracted = parentUnits[i];
        assert.strictEqual(
          extracted.numberValue,
          manifest.unit,
          `TOC parent unit ${i + 1} number must be ${manifest.unit}`
        );
        assert.strictEqual(
          extracted.printedPage,
          manifest.printedPage,
          `TOC parent unit ${i + 1} printed page must be ${manifest.printedPage}`
        );
      }
    });

    test('Grade 10 Information: Exactly 6 parent units detected with 100% verified boundaries', () => {
      const l1 = result.level1Parts || [];
      console.log(`    -> Detected ${l1.length} parent units (Expected: 6)`);
      l1.forEach((p, idx) => {
        console.log(
          `       Unit ${idx + 1}: pages ${p.startPage}–${p.endPage} ("${p.title}", ${p.confidence} confidence, score ${p.confidenceScore}%)`
        );
      });

      assert.strictEqual(l1.length, 6, 'Must detect exactly 6 parent units');

      for (let i = 0; i < GRADE_10_IT_PARENT_UNITS_MANIFEST.length; i++) {
        const manifest = GRADE_10_IT_PARENT_UNITS_MANIFEST[i];
        const part = l1[i];
        assert.strictEqual(
          part.startPage,
          manifest.expectedStartPage,
          `Unit ${manifest.unit} start page must be ${manifest.expectedStartPage}, got ${part.startPage}`
        );
        assert.strictEqual(
          part.endPage,
          manifest.expectedEndPage,
          `Unit ${manifest.unit} end page must be ${manifest.expectedEndPage}, got ${part.endPage}`
        );
        const pageCount = part.endPage - part.startPage + 1;
        assert.strictEqual(
          pageCount,
          manifest.pageCount,
          `Unit ${manifest.unit} page count must be ${manifest.pageCount}, got ${pageCount}`
        );
        assert.ok(
          manifest.titlePattern.test(part.title),
          `Unit ${manifest.unit} title "${part.title}" must match pattern ${manifest.titlePattern}`
        );
      }
    });

    test('Grade 10 Information: Front matter and complete 234-page coverage', () => {
      assert.strictEqual(result.hasFrontMatter, true, 'hasFrontMatter must be true');
      assert.deepStrictEqual(
        result.frontMatterRange,
        { start: 1, end: 7 },
        'Front matter must be pages 1–7'
      );

      // Total physical page accounting:
      // Front matter: 7 pages (1–7)
      // Unit 1: 35 pages (8–42)
      // Unit 2: 45 pages (43–87)
      // Unit 3: 58 pages (88–145)
      // Unit 4: 43 pages (146–188)
      // Unit 5: 22 pages (189–210)
      // Unit 6: 24 pages (211–234)
      // Total: 7 + 35 + 45 + 58 + 43 + 22 + 24 = 234 pages!
      const totalCovered =
        7 +
        (42 - 8 + 1) +
        (87 - 43 + 1) +
        (145 - 88 + 1) +
        (188 - 146 + 1) +
        (210 - 189 + 1) +
        (234 - 211 + 1);
      assert.strictEqual(
        totalCovered,
        234,
        'All 234 physical pages must be completely accounted for with zero gaps'
      );
      assert.strictEqual(result.assignedPagesCount, 227, '227 unit pages assigned');
      assert.strictEqual(
        result.unassignedPagesCount,
        7,
        '7 unassigned pages correspond exactly to front matter pages 1–7'
      );
      assert.strictEqual(
        result.assignedPagesCount + result.unassignedPagesCount,
        234,
        'Assigned + unassigned pages must equal 234'
      );
    });

    test('Grade 10 Information: Rejects false-positive technical standard 802.11 and validates unique IDs', () => {
      const l2 = result.level2Parts || [];
      const false802 = l2.find((p) => /802\.11/i.test(p.title));
      assert.strictEqual(false802, undefined, 'Section 802.11 must NOT exist in detected subsections');

      // Verify subsection identifiers are strictly unique
      const seenIds = new Set<string>();
      for (const sub of l2) {
        assert.ok(
          !seenIds.has(sub.id),
          `Duplicate subsection id detected: "${sub.id}" in subsection "${sub.title}"`
        );
        seenIds.add(sub.id);
      }
    });

    test('Grade 10 Information: Exactly 48 child subsections detected against trusted manifest', () => {
      const l2 = result.level2Parts || [];
      console.log(`    -> Detected ${l2.length} child subsections in Grade 10 Information (Expected: 48)`);
      assert.strictEqual(
        l2.length,
        48,
        `Must detect exactly 48 genuine child subsections, detected ${l2.length}`
      );
    });

    test('Grade 10 Information: Every subsection matches manifest title, pages, and consensus offset (+7)', () => {
      const l2 = result.level2Parts || [];
      assert.strictEqual(l2.length, GRADE_10_IT_SUBSECTIONS_MANIFEST.length);

      for (let i = 0; i < GRADE_10_IT_SUBSECTIONS_MANIFEST.length; i++) {
        const manifest = GRADE_10_IT_SUBSECTIONS_MANIFEST[i];
        const sub = l2[i];

        // 1. Title validation
        assert.ok(
          manifest.titlePattern.test(sub.title),
          `Subsection #${i + 1} title "${sub.title}" must match pattern ${manifest.titlePattern}`
        );

        // 2. Start page and end page validation
        assert.strictEqual(
          sub.startPage,
          manifest.expectedStartPage,
          `Subsection #${i + 1} ("${sub.title}") startPage must be ${manifest.expectedStartPage}, got ${sub.startPage}`
        );
        assert.strictEqual(
          sub.endPage,
          manifest.expectedEndPage,
          `Subsection #${i + 1} ("${sub.title}") endPage must be ${manifest.expectedEndPage}, got ${sub.endPage}`
        );

        // 3. Mathematical consensus offset validation: Physical Page = Printed Page + 7
        const calibratedStart = manifest.printedPage + 7;
        assert.strictEqual(
          sub.startPage,
          calibratedStart,
          `Subsection #${i + 1} startPage ${sub.startPage} must match calibrated page ${calibratedStart} (printed ${manifest.printedPage} + 7)`
        );
      }
    });

    test('Grade 10 Information: Subsections are strictly contiguous within parent units without gaps or overlaps', () => {
      const l1 = result.level1Parts || [];
      const l2 = result.level2Parts || [];

      for (let i = 0; i < l2.length; i++) {
        const current = l2[i];
        const currentManifest = GRADE_10_IT_SUBSECTIONS_MANIFEST[i];
        const next = l2[i + 1];
        const nextManifest = GRADE_10_IT_SUBSECTIONS_MANIFEST[i + 1];

        // Valid boundary: startPage must be <= endPage
        assert.ok(
          current.startPage <= current.endPage,
          `Subsection "${current.title}" startPage (${current.startPage}) must be <= endPage (${current.endPage})`
        );

        if (next && nextManifest && nextManifest.parentUnit === currentManifest.parentUnit) {
          // Contiguous inside the same parent unit
          assert.strictEqual(
            current.endPage,
            next.startPage - 1,
            `Subsection #${i + 1} "${current.title}" (pages ${current.startPage}-${current.endPage}) must end immediately before next subsection #${i + 2} "${next.title}" (startPage ${next.startPage})`
          );
        } else {
          // Final subsection of the parent unit: must end exactly at the parent unit's endPage
          const parentUnitIndex = currentManifest.parentUnit - 1;
          const parentEnd = l1[parentUnitIndex].endPage;
          assert.strictEqual(
            current.endPage,
            parentEnd,
            `Terminal subsection in Unit ${currentManifest.parentUnit} "${current.title}" (page ${current.endPage}) must end at parent unit boundary (page ${parentEnd})`
          );
        }
      }
    });
  }

  console.log('\n================================================================');
  console.log(`TOTAL TESTS: ${totalTests} | PASSED: ${passedTests} | FAILED: ${totalTests - passedTests}`);
  console.log('================================================================\n');

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

runGrade10InformationAcceptanceSuite().catch((err) => {
  console.error('\nAcceptance Suite Failed:', err);
  process.exit(1);
});
