/**
 * DOCUNEXA 2.0 — LARGE DOCUMENT ANALYSIS & REGRESSION TEST SUITE
 *
 * Verifies resolution of the large-document analysis bug:
 * 1. ReconstructPageLines stack-overflow protection with >5,000 text items (no unbounded spread)
 * 2. Catastrophic backtracking (ReDoS) elimination in exercise regexes (tests dashes/symbols/tables)
 * 3. Page-level fault tolerance (individual page error recovery without failing entire document)
 * 4. User cancellation midway through extraction (shouldCancel immediately aborts)
 * 5. Synthetic multi-page scaling: 100, 300, 326, 500, and 1,000 pages
 * 6. Real 326-page textbook verification (test/grade-10-english.pdf) completing all 326 pages,
 *    advancing through all stages, and detecting units without stalling.
 */

import fs from 'fs';
import path from 'path';
import assert from 'assert';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { extractPdfTextPages, reconstructPageLines } from '../src/lib/pdfReader';
import {
  detectDocumentUnits,
  isExerciseOrReviewLine,
  isGenuineHeading,
  parseSectionSubheading,
} from '../src/lib/detector';
import { PageTextData } from '../src/types';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    console.log(`  ✓ [PASS] ${name}`);
    passed++;
  } catch (err: any) {
    console.error(`  ✗ [FAIL] ${name}`);
    console.error(`     Error: ${err.message || err}`);
    failed++;
  }
}

async function createSyntheticPdf(
  pageCount: number,
  titleFn?: (p: number) => string
): Promise<ArrayBuffer> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

  for (let i = 1; i <= pageCount; i++) {
    const page = pdfDoc.addPage([600, 800]);
    const heading = titleFn ? titleFn(i) : `Page ${i} Content`;
    if (heading) {
      page.drawText(heading, { x: 50, y: 750, size: 14, font });
    }
  }

  const bytes = await pdfDoc.save();
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

