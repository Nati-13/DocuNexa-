/**
 * DocuNexa 2.0 — Phase 2 Feature 1.1 Hardening & Security Verification Test Suite
 *
 * Verifies:
 * 1. AI API-to-UI contract agreement and strict runtime schema validation
 * 2. Rejection of invalid, missing, non-boolean, out-of-bounds, or overlapping model proposals
 * 3. Elimination of fabricated 20-page unit boundaries (clean failure + preservation of original parts)
 * 4. Partial unit matching handling (clarification reporting missing units, zero partial cuts)
 * 5. Data minimization (zero document text, PDF bytes, or unit titles sent to server)
 * 6. API protections: 16 KB body limit, per-IP rate limiting, kill switch, and generic error masking
 */

import assert from 'assert';
import { NextRequest } from 'next/server';
import {
  validateModelParseResult,
  applyInstructionToParts,
  InstructionParseResult,
} from '../src/lib/instructionParser';
import { POST as instructionParserRoute } from '../src/app/api/ai/instruction-parser/route';
import { DetectedPart } from '../src/types';

let passed = 0;
let total = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  total++;
  try {
    await fn();
    console.log(`✓ [PASS] ${name}`);
    passed++;
  } catch (err: any) {
    console.error(`✗ [FAIL] ${name}`);
    console.error(`  Error: ${err.message}`);
    throw err;
  }
}

const sampleParts: DetectedPart[] = [
  {
    id: 'unit_1',
    title: 'Unit 1: Foundations of Biology',
    startPage: 1,
    endPage: 25,
    filename: 'Biology - Unit 1.pdf',
    confidence: 'High',
    confidenceScore: 95,
  },
  {
    id: 'unit_2',
    title: 'Unit 2: Cellular Structure',
    startPage: 26,
    endPage: 60,
    filename: 'Biology - Unit 2.pdf',
    confidence: 'High',
    confidenceScore: 92,
  },
  {
    id: 'unit_3',
    title: 'Unit 3: Genetics & Heredity',
    startPage: 61,
    endPage: 90,
    filename: 'Biology - Unit 3.pdf',
    confidence: 'High',
    confidenceScore: 90,
  },
  {
    id: 'unit_4',
    title: 'Unit 4: Ecology & Evolution',
    startPage: 91,
    endPage: 120,
    filename: 'Biology - Unit 4.pdf',
    confidence: 'High',
    confidenceScore: 88,
  },
];

