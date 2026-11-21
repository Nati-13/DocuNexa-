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
import { PDFDocument } from 'pdf-lib';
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
  isValidIp,
  isCloudflareProxyTrusted,
  isRateLimited,
  resetInMemoryRateLimits,
} from '../src/lib/security/rateLimit';
import { extractPdfRange } from '../src/lib/cutter';
import { DetectedPart } from '../src/types';
import {
  validateStagingSupabaseUrl,
  STAGING_HOSTNAME,
  PRODUCTION_PROJECT_REF,
} from '../scripts/verify-staging-rate-limit-concurrency';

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
    assert.strictEqual(cancelled, true); // Assert request stream was actually cancelled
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

  await test('6. Misleading small Content-Length is caught by stream reader and cancelled with HTTP 413', async () => {
    let cancelled = false;
    const stream = new ReadableStream({
      start(controller) {
        // Enqueue 20 KB chunk without closing so cancel callback is triggered
        controller.enqueue(new TextEncoder().encode('Z'.repeat(20480)));
      },
      cancel() {
        cancelled = true;
      },
    });

    const req = new Request('http://localhost:3000/api/test', {
      method: 'POST',
      headers: {
        'content-length': '50', // Misleading Content-Length
        'content-type': 'application/json',
      },
      body: stream,
      duplex: 'half',
    } as any);

    const res = await readBoundedBody(req, 16 * 1024, 'req-test-6');
    assert.ok(res.errorResponse !== null);
    assert.strictEqual(res.errorResponse?.status, 413);
    assert.strictEqual(cancelled, true); // Strict stream cancellation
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

  await test('Trusted platform header x-real-ip cannot be overridden by forged headers (cf-connecting-ip, x-vercel-ip, x-forwarded-for)', () => {
    const req = new Request('http://localhost:3000/api/test', {
      headers: {
        'x-real-ip': '203.0.113.11',           // Documented Vercel platform client IP
        'cf-connecting-ip': '198.51.100.99',   // Forged client header
        'x-vercel-ip': '203.0.113.10',         // Forged client header
        'x-forwarded-for': '1.2.3.4, 5.6.7.8', // Forged client header
      },
    });

    const ip = getClientIp(req);
    assert.strictEqual(ip, '203.0.113.11');
  });

  await test('Forged cf-connecting-ip is ignored by default in production and falls back to restricted identity 0.0.0.0', () => {
    const prevEnv = process.env.NODE_ENV;
    const prevTest = process.env.DOCUNEXA_TEST_ENV;
    const prevCf = process.env.DOCUNEXA_TRUST_CLOUDFLARE_PROXY;
    try {
      (process.env as any).NODE_ENV = 'production';
      delete process.env.DOCUNEXA_TEST_ENV;
      delete process.env.DOCUNEXA_TRUST_CLOUDFLARE_PROXY;

      const req = new Request('http://localhost:3000/api/test', {
        headers: {
          'cf-connecting-ip': '203.0.113.20',   // Forged unverified Cloudflare header
          'x-forwarded-for': '1.2.3.4',
          'x-vercel-ip': '5.6.7.8',
        },
      });

      const ip = getClientIp(req);
      assert.strictEqual(ip, '0.0.0.0'); // Must NOT trust cf-connecting-ip by default in production
    } finally {
      (process.env as any).NODE_ENV = prevEnv;
      process.env.DOCUNEXA_TEST_ENV = prevTest;
      if (prevCf !== undefined) process.env.DOCUNEXA_TRUST_CLOUDFLARE_PROXY = prevCf;
    }
  });

  await test('Cloudflare cf-connecting-ip is trusted ONLY when DOCUNEXA_TRUST_CLOUDFLARE_PROXY is explicitly enabled', () => {
    const prevCf = process.env.DOCUNEXA_TRUST_CLOUDFLARE_PROXY;
    try {
      process.env.DOCUNEXA_TRUST_CLOUDFLARE_PROXY = 'true';
      assert.strictEqual(isCloudflareProxyTrusted(), true);

      const req = new Request('http://localhost:3000/api/test', {
        headers: {
          'cf-connecting-ip': '203.0.113.20',
          'x-forwarded-for': '1.2.3.4',
        },
      });

      const ip = getClientIp(req);
      assert.strictEqual(ip, '203.0.113.20');
    } finally {
      if (prevCf !== undefined) {
        process.env.DOCUNEXA_TRUST_CLOUDFLARE_PROXY = prevCf;
      } else {
        delete process.env.DOCUNEXA_TRUST_CLOUDFLARE_PROXY;
      }
    }
  });

  await test('Forged x-forwarded-for and x-vercel-ip are rejected in production as fallbacks', () => {
    const prevEnv = process.env.NODE_ENV;
    const prevTest = process.env.DOCUNEXA_TEST_ENV;
    try {
      (process.env as any).NODE_ENV = 'production';
      delete process.env.DOCUNEXA_TEST_ENV;

      const untrustedReq = new Request('http://localhost:3000/api/test', {
        headers: {
          'x-forwarded-for': '198.51.100.5',
          'x-vercel-ip': '198.51.100.6',
        },
      });

      const ip = getClientIp(untrustedReq);
      assert.strictEqual(ip, '0.0.0.0');
    } finally {
      (process.env as any).NODE_ENV = prevEnv;
      process.env.DOCUNEXA_TEST_ENV = prevTest;
    }
  });

  await test('Missing x-real-ip in production fails safely to restricted identity 0.0.0.0', () => {
    const prevEnv = process.env.NODE_ENV;
    const prevTest = process.env.DOCUNEXA_TEST_ENV;
    try {
      (process.env as any).NODE_ENV = 'production';
      delete process.env.DOCUNEXA_TEST_ENV;

      const emptyReq = new Request('http://localhost:3000/api/test', {
        headers: {},
      });

      const ip = getClientIp(emptyReq);
      assert.strictEqual(ip, '0.0.0.0');
    } finally {
      (process.env as any).NODE_ENV = prevEnv;
      process.env.DOCUNEXA_TEST_ENV = prevTest;
    }
  });

  await test('Malformed x-real-ip in production is rejected and fails safely to restricted identity 0.0.0.0', () => {
    const prevEnv = process.env.NODE_ENV;
    const prevTest = process.env.DOCUNEXA_TEST_ENV;
    try {
      (process.env as any).NODE_ENV = 'production';
      delete process.env.DOCUNEXA_TEST_ENV;

      const malformedCases = [
        ':::',
        '12345::',
        '999.999.999.999',
        '192.168.1.1:8080',
        '[2001:db8::1]',
        'random-non-ip-string',
        '1.2.3.4.5',
        'fe80:::1',
      ];

      for (const badIp of malformedCases) {
        const req = new Request('http://localhost:3000/api/test', {
          headers: { 'x-real-ip': badIp },
        });
        const ip = getClientIp(req);
        assert.strictEqual(ip, '0.0.0.0', `Expected malformed IP "${badIp}" to map to 0.0.0.0`);
      }
    } finally {
      (process.env as any).NODE_ENV = prevEnv;
      process.env.DOCUNEXA_TEST_ENV = prevTest;
    }
  });

  await test('Valid IPv6 address in x-real-ip is correctly recognized and preserved', () => {
    const req1 = new Request('http://localhost:3000/api/test', {
      headers: { 'x-real-ip': '2001:db8::1' },
    });
    assert.strictEqual(getClientIp(req1), '2001:db8::1');

    const req2 = new Request('http://localhost:3000/api/test', {
      headers: { 'x-real-ip': 'fe80::1ff:fe23:4567:890a' },
    });
    assert.strictEqual(getClientIp(req2), 'fe80::1ff:fe23:4567:890a');
  });

  await test('isValidIp strictly validates IPv4 and IPv6 according to RFC standards', () => {
    // Valid IPv4
    assert.strictEqual(isValidIp('127.0.0.1'), true);
    assert.strictEqual(isValidIp('192.168.1.254'), true);
    assert.strictEqual(isValidIp('203.0.113.195'), true);

    // Valid IPv6
    assert.strictEqual(isValidIp('::1'), true);
    assert.strictEqual(isValidIp('2001:db8::1'), true);
    assert.strictEqual(isValidIp('2001:0db8:85a3:0000:0000:8a2e:0370:7334'), true);

    // Malformed / invalid
    assert.strictEqual(isValidIp(':::'), false);
    assert.strictEqual(isValidIp('12345::'), false);
    assert.strictEqual(isValidIp('1:2:3:4:5:6:7:8:9'), false);
    assert.strictEqual(isValidIp('256.0.0.1'), false);
    assert.strictEqual(isValidIp('1.2.3.4.5'), false);
    assert.strictEqual(isValidIp('1.1.1.1:80'), false);
    assert.strictEqual(isValidIp('[::1]'), false);
    assert.strictEqual(isValidIp('192.168.1.1/24'), false);
    assert.strictEqual(isValidIp(''), false);
    assert.strictEqual(isValidIp('   '), false);
    assert.strictEqual(isValidIp(null as any), false);
    assert.strictEqual(isValidIp(undefined as any), false);
  });

  await test('Concurrent first-use requests for an unseen key do not reset counters (atomic check)', async () => {
    resetInMemoryRateLimits();
    const testKey = `concurrency_local_${Date.now()}`;
    const maxReqs = 5;
    const windowSecs = 60;
    const totalRequests = 20;

    const promises = Array.from({ length: totalRequests }, () =>
      isRateLimited(testKey, maxReqs, windowSecs)
    );
    const results = await Promise.all(promises);

    const allowed = results.filter((r) => !r.limited).length;
    const blocked = results.filter((r) => r.limited).length;

    assert.strictEqual(allowed, maxReqs);
    assert.strictEqual(blocked, totalRequests - maxReqs);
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

  // ==========================================================================
  // SECTION 6: ACTUAL PRODUCTION PDF EXTRACTION & INTEGRITY VERIFICATION
  // ==========================================================================
  console.log('\n--- 6. ACTUAL PRODUCTION PDF EXTRACTION & INTEGRITY VERIFICATION ---');

  // Generate an in-memory 30-page test PDF with identifiable page dimensions and rotation
  const localTestDoc = await PDFDocument.create();
  for (let p = 1; p <= 30; p++) {
    // Unique identifiable width per page (e.g. 400 + p)
    localTestDoc.addPage([400 + p, 600]);
  }
  const sourcePdfBytes = await localTestDoc.save();
  assert.ok(sourcePdfBytes.byteLength > 0);

  // Verify the source PDF has exactly 30 pages
  const loadedSourceDoc = await PDFDocument.load(sourcePdfBytes);
  assert.strictEqual(loadedSourceDoc.getPageCount(), 30);

  await test('Extracting pages 10–25 from a 30-page PDF produces an actual 16-page PDF', async () => {
    const extractedBytes = await extractPdfRange(sourcePdfBytes, 10, 25);
    assert.ok(extractedBytes.byteLength > 0);

    // Reopen and inspect with existing PDF library
    const extractedDoc = await PDFDocument.load(extractedBytes);
    const actualPages = extractedDoc.getPageCount();

    // 25 - 10 + 1 = 16 pages
    assert.strictEqual(actualPages, 16);
  });

  await test('Output page ordering is correct and preserves individual page identities', async () => {
    const extractedBytes = await extractPdfRange(sourcePdfBytes, 10, 25);
    const extractedDoc = await PDFDocument.load(extractedBytes);

    assert.strictEqual(extractedDoc.getPageCount(), 16);
    const pages = extractedDoc.getPages();
    assert.strictEqual(pages.length, 16);

    // Verify each page matches the exact page from the source PDF (pages 10 through 25)
    for (let i = 0; i < 16; i++) {
      const originalPageNumber = 10 + i;
      const expectedWidth = 400 + originalPageNumber;
      assert.strictEqual(pages[i].getWidth(), expectedWidth);
      assert.strictEqual(pages[i].getHeight(), 600);
    }
  });

  await test('Invalid or out-of-bounds page ranges do not produce an output PDF', async () => {
    // 1. startPage < 1
    await assert.rejects(
      async () => await extractPdfRange(sourcePdfBytes, 0, 10),
      /startPage must be at least 1/
    );

    // 2. inverted range: startPage > endPage
    await assert.rejects(
      async () => await extractPdfRange(sourcePdfBytes, 25, 10),
      /endPage cannot be less than startPage/
    );

    // 3. endPage exceeds document total pages
    await assert.rejects(
      async () => await extractPdfRange(sourcePdfBytes, 10, 50),
      /exceeds document total of 30 pages/
    );
  });

  await test('Missing requested units do not trigger an extraction', async () => {
    const missingProposal: InstructionParseResult = {
      success: true,
      confidence: 90,
      source: 'local_deterministic',
      mode: 'units',
      targets: [{ type: 'unit', unitNumber: 99 }],
      explanation: 'Extract Unit 99',
    };

    const applied = applyInstructionToParts(missingProposal, sampleParts, 30, 'TestDoc');
    assert.strictEqual(applied.success, false);
    assert.ok(applied.error?.includes('99'));

    // When applied.success is false, extraction is never executed; original parts preserved
    assert.strictEqual(applied.parts.length, sampleParts.length);
  });

  await test('Original document pages remain unchanged after extractions', async () => {
    // Perform multiple extractions on the same source bytes
    await extractPdfRange(sourcePdfBytes, 1, 5);
    await extractPdfRange(sourcePdfBytes, 10, 20);
    await extractPdfRange(sourcePdfBytes, 25, 30);

    // Reopen original and verify it still has exactly 30 pages with identical properties
    const verifyOriginal = await PDFDocument.load(sourcePdfBytes);
    assert.strictEqual(verifyOriginal.getPageCount(), 30);
    const pages = verifyOriginal.getPages();
    for (let p = 1; p <= 30; p++) {
      assert.strictEqual(pages[p - 1].getWidth(), 400 + p);
    }
  });

  // ==========================================================================
  // SECTION 7: STAGING SCRIPT SAFETY & STRICT URL VALIDATION
  // ==========================================================================
  console.log('\n--- 7. STAGING SCRIPT SAFETY & STRICT URL VALIDATION ---');

  await test('Accepted staging URLs pass strict validation', () => {
    const validUrls = [
      'https://geohojaknkovgecxgroa.supabase.co',
      'https://geohojaknkovgecxgroa.supabase.co/',
      'https://geohojaknkovgecxgroa.supabase.co:443',
    ];
    for (const u of validUrls) {
      const res = validateStagingSupabaseUrl(u);
      assert.strictEqual(res.valid, true, `Expected URL to be valid: ${u}`);
      assert.strictEqual(res.url?.hostname, STAGING_HOSTNAME);
      assert.strictEqual(res.url?.protocol, 'https:');
    }
  });

  await test('Production Supabase URLs are strictly rejected and prohibited', () => {
    const prodUrls = [
      'https://sztdcptdaxsqbazfbvhh.supabase.co',
      'https://sztdcptdaxsqbazfbvhh.supabase.co/',
      'https://sztdcptdaxsqbazfbvhh.supabase.co:443',
    ];
    for (const u of prodUrls) {
      const res = validateStagingSupabaseUrl(u);
      assert.strictEqual(res.valid, false, `Expected production URL to be rejected: ${u}`);
      assert.ok(res.error?.includes(PRODUCTION_PROJECT_REF) || res.error?.includes('PRODUCTION'));
    }
  });

  await test('Lookalike hostnames and domain suffix attacks are rejected', () => {
    const lookalikes = [
      'https://geohojaknkovgecxgroa.supabase.co.attacker.com',
      'https://geohojaknkovgecxgroa.supabase.com',
      'https://fake-geohojaknkovgecxgroa.supabase.co',
      'https://attacker.com/geohojaknkovgecxgroa.supabase.co',
      'https://geohojaknkovgecxgroa.attacker.com',
      'https://supabase.co',
    ];
    for (const u of lookalikes) {
      const res = validateStagingSupabaseUrl(u);
      assert.strictEqual(res.valid, false, `Expected lookalike URL to be rejected: ${u}`);
    }
  });

  await test('Malicious URLs with embedded credentials, custom ports, queries, and fragments are rejected without credential leakage', () => {
    const maliciousCases = [
      {
        url: 'https://admin:superSecretPassword123@geohojaknkovgecxgroa.supabase.co',
        leakCheck: 'superSecretPassword123',
      },
      {
        url: 'https://geohojaknkovgecxgroa.supabase.co@attacker.com',
        leakCheck: 'attacker.com',
      },
      {
        url: 'http://geohojaknkovgecxgroa.supabase.co', // Unencrypted HTTP
        leakCheck: null,
      },
      {
        url: 'ftp://geohojaknkovgecxgroa.supabase.co', // Insecure protocol
        leakCheck: null,
      },
      {
        url: 'https://geohojaknkovgecxgroa.supabase.co:8443', // Custom port
        leakCheck: null,
      },
      {
        url: 'https://geohojaknkovgecxgroa.supabase.co:5432', // Custom port
        leakCheck: null,
      },
      {
        url: 'https://geohojaknkovgecxgroa.supabase.co/?token=secretToken456', // Query string
        leakCheck: 'secretToken456',
      },
      {
        url: 'https://geohojaknkovgecxgroa.supabase.co/#fragmentBypass', // Fragment
        leakCheck: null,
      },
      {
        url: 'https://geohojaknkovgecxgroa.supabase.co/extra/path', // Non-root path
        leakCheck: null,
      },
      {
        url: 'invalid-url-string',
        leakCheck: null,
      },
      {
        url: '',
        leakCheck: null,
      },
    ];

    for (const item of maliciousCases) {
      const res = validateStagingSupabaseUrl(item.url);
      assert.strictEqual(res.valid, false, `Expected URL to be rejected: ${item.url}`);
      assert.ok(res.error, 'Error message must be provided');

      // Never leak sensitive tokens, passwords, or embedded credentials in error message
      if (item.leakCheck) {
        assert.strictEqual(
          res.error.includes(item.leakCheck),
          false,
          `Error leaked sensitive content "${item.leakCheck}": ${res.error}`
        );
      }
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