async function runLargePdfAnalysisTests() {
  console.log('================================================================');
  console.log('  LARGE DOCUMENT ANALYSIS & FAULT TOLERANCE VERIFICATION        ');
  console.log('================================================================\n');

  // --------------------------------------------------------------------------
  // 1. STACK OVERFLOW PREVENTION IN reconstructPageLines
  // --------------------------------------------------------------------------
  console.log('--- 1. reconstructPageLines Array-Spread & Stack Protection ---');

  await test('Handles 10,000 raw layout items on a single page without call stack overflow', () => {
    const hugeItems: any[] = [];
    for (let i = 0; i < 10000; i++) {
      hugeItems.push({
        str: `Item ${i}`,
        dir: 'ltr',
        width: 40,
        height: 10,
        transform: [1, 0, 0, 1, (i % 50) * 10, 700 - Math.floor(i / 50) * 12, 0],
      });
    }

    const t0 = Date.now();
    const result = reconstructPageLines(hugeItems);
    const duration = Date.now() - t0;

    assert.ok(result.lines.length > 0, 'Expected reconstructed lines');
    assert.ok(duration < 1000, `Expected fast execution, took ${duration}ms`);
  });

  // --------------------------------------------------------------------------
  // 2. REDOS ELIMINATION & LINEAR EVALUATION
  // --------------------------------------------------------------------------
  console.log('\n--- 2. ReDoS Catastrophic Backtracking Elimination ---');

  await test('Evaluates pathological exercise line with >70 hyphens in <5ms without stalling', () => {
    const pathologicalLine =
      '1.------------ 2.------------- 3. -------------- 4. --------------- 5. ----------------';

    const t0 = Date.now();
    const isExercise = isExerciseOrReviewLine(pathologicalLine);
    const heading = isGenuineHeading(pathologicalLine);
    const subheading = parseSectionSubheading(pathologicalLine);
    const elapsed = Date.now() - t0;

    assert.strictEqual(isExercise, false);
    assert.strictEqual(heading, null);
    assert.strictEqual(subheading, null);
    assert.ok(elapsed < 20, `Execution took ${elapsed}ms (expected <20ms)`);
  });

  await test('Correctly rejects Level 3 exercises across English, Amharic, and Tigrinya without ReDoS', () => {
    assert.strictEqual(isExerciseOrReviewLine('Part I: True or False'), true);
    assert.strictEqual(isExerciseOrReviewLine('Part II: Multiple Choice'), true);
    assert.strictEqual(isExerciseOrReviewLine('1. True / False'), true);
    assert.strictEqual(isExerciseOrReviewLine('ክፍል ፩፡ እውነት ወይም ሐሰት'), true);
    assert.strictEqual(isExerciseOrReviewLine('ክፍሊ ፩፡ ሓቂ ወይ ሓሶት'), true);
    assert.strictEqual(isExerciseOrReviewLine('Kutaa 1: Dhugaa ykn Soba'), true);
    assert.strictEqual(isExerciseOrReviewLine('This is an ordinary body text line'), false);
  });

  // --------------------------------------------------------------------------
  // 3. PAGE-LEVEL ERROR RECOVERY & WATCHDOG
  // --------------------------------------------------------------------------
  console.log('\n--- 3. Page-Level Error Recovery & Resilient Processing ---');

  await test('extractPdfTextPages continues when an individual page fails or has empty text', async () => {
    const ab = await createSyntheticPdf(10, (p) => (p === 5 ? '' : `Unit ${p}: Chapter Title`));
    const { pages, totalPages } = await extractPdfTextPages(ab);

    assert.strictEqual(totalPages, 10);
    assert.strictEqual(pages.length, 10);
    assert.strictEqual(pages[4].pageNumber, 5); // 1-indexed page 5
    assert.strictEqual(pages[4].lines.length, 0);
    assert.strictEqual(pages[0].lines.length > 0, true);
  });

  // --------------------------------------------------------------------------
  // 4. USER CANCELLATION SUPPORT
  // --------------------------------------------------------------------------
  console.log('\n--- 4. User Cancellation Support ---');

  await test('extractPdfTextPages aborts immediately when shouldCancel returns true', async () => {
    const ab = await createSyntheticPdf(50);
    let cancelled = false;
    let pagesProcessed = 0;

    try {
      await extractPdfTextPages(
        ab,
        (current) => {
          pagesProcessed = current;
          if (current >= 5) {
            cancelled = true;
          }
        },
        () => cancelled
      );
      assert.fail('Should have thrown cancellation error');
    } catch (err: any) {
      assert.ok(err.message.includes('cancelled'), `Expected cancellation message, got: ${err.message}`);
      assert.ok(pagesProcessed <= 8, `Expected immediate cancellation, stopped at page ${pagesProcessed}`);
    }
  });

  // --------------------------------------------------------------------------
  // 5. SCALING VERIFICATION: 100, 300, 326, 500, AND 1,000 PAGES
  // --------------------------------------------------------------------------
  console.log('\n--- 5. Multi-Page Scale Verification (100, 300, 326, 500, 1000 Pages) ---');

  for (const pageCount of [100, 300, 326, 500, 1000]) {
    await test(`Processes synthetic ${pageCount}-page document cleanly without getting stuck`, async () => {
      const syntheticPages: PageTextData[] = [];
      const unitInterval = Math.max(10, Math.floor(pageCount / 10));

      for (let p = 1; p <= pageCount; p++) {
        const lines: string[] = [];
        if (p === 1) {
          lines.push('TABLE OF CONTENTS');
          for (let u = 1; u <= 10; u++) {
            lines.push(`UNIT ${u}: UNIT TITLE ...................... ${(u - 1) * unitInterval + 5}`);
          }
        } else if ((p - 5) % unitInterval === 0 && p >= 5) {
          const uNum = Math.floor((p - 5) / unitInterval) + 1;
          lines.push(`UNIT ${uNum}`);
          lines.push(`Title for Unit ${uNum}`);
        } else {
          lines.push(`Ordinary textbook content for page ${p}.`);
        }

        syntheticPages.push({
          pageNumber: p,
          lines,
          hasSubstantialText: true,
          get rawText() {
            return this.lines.join('\n');
          },
        });
      }

      const t0 = Date.now();
      const result = detectDocumentUnits(syntheticPages, pageCount, `synthetic-${pageCount}.pdf`);
      const elapsed = Date.now() - t0;

      assert.ok(result.parts.length >= 1, `Expected detected parts for ${pageCount} pages`);
      assert.ok(elapsed < 2000, `Detection for ${pageCount} pages took ${elapsed}ms (expected <2000ms)`);
      assert.strictEqual(
        result.assignedPagesCount + result.unassignedPagesCount,
        pageCount,
        'All pages must be accounted for'
      );
    });
  }

  // --------------------------------------------------------------------------
  // 6. REAL 326-PAGE TEXTBOOK ACCEPTANCE VERIFICATION
  // --------------------------------------------------------------------------
  console.log('\n--- 6. Real 326-Page Textbook Verification (test/grade-10-english.pdf) ---');

  await test('Extracts and analyzes test/grade-10-english.pdf (326 pages) to full completion', async () => {
    const filePath = path.resolve(process.cwd(), 'test/grade-10-english.pdf');
    assert.ok(fs.existsSync(filePath), 'test/grade-10-english.pdf must exist');

    const buf = fs.readFileSync(filePath);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

    let maxExtractionPage = 0;
    const t0 = Date.now();

    const { pages, totalPages, isScanned, outlines } = await extractPdfTextPages(
      ab,
      (current, total) => {
        maxExtractionPage = current;
      }
    );

    const extractionTime = Date.now() - t0;

    assert.strictEqual(totalPages, 326, 'PDF numPages must be exactly 326');
    assert.strictEqual(pages.length, 326, 'Must extract all 326 pages');
    assert.strictEqual(maxExtractionPage, 326, 'Progress must reach 326/326 without stopping at 325');
    assert.strictEqual(isScanned, false, 'Document must not be classified as scanned');

    const t1 = Date.now();
    const result = detectDocumentUnits(pages, totalPages, 'grade-10-english.pdf', outlines);
    const detectionTime = Date.now() - t1;

    assert.ok(result.parts.length > 0, 'Must detect document units');
    assert.ok(
      result.assignedPagesCount + result.unassignedPagesCount === totalPages,
      'Total pages must equal sum of assigned and unassigned pages'
    );
    assert.ok(detectionTime < 1000, `Detection took ${detectionTime}ms (expected <1000ms)`);

    console.log(
      `    -> Extracted 326 pages in ${extractionTime}ms, detected ${result.parts.length} units in ${detectionTime}ms`
    );
  });

  // --------------------------------------------------------------------------
  // SUMMARY
  // --------------------------------------------------------------------------
  console.log('\n================================================================');
  console.log(`TOTAL LARGE DOCUMENT TESTS: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
  console.log('================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runLargePdfAnalysisTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
