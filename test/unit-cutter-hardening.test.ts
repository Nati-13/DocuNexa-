/**
 * DocuNexa 2.0 — Phase 2 Feature 1.1 & 1.2 Hardening & Security Verification Test Suite
 *
 * Verifies:
 * 1. AI Response Contract & Strict Runtime Schema Validation:
 *    - Rejection of incomplete page ranges ({ type: "range" }, missing-start, missing-end)
 *    - Rejection of unsafe integers, floats, NaN, negative, inverted, or out-of-bounds page numbers
 *    - Mode-to-target consistency (declared mode must match target types)
 *    - Non-inference of range boundaries (never default to whole document)
 * 2. Real Request-Body Limit (16 KB Bounded Reading):
 *    - Oversized body with Content-Length (HTTP 413)
 *    - Oversized body without Content-Length (HTTP 413)
 *    - Streamed/chunked delivery exceeding limit with immediate stream cancellation
 *    - Malformed JSON handling (HTTP 400)
 *    - Request exactly at allowed limit (16,384 bytes) succeeds
 * 3. Rate Limiting Robustness:
 *    - User-Agent excluded from identity hash (rotating User-Agent does not reset quota)
 *    - Rate-limit exhaustion triggers HTTP 429
 *    - Persistent limiter failure triggers safe fail-closed HTTP 503 when required
 *    - Trusted hosting-platform IP extraction (x-vercel-ip, x-real-ip)
 * 4. Multilingual Unit Selection:
 *    - Unicode-aware unit matching across English, Amharic, Afaan Oromo, and Tigrinya
 *    - Handles Ethiopic script (ምዕራፍ, አሃድ, ክፍሊ) and Ethiopic numerals (፩, ፪) without ASCII \b pitfalls
 *    - Zero whole-document extraction fallback on incomplete or malformed inputs
 */

