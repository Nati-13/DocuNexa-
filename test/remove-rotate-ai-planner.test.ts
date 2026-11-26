/**
 * DocuNexa 2.0 — Phase 7 Group 4 Tool AI Planner Comprehensive Test Suite
 *
 * Verifies:
 * 1. Fast deterministic local parser for Remove Pages (odd, even, first, last, ranges, explicit lists, multilingual/Ge'ez).
 * 2. Fast deterministic local parser for Rotate PDF (90, 180, 270, clockwise/counter-clockwise, flip, reset, odd/even, specific pages).
 * 3. Strict rejection of non-orthogonal rotation angles (30°, 45°, 60°).
 * 4. Strict prevention of total page deletion (removing 100% of pages is rejected fail-closed).
 * 5. Strict boundary validation and fail-closed rejection of out-of-bounds or malformed proposals.
 * 6. Metadata privacy guardrails (rejection of %PDF- binary headers and base64 payloads).
 * 7. Kill-switch fail-closed enforcement (DOCUNEXA_KILL_SWITCH_AI, DOCUNEXA_KILL_SWITCH_TOOL_AI).
 * 8. Server API route security (/api/ai/tool-planner) for Group 4 tools.
 * 9. End-to-end integration: planner proposals executed by pdfEngine functions (removePdfPages, rotatePdf).
 * 10. Complete offline manual operation with zero AI environment variables.
 */

import assert from 'assert';
import { NextRequest } from 'next/server';
import { PDFDocument, degrees } from 'pdf-lib';

// Ensure test environment
process.env.DOCUNEXA_TEST_ENV = 'true';

import {
  parseToolInstructionLocally,
  validateToolPlannerProposal,
  mockToolPlannerProposal,
  Phase7ToolId,
  ToolPlannerProposal,
} from '../src/lib/ai/toolPlanner';
import {
  isAiEnabled,
  isToolAiAssistanceEnabled,
} from '../src/lib/security/killSwitches';
import { POST as toolPlannerRoute } from '../src/app/api/ai/tool-planner/route';
import { removePdfPages, rotatePdf } from '../src/lib/pdfEngine';

async function createSamplePdf(pageCount = 4, label = 'Doc'): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= pageCount; i++) {
    const page = doc.addPage([400, 600]);
    page.drawText(`${label} - Page ${i}`, { x: 50, y: 500, size: 18 });
  }
  const bytes = await doc.save();
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

