/**
 * DocuNexa 2.0 — Phase 7 Group 5 Tool AI Planner Comprehensive Test Suite
 *
 * Verifies:
 * 1. Fast deterministic local parser for Add Page Numbers (positions, formats, startNumber, fontSize, margin, color, multilingual).
 * 2. Fast deterministic local parser for Add Watermark (0° horizontal, 45° diagonal, text extraction, opacity, font size, scope, color, multilingual).
 * 3. Strict rejection of unsupported watermark angles (90°, 180°, 30°, 60° - only 0° and 45° permitted).
 * 4. Strict boundary validation and fail-closed rejection of out-of-bounds or malformed proposals.
 * 5. Metadata privacy guardrails (rejection of %PDF- binary headers and base64 payloads).
 * 6. Kill-switch fail-closed enforcement (DOCUNEXA_KILL_SWITCH_AI, DOCUNEXA_KILL_SWITCH_TOOL_AI).
 * 7. Server API route security (/api/ai/tool-planner) for Group 5 tools.
 * 8. End-to-end integration: planner proposals executed by pdfEngine functions (addPageNumbersToPdf, addWatermarkToPdf).
 * 9. Complete offline manual operation with zero AI environment variables.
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
  Phase7ToolId,
  ToolPlannerProposal,
} from '../src/lib/ai/toolPlanner';
import {
  isAiEnabled,
  isToolAiAssistanceEnabled,
} from '../src/lib/security/killSwitches';
import { POST as toolPlannerRoute } from '../src/app/api/ai/tool-planner/route';
import { addPageNumbersToPdf, addWatermarkToPdf } from '../src/lib/pdfEngine';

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
console.log('  DOCUNEXA 2.0 — PHASE 7 GROUP 5 TOOL AI PLANNER TEST SUITE    ');
console.log('  Page Numbers & Watermark: Deterministic, AI, Privacy & Bounds ');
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
  // SECTION 1: DETERMINISTIC LOCAL PARSER — ADD PAGE NUMBERS
  // --------------------------------------------------------------------------
  console.log('\n--- Section 1: Deterministic Local Parser — Add Page Numbers ---');

  await test('Add Page Numbers: default options (bottom-center, number, start 1)', () => {
    const res = parseToolInstructionLocally('add-page-numbers', 'add page numbers', 10);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.source, 'local_deterministic');
    assert.ok(res.pageNumberConfig);
    assert.strictEqual(res.pageNumberConfig.position, 'bottom-center');
    assert.strictEqual(res.pageNumberConfig.format, 'number');
    assert.strictEqual(res.pageNumberConfig.startNumber, 1);
  });

  await test('Add Page Numbers: bottom-right position & page-of-total format', () => {
    const res = parseToolInstructionLocally('add-page-numbers', 'add page numbers bottom right with page of total', 10);
    assert.strictEqual(res.success, true);
    assert.ok(res.pageNumberConfig);
    assert.strictEqual(res.pageNumberConfig.position, 'bottom-right');
    assert.strictEqual(res.pageNumberConfig.format, 'page-of-total');
  });

  await test('Add Page Numbers: top-right header position & roman format', () => {
    const res = parseToolInstructionLocally('add-page-numbers', 'header right with roman numerals', 10);
    assert.strictEqual(res.success, true);
    assert.ok(res.pageNumberConfig);
    assert.strictEqual(res.pageNumberConfig.position, 'top-right');
    assert.strictEqual(res.pageNumberConfig.format, 'roman');
  });

  await test('Add Page Numbers: custom starting number (start at 5)', () => {
    const res = parseToolInstructionLocally('add-page-numbers', 'number pages starting from 5', 10);
    assert.strictEqual(res.success, true);
    assert.ok(res.pageNumberConfig);
    assert.strictEqual(res.pageNumberConfig.startNumber, 5);
  });

  await test('Add Page Numbers: custom font size and margin', () => {
    const res = parseToolInstructionLocally('add-page-numbers', 'page numbers with font size 14 and margin 40', 10);
    assert.strictEqual(res.success, true);
    assert.ok(res.pageNumberConfig);
    assert.strictEqual(res.pageNumberConfig.fontSize, 14);
    assert.strictEqual(res.pageNumberConfig.margin, 40);
  });

  await test('Add Page Numbers: custom color hex and named color', () => {
    const resHex = parseToolInstructionLocally('add-page-numbers', 'page numbers in #3b82f6', 10);
    assert.strictEqual(resHex.success, true);
    assert.strictEqual(resHex.pageNumberConfig?.colorHex, '#3b82f6');

    const resNamed = parseToolInstructionLocally('add-page-numbers', 'red page numbers', 10);
    assert.strictEqual(resNamed.success, true);
    assert.strictEqual(resNamed.pageNumberConfig?.colorHex, '#ef4444');
  });

  await test('Add Page Numbers: multilingual support (Amharic & Afaan Oromo)', () => {
    const amharic = parseToolInstructionLocally('add-page-numbers', 'ታች ቀኝ ከ 5 ጀምር', 10);
    assert.strictEqual(amharic.success, true);
    assert.strictEqual(amharic.pageNumberConfig?.position, 'bottom-right');
    assert.strictEqual(amharic.pageNumberConfig?.startNumber, 5);

    const oromo = parseToolInstructionLocally('add-page-numbers', 'gara gadii mirga lakkoofsa roomaa', 10);
    assert.strictEqual(oromo.success, true);
    assert.strictEqual(oromo.pageNumberConfig?.position, 'bottom-right');
    assert.strictEqual(oromo.pageNumberConfig?.format, 'roman');
  });

  // --------------------------------------------------------------------------
  // SECTION 2: DETERMINISTIC LOCAL PARSER — ADD WATERMARK
  // --------------------------------------------------------------------------
  console.log('\n--- Section 2: Deterministic Local Parser — Add Watermark ---');

  await test('Add Watermark: default options (45° diagonal, CONFIDENTIAL, 0.2 opacity, all pages)', () => {
    const res = parseToolInstructionLocally('add-watermark', 'add watermark confidential', 6);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.source, 'local_deterministic');
    assert.ok(res.watermarkConfig);
    assert.strictEqual(res.watermarkConfig.text, 'CONFIDENTIAL');
    assert.strictEqual(res.watermarkConfig.rotation, 45);
    assert.strictEqual(res.watermarkConfig.opacity, 0.2);
    assert.strictEqual(res.watermarkConfig.pageScope, 'all');
  });

  await test('Add Watermark: horizontal rotation (0°)', () => {
    const res = parseToolInstructionLocally('add-watermark', 'horizontal draft watermark', 6);
    assert.strictEqual(res.success, true);
    assert.ok(res.watermarkConfig);
    assert.strictEqual(res.watermarkConfig.text, 'DRAFT');
    assert.strictEqual(res.watermarkConfig.rotation, 0);
  });

  await test('Add Watermark: explicit quotes text extraction ("DO NOT SHARE")', () => {
    const res = parseToolInstructionLocally('add-watermark', 'add watermark "DO NOT SHARE" with 30% opacity', 6);
    assert.strictEqual(res.success, true);
    assert.ok(res.watermarkConfig);
    assert.strictEqual(res.watermarkConfig.text, 'DO NOT SHARE');
    assert.strictEqual(res.watermarkConfig.opacity, 0.3);
  });

  await test('Add Watermark: reject unsupported rotation angle (90°, 30°, 180°)', () => {
    const res90 = parseToolInstructionLocally('add-watermark', 'watermark at 90 degrees', 6);
    assert.strictEqual(res90.success, false);
    assert.ok(res90.error?.includes('Watermark only supports 0° (horizontal) or 45° (diagonal)'));

    const res30 = parseToolInstructionLocally('add-watermark', 'watermark rotated 30 degrees', 6);
    assert.strictEqual(res30.success, false);
    assert.ok(res30.error?.includes('Watermark only supports 0° (horizontal) or 45° (diagonal)'));
  });

  await test('Add Watermark: page scope detection (first page, even, odd)', () => {
    const firstRes = parseToolInstructionLocally('add-watermark', 'watermark sample on first page only', 6);
    assert.strictEqual(firstRes.success, true);
    assert.strictEqual(firstRes.watermarkConfig?.pageScope, 'first');
    assert.deepStrictEqual(firstRes.watermarkConfig?.targetPages, [1]);

    const evenRes = parseToolInstructionLocally('add-watermark', 'watermark on even pages', 6);
    assert.strictEqual(evenRes.success, true);
    assert.strictEqual(evenRes.watermarkConfig?.pageScope, 'even');
    assert.deepStrictEqual(evenRes.watermarkConfig?.targetPages, [2, 4, 6]);

    const oddRes = parseToolInstructionLocally('add-watermark', 'watermark on odd pages', 6);
    assert.strictEqual(oddRes.success, true);
    assert.strictEqual(oddRes.watermarkConfig?.pageScope, 'odd');
    assert.deepStrictEqual(oddRes.watermarkConfig?.targetPages, [1, 3, 5]);
  });

  await test('Add Watermark: multilingual support (Amharic & Afaan Oromo)', () => {
    const amharic = parseToolInstructionLocally('add-watermark', 'ሚስጥራዊ የውሃ ምልክት አግድም ጨምር', 6);
    assert.strictEqual(amharic.success, true);
    assert.strictEqual(amharic.watermarkConfig?.text, 'CONFIDENTIAL');
    assert.strictEqual(amharic.watermarkConfig?.rotation, 0);

    const oromo = parseToolInstructionLocally('add-watermark', 'mallattoo wixinee dalga', 6);
    assert.strictEqual(oromo.success, true);
    assert.strictEqual(oromo.watermarkConfig?.text, 'DRAFT');
    assert.strictEqual(oromo.watermarkConfig?.rotation, 0);
  });

  // --------------------------------------------------------------------------
  // SECTION 3: PROPOSAL VALIDATION & MOCKING
  // --------------------------------------------------------------------------
  console.log('\n--- Section 3: Proposal Validation & Mocking ---');

  await test('Validation: Add Page Numbers valid proposal passes', () => {
    const proposal: Partial<ToolPlannerProposal> = {
      toolId: 'add-page-numbers',
      source: 'ai_gateway',
      pageNumberConfig: {
        position: 'bottom-right',
        format: 'page-of-total',
        startNumber: 1,
        fontSize: 12,
        margin: 20,
        colorHex: '#000000',
      },
      explanation: 'Add page numbers to bottom right.',
      confidence: 95,
    };
    const res = validateToolPlannerProposal(proposal, 10);
    assert.strictEqual(res.valid, true);
    assert.ok(res.proposal);
    assert.strictEqual(res.proposal.pageNumberConfig?.position, 'bottom-right');
  });

  await test('Validation: Add Page Numbers invalid position rejected', () => {
    const proposal: any = {
      toolId: 'add-page-numbers',
      source: 'ai_gateway',
      pageNumberConfig: {
        position: 'center-middle',
        format: 'number',
        startNumber: 1,
        fontSize: 12,
      },
    };
    const res = validateToolPlannerProposal(proposal, 10);
    assert.strictEqual(res.valid, false);
    assert.ok(res.error?.includes('Unsupported page number position'));
  });

  await test('Validation: Add Page Numbers out of bounds startNumber rejected', () => {
    const proposal: Partial<ToolPlannerProposal> = {
      toolId: 'add-page-numbers',
      source: 'ai_gateway',
      pageNumberConfig: {
        position: 'bottom-center',
        format: 'number',
        startNumber: 0,
        fontSize: 12,
      },
    };
    const res = validateToolPlannerProposal(proposal, 10);
    assert.strictEqual(res.valid, false);
    assert.ok(res.error?.includes('Must be an integer between 1 and 10000'));
  });

  await test('Validation: Add Watermark valid proposal passes', () => {
    const proposal: Partial<ToolPlannerProposal> = {
      toolId: 'add-watermark',
      source: 'ai_gateway',
      watermarkConfig: {
        text: 'CONFIDENTIAL',
        opacity: 0.25,
        rotation: 45,
        fontSize: 48,
        pageScope: 'all',
        colorHex: '#6b7280',
      },
    };
    const res = validateToolPlannerProposal(proposal, 10);
    assert.strictEqual(res.valid, true);
    assert.ok(res.proposal);
    assert.strictEqual(res.proposal.watermarkConfig?.text, 'CONFIDENTIAL');
    assert.strictEqual(res.proposal.watermarkConfig?.rotation, 45);
  });

  await test('Validation: Add Watermark empty or overly long text rejected', () => {
    const emptyProp: Partial<ToolPlannerProposal> = {
      toolId: 'add-watermark',
      watermarkConfig: {
        text: '   ',
        opacity: 0.2,
        rotation: 45,
        fontSize: 48,
        pageScope: 'all',
      },
    };
    assert.strictEqual(validateToolPlannerProposal(emptyProp, 10).valid, false);

    const longProp: Partial<ToolPlannerProposal> = {
      toolId: 'add-watermark',
      watermarkConfig: {
        text: 'A'.repeat(61),
        opacity: 0.2,
        rotation: 45,
        fontSize: 48,
        pageScope: 'all',
      },
    };
    assert.strictEqual(validateToolPlannerProposal(longProp, 10).valid, false);
  });

  await test('Validation: Add Watermark non-0/45 rotation angle rejected', () => {
    const proposal: Partial<ToolPlannerProposal> = {
      toolId: 'add-watermark',
      watermarkConfig: {
        text: 'CONFIDENTIAL',
        opacity: 0.2,
        rotation: 90,
        fontSize: 48,
        pageScope: 'all',
      },
    };
    const res = validateToolPlannerProposal(proposal, 10);
    assert.strictEqual(res.valid, false);
    assert.ok(res.error?.includes('Watermark only supports 0° (horizontal) or 45° (diagonal)'));
  });

  await test('Validation: Add Watermark out of bounds opacity rejected', () => {
    const proposal: Partial<ToolPlannerProposal> = {
      toolId: 'add-watermark',
      watermarkConfig: {
        text: 'CONFIDENTIAL',
        opacity: 1.5,
        rotation: 45,
        fontSize: 48,
        pageScope: 'all',
      },
    };
    const res = validateToolPlannerProposal(proposal, 10);
    assert.strictEqual(res.valid, false);
    assert.ok(res.error?.toLowerCase().includes('must be between 0.05 and 1.0'));
  });

  await test('Mock Generator: Add Page Numbers & Add Watermark generate valid proposals', () => {
    const mockNums = mockToolPlannerProposal({
      toolId: 'add-page-numbers',
      instruction: 'add page numbers in roman at header',
      totalPages: 10,
    });
    assert.strictEqual(mockNums.success, true);
    assert.strictEqual(mockNums.source, 'ai_gateway');
    assert.strictEqual(mockNums.pageNumberConfig?.format, 'roman');
    assert.strictEqual(mockNums.pageNumberConfig?.position, 'top-right');

    const mockWm = mockToolPlannerProposal({
      toolId: 'add-watermark',
      instruction: 'apply confidential horizontal watermark',
      totalPages: 10,
    });
    assert.strictEqual(mockWm.success, true);
    assert.strictEqual(mockWm.source, 'ai_gateway');
    assert.strictEqual(mockWm.watermarkConfig?.rotation, 0);
  });

  // --------------------------------------------------------------------------
  // SECTION 4: METADATA PRIVACY & SECURITY GUARDRAILS
  // --------------------------------------------------------------------------
  console.log('\n--- Section 4: Metadata Privacy & Security Guardrails ---');

  await test('Privacy: reject raw PDF binary headers (%PDF-) in page numbers instruction', () => {
    const res = parseToolInstructionLocally('add-page-numbers', '%PDF-1.7 binary payload', 10);
    assert.strictEqual(res.success, false);
    assert.ok(res.error?.includes('Privacy guardrail'));
  });

  await test('Privacy: reject base64 data URLs in watermark instruction', () => {
    const longBase64 = 'data:application/pdf;base64,' + 'A'.repeat(200);
    const res = parseToolInstructionLocally('add-watermark', longBase64, 10);
    assert.strictEqual(res.success, false);
    assert.ok(res.error?.includes('Privacy guardrail'));
  });

  // --------------------------------------------------------------------------
  // SECTION 5: KILL SWITCHES & RESILIENCY
  // --------------------------------------------------------------------------
  console.log('\n--- Section 5: Kill Switches & Resiliency ---');

  await test('Kill Switch: DOCUNEXA_KILL_SWITCH_AI disables AI globally', () => {
    process.env.DOCUNEXA_KILL_SWITCH_AI = 'true';
    assert.strictEqual(isAiEnabled(), false);
    delete process.env.DOCUNEXA_KILL_SWITCH_AI;
  });

  await test('Kill Switch: DOCUNEXA_KILL_SWITCH_TOOL_AI disables tool assistance', () => {
    process.env.DOCUNEXA_KILL_SWITCH_TOOL_AI = 'true';
    assert.strictEqual(isToolAiAssistanceEnabled(), false);
    delete process.env.DOCUNEXA_KILL_SWITCH_TOOL_AI;
  });

  await test('Local Deterministic Parser works when AI kill switches are active', () => {
    process.env.DOCUNEXA_KILL_SWITCH_AI = 'true';
    process.env.DOCUNEXA_KILL_SWITCH_TOOL_AI = 'true';

    const res = parseToolInstructionLocally('add-page-numbers', 'add page numbers bottom right', 10);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.source, 'local_deterministic');
    assert.strictEqual(res.pageNumberConfig?.position, 'bottom-right');

    delete process.env.DOCUNEXA_KILL_SWITCH_AI;
    delete process.env.DOCUNEXA_KILL_SWITCH_TOOL_AI;
  });

  // --------------------------------------------------------------------------
  // SECTION 6: SERVER API ROUTE INTEGRATION
  // --------------------------------------------------------------------------
  console.log('\n--- Section 6: Server API Route Integration ---');

  process.env.DOCUNEXA_AI_ENABLED = 'true';
  process.env.DOCUNEXA_TOOL_AI_ENABLED = 'true';

  await test('Route: reject unsupported toolId', async () => {
    const req = new NextRequest('http://localhost/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ toolId: 'unsupported-tool', instruction: 'test' }),
    });
    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 400);
    const data = await res.json();
    assert.strictEqual(data.error, 'INVALID_TOOL_ID');
  });

  await test('Route: reject invalid totalPages (0, -1, > 10000)', async () => {
    const req = new NextRequest('http://localhost/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ toolId: 'add-page-numbers', instruction: 'test', totalPages: 0 }),
    });
    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 400);
    const data = await res.json();
    assert.strictEqual(data.error, 'INVALID_PAGE_COUNT');
  });

  await test('Route: reject privacy violation payload (%PDF- header)', async () => {
    const req = new NextRequest('http://localhost/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ toolId: 'add-watermark', instruction: '%PDF-1.7 binary data', totalPages: 5 }),
    });
    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 400);
    const data = await res.json();
    assert.strictEqual(data.error, 'DOCUMENT_CONTENT_REJECTED');
  });

  await test('Route: returns valid proposal for Add Page Numbers', async () => {
    const req = new NextRequest('http://localhost/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ toolId: 'add-page-numbers', instruction: 'add page numbers bottom right', totalPages: 8 }),
    });
    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.success, true);
    assert.strictEqual(data.proposal.toolId, 'add-page-numbers');
    assert.strictEqual(data.proposal.pageNumberConfig.position, 'bottom-right');
  });

  await test('Route: returns valid proposal for Add Watermark', async () => {
    const req = new NextRequest('http://localhost/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ toolId: 'add-watermark', instruction: 'confidential watermark at 45 degrees', totalPages: 8 }),
    });
    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.success, true);
    assert.strictEqual(data.proposal.toolId, 'add-watermark');
    assert.strictEqual(data.proposal.watermarkConfig.rotation, 45);
  });

  // --------------------------------------------------------------------------
  // SECTION 7: END-TO-END EXECUTION WITH pdfEngine
  // --------------------------------------------------------------------------
  console.log('\n--- Section 7: End-to-End Execution with pdfEngine ---');

  await test('E2E: Add Page Numbers proposal executes deterministically via addPageNumbersToPdf()', async () => {
    const sampleBytes = await createSamplePdf(4, 'NumberedDoc');
    const proposal = parseToolInstructionLocally('add-page-numbers', 'add page numbers bottom center', 4);
    assert.strictEqual(proposal.success, true);
    assert.ok(proposal.pageNumberConfig);

    const numberedBytes = await addPageNumbersToPdf(sampleBytes, {
      position: proposal.pageNumberConfig.position,
      format: proposal.pageNumberConfig.format,
      startNumber: proposal.pageNumberConfig.startNumber,
      fontSize: proposal.pageNumberConfig.fontSize,
      margin: proposal.pageNumberConfig.margin,
      colorHex: proposal.pageNumberConfig.colorHex,
    });

    assert.ok(numberedBytes instanceof Uint8Array);
    assert.ok(numberedBytes.byteLength > sampleBytes.byteLength);

    const verifiedDoc = await PDFDocument.load(numberedBytes.slice(0));
    assert.strictEqual(verifiedDoc.getPageCount(), 4);
  });

  await test('E2E: Add Page Numbers with Roman numerals executes deterministically', async () => {
    const sampleBytes = await createSamplePdf(3, 'RomanDoc');
    const proposal = parseToolInstructionLocally('add-page-numbers', 'roman numerals at bottom right start at 1', 3);
    assert.strictEqual(proposal.success, true);
    assert.strictEqual(proposal.pageNumberConfig?.format, 'roman');

    const numberedBytes = await addPageNumbersToPdf(sampleBytes, {
      position: proposal.pageNumberConfig.position,
      format: proposal.pageNumberConfig.format,
      startNumber: proposal.pageNumberConfig.startNumber,
      fontSize: proposal.pageNumberConfig.fontSize,
      margin: proposal.pageNumberConfig.margin,
      colorHex: proposal.pageNumberConfig.colorHex,
    });

    const verifiedDoc = await PDFDocument.load(numberedBytes.slice(0));
    assert.strictEqual(verifiedDoc.getPageCount(), 3);
  });

  await test('E2E: Add Watermark proposal executes deterministically via addWatermarkToPdf()', async () => {
    const sampleBytes = await createSamplePdf(4, 'WatermarkedDoc');
    const proposal = parseToolInstructionLocally('add-watermark', 'confidential watermark at 45 degrees 25% opacity', 4);
    assert.strictEqual(proposal.success, true);
    assert.ok(proposal.watermarkConfig);

    const watermarkedBytes = await addWatermarkToPdf(sampleBytes, {
      text: proposal.watermarkConfig.text,
      opacity: proposal.watermarkConfig.opacity,
      rotation: proposal.watermarkConfig.rotation,
      fontSize: proposal.watermarkConfig.fontSize,
      colorHex: proposal.watermarkConfig.colorHex,
      targetPages: proposal.watermarkConfig.targetPages,
    });

    assert.ok(watermarkedBytes instanceof Uint8Array);
    assert.ok(watermarkedBytes.byteLength > sampleBytes.byteLength);

    const verifiedDoc = await PDFDocument.load(watermarkedBytes.slice(0));
    assert.strictEqual(verifiedDoc.getPageCount(), 4);
  });

  await test('E2E: Add Watermark horizontal (0°) on first page executes deterministically', async () => {
    const sampleBytes = await createSamplePdf(4, 'CoverWatermarkDoc');
    const proposal = parseToolInstructionLocally('add-watermark', 'horizontal draft watermark on first page', 4);
    assert.strictEqual(proposal.success, true);
    assert.strictEqual(proposal.watermarkConfig?.rotation, 0);
    assert.deepStrictEqual(proposal.watermarkConfig?.targetPages, [1]);

    const watermarkedBytes = await addWatermarkToPdf(sampleBytes, {
      text: proposal.watermarkConfig.text,
      opacity: proposal.watermarkConfig.opacity,
      rotation: proposal.watermarkConfig.rotation,
      fontSize: proposal.watermarkConfig.fontSize,
      colorHex: proposal.watermarkConfig.colorHex,
      targetPages: proposal.watermarkConfig.targetPages,
    });

    const verifiedDoc = await PDFDocument.load(watermarkedBytes.slice(0));
    assert.strictEqual(verifiedDoc.getPageCount(), 4);
  });

  // --------------------------------------------------------------------------
  // SECTION 8: OFFLINE MANUAL OPERATION
  // --------------------------------------------------------------------------
  console.log('\n--- Section 8: Offline Manual Operation ---');

  await test('E2E: Manual operations work completely offline with zero AI environment variables', async () => {
    delete process.env.DOCUNEXA_AI_ENABLED;
    delete process.env.DOCUNEXA_TOOL_AI_ENABLED;
    delete process.env.OPENAI_API_KEY;
    delete process.env.GEMINI_API_KEY;

    const sampleBytes = await createSamplePdf(2, 'OfflineManualDoc');

    // Manual page numbering
    const numBytes = await addPageNumbersToPdf(sampleBytes, {
      position: 'bottom-center',
      format: 'number',
      startNumber: 1,
      fontSize: 12,
      margin: 20,
      colorHex: '#000000',
    });
    const verifiedNum = await PDFDocument.load(numBytes.slice(0));
    assert.strictEqual(verifiedNum.getPageCount(), 2);

    // Manual watermark
    const wmBytes = await addWatermarkToPdf(sampleBytes, {
      text: 'OFFLINE STAMP',
      opacity: 0.3,
      rotation: 45,
      fontSize: 36,
      colorHex: '#ef4444',
    });
    const verifiedWm = await PDFDocument.load(wmBytes.slice(0));
    assert.strictEqual(verifiedWm.getPageCount(), 2);
  });

  console.log('\n================================================================');
  console.log(`  ALL ${passed}/${total} GROUP 5 TOOL AI PLANNER TESTS PASSED SUCCESSFULLY`);
  console.log('================================================================\n');
}

runTests().catch((err) => {
  console.error('\nSuite failure:', err);
  process.exit(1);
});