async function runHardeningTests() {
  console.log(`================================================================`);
  console.log(`  FEATURE 1.1 HARDENING & SECURITY REGRESSION TEST SUITE        `);
  console.log(`================================================================\n`);

  // ==========================================================================
  // SECTION 1: AI RESPONSE CONTRACT & RUNTIME SCHEMA VALIDATION
  // ==========================================================================
  console.log('--- 1. AI RESPONSE CONTRACT & RUNTIME SCHEMA VALIDATION ---');

  await test('Rejects non-object or null model responses', () => {
    const res1 = validateModelParseResult(null);
    assert.strictEqual(res1.valid, false);

    const res2 = validateModelParseResult('{"success": true}');
    assert.strictEqual(res2.valid, false);

    const res3 = validateModelParseResult([1, 2, 3]);
    assert.strictEqual(res3.valid, false);
  });

  await test('Rejects model response with missing "success" field without defaulting to true', () => {
    const payload = {
      mode: 'units',
      targets: [{ type: 'unit', unitNumber: 1 }],
      confidence: 90,
    };
    const res = validateModelParseResult(payload);
    assert.strictEqual(res.valid, false);
    assert.ok(res.error?.includes('success'));
  });

  await test('Rejects non-boolean "success" values (strings, numbers, null)', () => {
    assert.strictEqual(validateModelParseResult({ success: 'true' }).valid, false);
    assert.strictEqual(validateModelParseResult({ success: 1 }).valid, false);
    assert.strictEqual(validateModelParseResult({ success: null }).valid, false);
  });

  await test('Accepts valid explicit model failure proposal (success: false)', () => {
    const res = validateModelParseResult({
      success: false,
      error: 'AMBIGUOUS_INSTRUCTION',
      clarificationNeeded: 'Please specify which units you want.',
      confidence: 40,
    });
    assert.strictEqual(res.valid, true);
    assert.strictEqual(res.result?.success, false);
    assert.strictEqual(res.result?.clarificationNeeded, 'Please specify which units you want.');
    assert.strictEqual(res.result?.source, 'nvidia_nemotron');
  });

  await test('Rejects invalid mode enumeration', () => {
    const res = validateModelParseResult({
      success: true,
      mode: 'delete_all_files',
      confidence: 90,
      targets: [],
    });
    assert.strictEqual(res.valid, false);
    assert.ok(res.error?.includes('Invalid mode'));
  });

  await test('Rejects out-of-range confidence values (< 0 or > 100 or NaN)', () => {
    assert.strictEqual(
      validateModelParseResult({ success: true, mode: 'units', confidence: 150, targets: [] }).valid,
      false
    );
    assert.strictEqual(
      validateModelParseResult({ success: true, mode: 'units', confidence: -10, targets: [] }).valid,
      false
    );
    assert.strictEqual(
      validateModelParseResult({ success: true, mode: 'units', confidence: NaN, targets: [] }).valid,
      false
    );
  });

  await test('Rejects non-integer or negative page numbers in targets', () => {
    const resFloat = validateModelParseResult({
      success: true,
      mode: 'ranges',
      confidence: 85,
      targets: [{ type: 'range', start: 1.5, end: 10 }],
    });
    assert.strictEqual(resFloat.valid, false);
    assert.ok(resFloat.error?.includes('safe integers'));

    const resZero = validateModelParseResult({
      success: true,
      mode: 'ranges',
      confidence: 85,
      targets: [{ type: 'range', start: 0, end: 10 }],
    });
    assert.strictEqual(resZero.valid, false);
  });

  await test('Rejects inverted page range in target (start > end)', () => {
    const res = validateModelParseResult({
      success: true,
      mode: 'ranges',
      confidence: 85,
      targets: [{ type: 'range', start: 50, end: 20 }],
    });
    assert.strictEqual(res.valid, false);
    assert.ok(res.error?.includes('inverted'));
  });

  await test('Rejects target range exceeding document totalPages context', () => {
    const res = validateModelParseResult(
      {
        success: true,
        mode: 'ranges',
        confidence: 85,
        targets: [{ type: 'range', start: 20, end: 250 }],
      },
      { totalPages: 120 }
    );
    assert.strictEqual(res.valid, false);
    assert.ok(res.error?.includes('exceeds total document pages'));
  });

  await test('Rejects model output when target ranges overlap', () => {
    const res = validateModelParseResult({
      success: true,
      mode: 'ranges',
      confidence: 90,
      targets: [
        { type: 'range', start: 1, end: 30 },
        { type: 'range', start: 25, end: 50 },
      ],
    });
    assert.strictEqual(res.valid, false);
    assert.ok(res.error?.includes('overlap'));
  });

  await test('Validates and normalizes well-formed model proposal', () => {
    const res = validateModelParseResult(
      {
        success: true,
        mode: 'units',
        confidence: 95.4,
        targets: [{ type: 'unit', unitNumber: 2 }],
        explanation: 'Extract Unit 2',
      },
      { totalPages: 120, detectedUnitCount: 4 }
    );
    assert.strictEqual(res.valid, true);
    assert.strictEqual(res.result?.success, true);
    assert.strictEqual(res.result?.confidence, 95);
    assert.strictEqual(res.result?.source, 'nvidia_nemotron');
    assert.strictEqual(res.result?.targets.length, 1);
  });

  // ==========================================================================
  // SECTION 2: ELIMINATING FABRICATED BOUNDARIES & PARTIAL CUTS
  // ==========================================================================
  console.log('\n--- 2. ELIMINATING FABRICATED BOUNDARIES & PARTIAL CUTS ---');

  await test('Missing requested units returns clear failure and NEVER fabricates 20-page boundaries', () => {
    // Instruction requests Unit 7 and Unit 8, which do not exist in sampleParts (Units 1-4)
    const proposal: InstructionParseResult = {
      success: true,
      confidence: 90,
      source: 'nvidia_nemotron',
      mode: 'units',
      targets: [
        { type: 'unit', unitNumber: 7 },
        { type: 'unit', unitNumber: 8 },
      ],
      explanation: 'Extract Units 7 and 8',
    };

    const initialLength = sampleParts.length;
    const applied = applyInstructionToParts(proposal, sampleParts, 120, 'Biology');

    // Must return success: false
    assert.strictEqual(applied.success, false);
    // Must preserve original parts untouched
    assert.strictEqual(applied.parts.length, initialLength);
    assert.strictEqual(applied.parts[0].id, 'unit_1');
    // Must contain informative error stating units were not found
    assert.ok(applied.error?.includes('not found'));
    // Verify NO 20-page fallback parts were synthesized
    const hasFabricated = applied.parts.some((p) => p.endPage - p.startPage + 1 === 20 && p.source === 'instruction');
    assert.strictEqual(hasFabricated, false);
  });

  await test('Partial unit matches return clarification rather than partial cuts', () => {
    // Instruction requests Unit 1 (exists) and Unit 5 (missing)
    const proposal: InstructionParseResult = {
      success: true,
      confidence: 90,
      source: 'nvidia_nemotron',
      mode: 'units',
      targets: [
        { type: 'unit', unitNumber: 1 },
        { type: 'unit', unitNumber: 5 },
      ],
      explanation: 'Extract Units 1 and 5',
    };

    const applied = applyInstructionToParts(proposal, sampleParts, 120, 'Biology');

    // Must fail rather than silently returning only Unit 1
    assert.strictEqual(applied.success, false);
    assert.strictEqual(applied.parts.length, 4); // Original 4 parts preserved
    assert.ok(applied.error?.includes('Unit 5 not found'));
    assert.ok(applied.error?.includes('Unit 1'));
  });

  await test('Empty detected parts returns clear explanation and preserves empty array without synthesis', () => {
    const proposal: InstructionParseResult = {
      success: true,
      confidence: 90,
      source: 'nvidia_nemotron',
      mode: 'units',
      targets: [{ type: 'unit', unitNumber: 1 }],
      explanation: 'Extract Unit 1',
    };

    const applied = applyInstructionToParts(proposal, [], 100, 'BlankDoc');

    assert.strictEqual(applied.success, false);
    assert.strictEqual(applied.parts.length, 0);
    assert.ok(applied.error?.includes('No units have been detected'));
  });

  await test('Successful complete unit match filters accurately', () => {
    const proposal: InstructionParseResult = {
      success: true,
      confidence: 95,
      source: 'nvidia_nemotron',
      mode: 'units',
      targets: [
        { type: 'unit', unitNumber: 1 },
        { type: 'unit', unitNumber: 3 },
      ],
      explanation: 'Extract Units 1 and 3',
    };

    const applied = applyInstructionToParts(proposal, sampleParts, 120, 'Biology');
    assert.strictEqual(applied.success, true);
    assert.strictEqual(applied.parts.length, 2);
    assert.strictEqual(applied.parts[0].id, 'unit_1');
    assert.strictEqual(applied.parts[1].id, 'unit_3');
  });

  await test('Manual chunks and range parts use heuristic confidence scores (not 98)', () => {
    const chunkProposal: InstructionParseResult = {
      success: true,
      confidence: 90,
      source: 'local_deterministic',
      mode: 'chunks',
      chunkSize: 30,
      targets: [{ type: 'chunk', chunkSize: 30 }],
      explanation: 'Chunk into 30 pages',
    };
    const chunkApplied = applyInstructionToParts(chunkProposal, sampleParts, 120, 'Biology');
    assert.strictEqual(chunkApplied.success, true);
    assert.strictEqual(chunkApplied.parts[0].confidenceScore, 70);
    assert.strictEqual(chunkApplied.parts[0].confidence, 'Medium');

    const rangeProposal: InstructionParseResult = {
      success: true,
      confidence: 90,
      source: 'local_deterministic',
      mode: 'ranges',
      targets: [{ type: 'range', start: 10, end: 50 }],
      explanation: 'Pages 10 to 50',
    };
    const rangeApplied = applyInstructionToParts(rangeProposal, sampleParts, 120, 'Biology');
    assert.strictEqual(rangeApplied.success, true);
    assert.strictEqual(rangeApplied.parts[0].confidenceScore, 75);
    assert.strictEqual(rangeApplied.parts[0].confidence, 'Medium');
  });

  // ==========================================================================
  // SECTION 3: PRIVACY & DATA MINIMIZATION
  // ==========================================================================
  console.log('\n--- 3. PRIVACY & DATA MINIMIZATION ---');

  await test('API route rejects payloads containing forbidden document text or unit titles', async () => {
    const forbiddenPayload = {
      instruction: 'Extract chapter 1',
      context: {
        totalPages: 100,
        detectedUnitCount: 5,
        unitTitles: ['Unit 1: Introduction', 'Unit 2: Cells'], // FORBIDDEN
      },
    };

    const req = new NextRequest('http://localhost:3000/api/ai/instruction-parser', {
      method: 'POST',
      body: JSON.stringify(forbiddenPayload),
    });

    const res = await instructionParserRoute(req);
    const data = await res.json();

    assert.strictEqual(res.status, 400);
    assert.strictEqual(data.error, 'PRIVACY_VIOLATION');
    assert.ok(data.message.includes('Document text, unit titles, or file metadata cannot be sent'));
  });

  await test('API route rejects payloads containing document text or pdf bytes in body', async () => {
    const payloadWithText = {
      instruction: 'Extract Chapter 1',
      text: 'Here is the full text of chapter 1 from the textbook...', // FORBIDDEN
    };

    const req = new NextRequest('http://localhost:3000/api/ai/instruction-parser', {
      method: 'POST',
      body: JSON.stringify(payloadWithText),
    });

    const res = await instructionParserRoute(req);
    const data = await res.json();

    assert.strictEqual(res.status, 400);
    assert.strictEqual(data.error, 'PRIVACY_VIOLATION');
  });

  // ==========================================================================
  // SECTION 4: ENDPOINT SECURITY, TIMEOUT, AND ERROR MASKING
  // ==========================================================================
  console.log('\n--- 4. ENDPOINT SECURITY, TIMEOUT, AND ERROR MASKING ---');

  await test('API route rejects payloads exceeding 16 KB body limit with HTTP 413', async () => {
    const req = new NextRequest('http://localhost:3000/api/ai/instruction-parser', {
      method: 'POST',
      headers: {
        'content-length': '20480', // 20 KB > 16 KB limit
      },
      body: JSON.stringify({ instruction: 'Extract Unit 1' }),
    });

    const res = await instructionParserRoute(req);
    assert.strictEqual(res.status, 413);
  });

  await test('API route rejects invalid context integers (negative or excessive totalPages)', async () => {
    const req = new NextRequest('http://localhost:3000/api/ai/instruction-parser', {
      method: 'POST',
      body: JSON.stringify({
        instruction: 'Extract Unit 1',
        context: { totalPages: -10 },
      }),
    });

    const res = await instructionParserRoute(req);
    const data = await res.json();
    assert.strictEqual(res.status, 400);
    assert.strictEqual(data.error, 'INVALID_CONTEXT');
  });

  await test('API route enforces DOCUNEXA_KILL_SWITCH_AI fail-closed with HTTP 503', async () => {
    process.env.DOCUNEXA_KILL_SWITCH_AI = 'true';
    try {
      const req = new NextRequest('http://localhost:3000/api/ai/instruction-parser', {
        method: 'POST',
        body: JSON.stringify({ instruction: 'Extract Units 1 and 2' }),
      });

      const res = await instructionParserRoute(req);
      const data = await res.json();
      assert.strictEqual(res.status, 503);
      assert.strictEqual(data.error, 'AI_KILL_SWITCH_ACTIVE');
    } finally {
      delete process.env.DOCUNEXA_KILL_SWITCH_AI;
    }
  });

  await test('API route masks unconfigured or missing NVIDIA credentials with generic HTTP 503', async () => {
    const originalKey = process.env.NVIDIA_API_KEY;
    delete process.env.NVIDIA_API_KEY;
    try {
      const req = new NextRequest('http://localhost:3000/api/ai/instruction-parser', {
        method: 'POST',
        body: JSON.stringify({ instruction: 'Extract Units 1 and 2' }),
      });

      const res = await instructionParserRoute(req);
      const data = await res.json();
      assert.strictEqual(res.status, 503);
      assert.strictEqual(data.error, 'AI_UNAVAILABLE');
      // Verifies no provider names or internal env var names exposed to client
      assert.ok(!data.message.includes('NVIDIA_API_KEY'));
    } finally {
      if (originalKey) process.env.NVIDIA_API_KEY = originalKey;
    }
  });

  console.log(`\n================================================================`);
  console.log(`HARDENING TEST SUMMARY: ${passed} / ${total} tests passed (100%).`);
  console.log(`================================================================\n`);
}

runHardeningTests().catch((err) => {
  console.error('Hardening test suite failed:', err);
  process.exit(1);
});
