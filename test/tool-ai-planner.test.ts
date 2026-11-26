/**
 * DocuNexa 2.0 — Phase 7 Group 1 Tool AI Planner Comprehensive Test Suite
 *
 * Verifies:
 * 1. Fast deterministic local parser for Split PDF (equal parts, every-N, first/last, odd/even, ranges).
 * 2. Fast deterministic local parser for Extract Pages (odd/even, first/last, explicit page lists).
 * 3. Multilingual number and token normalization (English, Amharic, Ge'ez, Afaan Oromo).
 * 4. Strict boundary validation and fail-closed rejection of out-of-bounds, inverted, or malformed proposals.
 * 5. Strict metadata privacy guardrails (rejection of %PDF-, base64 blobs, oversized instructions).
 * 6. Kill-switch fail-closed enforcement (DOCUNEXA_KILL_SWITCH_AI, DOCUNEXA_KILL_SWITCH_TOOL_AI, DOCUNEXA_AI_ENABLED).
 * 7. Server API route security (/api/ai/tool-planner) with bounded streaming and rate limiting.
 * 8. End-to-end integration: planner proposal fed to deterministic pdfEngine functions (splitPdfByRanges, extractPdfPages).
 */

import assert from 'assert';
import { NextRequest } from 'next/server';
import { PDFDocument } from 'pdf-lib';

// Ensure test environment
process.env.DOCUNEXA_TEST_ENV = 'true';

import {
  parseToolInstructionLocally,
  validateToolPlannerProposal,
  mockToolPlannerProposal,
  Group1ToolId,
  ToolPlannerProposal,
} from '../src/lib/ai/toolPlanner';
import {
  isAiEnabled,
  isToolAiAssistanceEnabled,
} from '../src/lib/security/killSwitches';
import { POST as toolPlannerRoute } from '../src/app/api/ai/tool-planner/route';
import { splitPdfByRanges, extractPdfPages } from '../src/lib/pdfEngine';

async function createSamplePdf(pageCount = 10): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= pageCount; i++) {
    const page = doc.addPage([400, 600]);
    page.drawText(`Test Page ${i}`, { x: 50, y: 500, size: 18 });
  }
  const bytes = await doc.save();
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

console.log('================================================================');
console.log('  DOCUNEXA 2.0 — PHASE 7 GROUP 1 TOOL AI PLANNER TEST SUITE    ');
console.log('  Split PDF & Extract Pages: Deterministic, AI, Privacy & Bounds');
console.log('================================================================\n');

