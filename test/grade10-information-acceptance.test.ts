import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { extractPdfTextPages } from '../src/lib/pdfReader';
import {
  findTocPageNumbers,
  extractTocEntries,
  detectDocumentUnits,
  parseSectionSubheading,
  isGenuineHeading,
} from '../src/lib/detector';
import { PageTextData } from '../src/types';

async function runGrade10InformationAcceptanceSuite() {
  console.log('\n================================================================');
  console.log(' GRADE 10 IT TEXTBOOK MULTI-SIGNAL ACCEPTANCE & VERIFICATION   ');
  console.log('================================================================');

  let passedTests = 0;
  let totalTests = 0;

  function test(name: string, fn: () => void) {
    totalTests++;
    try {
      fn();
      console.log(`  ✓ PASS: ${name}`);
      passedTests++;
    } catch (err: any) {
      console.error(`  ✗ FAIL: ${name}`);
      console.error(`    ${err.message}`);
      throw err;
    }
  }

  // Section 1: False-Positive Section & Standard Number Rejection
  console.log('\n--- 1. False-Positive Section & Standard Number Rejection ---');

  test('parseSectionSubheading strictly rejects technical standards (e.g. IEEE 802.11)', () => {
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
  console.log('\n--- 5. Real 234-Page Grade 10 Information PDF Acceptance ---');

  const pdfPath = path.resolve(process.cwd(), 'test/grade-10-information.pdf');
  if (fs.existsSync(pdfPath)) {
    console.log('    Extracting text from 234-page Information Technology textbook...');
    const buf = fs.readFileSync(pdfPath);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

    const startTime = Date.now();
    const { pages, totalPages } = await extractPdfTextPages(ab);
    const extractDuration = Date.now() - startTime;
    console.log(`    Extracted ${pages.length} pages in ${extractDuration}ms`);

    assert.strictEqual(totalPages, 234, 'Physical page count must be 234');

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

      assert.strictEqual(parentUnits[0].printedPage, 1, 'Unit 1 printed page is 1');
      assert.strictEqual(parentUnits[1].printedPage, 36, 'Unit 2 printed page is 36');
      assert.strictEqual(parentUnits[2].printedPage, 81, 'Unit 3 printed page is 81');
      assert.strictEqual(parentUnits[3].printedPage, 139, 'Unit 4 printed page is 139');
      assert.strictEqual(parentUnits[4].printedPage, 182, 'Unit 5 printed page is 182');
      assert.strictEqual(parentUnits[5].printedPage, 204, 'Unit 6 printed page is 204');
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

      // Unit 1: Organization of Files (pages 8–42, 35 pages)
      assert.strictEqual(l1[0].startPage, 8, 'Unit 1 start page must be 8');
      assert.strictEqual(l1[0].endPage, 42, 'Unit 1 end page must be 42');
      assert.ok(/organization of files/i.test(l1[0].title), 'Unit 1 title must match');

      // Unit 2: Computer Network (pages 43–87, 45 pages)
      assert.strictEqual(l1[1].startPage, 43, 'Unit 2 start page must be 43');
      assert.strictEqual(l1[1].endPage, 87, 'Unit 2 end page must be 87');
      assert.ok(/computer network/i.test(l1[1].title), 'Unit 2 title must match');

      // Unit 3: Application Software (pages 88–145, 58 pages)
      assert.strictEqual(l1[2].startPage, 88, 'Unit 3 start page must be 88');
      assert.strictEqual(l1[2].endPage, 145, 'Unit 3 end page must be 145');
      assert.ok(/application software/i.test(l1[2].title), 'Unit 3 title must match');

      // Unit 4: Image Processing and Multimedia (pages 146–188, 43 pages)
      assert.strictEqual(l1[3].startPage, 146, 'Unit 4 start page must be 146');
      assert.strictEqual(l1[3].endPage, 188, 'Unit 4 end page must be 188');
      assert.ok(/image processing/i.test(l1[3].title), 'Unit 4 title must match');

      // Unit 5: Information and Computer Security (pages 189–210, 22 pages)
      assert.strictEqual(l1[4].startPage, 189, 'Unit 5 start page must be 189');
      assert.strictEqual(l1[4].endPage, 210, 'Unit 5 end page must be 210');
      assert.ok(/security/i.test(l1[4].title), 'Unit 5 title must match');

      // Unit 6: Fundamentals of Programming (pages 211–234, 24 pages)
      assert.strictEqual(l1[5].startPage, 211, 'Unit 6 start page must be 211');
      assert.strictEqual(l1[5].endPage, 234, 'Unit 6 end page must be 234');
      assert.ok(/programming/i.test(l1[5].title), 'Unit 6 title must match');
    });

    test('Grade 10 Information: Front matter and complete 234-page coverage', () => {
      assert.strictEqual(result.hasFrontMatter, true, 'hasFrontMatter must be true');
      assert.deepStrictEqual(result.frontMatterRange, { start: 1, end: 7 }, 'Front matter must be pages 1–7');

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
      assert.strictEqual(totalCovered, 234, 'All 234 physical pages must be completely accounted for');
      assert.strictEqual(result.assignedPagesCount, 227, '227 unit pages assigned');
      assert.strictEqual(
        result.unassignedPagesCount,
        7,
        '7 unassigned pages correspond exactly to front matter pages 1–7'
      );
    });

    test('Grade 10 Information: Rejects false-positive section 802.11 from Level 2', () => {
      const l2 = result.level2Parts || [];
      const false802 = l2.find((p) => /802\.11/i.test(p.title));
      assert.strictEqual(false802, undefined, 'Section 802.11 must NOT exist in detected subsections');

      console.log(`    -> Detected ${l2.length} child subsections in Grade 10 Information`);
      assert.ok(l2.length >= 40, `Expected at least 40 genuine subsections, detected ${l2.length}`);
    });
  } else {
    console.log('    [SKIP] test/grade-10-information.pdf not found in local workspace.');
  }

  console.log('\n================================================================');
  console.log(`TOTAL TESTS: ${totalTests} | PASSED: ${passedTests} | FAILED: ${totalTests - passedTests}`);
  console.log('================================================================\n');
}

runGrade10InformationAcceptanceSuite().catch((err) => {
  console.error('\nAcceptance Suite Failed:', err);
  process.exit(1);
});
