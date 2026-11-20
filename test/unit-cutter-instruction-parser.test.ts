import assert from 'assert';

// Ensure offline test isolation
process.env.DOCUNEXA_TEST_ENV = 'true';

import {
  parseInstructionLocally,
  applyInstructionToParts,
  InstructionContext,
} from '../src/lib/instructionParser';
import { DetectedPart } from '../src/types';
import { POST as instructionParserRoute } from '../src/app/api/ai/instruction-parser/route';
import { NextRequest } from 'next/server';

console.log('================================================================');
console.log('  PDF UNIT CUTTER — INSTRUCTION PARSER ACCEPTANCE TEST SUITE    ');
console.log('================================================================\n');

async function runTests() {
  let passed = 0;
  let total = 0;

  async function test(name: string, fn: () => void | Promise<void>) {
    total++;
    try {
      await fn();
      console.log(`✓ [PASS] ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`✗ [FAIL] ${name}:`, err.message);
      throw err;
    }
  }

  const sampleParts: DetectedPart[] = [
    { id: '1', title: 'Unit 1: Foundations', startPage: 5, endPage: 25, filename: 'doc-unit1.pdf', confidence: 'High' },
    { id: '2', title: 'Unit 2: Biochemistry', startPage: 26, endPage: 55, filename: 'doc-unit2.pdf', confidence: 'High' },
    { id: '3', title: 'Unit 3: Genetics', startPage: 56, endPage: 90, filename: 'doc-unit3.pdf', confidence: 'High' },
    { id: '4', title: 'Unit 4: Ecology', startPage: 91, endPage: 120, filename: 'doc-unit4.pdf', confidence: 'High' },
  ];

  const defaultContext: InstructionContext = {
    totalPages: 120,
    detectedParts: sampleParts,
    hasFrontMatter: true,
    frontMatterRange: { start: 1, end: 4 },
  };

  // --- 1. LOCAL DETERMINISTIC PATTERN PARSING ---
  console.log('--- 1. LOCAL DETERMINISTIC PATTERN PARSING ---');

  await test('Parses discrete units list: "Extract Units 1 and 3"', () => {
    const res = parseInstructionLocally('Extract Units 1 and 3', defaultContext);
    assert.ok(res);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.mode, 'units');
    assert.strictEqual(res.targets.length, 2);
    assert.strictEqual(res.targets[0].unitNumber, 1);
    assert.strictEqual(res.targets[1].unitNumber, 3);
    assert.strictEqual(res.source, 'local_deterministic');
  });

  await test('Parses continuous unit range: "Extract Chapters 2 through 4"', () => {
    const res = parseInstructionLocally('Extract Chapters 2 through 4', defaultContext);
    assert.ok(res);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.mode, 'units');
    assert.strictEqual(res.targets.length, 3);
    assert.deepStrictEqual(res.targets.map((t) => t.unitNumber), [2, 3, 4]);
  });

  await test('Parses fixed chunking instruction: "Split this textbook into 15-page parts"', () => {
    const res = parseInstructionLocally('Split this textbook into 15-page parts', defaultContext);
    assert.ok(res);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.mode, 'chunks');
    assert.strictEqual(res.chunkSize, 15);
  });

  await test('Parses alternate chunking phrasing: "every 20 pages"', () => {
    const res = parseInstructionLocally('Split into chunks of every 20 pages', defaultContext);
    assert.ok(res);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.mode, 'chunks');
    assert.strictEqual(res.chunkSize, 20);
  });

  await test('Parses explicit page range: "Extract pages 20-80"', () => {
    const res = parseInstructionLocally('Extract pages 20-80', defaultContext);
    assert.ok(res);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.mode, 'ranges');
    assert.strictEqual(res.targets[0].start, 20);
    assert.strictEqual(res.targets[0].end, 80);
  });

  await test('Parses single page extraction: "Extract page 5"', () => {
    const res = parseInstructionLocally('Extract page 5', defaultContext);
    assert.ok(res);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.mode, 'ranges');
    assert.strictEqual(res.targets[0].start, 5);
    assert.strictEqual(res.targets[0].end, 5);
  });

  await test('Parses front-matter skipping: "Skip pages 1-8"', () => {
    const res = parseInstructionLocally('Skip pages 1-8', defaultContext);
    assert.ok(res);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.skipFrontMatter, true);
    assert.strictEqual(res.frontMatterRange?.start, 1);
    assert.strictEqual(res.frontMatterRange?.end, 8);
  });

  // --- 2. MULTILINGUAL INSTRUCTIONS (Amharic, Afaan Oromo, Tigrinya) ---
  console.log('\n--- 2. MULTILINGUAL LOCAL INSTRUCTION PARSING ---');

  await test('Amharic discrete units: "ምዕራፍ 1 እና 3 አውጣ"', () => {
    const res = parseInstructionLocally('ምዕራፍ 1 እና 3 አውጣ', defaultContext);
    assert.ok(res);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.mode, 'units');
    assert.deepStrictEqual(res.targets.map((t) => t.unitNumber), [1, 3]);
  });

  await test('Amharic unit range: "ምዕራፍ 2 እስከ 4"', () => {
    const res = parseInstructionLocally('ምዕራፍ 2 እስከ 4', defaultContext);
    assert.ok(res);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.mode, 'units');
    assert.deepStrictEqual(res.targets.map((t) => t.unitNumber), [2, 3, 4]);
  });

  await test('Afaan Oromo discrete units: "Boqonnaa 1 fi 3 baasi"', () => {
    const res = parseInstructionLocally('Boqonnaa 1 fi 3 baasi', defaultContext);
    assert.ok(res);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.mode, 'units');
    assert.deepStrictEqual(res.targets.map((t) => t.unitNumber), [1, 3]);
  });

  await test('Afaan Oromo unit range: "Boqonnaa 2 hanga 4"', () => {
    const res = parseInstructionLocally('Boqonnaa 2 hanga 4', defaultContext);
    assert.ok(res);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.mode, 'units');
    assert.deepStrictEqual(res.targets.map((t) => t.unitNumber), [2, 3, 4]);
  });

  await test('Tigrinya discrete units: "ምዕራፍ 1ን 3ን ኣውጽእ"', () => {
    const res = parseInstructionLocally('ምዕራፍ 1ን 3ን ኣውጽእ', defaultContext);
    assert.ok(res);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.mode, 'units');
    assert.deepStrictEqual(res.targets.map((t) => t.unitNumber), [1, 3]);
  });

  await test('Tigrinya unit range: "ምዕራፍ 2 ክሳብ 4"', () => {
    const res = parseInstructionLocally('ምዕራፍ 2 ክሳብ 4', defaultContext);
    assert.ok(res);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.mode, 'units');
    assert.deepStrictEqual(res.targets.map((t) => t.unitNumber), [2, 3, 4]);
  });

  // --- 3. ERROR, AMBIGUITY, AND CONTRADICTION REJECTION ---
  console.log('\n--- 3. ERROR, AMBIGUITY, AND CONTRADICTION REJECTION ---');

  await test('Rejects empty instruction with helpful clarification request', () => {
    const res = parseInstructionLocally('   ', defaultContext);
    assert.ok(res);
    assert.strictEqual(res.success, false);
    assert.ok(res.clarificationNeeded);
  });

  await test('Rejects inverted unit range: "Chapters 5 to 2"', () => {
    const res = parseInstructionLocally('Chapters 5 to 2', defaultContext);
    assert.ok(res);
    assert.strictEqual(res.success, false);
    assert.ok(res.error?.includes('greater than end unit'));
  });

  await test('Rejects inverted page range: "Extract pages 80 to 20"', () => {
    const res = parseInstructionLocally('Extract pages 80 to 20', defaultContext);
    assert.ok(res);
    assert.strictEqual(res.success, false);
    assert.ok(res.error?.includes('greater than end page'));
  });

  await test('Rejects out-of-bounds page range: "Extract pages 50 to 200" on a 120-page document', () => {
    const res = parseInstructionLocally('Extract pages 50 to 200', defaultContext);
    assert.ok(res);
    assert.strictEqual(res.success, false);
    assert.ok(res.error?.includes('exceeds total document pages'));
  });

  await test('Rejects contradictory instruction: "Extract all pages and skip all pages"', () => {
    const res = parseInstructionLocally('Extract all pages and skip all pages', defaultContext);
    assert.ok(res);
    assert.strictEqual(res.success, false);
    assert.ok(res.error?.includes('Contradictory instruction') || res.error?.includes('Cannot simultaneously'));
  });

  // --- 4. APPLYING PARSED RESULTS TO PARTS TABLE ---
  console.log('\n--- 4. APPLYING PARSED RESULTS TO PARTS TABLE ---');

  await test('applyInstructionToParts filters detected units accurately in units mode', () => {
    const parsed = parseInstructionLocally('Extract Units 1 and 3', defaultContext)!;
    const applied = applyInstructionToParts(parsed, sampleParts, 120, 'Biology');
    assert.strictEqual(applied.parts.length, 2);
    assert.strictEqual(applied.parts[0].title, 'Unit 1: Foundations');
    assert.strictEqual(applied.parts[1].title, 'Unit 3: Genetics');
  });

  await test('applyInstructionToParts generates fixed chunks correctly in chunks mode', () => {
    const parsed = parseInstructionLocally('Split into chunks of 30 pages', defaultContext)!;
    const applied = applyInstructionToParts(parsed, sampleParts, 120, 'Biology');
    assert.strictEqual(applied.parts.length, 4);
    assert.strictEqual(applied.parts[0].startPage, 1);
    assert.strictEqual(applied.parts[0].endPage, 30);
    assert.strictEqual(applied.parts[3].startPage, 91);
    assert.strictEqual(applied.parts[3].endPage, 120);
  });

  await test('applyInstructionToParts constructs explicit range parts in ranges mode', () => {
    const parsed = parseInstructionLocally('Extract pages 20-80', defaultContext)!;
    const applied = applyInstructionToParts(parsed, sampleParts, 120, 'Biology');
    assert.strictEqual(applied.parts.length, 1);
    assert.strictEqual(applied.parts[0].startPage, 20);
    assert.strictEqual(applied.parts[0].endPage, 80);
    assert.ok(applied.parts[0].filename.includes('Pages 20-80.pdf'));
  });

  await test('applyInstructionToParts excludes front-matter range cleanly', () => {
    const parsed = parseInstructionLocally('Skip pages 1-10', defaultContext)!;
    const applied = applyInstructionToParts(parsed, sampleParts, 120, 'Biology');
    // Unit 1 started at page 5, now adjusted to start at page 11
    assert.strictEqual(applied.parts[0].startPage, 11);
    assert.strictEqual(applied.parts[0].endPage, 25);
  });

  // --- 5. SERVER API ROUTE & PRIVACY VALIDATION ---
  console.log('\n--- 5. SERVER API ROUTE & PRIVACY VALIDATION ---');

  await test('POST /api/ai/instruction-parser rejects payloads containing binary PDF signatures', async () => {
    const req = new NextRequest('http://localhost:3000/api/ai/instruction-parser', {
      method: 'POST',
      body: JSON.stringify({ instruction: '%PDF-1.7 payload attack' }),
    });
    const res = await instructionParserRoute(req);
    const data = await res.json();
    assert.strictEqual(res.status, 400);
    assert.strictEqual(data.error, 'PRIVACY_VIOLATION');
  });

  await test('POST /api/ai/instruction-parser rejects instructions exceeding length limit', async () => {
    const req = new NextRequest('http://localhost:3000/api/ai/instruction-parser', {
      method: 'POST',
      body: JSON.stringify({ instruction: 'A'.repeat(550) }),
    });
    const res = await instructionParserRoute(req);
    const data = await res.json();
    assert.strictEqual(res.status, 400);
    assert.strictEqual(data.error, 'INSTRUCTION_TOO_LONG');
  });

  await test('POST /api/ai/instruction-parser enforces DOCUNEXA_KILL_SWITCH_AI fail-closed', async () => {
    process.env.DOCUNEXA_KILL_SWITCH_AI = 'true';
    const req = new NextRequest('http://localhost:3000/api/ai/instruction-parser', {
      method: 'POST',
      body: JSON.stringify({ instruction: 'Extract chapters 1 to 3' }),
    });
    const res = await instructionParserRoute(req);
    const data = await res.json();
    delete process.env.DOCUNEXA_KILL_SWITCH_AI;

    assert.strictEqual(res.status, 503);
    assert.strictEqual(data.error, 'AI_KILL_SWITCH_ACTIVE');
  });

  console.log(`\n================================================================`);
  console.log(`RESULT: ${passed} / ${total} tests passed successfully.`);
  console.log(`================================================================\n`);
}

runTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