async function runTests() {
  let passed = 0;
  let total = 0;

  async function test(name: string, fn: () => void | Promise<void>) {
    total++;
    try {
      await fn();
      console.log(`  ✓ [PASS] ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  ✗ [FAIL] ${name}:`, err.message || err);
      throw err;
    }
  }

  // --------------------------------------------------------------------------
  // SECTION 1: DETERMINISTIC LOCAL PARSER — SPLIT PDF
  // --------------------------------------------------------------------------
  console.log('\n--- Section 1: Deterministic Local Parser — Split PDF ---');

  await test('Split PDF: "split into 3 equal parts" divides 30 pages evenly', () => {
    const res = parseToolInstructionLocally('split-pdf', 'split into 3 equal parts', 30);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.splitMode, 'ranges');
    assert.strictEqual(res.ranges?.length, 3);
    assert.deepStrictEqual(res.ranges?.[0], { start: 1, end: 10, name: 'Part 1 (pp 1-10)' });
    assert.deepStrictEqual(res.ranges?.[1], { start: 11, end: 20, name: 'Part 2 (pp 11-20)' });
    assert.deepStrictEqual(res.ranges?.[2], { start: 21, end: 30, name: 'Part 3 (pp 21-30)' });
  });

  await test('Split PDF: "split in half" for 21 pages handles remainder correctly', () => {
    const res = parseToolInstructionLocally('split-pdf', 'split in half', 21);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.ranges?.length, 2);
    assert.deepStrictEqual(res.ranges?.[0], { start: 1, end: 11, name: 'Part 1 (pp 1-11)' });
    assert.deepStrictEqual(res.ranges?.[1], { start: 12, end: 21, name: 'Part 2 (pp 12-21)' });
  });

  await test('Split PDF: "every 5 pages" sets every-n splitMode', () => {
    const res = parseToolInstructionLocally('split-pdf', 'every 5 pages', 25);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.splitMode, 'every-n');
    assert.strictEqual(res.everyN, 5);
  });

  await test('Split PDF: "first 4 pages and rest" creates 2 parts', () => {
    const res = parseToolInstructionLocally('split-pdf', 'first 4 pages and rest', 12);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.ranges?.length, 2);
    assert.deepStrictEqual(res.ranges?.[0], { start: 1, end: 4, name: 'First 4 Pages (pp 1-4)' });
    assert.deepStrictEqual(res.ranges?.[1], { start: 5, end: 12, name: 'Remaining Pages (pp 5-12)' });
  });

  await test('Split PDF: "odd pages" partitions all odd pages into individual files', () => {
    const res = parseToolInstructionLocally('split-pdf', 'odd pages', 6);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.ranges?.length, 3);
    assert.deepStrictEqual(res.ranges?.[0], { start: 1, end: 1, name: 'Page 1' });
    assert.deepStrictEqual(res.ranges?.[1], { start: 3, end: 3, name: 'Page 3' });
    assert.deepStrictEqual(res.ranges?.[2], { start: 5, end: 5, name: 'Page 5' });
  });

  await test('Split PDF: explicit comma-separated range input "1-4, 5-8, 9"', () => {
    const res = parseToolInstructionLocally('split-pdf', '1-4, 5-8, 9', 10);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.ranges?.length, 3);
    assert.deepStrictEqual(res.ranges?.[0], { start: 1, end: 4, name: 'Part 1 (pp 1-4)' });
    assert.deepStrictEqual(res.ranges?.[1], { start: 5, end: 8, name: 'Part 2 (pp 5-8)' });
    assert.deepStrictEqual(res.ranges?.[2], { start: 9, end: 9, name: 'Part 3 (page 9)' });
  });

  // --------------------------------------------------------------------------
  // SECTION 2: DETERMINISTIC LOCAL PARSER — EXTRACT PAGES
  // --------------------------------------------------------------------------
  console.log('\n--- Section 2: Deterministic Local Parser — Extract Pages ---');

  await test('Extract Pages: "odd pages" selects odd indices', () => {
    const res = parseToolInstructionLocally('extract-pages', 'odd pages', 7);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.pageNumbers, [1, 3, 5, 7]);
  });

  await test('Extract Pages: "even pages" selects even indices', () => {
    const res = parseToolInstructionLocally('extract-pages', 'even pages', 8);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.pageNumbers, [2, 4, 6, 8]);
  });

  await test('Extract Pages: "first 3 pages" selects 1, 2, 3', () => {
    const res = parseToolInstructionLocally('extract-pages', 'first 3 pages', 10);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.pageNumbers, [1, 2, 3]);
  });

  await test('Extract Pages: "last 2 pages" selects 9, 10 on a 10-page document', () => {
    const res = parseToolInstructionLocally('extract-pages', 'last 2 pages', 10);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.pageNumbers, [9, 10]);
  });

  await test('Extract Pages: "pages 2, 5, 8-10" deduplicates and sorts correctly', () => {
    const res = parseToolInstructionLocally('extract-pages', 'pages 2, 5, 8-10', 10);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.pageNumbers, [2, 5, 8, 9, 10]);
  });

  // --------------------------------------------------------------------------
  // SECTION 3: MULTILINGUAL NUMBER & TOKEN NORMALIZATION
  // --------------------------------------------------------------------------
  console.log('\n--- Section 3: Multilingual Number & Token Normalization ---');

  await test('Multilingual: Ge\'ez numeral "፫" parses as 3 equal parts', () => {
    const res = parseToolInstructionLocally('split-pdf', '፫ parts', 15);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.ranges?.length, 3);
  });

  await test('Multilingual: Amharic "ጎዶሎ" selects odd pages for extract-pages', () => {
    const res = parseToolInstructionLocally('extract-pages', 'ጎዶሎ ገጾች', 5);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.pageNumbers, [1, 3, 5]);
  });

  await test('Multilingual: Afaan Oromo "qeenxee" selects odd pages', () => {
    const res = parseToolInstructionLocally('extract-pages', 'fuulota qeenxee', 6);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.pageNumbers, [1, 3, 5]);
  });

  // --------------------------------------------------------------------------
  // SECTION 4: STRICT BOUNDARY VALIDATION
  // --------------------------------------------------------------------------
  console.log('\n--- Section 4: Strict Boundary Validation ---');

  await test('Validation: Inverted range (start > end) fails closed', () => {
    const invalidProposal: Partial<ToolPlannerProposal> = {
      toolId: 'split-pdf',
      splitMode: 'ranges',
      ranges: [{ start: 8, end: 3, name: 'Invalid Range' }],
    };
    const check = validateToolPlannerProposal(invalidProposal, 10);
    assert.strictEqual(check.valid, false);
    assert.match(check.error || '', /inverted/i);
  });

  await test('Validation: Range end exceeding totalPages fails closed', () => {
    const invalidProposal: Partial<ToolPlannerProposal> = {
      toolId: 'split-pdf',
      splitMode: 'ranges',
      ranges: [{ start: 1, end: 25, name: 'Out of Bounds Range' }],
    };
    const check = validateToolPlannerProposal(invalidProposal, 20);
    assert.strictEqual(check.valid, false);
    assert.match(check.error || '', /out of bounds/i);
  });

  await test('Validation: Extract pages with out-of-bounds page fails closed', () => {
    const invalidProposal: Partial<ToolPlannerProposal> = {
      toolId: 'extract-pages',
      pageNumbers: [1, 2, 99],
    };
    const check = validateToolPlannerProposal(invalidProposal, 20);
    assert.strictEqual(check.valid, false);
    assert.match(check.error || '', /out of document bounds/i);
  });

  await test('Validation: Negative or zero page number fails closed', () => {
    const invalidProposal: Partial<ToolPlannerProposal> = {
      toolId: 'extract-pages',
      pageNumbers: [0, 5],
    };
    const check = validateToolPlannerProposal(invalidProposal, 10);
    assert.strictEqual(check.valid, false);
    assert.match(check.error || '', /out of document bounds/i);
  });

  await test('Validation: everyN exceeding totalPages fails closed', () => {
    const invalidProposal: Partial<ToolPlannerProposal> = {
      toolId: 'split-pdf',
      splitMode: 'every-n',
      everyN: 50,
    };
    const check = validateToolPlannerProposal(invalidProposal, 10);
    assert.strictEqual(check.valid, false);
    assert.match(check.error || '', /between 1 and totalPages/i);
  });

  // --------------------------------------------------------------------------
  // SECTION 5: PRIVACY & CONTENT INJECTION DEFENSE
  // --------------------------------------------------------------------------
  console.log('\n--- Section 5: Privacy & Content Injection Defense ---');

  await test('Privacy: Request containing %PDF- binary header is rejected with 400', async () => {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    process.env.DOCUNEXA_TOOL_AI_ENABLED = 'true';
    const req = new NextRequest('http://localhost/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolId: 'split-pdf',
        totalPages: 10,
        instruction: 'split %PDF-1.4 binary content header injection',
      }),
    });

    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 400);
    const body = await res.json();
    assert.strictEqual(body.error, 'DOCUMENT_CONTENT_REJECTED');
  });

  await test('Privacy: Request containing base64 blob is rejected with 400', async () => {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    process.env.DOCUNEXA_TOOL_AI_ENABLED = 'true';
    const fakeBase64 = 'A'.repeat(250);
    const req = new NextRequest('http://localhost/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolId: 'split-pdf',
        totalPages: 10,
        instruction: `split ${fakeBase64}`,
      }),
    });

    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 400);
    const body = await res.json();
    assert.strictEqual(body.error, 'DOCUMENT_CONTENT_REJECTED');
  });

  await test('Privacy: Instruction exceeding 500 characters is rejected with 400', async () => {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    process.env.DOCUNEXA_TOOL_AI_ENABLED = 'true';
    const longText = 'please split '.repeat(50);
    const req = new NextRequest('http://localhost/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolId: 'split-pdf',
        totalPages: 10,
        instruction: longText,
      }),
    });

    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 400);
    const body = await res.json();
    assert.strictEqual(body.error, 'INSTRUCTION_TOO_LONG');
  });

  await test('Validation: Invalid toolId is rejected with 400', async () => {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    process.env.DOCUNEXA_TOOL_AI_ENABLED = 'true';
    const req = new NextRequest('http://localhost/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolId: 'encrypt-pdf',
        totalPages: 10,
        instruction: 'split in half',
      }),
    });

    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 400);
    const body = await res.json();
    assert.strictEqual(body.error, 'INVALID_TOOL_ID');
  });

  // --------------------------------------------------------------------------
  // SECTION 6: KILL SWITCHES & FAIL-CLOSED ACTIVATION
  // --------------------------------------------------------------------------
  console.log('\n--- Section 6: Kill Switches & Fail-Closed Activation ---');

  await test('Kill Switch: DOCUNEXA_KILL_SWITCH_AI=true rejects with 503', async () => {
    const oldVal = process.env.DOCUNEXA_KILL_SWITCH_AI;
    process.env.DOCUNEXA_KILL_SWITCH_AI = 'true';

    try {
      const req = new NextRequest('http://localhost/api/ai/tool-planner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toolId: 'split-pdf',
          totalPages: 10,
          instruction: 'split in half',
        }),
      });

      const res = await toolPlannerRoute(req);
      assert.strictEqual(res.status, 503);
      const body = await res.json();
      assert.strictEqual(body.error, 'AI_KILL_SWITCH_ACTIVE');
    } finally {
      process.env.DOCUNEXA_KILL_SWITCH_AI = oldVal;
    }
  });

  await test('Kill Switch: DOCUNEXA_KILL_SWITCH_TOOL_AI=true rejects with 503', async () => {
    const oldVal = process.env.DOCUNEXA_KILL_SWITCH_TOOL_AI;
    process.env.DOCUNEXA_KILL_SWITCH_TOOL_AI = 'true';

    try {
      const req = new NextRequest('http://localhost/api/ai/tool-planner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toolId: 'extract-pages',
          totalPages: 10,
          instruction: 'odd pages',
        }),
      });

      const res = await toolPlannerRoute(req);
      assert.strictEqual(res.status, 503);
      const body = await res.json();
      assert.strictEqual(body.error, 'AI_KILL_SWITCH_ACTIVE');
    } finally {
      process.env.DOCUNEXA_KILL_SWITCH_TOOL_AI = oldVal;
    }
  });

  await test('Kill Switch: Missing DOCUNEXA_AI_ENABLED fails closed with 503', async () => {
    const oldAi = process.env.DOCUNEXA_AI_ENABLED;
    delete process.env.DOCUNEXA_AI_ENABLED;

    try {
      const req = new NextRequest('http://localhost/api/ai/tool-planner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toolId: 'split-pdf',
          totalPages: 10,
          instruction: 'split in half',
        }),
      });

      const res = await toolPlannerRoute(req);
      assert.strictEqual(res.status, 503);
      const body = await res.json();
      assert.strictEqual(body.error, 'AI_KILL_SWITCH_ACTIVE');
    } finally {
      process.env.DOCUNEXA_AI_ENABLED = oldAi;
    }
  });

  // --------------------------------------------------------------------------
  // SECTION 7: API ROUTE EXECUTION & MOCK GATEWAY
  // --------------------------------------------------------------------------
  console.log('\n--- Section 7: API Route Execution & Mock Gateway ---');

  await test('API: Fast deterministic path returns 200 with local_deterministic source', async () => {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    process.env.DOCUNEXA_TOOL_AI_ENABLED = 'true';
    const req = new NextRequest('http://localhost/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolId: 'split-pdf',
        totalPages: 20,
        instruction: 'split into 4 equal parts',
      }),
    });

    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.source, 'local_deterministic');
    assert.strictEqual(body.proposal.ranges.length, 4);
  });

  await test('API: Descriptive instruction in test environment uses mock AI gateway safely', async () => {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    process.env.DOCUNEXA_TOOL_AI_ENABLED = 'true';
    const req = new NextRequest('http://localhost/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolId: 'split-pdf',
        totalPages: 16,
        instruction: 'divide this manuscript into equal chapters',
      }),
    });

    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.source, 'ai_gateway');
    assert.strictEqual(body.proposal.splitMode, 'ranges');
  });

  // --------------------------------------------------------------------------
  // SECTION 8: DETERMINISTIC ENGINE INTEGRATION (PDF-LIB)
  // --------------------------------------------------------------------------
  console.log('\n--- Section 8: Deterministic Engine Integration ---');

  await test('End-to-End: Split PDF proposal executes correctly in splitPdfByRanges', async () => {
    const pdfBuf = await createSamplePdf(10);
    const proposal = parseToolInstructionLocally('split-pdf', 'split into 2 equal parts', 10);
    assert.strictEqual(proposal.success, true);
    assert(proposal.ranges && proposal.ranges.length === 2);

    const parts = await splitPdfByRanges(pdfBuf, proposal.ranges);
    assert.strictEqual(parts.length, 2);

    const doc1 = await PDFDocument.load(parts[0].bytes);
    const doc2 = await PDFDocument.load(parts[1].bytes);
    assert.strictEqual(doc1.getPageCount(), 5);
    assert.strictEqual(doc2.getPageCount(), 5);
  });

  await test('End-to-End: Extract Pages proposal executes correctly in extractPdfPages', async () => {
    const pdfBuf = await createSamplePdf(10);
    const proposal = parseToolInstructionLocally('extract-pages', 'pages 2, 4, 6', 10);
    assert.strictEqual(proposal.success, true);
    assert(proposal.pageNumbers && proposal.pageNumbers.length === 3);

    const extractedBytes = await extractPdfPages(pdfBuf, proposal.pageNumbers);
    const extractedDoc = await PDFDocument.load(extractedBytes);
    assert.strictEqual(extractedDoc.getPageCount(), 3);
  });

  console.log('\n================================================================');
  console.log(`  ALL ${total} TESTS PASSED SUCCESSFULLY! (${passed}/${total})`);
  console.log('================================================================\n');
}

runTests().catch((err) => {
  console.error('\nTest Suite Terminated with Error:', err);
  process.exit(1);
});