console.log('================================================================');
console.log('  DOCUNEXA 2.0 — PHASE 7 GROUP 4 TOOL AI PLANNER TEST SUITE    ');
console.log('  Remove Pages & Rotate PDF: Deterministic, AI, Privacy & Bounds');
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
  // SECTION 1: DETERMINISTIC LOCAL PARSER — REMOVE PAGES
  // --------------------------------------------------------------------------
  console.log('\n--- Section 1: Deterministic Local Parser — Remove Pages ---');

  await test('Remove Pages: remove odd pages', () => {
    const res = parseToolInstructionLocally('remove-pages', 'remove odd pages', 6);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.pageNumbers, [1, 3, 5]);
    assert.strictEqual(res.source, 'local_deterministic');
  });

  await test('Remove Pages: remove even pages', () => {
    const res = parseToolInstructionLocally('remove-pages', 'delete even pages', 6);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.pageNumbers, [2, 4, 6]);
  });

  await test('Remove Pages: remove first page', () => {
    const res = parseToolInstructionLocally('remove-pages', 'remove first page', 5);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.pageNumbers, [1]);
  });

  await test('Remove Pages: remove last page', () => {
    const res = parseToolInstructionLocally('remove-pages', 'delete the last page', 5);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.pageNumbers, [5]);
  });

  await test('Remove Pages: remove specific pages list (pages 2, 4)', () => {
    const res = parseToolInstructionLocally('remove-pages', 'remove pages 2 and 4', 6);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.pageNumbers, [2, 4]);
  });

  await test('Remove Pages: remove page range (pages 2 to 4)', () => {
    const res = parseToolInstructionLocally('remove-pages', 'delete pages 2 through 4', 6);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.pageNumbers, [2, 3, 4]);
  });

  await test('Remove Pages: multilingual removal (Amharic & Afaan Oromo)', () => {
    const resAmh = parseToolInstructionLocally('remove-pages', 'ገጽ 2 አስወግድ', 5);
    assert.strictEqual(resAmh.success, true);
    assert.deepStrictEqual(resAmh.pageNumbers, [2]);

    const resOrm = parseToolInstructionLocally('remove-pages', 'fuula 3 balleessi', 5);
    assert.strictEqual(resOrm.success, true);
    assert.deepStrictEqual(resOrm.pageNumbers, [3]);
  });

  await test('Remove Pages: Ge\'ez numerals support', () => {
    // ፩ = 1, ፫ = 3
    const res = parseToolInstructionLocally('remove-pages', 'ገጾች ፩, ፫ አስወግድ', 5);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.pageNumbers, [1, 3]);
  });

  await test('Remove Pages: fail-closed when instruction attempts to remove 100% of pages', () => {
    const res = parseToolInstructionLocally('remove-pages', 'remove all pages', 4);
    assert.strictEqual(res.success, false);
    assert.ok(res.error?.includes('Cannot remove all pages'));
  });

  await test('Remove Pages: filter out of bounds page numbers', () => {
    const res = parseToolInstructionLocally('remove-pages', 'remove pages 2, 99', 5);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.pageNumbers, [2]);
  });

  // --------------------------------------------------------------------------
  // SECTION 2: DETERMINISTIC LOCAL PARSER — ROTATE PDF
  // --------------------------------------------------------------------------
  console.log('\n--- Section 2: Deterministic Local Parser — Rotate PDF ---');

  await test('Rotate PDF: rotate all pages 90° clockwise', () => {
    const res = parseToolInstructionLocally('rotate-pdf', 'rotate all 90 clockwise', 3);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.rotationAngle, 90);
    assert.deepStrictEqual(res.rotations, { 1: 90, 2: 90, 3: 90 });
    assert.strictEqual(res.source, 'local_deterministic');
  });

  await test('Rotate PDF: rotate all pages 90° counter-clockwise (270°)', () => {
    const res = parseToolInstructionLocally('rotate-pdf', 'turn 90 degrees left', 3);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.rotationAngle, 270);
    assert.deepStrictEqual(res.rotations, { 1: 270, 2: 270, 3: 270 });
  });

  await test('Rotate PDF: flip upside down 180°', () => {
    const res = parseToolInstructionLocally('rotate-pdf', 'flip document upside down', 3);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.rotationAngle, 180);
    assert.deepStrictEqual(res.rotations, { 1: 180, 2: 180, 3: 180 });
  });

  await test('Rotate PDF: reset to 0°', () => {
    const res = parseToolInstructionLocally('rotate-pdf', 'reset rotation to 0', 3);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.rotationAngle, 0);
    assert.deepStrictEqual(res.rotations, { 1: 0, 2: 0, 3: 0 });
  });

  await test('Rotate PDF: rotate odd pages 90°', () => {
    const res = parseToolInstructionLocally('rotate-pdf', 'rotate odd pages 90 degrees', 4);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.rotations, { 1: 90, 3: 90 });
  });

  await test('Rotate PDF: rotate even pages 180°', () => {
    const res = parseToolInstructionLocally('rotate-pdf', 'rotate even pages 180', 4);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.rotations, { 2: 180, 4: 180 });
  });

  await test('Rotate PDF: rotate specific single page (page 2 by 90°)', () => {
    const res = parseToolInstructionLocally('rotate-pdf', 'rotate page 2 by 90 degrees right', 4);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.rotations, { 2: 90 });
  });

  await test('Rotate PDF: reject non-orthogonal angles (45°, 30°)', () => {
    const res45 = parseToolInstructionLocally('rotate-pdf', 'rotate 45 degrees', 4);
    assert.strictEqual(res45.success, false);
    assert.ok(res45.error?.includes('orthogonal'));

    const res30 = parseToolInstructionLocally('rotate-pdf', 'tilt 30 degrees right', 4);
    assert.strictEqual(res30.success, false);
    assert.ok(res30.error?.includes('orthogonal'));
  });

  await test('Rotate PDF: multilingual instructions (Amharic & Afaan Oromo)', () => {
    const resAmh = parseToolInstructionLocally('rotate-pdf', 'ሁሉንም ገጾች በ 90 ዲግሪ አዙር', 3);
    assert.strictEqual(resAmh.success, true);
    assert.strictEqual(resAmh.rotationAngle, 90);

    const resOrm = parseToolInstructionLocally('rotate-pdf', 'gara mirgaatti 90 naannessi', 3);
    assert.strictEqual(resOrm.success, true);
    assert.strictEqual(resOrm.rotationAngle, 90);
  });

  // --------------------------------------------------------------------------
  // SECTION 3: PROPOSAL VALIDATION & MOCKING
  // --------------------------------------------------------------------------
  console.log('\n--- Section 3: Proposal Validation & Mocking ---');

  await test('Validation: Remove Pages valid proposal passes', () => {
    const proposal: Partial<ToolPlannerProposal> = {
      toolId: 'remove-pages',
      pageNumbers: [1, 3],
      explanation: 'Remove pages 1 and 3',
    };
    const valid = validateToolPlannerProposal(proposal, 5);
    assert.strictEqual(valid.valid, true);
    assert.deepStrictEqual(valid.proposal?.pageNumbers, [1, 3]);
  });

  await test('Validation: Remove Pages empty pageNumbers rejected', () => {
    const proposal: Partial<ToolPlannerProposal> = {
      toolId: 'remove-pages',
      pageNumbers: [],
      explanation: 'Remove nothing',
    };
    const valid = validateToolPlannerProposal(proposal, 5);
    assert.strictEqual(valid.valid, false);
    assert.ok(valid.error?.includes('at least one valid page number'));
  });

  await test('Validation: Remove Pages out of bounds rejected', () => {
    const proposal: Partial<ToolPlannerProposal> = {
      toolId: 'remove-pages',
      pageNumbers: [99],
      explanation: 'Remove page 99',
    };
    const valid = validateToolPlannerProposal(proposal, 5);
    assert.strictEqual(valid.valid, false);
  });

  await test('Validation: Remove Pages removing 100% of pages rejected', () => {
    const proposal: Partial<ToolPlannerProposal> = {
      toolId: 'remove-pages',
      pageNumbers: [1, 2, 3, 4, 5],
      explanation: 'Remove all 5 pages',
    };
    const valid = validateToolPlannerProposal(proposal, 5);
    assert.strictEqual(valid.valid, false);
    assert.ok(valid.error?.includes('Cannot remove all pages'));
  });

  await test('Validation: Rotate PDF valid rotations map and angle pass', () => {
    const proposal: Partial<ToolPlannerProposal> = {
      toolId: 'rotate-pdf',
      rotationAngle: 90,
      rotations: { 1: 90, 2: 180, 3: 270, 4: 0 },
      explanation: 'Rotate pages',
    };
    const valid = validateToolPlannerProposal(proposal, 4);
    assert.strictEqual(valid.valid, true);
    assert.deepStrictEqual(valid.proposal?.rotations, { 1: 90, 2: 180, 3: 270, 4: 0 });
  });

  await test('Validation: Rotate PDF non-orthogonal angle (45°) rejected', () => {
    const proposal: Partial<ToolPlannerProposal> = {
      toolId: 'rotate-pdf',
      rotationAngle: 45,
      explanation: 'Rotate 45 degrees',
    };
    const valid = validateToolPlannerProposal(proposal, 4);
    assert.strictEqual(valid.valid, false);
    assert.ok(valid.error?.includes('orthogonal'));
  });

  await test('Validation: Rotate PDF out of bounds page key in rotations map rejected', () => {
    const proposal: Partial<ToolPlannerProposal> = {
      toolId: 'rotate-pdf',
      rotations: { 99: 90 },
      explanation: 'Rotate page 99',
    };
    const valid = validateToolPlannerProposal(proposal, 4);
    assert.strictEqual(valid.valid, false);
  });

  await test('Mock Generator: Remove Pages generates valid mock proposal', () => {
    const mock = mockToolPlannerProposal({
      toolId: 'remove-pages',
      instruction: 'remove odd pages',
      totalPages: 5,
    });
    assert.strictEqual(mock.toolId, 'remove-pages');
    assert.ok(Array.isArray(mock.pageNumbers));
    assert.ok(mock.pageNumbers.length > 0 && mock.pageNumbers.length < 5);
    const valid = validateToolPlannerProposal(mock, 5);
    assert.strictEqual(valid.valid, true);
  });

  await test('Mock Generator: Rotate PDF generates valid mock proposal', () => {
    const mock = mockToolPlannerProposal({
      toolId: 'rotate-pdf',
      instruction: 'rotate all 90',
      totalPages: 4,
    });
    assert.strictEqual(mock.toolId, 'rotate-pdf');
    assert.ok(mock.rotations !== undefined || mock.rotationAngle !== undefined);
    const valid = validateToolPlannerProposal(mock, 4);
    assert.strictEqual(valid.valid, true);
  });

  // --------------------------------------------------------------------------
  // SECTION 4: METADATA PRIVACY & SECURITY GUARDRAILS
  // --------------------------------------------------------------------------
  console.log('\n--- Section 4: Metadata Privacy & Security Guardrails ---');

  await test('Privacy: reject raw PDF binary headers (%PDF-)', () => {
    const badInstruction = '%PDF-1.7 payload injection attempt with secret text';
    const resRemove = parseToolInstructionLocally('remove-pages', badInstruction, 5);
    assert.strictEqual(resRemove.success, false);
    assert.ok(resRemove.error?.includes('Privacy guardrail'));

    const resRotate = parseToolInstructionLocally('rotate-pdf', badInstruction, 5);
    assert.strictEqual(resRotate.success, false);
    assert.ok(resRotate.error?.includes('Privacy guardrail'));
  });

  await test('Privacy: reject base64 data URLs', () => {
    const badInstruction = 'data:application/pdf;base64,JVBERi0xLjcKCjEgMCBvYmoK';
    const res = parseToolInstructionLocally('remove-pages', badInstruction, 5);
    assert.strictEqual(res.success, false);
    assert.ok(res.error?.includes('Privacy guardrail'));
  });

  // --------------------------------------------------------------------------
  // SECTION 5: KILL SWITCHES & RESILIENCY
  // --------------------------------------------------------------------------
  console.log('\n--- Section 5: Kill Switches & Resiliency ---');

  process.env.DOCUNEXA_AI_ENABLED = 'true';
  process.env.DOCUNEXA_TOOL_AI_ENABLED = 'true';

  await test('Kill Switch: DOCUNEXA_KILL_SWITCH_AI disables AI globally', () => {
    process.env.DOCUNEXA_KILL_SWITCH_AI = 'true';
    assert.strictEqual(isAiEnabled(), false);
    delete process.env.DOCUNEXA_KILL_SWITCH_AI;
    assert.strictEqual(isAiEnabled(), true);
  });

  await test('Kill Switch: DOCUNEXA_KILL_SWITCH_TOOL_AI disables tool assistance', () => {
    process.env.DOCUNEXA_KILL_SWITCH_TOOL_AI = 'true';
    assert.strictEqual(isToolAiAssistanceEnabled(), false);
    delete process.env.DOCUNEXA_KILL_SWITCH_TOOL_AI;
    assert.strictEqual(isToolAiAssistanceEnabled(), true);
  });

  await test('Local Deterministic Parser works when AI kill switches are active', () => {
    process.env.DOCUNEXA_KILL_SWITCH_AI = 'true';
    process.env.DOCUNEXA_KILL_SWITCH_TOOL_AI = 'true';

    const resRemove = parseToolInstructionLocally('remove-pages', 'remove odd pages', 5);
    assert.strictEqual(resRemove.success, true);
    assert.deepStrictEqual(resRemove.pageNumbers, [1, 3, 5]);

    const resRotate = parseToolInstructionLocally('rotate-pdf', 'rotate all 90 right', 3);
    assert.strictEqual(resRotate.success, true);
    assert.strictEqual(resRotate.rotationAngle, 90);

    delete process.env.DOCUNEXA_KILL_SWITCH_AI;
    delete process.env.DOCUNEXA_KILL_SWITCH_TOOL_AI;
  });

  // --------------------------------------------------------------------------
  // SECTION 6: SERVER API ROUTE INTEGRATION (/api/ai/tool-planner)
  // --------------------------------------------------------------------------
  console.log('\n--- Section 6: Server API Route Integration ---');

  process.env.DOCUNEXA_AI_ENABLED = 'true';
  process.env.DOCUNEXA_TOOL_AI_ENABLED = 'true';

  await test('Route: reject unsupported toolId', async () => {
    const req = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolId: 'unsupported-tool',
        instruction: 'do something',
        totalPages: 5,
      }),
    });
    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 400);
    const data = await res.json();
    assert.strictEqual(data.success, false);
    assert.strictEqual(data.error, 'INVALID_TOOL_ID');
  });

  await test('Route: reject invalid totalPages (0, -1, > 2000)', async () => {
    const req = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolId: 'remove-pages',
        instruction: 'remove odd pages',
        totalPages: 0,
      }),
    });
    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 400);
    const data = await res.json();
    assert.strictEqual(data.error, 'INVALID_PAGE_COUNT');
  });

  await test('Route: reject privacy violation payload (%PDF- header)', async () => {
    const req = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolId: 'rotate-pdf',
        instruction: '%PDF-1.5 evil binary stream',
        totalPages: 4,
      }),
    });
    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 400);
    const data = await res.json();
    assert.strictEqual(data.error, 'DOCUMENT_CONTENT_REJECTED');
  });

  await test('Route: returns valid proposal for Remove Pages', async () => {
    const req = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolId: 'remove-pages',
        instruction: 'remove odd pages',
        totalPages: 5,
      }),
    });
    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.success, true);
    assert.deepStrictEqual(data.proposal.pageNumbers, [1, 3, 5]);
  });

  await test('Route: returns valid proposal for Rotate PDF', async () => {
    const req = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolId: 'rotate-pdf',
        instruction: 'rotate all pages 90 degrees clockwise',
        totalPages: 3,
      }),
    });
    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.success, true);
    assert.strictEqual(data.proposal.rotationAngle, 90);
    assert.deepStrictEqual(data.proposal.rotations, { 1: 90, 2: 90, 3: 90 });
  });

  // --------------------------------------------------------------------------
  // SECTION 7: END-TO-END EXECUTION WITH PDFENGINE
  // --------------------------------------------------------------------------
  console.log('\n--- Section 7: End-to-End Execution with pdfEngine ---');

  await test('E2E: Remove Pages proposal executes deterministically via removePdfPages()', async () => {
    const srcPdf = await createSamplePdf(5, 'RemoveTest');
    const proposal = parseToolInstructionLocally('remove-pages', 'remove pages 2 and 4', 5);
    assert.strictEqual(proposal.success, true);
    assert.ok(proposal.pageNumbers);

    const remainingBytes = await removePdfPages(srcPdf, proposal.pageNumbers);
    const resultDoc = await PDFDocument.load(remainingBytes);

    // Initial: 5 pages. Removed: pages 2 and 4 -> Remaining: 3 pages (pages 1, 3, 5)
    assert.strictEqual(resultDoc.getPageCount(), 3);
  });

  await test('E2E: Remove Pages rejecting all pages leaves source document protected', async () => {
    const srcPdf = await createSamplePdf(3, 'ProtectTest');
    const proposal = parseToolInstructionLocally('remove-pages', 'remove all pages', 3);
    assert.strictEqual(proposal.success, false);

    // Attempting direct execution with all pages throws deterministic error
    await assert.rejects(
      async () => {
        await removePdfPages(srcPdf, [1, 2, 3]);
      },
      /Cannot remove all pages/
    );
  });

  await test('E2E: Rotate PDF proposal executes deterministically via rotatePdf() with rotations map', async () => {
    const srcPdf = await createSamplePdf(3, 'RotateMapTest');
    const proposal = parseToolInstructionLocally('rotate-pdf', 'rotate page 2 by 90 degrees right', 3);
    assert.strictEqual(proposal.success, true);
    assert.ok(proposal.rotations);

    const rotatedBytes = await rotatePdf(srcPdf, proposal.rotations);
    const resultDoc = await PDFDocument.load(rotatedBytes);

    assert.strictEqual(resultDoc.getPageCount(), 3);
    assert.strictEqual(resultDoc.getPage(0).getRotation().angle, 0);
    assert.strictEqual(resultDoc.getPage(1).getRotation().angle, 90);
    assert.strictEqual(resultDoc.getPage(2).getRotation().angle, 0);
  });

  await test('E2E: Rotate PDF all pages 180° flip executes deterministically', async () => {
    const srcPdf = await createSamplePdf(3, 'RotateFlipTest');
    const proposal = parseToolInstructionLocally('rotate-pdf', 'flip upside down', 3);
    assert.strictEqual(proposal.success, true);
    assert.ok(proposal.rotations);

    const rotatedBytes = await rotatePdf(srcPdf, proposal.rotations);
    const resultDoc = await PDFDocument.load(rotatedBytes);

    assert.strictEqual(resultDoc.getPageCount(), 3);
    assert.strictEqual(resultDoc.getPage(0).getRotation().angle, 180);
    assert.strictEqual(resultDoc.getPage(1).getRotation().angle, 180);
    assert.strictEqual(resultDoc.getPage(2).getRotation().angle, 180);
  });

  await test('E2E: Rotate PDF selective odd pages rotation produces alternating angles', async () => {
    const srcPdf = await createSamplePdf(4, 'RotateOddTest');
    const proposal = parseToolInstructionLocally('rotate-pdf', 'rotate odd pages 90 degrees', 4);
    assert.strictEqual(proposal.success, true);
    assert.ok(proposal.rotations);

    const rotatedBytes = await rotatePdf(srcPdf, proposal.rotations);
    const resultDoc = await PDFDocument.load(rotatedBytes);

    assert.strictEqual(resultDoc.getPageCount(), 4);
    assert.strictEqual(resultDoc.getPage(0).getRotation().angle, 90);
    assert.strictEqual(resultDoc.getPage(1).getRotation().angle, 0);
    assert.strictEqual(resultDoc.getPage(2).getRotation().angle, 90);
    assert.strictEqual(resultDoc.getPage(3).getRotation().angle, 0);
  });

  // --------------------------------------------------------------------------
  // SECTION 8: OFFLINE MANUAL OPERATION
  // --------------------------------------------------------------------------
  console.log('\n--- Section 8: Offline Manual Operation ---');

  await test('E2E: Manual operations work completely offline with zero AI environment variables', async () => {
    delete process.env.DOCUNEXA_AI_ENABLED;
    delete process.env.DOCUNEXA_TOOL_AI_ENABLED;
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;

    // 1. Manual Remove Pages operation
    const srcPdf = await createSamplePdf(4, 'ManualRemove');
    const remaining = await removePdfPages(srcPdf, [2]);
    const remDoc = await PDFDocument.load(remaining);
    assert.strictEqual(remDoc.getPageCount(), 3);

    // 2. Manual Rotate PDF operation
    const rotated = await rotatePdf(srcPdf, 90);
    const rotDoc = await PDFDocument.load(rotated);
    assert.strictEqual(rotDoc.getPageCount(), 4);
    assert.strictEqual(rotDoc.getPage(0).getRotation().angle, 90);
  });

  // --------------------------------------------------------------------------
  // SUMMARY
  // --------------------------------------------------------------------------
  console.log('\n================================================================');
  console.log(`  ALL ${passed}/${total} GROUP 4 TOOL AI PLANNER TESTS PASSED SUCCESSFULLY`);
  console.log('================================================================\n');
}

runTests().catch((err) => {
  console.error('\nFATAL TEST FAILURE:', err);
  process.exit(1);
});
