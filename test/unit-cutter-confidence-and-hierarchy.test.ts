/**
 * Test Suite: Calibrated Confidence Scoring (0 - 100) & Hierarchy Levels (1 vs 2)
 */

import assert from 'node:assert';
import { calculatePartConfidence, detectDocumentUnits } from '../src/lib/detector';
import { PageTextData } from '../src/types';

async function runTests() {
  console.log('=== CALIBRATED CONFIDENCE SCORING & HIERARCHY TEST SUITE ===\n');

  // 1. Scoring Factors Verification
  console.log('--- 1. CONFIDENCE SCORING FACTORS (0 - 100) ---');

  // Case A: Ideal Unit (Prominent heading + In TOC + Sequential + 25 pages)
  const idealPart = calculatePartConfidence(
    {
      numberValue: 2,
      startPage: 25,
      endPage: 50,
      source: 'heading',
      confidence: 'High',
      originalHeading: 'UNIT 2: CELL METABOLISM',
    },
    1, // prev unit is 1
    true, // hasToc
    true // inToc
  );
  assert.strictEqual(idealPart.score, 100, 'Ideal unit should score 100/100');
  assert.strictEqual(idealPart.level, 'High');
  assert.strictEqual(idealPart.factors.headingProminence, 25);
  assert.strictEqual(idealPart.factors.tocMatch, 25);
  assert.strictEqual(idealPart.factors.sequentialAlignment, 25);
  assert.strictEqual(idealPart.factors.reasonableLength, 25);
  assert.strictEqual(idealPart.factors.explanation, undefined);
  console.log('✓ PASS: Ideal unit scores 100/100 High confidence');

  // Case B: Heading found in body, but missing from TOC
  const missingTocPart = calculatePartConfidence(
    {
      numberValue: 3,
      startPage: 51,
      endPage: 75,
      source: 'heading',
      confidence: 'High',
      originalHeading: 'UNIT 3: GENETICS',
    },
    2, // sequential
    true, // doc has TOC
    false // NOT in TOC
  );
  assert.strictEqual(missingTocPart.factors.tocMatch, 0);
  assert.strictEqual(missingTocPart.score, 75);
  assert.ok(missingTocPart.factors.explanation?.includes('missing from Table of Contents'));
  console.log('✓ PASS: Heading missing from TOC drops 25 points and flags diagnostic');

  // Case C: Single page unit + non-sequential numbering (< 60% warning flag)
  const lowConfidencePart = calculatePartConfidence(
    {
      numberValue: 7, // jumped from 3 to 7
      startPage: 80,
      endPage: 80, // single page
      source: 'heading',
      confidence: 'Medium',
      originalHeading: 'UNIT 7: SUMMARY',
    },
    3,
    true,
    false // not in TOC
  );
  // Prominence: 20, TOC: 0, Seq: 10, Length: 5 -> 35
  assert.strictEqual(lowConfidencePart.score < 60, true);
  assert.strictEqual(lowConfidencePart.level, 'Low');
  assert.ok(lowConfidencePart.factors.explanation?.includes('Single-page unit'));
  assert.ok(lowConfidencePart.factors.explanation?.includes('Gap in numbering'));
  console.log(`✓ PASS: Low confidence unit scores ${lowConfidencePart.score}/100 (< 60%) with diagnostic warnings`);

  // Case D: Neutral TOC baseline when document has no TOC
  const noTocDocPart = calculatePartConfidence(
    {
      numberValue: 1,
      startPage: 1,
      endPage: 20,
      source: 'heading',
      confidence: 'High',
      originalHeading: 'CHAPTER 1: INTRODUCTION',
    },
    null,
    false, // no TOC in document
    false
  );
  assert.strictEqual(noTocDocPart.factors.tocMatch, 15, 'Neutral baseline for documents without TOC should be 15');
  assert.strictEqual(noTocDocPart.score, 90);
  console.log('✓ PASS: Documents without TOC receive neutral baseline (15 pts)');

  // 2. Hierarchy Levels (Level 1 Chapters vs Level 2 Sections)
  console.log('\n--- 2. HIERARCHY LEVEL DETECTION (LEVEL 1 vs LEVEL 2) ---');

  const mockPages: PageTextData[] = [
    {
      pageNumber: 1,
      rawText: 'TABLE OF CONTENTS\nUnit 1: Plant Biology ........... 5\nSection 1.1 Photosynthesis .... 7\nSection 1.2 Respiration ....... 15\nUnit 2: Animal Biology ......... 25\nSection 2.1 Anatomy ........... 28',
      lines: [
        'TABLE OF CONTENTS',
        'Unit 1: Plant Biology ........... 5',
        'Section 1.1 Photosynthesis .... 7',
        'Section 1.2 Respiration ....... 15',
        'Unit 2: Animal Biology ......... 25',
        'Section 2.1 Anatomy ........... 28',
      ],
      hasSubstantialText: true,
    },
    {
      pageNumber: 5,
      rawText: 'UNIT 1: PLANT BIOLOGY\nIntroduction to plant cellular structures.',
      lines: ['UNIT 1: PLANT BIOLOGY', 'Introduction to plant cellular structures.'],
      hasSubstantialText: true,
    },
    {
      pageNumber: 7,
      rawText: 'Section 1.1 Photosynthesis\nLight reactions occur in the thylakoid.',
      lines: ['Section 1.1 Photosynthesis', 'Light reactions occur in the thylakoid.'],
      hasSubstantialText: true,
    },
    {
      pageNumber: 15,
      rawText: 'Section 1.2 Respiration\nGlycolysis occurs in the cytoplasm.',
      lines: ['Section 1.2 Respiration', 'Glycolysis occurs in the cytoplasm.'],
      hasSubstantialText: true,
    },
    {
      pageNumber: 25,
      rawText: 'UNIT 2: ANIMAL BIOLOGY\nIntroduction to animal organ systems.',
      lines: ['UNIT 2: ANIMAL BIOLOGY', 'Introduction to animal organ systems.'],
      hasSubstantialText: true,
    },
    {
      pageNumber: 28,
      rawText: 'Section 2.1 Anatomy\nSkeletal and muscular systems.',
      lines: ['Section 2.1 Anatomy', 'Skeletal and muscular systems.'],
      hasSubstantialText: true,
    },
  ];

  const result = detectDocumentUnits(mockPages, 40, 'Biology_Grade_10.pdf');

  // Verify Level 1 Parts
  assert.ok(result.level1Parts, 'Should produce level1Parts');
  assert.strictEqual(result.level1Parts.length, 2, 'Should detect 2 Level 1 units');
  assert.strictEqual(result.level1Parts[0].startPage, 5);
  assert.strictEqual(result.level1Parts[0].endPage, 24);
  assert.strictEqual(result.level1Parts[1].startPage, 25);
  assert.strictEqual(result.level1Parts[1].endPage, 40);
  assert.ok(result.level1Parts[0].confidenceScore! >= 80);
  console.log(`✓ PASS: Level 1 generated ${result.level1Parts.length} units with calibrated scores: ${result.level1Parts.map(p => p.confidenceScore).join(', ')}`);

  // Verify Level 2 Parts
  assert.ok(result.level2Parts, 'Should produce level2Parts');
  assert.strictEqual(result.level2Parts.length, 3, 'Should detect 3 Level 2 sections');
  assert.strictEqual(result.level2Parts[0].startPage, 7);
  assert.strictEqual(result.level2Parts[1].startPage, 15);
  assert.strictEqual(result.level2Parts[2].startPage, 28);
  console.log(`✓ PASS: Level 2 generated ${result.level2Parts.length} sections`);

  // Verify overall confidence score
  assert.ok(typeof result.overallConfidenceScore === 'number');
  assert.ok(result.overallConfidenceScore >= 80);
  console.log(`✓ PASS: Overall calibrated confidence score: ${result.overallConfidenceScore}%`);

  console.log('\n================================');
  console.log('ALL CONFIDENCE & HIERARCHY TESTS PASSED (100%)');
  console.log('================================\n');
}

runTests().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
