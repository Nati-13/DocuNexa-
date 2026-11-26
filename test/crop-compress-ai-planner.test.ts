/**
 * DocuNexa 2.0 — Phase 7 Group 6 Tool AI Planner Comprehensive Test Suite
 *
 * Verifies:
 * 1. Fast deterministic local parser for Crop PDF (margins, header/footer trimming, scopes, multilingual).
 * 2. Mandatory Crop warning and strict non-redaction invariant (no claims of permanent deletion or redaction).
 * 3. Fast deterministic local parser for Compress PDF (low, balanced, strong, multilingual).
 * 4. Technical reality of Compress PDF: identical balanced/strong behavior, no image recompression claims.
 * 5. Strict boundary validation and fail-closed rejection of out-of-bounds or malformed proposals.
 * 6. Metadata privacy guardrails (rejection of %PDF- binary headers and base64 payloads).
 * 7. Kill-switch fail-closed enforcement (DOCUNEXA_KILL_SWITCH_AI, DOCUNEXA_KILL_SWITCH_TOOL_AI).
 * 8. Server API route security (/api/ai/tool-planner) for Group 6 tools.
 * 9. End-to-end integration: planner proposals executed by pdfEngine functions (cropPdf, compressPdf).
 * 10. Complete offline manual operation with zero AI environment variables.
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
  CropConfig,
  CompressConfig,
} from '../src/lib/ai/toolPlanner';
import {
  isAiEnabled,
  isToolAiAssistanceEnabled,
} from '../src/lib/security/killSwitches';
import { POST as toolPlannerRoute } from '../src/app/api/ai/tool-planner/route';
import { cropPdf, compressPdf } from '../src/lib/pdfEngine';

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
console.log('  DOCUNEXA 2.0 — PHASE 7 GROUP 6 TOOL AI PLANNER TEST SUITE    ');
console.log('  Crop PDF & Compress PDF: Deterministic, AI, Privacy & Bounds  ');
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
  // SECTION 1: DETERMINISTIC LOCAL PARSER — CROP PDF
  // --------------------------------------------------------------------------
  console.log('\n--- Section 1: Deterministic Local Parser — Crop PDF ---');

  await test('Crop PDF: default options (margins-5 preset, all pages scope)', () => {
    const res = parseToolInstructionLocally('crop-pdf', 'crop margins', 8);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.source, 'local_deterministic');
    assert.ok(res.cropConfig);
    assert.strictEqual(res.cropConfig.preset, 'margins-5');
    assert.strictEqual(res.cropConfig.scope, 'all');
    assert.strictEqual(res.cropConfig.marginPercent, 5);
  });

  await test('Crop PDF: 10% margins preset detection', () => {
    const res = parseToolInstructionLocally('crop-pdf', 'trim 10% margins across all pages', 8);
    assert.strictEqual(res.success, true);
    assert.ok(res.cropConfig);
    assert.strictEqual(res.cropConfig.preset, 'margins-10');
    assert.strictEqual(res.cropConfig.marginPercent, 10);
    assert.strictEqual(res.cropConfig.scope, 'all');
  });

  await test('Crop PDF: header trimming preset (top 15%)', () => {
    const res = parseToolInstructionLocally('crop-pdf', 'trim top header from document', 5);
    assert.strictEqual(res.success, true);
    assert.ok(res.cropConfig);
    assert.strictEqual(res.cropConfig.preset, 'header');
    assert.strictEqual(res.cropConfig.trimTopPercent, 15);
  });

  await test('Crop PDF: footer trimming preset (bottom 15%)', () => {
    const res = parseToolInstructionLocally('crop-pdf', 'cut bottom 15% footer', 5);
    assert.strictEqual(res.success, true);
    assert.ok(res.cropConfig);
    assert.strictEqual(res.cropConfig.preset, 'footer');
    assert.strictEqual(res.cropConfig.trimBottomPercent, 15);
  });

  await test('Crop PDF: scope detection for current page only', () => {
    const res = parseToolInstructionLocally('crop-pdf', 'trim header on current page only', 5);
    assert.strictEqual(res.success, true);
    assert.ok(res.cropConfig);
    assert.strictEqual(res.cropConfig.preset, 'header');
    assert.strictEqual(res.cropConfig.scope, 'current');
  });

  await test('Crop PDF: multilingual support (Amharic)', () => {
    // Header trim in Amharic
    const resAmhHeader = parseToolInstructionLocally('crop-pdf', 'የላይኛውን ራስጌ ቆርጠህ አውጣ', 6);
    assert.strictEqual(resAmhHeader.success, true);
    assert.ok(resAmhHeader.cropConfig);
    assert.strictEqual(resAmhHeader.cropConfig.preset, 'header');

    // 10% margins on current page in Amharic
    const resAmhScope = parseToolInstructionLocally('crop-pdf', '10% ህዳግ ቁረጥ የአሁኑን ገጽ ብቻ', 6);
    assert.strictEqual(resAmhScope.success, true);
    assert.ok(resAmhScope.cropConfig);
    assert.strictEqual(resAmhScope.cropConfig.preset, 'margins-10');
    assert.strictEqual(resAmhScope.cropConfig.scope, 'current');
  });

  await test('Crop PDF: multilingual support (Afaan Oromo)', () => {
    // Header trim in Afaan Oromo
    const resOrHeader = parseToolInstructionLocally('crop-pdf', 'mata-duree muraa', 6);
    assert.strictEqual(resOrHeader.success, true);
    assert.ok(resOrHeader.cropConfig);
    assert.strictEqual(resOrHeader.cropConfig.preset, 'header');

    // 5% margins on current page in Afaan Oromo
    const resOrMargins = parseToolInstructionLocally('crop-pdf', 'qarqara dhibbeentaa 5 fuula kana qofa', 6);
    assert.strictEqual(resOrMargins.success, true);
    assert.ok(resOrMargins.cropConfig);
    assert.strictEqual(resOrMargins.cropConfig.preset, 'margins-5');
    assert.strictEqual(resOrMargins.cropConfig.scope, 'current');
  });

  await test('Crop PDF: mandatory security warning and strict non-redaction invariant', () => {
    const res = parseToolInstructionLocally('crop-pdf', 'crop 5% margins', 4);
    assert.strictEqual(res.success, true);
    assert.ok(res.warnings && res.warnings.length > 0);
    const expectedWarning = 'Cropping adjusts visible page boundaries. It does not permanently remove underlying document data outside the crop box.';
    assert.ok(res.warnings.includes(expectedWarning));

    // Explanation must never claim redaction, deletion of sensitive data, or permanent removal
    const expl = res.explanation.toLowerCase();
    assert.strictEqual(expl.includes('redact'), false);
    assert.strictEqual(expl.includes('securely delete'), false);
    assert.strictEqual(expl.includes('permanent deletion'), false);
    assert.strictEqual(expl.includes('permanently remove'), false);
  });

  // --------------------------------------------------------------------------
  // SECTION 2: DETERMINISTIC LOCAL PARSER — COMPRESS PDF
  // --------------------------------------------------------------------------
  console.log('\n--- Section 2: Deterministic Local Parser — Compress PDF ---');

  await test('Compress PDF: gentle / low compression mapping', () => {
    const res = parseToolInstructionLocally('compress-pdf', 'gentle compression preserve dpi', 10);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.source, 'local_deterministic');
    assert.ok(res.compressConfig);
    assert.strictEqual(res.compressConfig.level, 'low');
    assert.ok(res.explanation.includes('Gentle'));
  });

  await test('Compress PDF: balanced / standard compression mapping', () => {
    const res = parseToolInstructionLocally('compress-pdf', 'balanced standard compression', 10);
    assert.strictEqual(res.success, true);
    assert.ok(res.compressConfig);
    assert.strictEqual(res.compressConfig.level, 'balanced');
    assert.ok(res.explanation.includes('Balanced'));
    // Must disclose identical balanced/strong behavior
    assert.ok(res.explanation.includes('identical'));
  });

  await test('Compress PDF: high compaction / strong / email mapping', () => {
    const res = parseToolInstructionLocally('compress-pdf', 'maximum compression for email attachment', 10);
    assert.strictEqual(res.success, true);
    assert.ok(res.compressConfig);
    assert.strictEqual(res.compressConfig.level, 'strong');
    assert.ok(res.explanation.includes('High Compaction'));
    // Must disclose identical balanced/strong behavior
    assert.ok(res.explanation.includes('identical'));
  });

  await test('Compress PDF: multilingual support (Amharic & Afaan Oromo)', () => {
    // Amharic: 'ቀላል' (low), 'መካከለኛ' (balanced), 'ከፍተኛ' (strong)
    const resAmhLow = parseToolInstructionLocally('compress-pdf', 'ቀላል ቅነሳ', 5);
    assert.strictEqual(resAmhLow.compressConfig?.level, 'low');

    const resAmhMed = parseToolInstructionLocally('compress-pdf', 'መካከለኛ ቅነሳ', 5);
    assert.strictEqual(resAmhMed.compressConfig?.level, 'balanced');

    const resAmhHigh = parseToolInstructionLocally('compress-pdf', 'ከፍተኛ ቅነሳ', 5);
    assert.strictEqual(resAmhHigh.compressConfig?.level, 'strong');

    // Afaan Oromo: 'salphaa' (low), 'giddu-galeessa' (balanced), 'cimaa' (strong)
    const resOrLow = parseToolInstructionLocally('compress-pdf', 'salphaa', 5);
    assert.strictEqual(resOrLow.compressConfig?.level, 'low');

    const resOrMed = parseToolInstructionLocally('compress-pdf', 'giddu-galeessa', 5);
    assert.strictEqual(resOrMed.compressConfig?.level, 'balanced');

    const resOrHigh = parseToolInstructionLocally('compress-pdf', 'cimaa', 5);
    assert.strictEqual(resOrHigh.compressConfig?.level, 'strong');
  });

  await test('Compress PDF: engine limitation notice present in warnings for balanced and strong', () => {
    const resBalanced = parseToolInstructionLocally('compress-pdf', 'balanced', 4);
    assert.ok(resBalanced.warnings && resBalanced.warnings.length > 0);
    assert.ok(resBalanced.warnings[0].includes('identical object stream compaction'));

    const resStrong = parseToolInstructionLocally('compress-pdf', 'maximum compression', 4);
    assert.ok(resStrong.warnings && resStrong.warnings.length > 0);
    assert.ok(resStrong.warnings[0].includes('identical object stream compaction'));

    // Low does not evaluated with identical notice since low does not use object streams
    const resLow = parseToolInstructionLocally('compress-pdf', 'low', 4);
    assert.strictEqual(resLow.warnings?.length || 0, 0);
  });

  await test('Compress PDF: explanation does NOT promise image downsampling or guaranteed reductions', () => {
    const res = parseToolInstructionLocally('compress-pdf', 'compress document', 4);
    const expl = res.explanation.toLowerCase();
    // It must explicitly state images are NOT downsampled rather than promising downsampling
    assert.ok(expl.includes('not downsampled'));
    assert.strictEqual(expl.includes('dpi reduction'), false);
    assert.strictEqual(expl.includes('guaranteed reduction'), false);
    assert.strictEqual(expl.includes('guaranteed size'), false);
  });

  // --------------------------------------------------------------------------
  // SECTION 3: PROPOSAL VALIDATION & MOCKING
  // --------------------------------------------------------------------------
  console.log('\n--- Section 3: Proposal Validation & Mocking ---');

  await test('Validation: Crop PDF valid proposal passes', () => {
    const val = validateToolPlannerProposal(
      {
        toolId: 'crop-pdf',
        cropConfig: {
          preset: 'margins-5',
          scope: 'all',
          marginPercent: 5,
        },
      },
      8
    );
    assert.strictEqual(val.valid, true);
    assert.ok(val.proposal?.cropConfig);
    assert.strictEqual(val.proposal?.cropConfig.preset, 'margins-5');
    assert.ok(val.proposal?.warnings?.some((w) => w.includes('Cropping adjusts visible page boundaries')));
  });

  await test('Validation: Crop PDF invalid marginPercent (> 40) rejected', () => {
    const val = validateToolPlannerProposal(
      {
        toolId: 'crop-pdf',
        cropConfig: {
          preset: 'margins-5',
          scope: 'all',
          marginPercent: 65,
        },
      },
      8
    );
    assert.strictEqual(val.valid, false);
    assert.ok(val.error?.includes('marginPercent'));
  });

  await test('Validation: Crop PDF explanation containing redaction claims is sanitized', () => {
    const val = validateToolPlannerProposal(
      {
        toolId: 'crop-pdf',
        cropConfig: {
          preset: 'margins-5',
          scope: 'all',
        },
        explanation: 'Redacted sensitive margins and permanently removed confidential information.',
      },
      8
    );
    assert.strictEqual(val.valid, true);
    assert.strictEqual(val.proposal?.explanation.includes('Redacted'), false);
    assert.strictEqual(val.proposal?.explanation.includes('permanently removed'), false);
    assert.ok(val.proposal?.explanation.includes('visible crop boundaries'));
  });

  await test('Validation: Compress PDF valid proposal passes', () => {
    const val = validateToolPlannerProposal(
      {
        toolId: 'compress-pdf',
        compressConfig: {
          level: 'balanced',
        },
      },
      5
    );
    assert.strictEqual(val.valid, true);
    assert.strictEqual(val.proposal?.compressConfig?.level, 'balanced');
    assert.ok(val.proposal?.warnings?.some((w) => w.includes('identical')));
  });

  await test('Validation: Compress PDF invalid level rejected', () => {
    const val = validateToolPlannerProposal(
      {
        toolId: 'compress-pdf',
        compressConfig: {
          level: 'ultra-extreme' as any,
        },
      },
      5
    );
    assert.strictEqual(val.valid, false);
    assert.ok(val.error?.includes('Invalid compression level'));
  });

  await test('Validation: Compress PDF false image DPI claim is sanitized', () => {
    const val = validateToolPlannerProposal(
      {
        toolId: 'compress-pdf',
        compressConfig: {
          level: 'strong',
        },
        explanation: 'Downsampled all images to 72 DPI with guaranteed 50% size reduction.',
      },
      5
    );
    assert.strictEqual(val.valid, true);
    assert.strictEqual(val.proposal?.explanation.includes('Downsampled'), false);
    assert.strictEqual(val.proposal?.explanation.includes('72 DPI'), false);
    assert.ok(val.proposal?.explanation.includes('High Compaction'));
  });

  await test('Mock Generator: Crop PDF & Compress PDF generate valid proposals', () => {
    const mockCrop = mockToolPlannerProposal({
      toolId: 'crop-pdf',
      instruction: 'cut header',
      totalPages: 6,
    });
    assert.strictEqual(mockCrop.success, true);
    assert.strictEqual(mockCrop.toolId, 'crop-pdf');
    assert.strictEqual(mockCrop.cropConfig?.preset, 'header');

    const mockCompress = mockToolPlannerProposal({
      toolId: 'compress-pdf',
      instruction: 'compact document',
      totalPages: 6,
    });
    assert.strictEqual(mockCompress.success, true);
    assert.strictEqual(mockCompress.toolId, 'compress-pdf');
    assert.strictEqual(mockCompress.compressConfig?.level, 'strong');
  });

  // --------------------------------------------------------------------------
  // SECTION 4: METADATA PRIVACY & SECURITY GUARDRAILS
  // --------------------------------------------------------------------------
  console.log('\n--- Section 4: Metadata Privacy & Security Guardrails ---');

  await test('Privacy: reject raw PDF binary headers (%PDF-) in crop instruction', () => {
    const res = parseToolInstructionLocally(
      'crop-pdf',
      '%PDF-1.7 raw binary document header attack',
      5
    );
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.confidence, 0);
    assert.ok(res.error?.includes('Privacy guardrail'));
  });

  await test('Privacy: reject base64 data URLs in compress instruction', () => {
    const res = parseToolInstructionLocally(
      'compress-pdf',
      'compress data:application/pdf;base64,JVBERi0xLjQK...',
      5
    );
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.confidence, 0);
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
    const res = parseToolInstructionLocally('crop-pdf', 'trim header', 5);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.source, 'local_deterministic');
    assert.strictEqual(res.cropConfig?.preset, 'header');
    delete process.env.DOCUNEXA_KILL_SWITCH_AI;
  });

  // --------------------------------------------------------------------------
  // SECTION 6: SERVER API ROUTE INTEGRATION
  // --------------------------------------------------------------------------
  console.log('\n--- Section 6: Server API Route Integration ---');

  process.env.DOCUNEXA_AI_ENABLED = 'true';
  process.env.DOCUNEXA_TOOL_AI_ENABLED = 'true';

  await test('Route: returns valid proposal for Crop PDF', async () => {
    const req = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolId: 'crop-pdf',
        instruction: 'trim 10% margins on all pages',
        totalPages: 6,
      }),
    });

    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.success, true);
    assert.ok(body.proposal?.cropConfig);
    assert.strictEqual(body.proposal.cropConfig.preset, 'margins-10');
    assert.strictEqual(body.proposal.cropConfig.scope, 'all');
  });

  await test('Route: returns valid proposal for Compress PDF', async () => {
    const req = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolId: 'compress-pdf',
        instruction: 'high compaction for email',
        totalPages: 6,
      }),
    });

    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.success, true);
    assert.ok(body.proposal?.compressConfig);
    assert.strictEqual(body.proposal.compressConfig.level, 'strong');
  });

  await test('Route: reject privacy violation payload (%PDF- header)', async () => {
    const req = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolId: 'crop-pdf',
        instruction: '%PDF-1.7 binary content injection',
        totalPages: 4,
      }),
    });

    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 400);
    const body = await res.json();
    assert.strictEqual(body.success, false);
    assert.strictEqual(body.error, 'DOCUMENT_CONTENT_REJECTED');
  });

  // --------------------------------------------------------------------------
  // SECTION 7: END-TO-END EXECUTION WITH PDFENGINE
  // --------------------------------------------------------------------------
  console.log('\n--- Section 7: End-to-End Execution with pdfEngine ---');

  await test('E2E: Crop PDF proposal executes deterministically via cropPdf()', async () => {
    const sampleBytes = await createSamplePdf(4, 'CropE2E');
    const plan = parseToolInstructionLocally('crop-pdf', 'trim 5% margins', 4);
    assert.strictEqual(plan.success, true);
    assert.strictEqual(plan.cropConfig?.marginPercent, 5);

    const croppedBytes = await cropPdf(sampleBytes, { marginPercent: plan.cropConfig?.marginPercent });
    assert.ok(croppedBytes);
    assert.ok(croppedBytes.byteLength > 0);

    const doc = await PDFDocument.load(croppedBytes);
    assert.strictEqual(doc.getPageCount(), 4);
  });

  await test('E2E: Crop PDF header trimming executes deterministically', async () => {
    const sampleBytes = await createSamplePdf(3, 'CropHeader');
    const plan = parseToolInstructionLocally('crop-pdf', 'trim top header', 3);
    assert.strictEqual(plan.success, true);
    assert.strictEqual(plan.cropConfig?.preset, 'header');

    const croppedBytes = await cropPdf(sampleBytes, { trimTopPercent: plan.cropConfig?.trimTopPercent });
    assert.ok(croppedBytes);
    const doc = await PDFDocument.load(croppedBytes);
    assert.strictEqual(doc.getPageCount(), 3);
  });

  await test('E2E: Crop PDF current page only executes deterministically', async () => {
    const sampleBytes = await createSamplePdf(4, 'CropCurrent');
    const plan = parseToolInstructionLocally('crop-pdf', 'trim 10% margins on current page only', 4);
    assert.strictEqual(plan.success, true);
    assert.strictEqual(plan.cropConfig?.scope, 'current');

    // Scope 'current' maps to page 1
    const croppedBytes = await cropPdf(sampleBytes, { marginPercent: 10 }, [1]);
    assert.ok(croppedBytes);
    const doc = await PDFDocument.load(croppedBytes);
    assert.strictEqual(doc.getPageCount(), 4);
  });

  await test('E2E: Compress PDF executes deterministically via compressPdf()', async () => {
    const sampleBytes = await createSamplePdf(3, 'CompressE2E');
    const plan = parseToolInstructionLocally('compress-pdf', 'high compaction', 3);
    assert.strictEqual(plan.success, true);
    assert.strictEqual(plan.compressConfig?.level, 'strong');

    const compressRes = await compressPdf(sampleBytes, plan.compressConfig?.level);
    assert.ok(compressRes);
    assert.ok(compressRes.bytes.byteLength > 0);

    const doc = await PDFDocument.load(compressRes.bytes);
    assert.strictEqual(doc.getPageCount(), 3);
  });

  // --------------------------------------------------------------------------
  // SECTION 8: OFFLINE MANUAL OPERATION
  // --------------------------------------------------------------------------
  console.log('\n--- Section 8: Offline Manual Operation ---');

  await test('E2E: Manual operations work completely offline with zero AI environment variables', async () => {
    delete process.env.NVIDIA_API_KEY;
    delete process.env.AI_GATEWAY_SECONDARY_KEY;

    // Both crop and compress execute locally via pdfEngine without any network or AI keys
    const sampleBytes = await createSamplePdf(2, 'OfflineManual');
    const cropped = await cropPdf(sampleBytes, { marginPercent: 5 });
    const compressed = await compressPdf(sampleBytes);

    assert.ok(cropped.byteLength > 0);
    assert.ok(compressed.bytes.byteLength > 0);
  });

  console.log('\n================================================================');
  console.log(`  ALL ${passed}/${total} GROUP 6 TOOL AI PLANNER TESTS PASSED SUCCESSFULLY`);
  console.log('================================================================\n');
}

runTests().catch((err) => {
  console.error('\n❌ Test Suite Aborted with Error:', err);
  process.exit(1);
});