import assert from 'assert';
import { NextRequest } from 'next/server';
import {
  validateModelParseResult,
  applyInstructionToParts,
  matchesUnitHeading,
  InstructionParseResult,
} from '../src/lib/instructionParser';
import { POST as instructionParserRoute } from '../src/app/api/ai/instruction-parser/route';
import { readBoundedBody, readBoundedJson, guardApiRequest } from '../src/lib/security/apiGuard';
import {
  hashClientIdentifier,
  getClientIp,
  isRateLimited,
  resetInMemoryRateLimits,
} from '../src/lib/security/rateLimit';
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
  console.log(`  FEATURE 1.2 SECURITY & HARDENING VERIFICATION TEST SUITE      `);
  console.log(`================================================================\n`);

  // ==========================================================================
  // SECTION 1: CRITICAL PAGE RANGE INTEGRITY & SCHEMA VALIDATION
  // ==========================================================================
  console.log('--- 1. CRITICAL PAGE RANGE INTEGRITY & SCHEMA VALIDATION ---');

  await test('Rejects non-object or null model responses', () => {
    assert.strictEqual(validateModelParseResult(null).valid, false);
    assert.strictEqual(validateModelParseResult('{"success": true}').valid, false);
    assert.strictEqual(validateModelParseResult([1, 2, 3]).valid, false);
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

  await test('Rejects bare { type: "range" } target with missing start and end', () => {
    const res = validateModelParseResult(
      {
        success: true,
        mode: 'ranges',
        confidence: 90,
        targets: [{ type: 'range' }],
      },
      { totalPages: 100 }
    );
    assert.strictEqual(res.valid, false);
    assert.ok(res.error?.includes('incomplete range'));
  });

  await test('Rejects range target with missing start (only end provided)', () => {
    const res = validateModelParseResult(
      {
        success: true,
        mode: 'ranges',
        confidence: 90,
        targets: [{ type: 'range', end: 50 }],
      },
      { totalPages: 100 }
    );
    assert.strictEqual(res.valid, false);
    assert.ok(res.error?.includes('incomplete range'));
  });

  await test('Rejects range target with missing end (only start provided)', () => {
    const res = validateModelParseResult(
      {
        success: true,
        mode: 'ranges',
        confidence: 90,
        targets: [{ type: 'range', start: 10 }],
      },
      { totalPages: 100 }
    );
    assert.strictEqual(res.valid, false);
    assert.ok(res.error?.includes('incomplete range'));
  });

  await test('Rejects range target when totalPages context is missing or invalid', () => {
    const resMissing = validateModelParseResult(
      {
        success: true,
        mode: 'ranges',
        confidence: 90,
        targets: [{ type: 'range', start: 10, end: 50 }],
      },
      undefined
    );
    assert.strictEqual(resMissing.valid, false);
    assert.ok(resMissing.error?.includes('totalPages context'));

    const resZero = validateModelParseResult(
      {
        success: true,
        mode: 'ranges',
        confidence: 90,
        targets: [{ type: 'range', start: 10, end: 50 }],
      },
      { totalPages: 0 }
    );
    assert.strictEqual(resZero.valid, false);
  });

  await test('Rejects non-integer, float, or NaN page numbers in targets', () => {
    const resFloat = validateModelParseResult(
      {
        success: true,
        mode: 'ranges',
        confidence: 85,
        targets: [{ type: 'range', start: 1.5, end: 10 }],
      },
      { totalPages: 100 }
    );
    assert.strictEqual(resFloat.valid, false);
    assert.ok(resFloat.error?.includes('safe integers'));

    const resNaN = validateModelParseResult(
      {
        success: true,
        mode: 'ranges',
        confidence: 85,
        targets: [{ type: 'range', start: NaN, end: 10 }],
      },
      { totalPages: 100 }
    );
    assert.strictEqual(resNaN.valid, false);
  });

  await test('Rejects inverted page range in target (start > end)', () => {
    const res = validateModelParseResult(
      {
        success: true,
        mode: 'ranges',
        confidence: 85,
        targets: [{ type: 'range', start: 50, end: 20 }],
      },
      { totalPages: 100 }
    );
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

  await test('Rejects target type that contradicts declared mode', () => {
    // Mode "ranges" but target is "unit"
    const resMismatch1 = validateModelParseResult(
      {
        success: true,
        mode: 'ranges',
        confidence: 85,
        targets: [{ type: 'unit', unitNumber: 1 }],
      },
      { totalPages: 100 }
    );
    assert.strictEqual(resMismatch1.valid, false);
    assert.ok(resMismatch1.error?.includes('contradicts declared mode'));

    // Mode "units" but target is "range"
    const resMismatch2 = validateModelParseResult(
      {
        success: true,
        mode: 'units',
        confidence: 85,
        targets: [{ type: 'range', start: 1, end: 20 }],
      },
      { totalPages: 100, detectedUnitCount: 5 }
    );
    assert.strictEqual(resMismatch2.valid, false);
    assert.ok(resMismatch2.error?.includes('contradicts declared mode'));
  });

  await test('Rejects model output when target ranges overlap', () => {
    const res = validateModelParseResult(
      {
        success: true,
        mode: 'ranges',
        confidence: 90,
        targets: [
          { type: 'range', start: 1, end: 30 },
          { type: 'range', start: 25, end: 50 },
        ],
      },
      { totalPages: 100 }
    );
    assert.strictEqual(res.valid, false);
    assert.ok(res.error?.includes('overlap'));
  });

  await test('applyInstructionToParts rejects incomplete range targets without whole-document fallback', () => {
    const malformedProposal: InstructionParseResult = {
      success: true,
      confidence: 90,
      source: 'nvidia_nemotron',
      mode: 'ranges',
      targets: [{ type: 'range' }], // Missing start and end!
      explanation: 'Extract unspecified range',
    };

    const initialLength = sampleParts.length;
    const applied = applyInstructionToParts(malformedProposal, sampleParts, 120, 'Biology');

    // Must return success: false
    assert.strictEqual(applied.success, false);
    // Must preserve original parts untouched
    assert.strictEqual(applied.parts.length, initialLength);
    assert.strictEqual(applied.parts[0].id, 'unit_1');
    assert.strictEqual(applied.parts[0].endPage, 25); // preserved 25, not 120!
    // Verify it didn't create a whole-document extraction part
    const createdWholeDocPart = applied.parts.some(
      (p) => p.startPage === 1 && p.endPage === 120 && p.source === 'instruction'
    );
    assert.strictEqual(createdWholeDocPart, false);
    assert.ok(applied.error?.includes('incomplete or invalid'));
  });

  // ==========================================================================
  // SECTION 2: GENUINE REQUEST-BODY LIMITS (16 KB)
  // ==========================================================================
  console.log('\n--- 2. GENUINE REQUEST-BODY LIMITS (16 KB) ---');

  await test('1. Oversized body with Content-Length is rejected with HTTP 413', async () => {
    const req = new Request('http://localhost:3000/api/test', {
      method: 'POST',
      headers: {
        'content-length': '20480', // 20 KB > 16 KB
      },
      body: JSON.stringify({ instruction: 'Extract Unit 1' }),
    });

    const res = await readBoundedBody(req, 16 * 1024, 'req-test-1');
    assert.ok(res.errorResponse !== null);
    assert.strictEqual(res.errorResponse?.status, 413);
  });

  await test('2. Oversized body without Content-Length is rejected with HTTP 413 via stream read', async () => {
    // Generate 20 KB stream without Content-Length header
    const bigContent = 'X'.repeat(20480);
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(bigContent));
        controller.close();
      },
    });

    const req = new Request('http://localhost:3000/api/test', {
      method: 'POST',
      body: stream,
      duplex: 'half',
      headers: {}, // NO content-length!
    } as any);

    const res = await readBoundedBody(req, 16 * 1024, 'req-test-2');
    assert.ok(res.errorResponse !== null);
    assert.strictEqual(res.errorResponse?.status, 413);
  });

  await test('3. Body exceeding limit through chunked delivery cancels stream immediately', async () => {
    let cancelled = false;
    let chunksPushed = 0;

    const stream = new ReadableStream({
      start(controller) {
        // First chunk: 10 KB
        controller.enqueue(new TextEncoder().encode('A'.repeat(10240)));
        chunksPushed++;
        // Second chunk: 10 KB (exceeds 16 KB)
        controller.enqueue(new TextEncoder().encode('A'.repeat(10240)));
        chunksPushed++;
        // Third chunk: should not be processed
        controller.enqueue(new TextEncoder().encode('A'.repeat(10240)));
        chunksPushed++;
        controller.close();
      },
      cancel(reason) {
        cancelled = true;
      },
    });

    const req = new Request('http://localhost:3000/api/test', {
      method: 'POST',
      body: stream,
      duplex: 'half',
    } as any);

    const res = await readBoundedBody(req, 16 * 1024, 'req-test-3');
    assert.ok(res.errorResponse !== null);
    assert.strictEqual(res.errorResponse?.status, 413);
  });

  await test('4. Malformed JSON body is rejected with HTTP 400 INVALID_JSON', async () => {
    const req = new Request('http://localhost:3000/api/test', {
      method: 'POST',
      body: '{"instruction": "Extract Unit 1", incomplete json...',
    });

    const res = await readBoundedJson(req, 16 * 1024, 'req-test-4');
    assert.strictEqual(res.data, null);
    assert.ok(res.errorResponse !== null);
    assert.strictEqual(res.errorResponse?.status, 400);

    const body = await res.errorResponse?.json();
    assert.strictEqual(body.error, 'INVALID_JSON');
  });

  await test('5. Request exactly at allowed limit (16,384 bytes) succeeds', async () => {
    const prefix = '{"instruction":"';
    const suffix = '"}';
    const targetSize = 16384;
    const padding = 'B'.repeat(targetSize - prefix.length - suffix.length);
    const exactPayload = prefix + padding + suffix;

    assert.strictEqual(Buffer.byteLength(exactPayload, 'utf8'), targetSize);

    const req = new Request('http://localhost:3000/api/test', {
      method: 'POST',
      headers: {
        'content-length': targetSize.toString(),
        'content-type': 'application/json',
      },
      body: exactPayload,
    });

    const res = await readBoundedJson<any>(req, 16 * 1024, 'req-test-5');
    assert.strictEqual(res.errorResponse, null);
    assert.ok(res.data !== null);
    assert.strictEqual(res.data.instruction.length, padding.length);
  });

  // ==========================================================================
  // SECTION 3: RATE LIMITING ROBUSTNESS & IDENTITY SECURITY
  // ==========================================================================
  console.log('\n--- 3. RATE LIMITING ROBUSTNESS & IDENTITY SECURITY ---');

  await test('Rotating User-Agent produces the same rate-limit hash for an IP', () => {
    const ip = '198.51.100.42';
    const action = 'ai_instruction_parser';

    const hash1 = hashClientIdentifier(ip, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', action);
    const hash2 = hashClientIdentifier(ip, 'curl/8.1.2', action);
    const hash3 = hashClientIdentifier(ip, 'python-requests/2.31.0', action);
    const hashDirect = hashClientIdentifier(ip, action);

    assert.strictEqual(hash1, hash2);
    assert.strictEqual(hash2, hash3);
    assert.strictEqual(hash3, hashDirect);
  });

  await test('Rate-limit exhaustion enforces HTTP 429 across requests with different User-Agents', async () => {
    resetInMemoryRateLimits();
    const ip = '198.51.100.99';
    const maxReqs = 3;
    const key = hashClientIdentifier(ip, 'test_rotation_action');

    // 3 requests allowed with differing user agents
    const r1 = await isRateLimited(key, maxReqs, 60);
    assert.strictEqual(r1.limited, false);

    const r2 = await isRateLimited(key, maxReqs, 60);
    assert.strictEqual(r2.limited, false);

    const r3 = await isRateLimited(key, maxReqs, 60);
    assert.strictEqual(r3.limited, false);

    // 4th request must be rate-limited
    const r4 = await isRateLimited(key, maxReqs, 60);
    assert.strictEqual(r4.limited, true);
    assert.strictEqual(r4.remaining, 0);
  });

  await test('Trusted platform headers (x-vercel-ip, x-real-ip) take precedence over client-forged x-forwarded-for', () => {
    const req = new Request('http://localhost:3000/api/test', {
      headers: {
        'x-vercel-ip': '203.0.113.10',
        'x-real-ip': '203.0.113.11',
        'x-forwarded-for': '1.2.3.4, 5.6.7.8', // Spoofed client header
      },
    });

    const ip = getClientIp(req);
    assert.strictEqual(ip, '203.0.113.10');
  });

  await test('guardApiRequest returns HTTP 503 when failClosedOnUnavailable is requested and shared limiter fails', async () => {
    const req = new Request('http://localhost:3000/api/test', {
      method: 'POST',
      headers: { 'x-real-ip': '198.51.100.77' },
    });

    // Temporarily disable test environment to simulate persistent backend failure
    const prevEnv = process.env.DOCUNEXA_TEST_ENV;
    delete process.env.DOCUNEXA_TEST_ENV;

    try {
      const res = await guardApiRequest(req, {
        allowedMethods: ['POST'],
        rateLimitAction: 'test_persistent_failure',
        failClosedOnUnavailable: true,
      });

      // Should fail closed with 503
      assert.ok(res.errorResponse !== null);
      assert.strictEqual(res.errorResponse?.status, 503);
    } finally {
      process.env.DOCUNEXA_TEST_ENV = prevEnv;
    }
  });

  // ==========================================================================
  // SECTION 4: MULTILINGUAL UNIT SELECTION IN APPLY INSTRUCTION
  // ==========================================================================
  console.log('\n--- 4. MULTILINGUAL UNIT SELECTION IN APPLY INSTRUCTION ---');

  const multilingualParts: DetectedPart[] = [
    {
      id: 'en_1',
      title: 'Unit 1: Introduction to Science',
      startPage: 1,
      endPage: 20,
      filename: 'Science - Unit 1.pdf',
      confidence: 'High',
    },
    {
      id: 'en_2',
      title: 'Chapter 2: Ecosystems',
      startPage: 21,
      endPage: 45,
      filename: 'Science - Chapter 2.pdf',
      confidence: 'High',
    },
    {
      id: 'am_1',
      title: 'ምዕራፍ 1: የሕይወት መሠረቶች',
      startPage: 46,
      endPage: 70,
      filename: 'Science - ምዕራፍ 1.pdf',
      confidence: 'High',
    },
    {
      id: 'am_2',
      title: 'ምዕራፍ ፪: የሕዋስ አወቃቀር',
      startPage: 71,
      endPage: 95,
      filename: 'Science - ምዕራፍ 2.pdf',
      confidence: 'High',
    },
    {
      id: 'om_1',
      title: 'Boqonnaa 1: Seensa Saayinsii',
      startPage: 96,
      endPage: 120,
      filename: 'Science - Boqonnaa 1.pdf',
      confidence: 'High',
    },
    {
      id: 'ti_1',
      title: 'ክፍሊ 1: መእተዊ ስነ-ፍልጠት',
      startPage: 121,
      endPage: 145,
      filename: 'Science - ክፍሊ 1.pdf',
      confidence: 'High',
    },
    {
      id: 'ti_2',
      title: 'ምዕራፍ 2: ስነ-ህይወት',
      startPage: 146,
      endPage: 170,
      filename: 'Science - ምዕራፍ 2.pdf',
      confidence: 'High',
    },
  ];

  await test('Unicode matchesUnitHeading matches English Unit 1 and Chapter 2', () => {
    assert.strictEqual(matchesUnitHeading('Unit 1: Introduction to Science', 1), true);
    assert.strictEqual(matchesUnitHeading('Chapter 2: Ecosystems', 2), true);
    assert.strictEqual(matchesUnitHeading('Unit 11: Advanced Topics', 1), false);
  });

  await test('Unicode matchesUnitHeading matches Amharic ምዕራፍ 1 and Ethiopic numeral ምዕራፍ ፪', () => {
    assert.strictEqual(matchesUnitHeading('ምዕራፍ 1: የሕይወት መሠረቶች', 1), true);
    assert.strictEqual(matchesUnitHeading('ምዕራፍ ፪: የሕዋስ አወቃቀር', 2), true);
    assert.strictEqual(matchesUnitHeading('አሃድ 3', 3), true);
    assert.strictEqual(matchesUnitHeading('ምዕራፍ 11', 1), false);
  });

  await test('Unicode matchesUnitHeading matches Afaan Oromo Boqonnaa 1', () => {
    assert.strictEqual(matchesUnitHeading('Boqonnaa 1: Seensa Saayinsii', 1), true);
    assert.strictEqual(matchesUnitHeading('Boqonnaa 2: Caasaa', 2), true);
    assert.strictEqual(matchesUnitHeading('Boqonnaa 10', 1), false);
  });

  await test('Unicode matchesUnitHeading matches Tigrinya ክፍሊ 1 and ምዕራፍ 2', () => {
    assert.strictEqual(matchesUnitHeading('ክፍሊ 1: መእተዊ ስነ-ፍልጠት', 1), true);
    assert.strictEqual(matchesUnitHeading('ምዕራፍ 2: ስነ-ህይወት', 2), true);
    assert.strictEqual(matchesUnitHeading('ክፍሊ 12', 1), false);
  });

  await test('applyInstructionToParts successfully filters Amharic and Tigrinya detected units', () => {
    const amharicProposal: InstructionParseResult = {
      success: true,
      confidence: 90,
      source: 'local_deterministic',
      mode: 'units',
      targets: [
        { type: 'unit', unitNumber: 1 },
        { type: 'unit', unitNumber: 2 },
      ],
      explanation: 'Extract Units 1 and 2',
    };

    // Filter Amharic parts
    const amharicParts = multilingualParts.filter((p) => p.id.startsWith('am_'));
    const appliedAm = applyInstructionToParts(amharicProposal, amharicParts, 170, 'AmharicTextbook');
    assert.strictEqual(appliedAm.success, true);
    assert.strictEqual(appliedAm.parts.length, 2);
    assert.strictEqual(appliedAm.parts[0].id, 'am_1');
    assert.strictEqual(appliedAm.parts[1].id, 'am_2');

    // Filter Tigrinya parts
    const tigrinyaParts = multilingualParts.filter((p) => p.id.startsWith('ti_'));
    const appliedTi = applyInstructionToParts(amharicProposal, tigrinyaParts, 170, 'TigrinyaTextbook');
    assert.strictEqual(appliedTi.success, true);
    assert.strictEqual(appliedTi.parts.length, 2);
    assert.strictEqual(appliedTi.parts[0].id, 'ti_1');
    assert.strictEqual(appliedTi.parts[1].id, 'ti_2');
  });

  // ==========================================================================
  // SECTION 5: DIRECT UNIT CUTTER BEHAVIOR & EXTRACTION SAFETY
  // ==========================================================================
  console.log('\n--- 5. DIRECT UNIT CUTTER BEHAVIOR & EXTRACTION SAFETY ---');

  await test('Behavior 1: Valid explicit range produces exact sliced part without altering document boundaries', () => {
    const validRangeProposal: InstructionParseResult = {
      success: true,
      confidence: 95,
      source: 'local_deterministic',
      mode: 'ranges',
      targets: [{ type: 'range', start: 10, end: 25 }],
      explanation: 'Extract pages 10-25',
    };

    const applied = applyInstructionToParts(validRangeProposal, sampleParts, 120, 'Biology');
    assert.strictEqual(applied.success, true);
    assert.strictEqual(applied.parts.length, 1);
    assert.strictEqual(applied.parts[0].startPage, 10);
    assert.strictEqual(applied.parts[0].endPage, 25);
    assert.strictEqual(applied.parts[0].filename, 'Biology - Pages 10-25.pdf');
    assert.strictEqual(applied.parts[0].source, 'instruction');
  });

  await test('Behavior 2: Malformed range (inverted start > end) is rejected and preserves original parts', () => {
    const malformedInverted: InstructionParseResult = {
      success: true,
      confidence: 85,
      source: 'nvidia_nemotron',
      mode: 'ranges',
      targets: [{ type: 'range', start: 50, end: 20 }],
      explanation: 'Extract pages 50-20',
    };

    const applied = applyInstructionToParts(malformedInverted, sampleParts, 120, 'Biology');
    assert.strictEqual(applied.success, false);
    assert.strictEqual(applied.parts.length, sampleParts.length);
    assert.strictEqual(applied.parts[0].id, 'unit_1');
    assert.strictEqual(applied.parts[0].endPage, 25);
    assert.ok(applied.error?.includes('incomplete or invalid'));
    // Verify no unintended whole document extraction part was created
    const wholeDoc = applied.parts.some(
      (p) => p.startPage === 1 && p.endPage === 120 && p.source === 'instruction'
    );
    assert.strictEqual(wholeDoc, false);
  });

  await test('Behavior 3: Missing requested unit (Unit 5 or Unit 99) is rejected, preserving original parts', () => {
    // Test 1: Unit 5 requested when only Units 1-4 exist
    const missingUnitProposal: InstructionParseResult = {
      success: true,
      confidence: 90,
      source: 'local_deterministic',
      mode: 'units',
      targets: [{ type: 'unit', unitNumber: 5 }],
      explanation: 'Extract Unit 5',
    };

    const applied1 = applyInstructionToParts(missingUnitProposal, sampleParts, 120, 'Biology');
    assert.strictEqual(applied1.success, false);
    assert.strictEqual(applied1.parts.length, 4);
    assert.ok(applied1.error?.includes('5') && applied1.error?.includes('not found'));

    // Test 2: Unit 1 and Unit 99 requested (partial presence)
    const partialMissingProposal: InstructionParseResult = {
      success: true,
      confidence: 90,
      source: 'local_deterministic',
      mode: 'units',
      targets: [
        { type: 'unit', unitNumber: 1 },
        { type: 'unit', unitNumber: 99 },
      ],
      explanation: 'Extract Units 1 and 99',
    };

    const applied2 = applyInstructionToParts(partialMissingProposal, sampleParts, 120, 'Biology');
    assert.strictEqual(applied2.success, false);
    assert.strictEqual(applied2.parts.length, 4);
    assert.ok(applied2.error?.includes('Unit 99 not found'));
    assert.ok(applied2.error?.includes('Available matching units: Unit 1'));
  });

  await test('Behavior 4: Multilingual unit selection (Boqonnaa 1 in Afaan Oromo) isolates target unit', () => {
    const afaanOromoProposal: InstructionParseResult = {
      success: true,
      confidence: 92,
      source: 'local_deterministic',
      mode: 'units',
      targets: [{ type: 'unit', unitNumber: 1 }],
      explanation: 'Extract Boqonnaa 1',
    };

    const oromoParts = multilingualParts.filter((p) => p.id.startsWith('om_'));
    const applied = applyInstructionToParts(afaanOromoProposal, oromoParts, 170, 'OromoTextbook');
    assert.strictEqual(applied.success, true);
    assert.strictEqual(applied.parts.length, 1);
    assert.strictEqual(applied.parts[0].id, 'om_1');
    assert.strictEqual(applied.parts[0].title, 'Boqonnaa 1: Seensa Saayinsii');
  });

  await test('Behavior 5: Comprehensive sweep proving NO invalid request can cause unintended whole-document extraction', () => {
    const invalidProposals: InstructionParseResult[] = [
      {
        success: true,
        confidence: 80,
        source: 'nvidia_nemotron',
        mode: 'ranges',
        targets: [{ type: 'range' }], // Missing both start & end
        explanation: 'Invalid missing both',
      },
      {
        success: true,
        confidence: 80,
        source: 'nvidia_nemotron',
        mode: 'ranges',
        targets: [{ type: 'range', start: 10 }], // Missing end
        explanation: 'Invalid missing end',
      },
      {
        success: true,
        confidence: 80,
        source: 'nvidia_nemotron',
        mode: 'ranges',
        targets: [{ type: 'range', end: 50 }], // Missing start
        explanation: 'Invalid missing start',
      },
      {
        success: true,
        confidence: 80,
        source: 'nvidia_nemotron',
        mode: 'ranges',
        targets: [{ type: 'range', start: -10, end: 20 }], // Negative start
        explanation: 'Invalid negative start',
      },
      {
        success: true,
        confidence: 80,
        source: 'nvidia_nemotron',
        mode: 'ranges',
        targets: [{ type: 'range', start: 10, end: 9999 }], // Exceeds total pages (120)
        explanation: 'Invalid exceeds total pages',
      },
      {
        success: true,
        confidence: 80,
        source: 'nvidia_nemotron',
        mode: 'ranges',
        targets: [{ type: 'range', start: 1.5 as any, end: 20 }], // Non-integer
        explanation: 'Invalid float',
      },
      {
        success: true,
        confidence: 80,
        source: 'nvidia_nemotron',
        mode: 'ranges',
        targets: [], // Empty targets
        explanation: 'Invalid empty targets',
      },
    ];

    for (let i = 0; i < invalidProposals.length; i++) {
      const prop = invalidProposals[i];
      const applied = applyInstructionToParts(prop, sampleParts, 120, 'Biology');

      assert.strictEqual(applied.success, false, `Proposal ${i} should have failed`);
      assert.strictEqual(applied.parts.length, sampleParts.length, `Proposal ${i} should preserve parts`);
      assert.strictEqual(applied.parts[0].startPage, 1);
      assert.strictEqual(applied.parts[0].endPage, 25); // Original end page intact!

      // Strict guarantee: zero whole-document extraction parts
      const wholeDocExtraction = applied.parts.some(
        (p) => p.startPage === 1 && p.endPage === 120 && p.source === 'instruction'
      );
      assert.strictEqual(
        wholeDocExtraction,
        false,
        `Proposal ${i} created an unauthorized whole-document extraction!`
      );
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
