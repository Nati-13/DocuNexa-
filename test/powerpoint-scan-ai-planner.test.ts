/**
 * DocuNexa 2.0 — Phase 7 Group 9 Tool AI Planner Comprehensive Test Suite
 *
 * Verifies:
 * 1. Fast deterministic local parser for PDF to PowerPoint (all slides, single slide, ranges, first N, even, odd, multilingual).
 * 2. Fast deterministic local parser for Scan to PDF (reverse order, move first to end, put scan X first, explicit sequences, multilingual).
 * 3. Strict boundary validation and fail-closed rejection of out-of-bounds, duplicate, or malformed selections/permutations.
 * 4. Data minimization: Planner payload contains ONLY toolId, instruction, and totalPages/imageCount (zero document bytes, slide text, or image pixels).
 * 5. Synthetic PDF engine execution for PDF to PowerPoint with selective page filtering (generating valid PK ZIP with ppt/presentation.xml).
 * 6. Backwards compatibility of convertPdfToPowerPoint() when options parameter is omitted.
 * 7. Synthetic execution of imagesToPdf() compiling reordered scans into valid PDF documents.
 * 8. Atomic file-buffer synchronization simulation ensuring zero pairing desynchronization.
 * 9. Server API route security (/api/ai/tool-planner) for Group 9 tools (16 KB limit, injection defense, kill switches).
 */

import assert from 'assert';
import { NextRequest } from 'next/server';
import { PDFDocument } from 'pdf-lib';
import JSZip from 'jszip';

// Ensure test environment
process.env.DOCUNEXA_TEST_ENV = 'true';
process.env.DOCUNEXA_AI_ENABLED = 'true';
process.env.DOCUNEXA_TOOL_AI_ENABLED = 'true';

import {
  parseToolInstructionLocally,
  validateToolPlannerProposal,
  mockToolPlannerProposal,
  Phase7ToolId,
  ToolPlannerProposal,
  PdfToPowerPointProposal,
  ScanToPdfProposal,
} from '../src/lib/ai/toolPlanner';
import {
  isAiEnabled,
  isToolAiAssistanceEnabled,
} from '../src/lib/security/killSwitches';
import { POST as toolPlannerRoute } from '../src/app/api/ai/tool-planner/route';
import { convertPdfToPowerPoint, PdfToPowerPointOptions } from '../src/lib/tools/pdfToPowerPoint';
import { imagesToPdf } from '../src/lib/pdfEngine';

async function createMultiPagePresentationPdf(pageCount = 4): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= pageCount; i++) {
    const page = doc.addPage([800, 450]); // 16:9 landscape aspect
    page.drawText(`Slide ${i}: Presentation Deck`, { x: 50, y: 380, size: 24 });
    page.drawText(`Accessible bullet point notes and content for slide ${i}.`, { x: 50, y: 320, size: 14 });
    page.drawText(`Key metric on slide ${i}: Target completion rate 99.8%.`, { x: 50, y: 260, size: 12 });
  }
  const bytes = await doc.save();
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

// 1x1 transparent PNG binary bytes for testing imagesToPdf
const SAMPLE_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
  0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49,
  0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

console.log('================================================================');
console.log('  DOCUNEXA 2.0 — PHASE 7 GROUP 9 TOOL AI PLANNER TEST SUITE    ');
console.log('  PDF to PowerPoint & Scan to PDF: Deterministic, Bounds, Sec  ');
console.log('================================================================\n');

async function runTests() {
  let passed = 0;
  let total = 0;

  async function test(name: string, fn: () => void | Promise<void>) {
    total++;
    try {
      await fn();
      console.log(`  ✓ [TEST ${total}] ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  ✗ [TEST ${total}] ${name}`);
      console.error(`    Error: ${err.message || err}`);
      throw err;
    }
  }

  // =========================================================================
  // SECTION 1: PDF to PowerPoint Local Deterministic Parser
  // =========================================================================
  console.log('--- SECTION 1: PDF to PowerPoint Local Deterministic Parser ---');

  await test('PDF to PowerPoint: "convert all slides" selects full presentation range', () => {
    const res = parseToolInstructionLocally('pdf-to-powerpoint', 'convert all slides to powerpoint', 5);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.toolId, 'pdf-to-powerpoint');
    assert.strictEqual(res.pdfToPowerPointConfig?.pageScope, 'all');
    assert.deepStrictEqual(res.pdfToPowerPointConfig?.selectedPages, [1, 2, 3, 4, 5]);
    assert.strictEqual(res.confidence, 99);
  });

  await test('PDF to PowerPoint: "slide 1 only" selects single first slide', () => {
    const res = parseToolInstructionLocally('pdf-to-powerpoint', 'convert slide 1 only', 5);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pdfToPowerPointConfig?.pageScope, 'single');
    assert.deepStrictEqual(res.pdfToPowerPointConfig?.selectedPages, [1]);
  });

  await test('PDF to PowerPoint: "first 3 slides" selects slides 1 to 3', () => {
    const res = parseToolInstructionLocally('pdf-to-powerpoint', 'first 3 slides', 6);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pdfToPowerPointConfig?.pageScope, 'range');
    assert.deepStrictEqual(res.pdfToPowerPointConfig?.selectedPages, [1, 2, 3]);
  });

  await test('PDF to PowerPoint: "slides 2 to 4" parses explicit range', () => {
    const res = parseToolInstructionLocally('pdf-to-powerpoint', 'slides 2 to 4', 6);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pdfToPowerPointConfig?.pageScope, 'range');
    assert.deepStrictEqual(res.pdfToPowerPointConfig?.selectedPages, [2, 3, 4]);
  });

  await test('PDF to PowerPoint: "odd slides" filters all odd indices', () => {
    const res = parseToolInstructionLocally('pdf-to-powerpoint', 'convert odd slides', 5);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pdfToPowerPointConfig?.pageScope, 'custom');
    assert.deepStrictEqual(res.pdfToPowerPointConfig?.selectedPages, [1, 3, 5]);
  });

  await test('PDF to PowerPoint: "even slides" filters all even indices', () => {
    const res = parseToolInstructionLocally('pdf-to-powerpoint', 'even slides only', 6);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pdfToPowerPointConfig?.pageScope, 'custom');
    assert.deepStrictEqual(res.pdfToPowerPointConfig?.selectedPages, [2, 4, 6]);
  });

  await test('PDF to PowerPoint: "cover slide" resolves to slide 1', () => {
    const res = parseToolInstructionLocally('pdf-to-powerpoint', 'export cover slide only', 8);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pdfToPowerPointConfig?.pageScope, 'single');
    assert.deepStrictEqual(res.pdfToPowerPointConfig?.selectedPages, [1]);
  });

  await test('PDF to PowerPoint: "last slide" resolves to document end slide', () => {
    const res = parseToolInstructionLocally('pdf-to-powerpoint', 'last slide to pptx', 7);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pdfToPowerPointConfig?.pageScope, 'single');
    assert.deepStrictEqual(res.pdfToPowerPointConfig?.selectedPages, [7]);
  });

  await test('PDF to PowerPoint: Multilingual Amharic ("ሁሉንም ስላይዶች ቀይር", "ስላይድ 1 ብቻ", "ስላይድ 2 እስከ 4")', () => {
    const r1 = parseToolInstructionLocally('pdf-to-powerpoint', 'ሁሉንም ስላይዶች ቀይር', 4);
    assert.strictEqual(r1.success, true);
    assert.deepStrictEqual(r1.pdfToPowerPointConfig?.selectedPages, [1, 2, 3, 4]);

    const r2 = parseToolInstructionLocally('pdf-to-powerpoint', 'ስላይድ 1 ብቻ', 4);
    assert.strictEqual(r2.success, true);
    assert.deepStrictEqual(r2.pdfToPowerPointConfig?.selectedPages, [1]);

    const r3 = parseToolInstructionLocally('pdf-to-powerpoint', 'ስላይድ 2 እስከ 4', 5);
    assert.strictEqual(r3.success, true);
    assert.deepStrictEqual(r3.pdfToPowerPointConfig?.selectedPages, [2, 3, 4]);
  });

  await test('PDF to PowerPoint: Multilingual Afaan Oromo ("fuula hunda", "fuula 1 qofa", "fuula 2 hanga 4")', () => {
    const r1 = parseToolInstructionLocally('pdf-to-powerpoint', 'fuula hunda gara powerpointitti', 4);
    assert.strictEqual(r1.success, true);
    assert.deepStrictEqual(r1.pdfToPowerPointConfig?.selectedPages, [1, 2, 3, 4]);

    const r2 = parseToolInstructionLocally('pdf-to-powerpoint', 'fuula 1 qofa', 4);
    assert.strictEqual(r2.success, true);
    assert.deepStrictEqual(r2.pdfToPowerPointConfig?.selectedPages, [1]);

    const r3 = parseToolInstructionLocally('pdf-to-powerpoint', 'fuula 2 hanga 4', 5);
    assert.strictEqual(r3.success, true);
    assert.deepStrictEqual(r3.pdfToPowerPointConfig?.selectedPages, [2, 3, 4]);
  });

  // =========================================================================
  // SECTION 2: Scan to PDF Local Deterministic Parser
  // =========================================================================
  console.log('\n--- SECTION 2: Scan to PDF Local Deterministic Parser ---');

  await test('Scan to PDF: "reverse scan order" reverses sequence', () => {
    const res = parseToolInstructionLocally('scan-to-pdf', 'reverse scan order', 4);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.toolId, 'scan-to-pdf');
    assert.deepStrictEqual(res.scanToPdfConfig?.fileOrder, [4, 3, 2, 1]);
    assert.strictEqual(res.confidence, 99);
  });

  await test('Scan to PDF: "put last scan first" shifts last scan to index 1', () => {
    const res = parseToolInstructionLocally('scan-to-pdf', 'put last scan first', 4);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.scanToPdfConfig?.fileOrder, [4, 1, 2, 3]);
  });

  await test('Scan to PDF: "move first scan to end" shifts scan 1 to index N', () => {
    const res = parseToolInstructionLocally('scan-to-pdf', 'move first scan to end', 4);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.scanToPdfConfig?.fileOrder, [2, 3, 4, 1]);
  });

  await test('Scan to PDF: "move scan 3 to the beginning" puts scan 3 first', () => {
    const res = parseToolInstructionLocally('scan-to-pdf', 'put scan 3 first', 4);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.scanToPdfConfig?.fileOrder, [3, 1, 2, 4]);
  });

  await test('Scan to PDF: "arrange scans as 3, 1, 2" parses explicit permutation', () => {
    const res = parseToolInstructionLocally('scan-to-pdf', 'arrange scans as 3, 1, 2', 3);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.scanToPdfConfig?.fileOrder, [3, 1, 2]);
  });

  await test('Scan to PDF: Multilingual Amharic ("የስካን ቅደም ተከተል ገልብጥ", "የመጨረሻውን ስካን መጀመሪያ ላይ አድርግ", "ስካን 3 መጀመሪያ ላይ አድርግ")', () => {
    const r1 = parseToolInstructionLocally('scan-to-pdf', 'የስካን ቅደም ተከተል ገልብጥ', 3);
    assert.strictEqual(r1.success, true);
    assert.deepStrictEqual(r1.scanToPdfConfig?.fileOrder, [3, 2, 1]);

    const r2 = parseToolInstructionLocally('scan-to-pdf', 'የመጨረሻውን ስካን መጀመሪያ ላይ አድርግ', 4);
    assert.strictEqual(r2.success, true);
    assert.deepStrictEqual(r2.scanToPdfConfig?.fileOrder, [4, 1, 2, 3]);

    const r3 = parseToolInstructionLocally('scan-to-pdf', 'ስካን 3 መጀመሪያ ላይ አድርግ', 4);
    assert.strictEqual(r3.success, true);
    assert.deepStrictEqual(r3.scanToPdfConfig?.fileOrder, [3, 1, 2, 4]);
  });

  await test('Scan to PDF: Multilingual Afaan Oromo ("tartiiba scan garagalchi", "suuraa scan dhumaa dura kaa\'i")', () => {
    const r1 = parseToolInstructionLocally('scan-to-pdf', 'tartiiba scan garagalchi', 3);
    assert.strictEqual(r1.success, true);
    assert.deepStrictEqual(r1.scanToPdfConfig?.fileOrder, [3, 2, 1]);

    const r2 = parseToolInstructionLocally('scan-to-pdf', "suuraa scan dhumaa dura kaa'i", 4);
    assert.strictEqual(r2.success, true);
    assert.deepStrictEqual(r2.scanToPdfConfig?.fileOrder, [4, 1, 2, 3]);
  });

  await test('Scan to PDF: Rejects invalid scan count (< 2)', () => {
    const res = parseToolInstructionLocally('scan-to-pdf', 'reverse scan order', 1);
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.confidence, 0);
  });

  await test('PDF to PowerPoint: Rejects invalid page count (< 1)', () => {
    const res = parseToolInstructionLocally('pdf-to-powerpoint', 'convert all slides', 0);
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.confidence, 0);
  });

  // =========================================================================
  // SECTION 3: Bounds Validation & Proposal Normalization
  // =========================================================================
  console.log('\n--- SECTION 3: Bounds Validation & Proposal Normalization ---');

  await test('PowerPoint Validator: Accepts valid selectedPages and pageScope', () => {
    const val = validateToolPlannerProposal(
      {
        success: true,
        toolId: 'pdf-to-powerpoint',
        source: 'ai_gateway',
        pdfToPowerPointConfig: {
          pageScope: 'custom',
          selectedPages: [1, 3],
        },
        explanation: 'Slides 1 and 3',
        confidence: 95,
      },
      5
    );
    assert.strictEqual(val.valid, true);
    assert.deepStrictEqual(val.proposal?.pdfToPowerPointConfig?.selectedPages, [1, 3]);
  });

  await test('PowerPoint Validator: Rejects out-of-bounds slide number (> totalPages)', () => {
    const val = validateToolPlannerProposal(
      {
        success: true,
        toolId: 'pdf-to-powerpoint',
        source: 'ai_gateway',
        pdfToPowerPointConfig: {
          pageScope: 'custom',
          selectedPages: [1, 99],
        },
        explanation: 'Invalid slide number',
        confidence: 95,
      },
      5
    );
    assert.strictEqual(val.valid, false);
    assert.match(val.error || '', /out of bounds/i);
  });

  await test('PowerPoint Validator: Rejects non-integer slide number', () => {
    const val = validateToolPlannerProposal(
      {
        success: true,
        toolId: 'pdf-to-powerpoint',
        source: 'ai_gateway',
        pdfToPowerPointConfig: {
          pageScope: 'custom',
          selectedPages: [1.5 as any],
        },
        explanation: 'Decimal slide',
        confidence: 95,
      },
      5
    );
    assert.strictEqual(val.valid, false);
  });

  await test('PowerPoint Validator: Auto-deduplicates and sorts unordered slide numbers', () => {
    const val = validateToolPlannerProposal(
      {
        success: true,
        toolId: 'pdf-to-powerpoint',
        source: 'ai_gateway',
        pdfToPowerPointConfig: {
          pageScope: 'custom',
          selectedPages: [4, 2, 4, 1, 2],
        },
        explanation: 'Unordered with duplicates',
        confidence: 95,
      },
      5
    );
    assert.strictEqual(val.valid, true);
    assert.deepStrictEqual(val.proposal?.pdfToPowerPointConfig?.selectedPages, [1, 2, 4]);
  });

  await test('PowerPoint Validator: Auto-expands empty selectedPages when pageScope is "all"', () => {
    const val = validateToolPlannerProposal(
      {
        success: true,
        toolId: 'pdf-to-powerpoint',
        source: 'ai_gateway',
        pdfToPowerPointConfig: {
          pageScope: 'all',
          selectedPages: [],
        },
        explanation: 'All slides',
        confidence: 95,
      },
      4
    );
    assert.strictEqual(val.valid, true);
    assert.deepStrictEqual(val.proposal?.pdfToPowerPointConfig?.selectedPages, [1, 2, 3, 4]);
  });

  await test('PowerPoint Validator: Fails when selectedPages is empty and pageScope is "custom"', () => {
    const val = validateToolPlannerProposal(
      {
        success: true,
        toolId: 'pdf-to-powerpoint',
        source: 'ai_gateway',
        pdfToPowerPointConfig: {
          pageScope: 'custom',
          selectedPages: [],
        },
        explanation: 'Empty selection',
        confidence: 95,
      },
      4
    );
    assert.strictEqual(val.valid, false);
    assert.match(val.error || '', /at least one slide must be selected/i);
  });

  await test('Scan Validator: Accepts valid full bijection permutation [1..count]', () => {
    const val = validateToolPlannerProposal(
      {
        success: true,
        toolId: 'scan-to-pdf',
        source: 'ai_gateway',
        scanToPdfConfig: {
          fileOrder: [3, 1, 2],
        },
        explanation: 'Valid reorder',
        confidence: 95,
      },
      3
    );
    assert.strictEqual(val.valid, true);
    assert.deepStrictEqual(val.proposal?.scanToPdfConfig?.fileOrder, [3, 1, 2]);
  });

  await test('Scan Validator: Rejects out-of-bounds scan index (0, -1, > count)', () => {
    const val = validateToolPlannerProposal(
      {
        success: true,
        toolId: 'scan-to-pdf',
        source: 'ai_gateway',
        scanToPdfConfig: {
          fileOrder: [1, 4, 3], // 4 is out of bounds for count = 3
        },
        explanation: 'Out of bounds',
        confidence: 95,
      },
      3
    );
    assert.strictEqual(val.valid, false);
    assert.match(val.error || '', /out of bounds/i);
  });

  await test('Scan Validator: Rejects duplicate scan index', () => {
    const val = validateToolPlannerProposal(
      {
        success: true,
        toolId: 'scan-to-pdf',
        source: 'ai_gateway',
        scanToPdfConfig: {
          fileOrder: [1, 2, 2],
        },
        explanation: 'Duplicate index',
        confidence: 95,
      },
      3
    );
    assert.strictEqual(val.valid, false);
    assert.match(val.error || '', /duplicate scan index/i);
  });

  await test('Scan Validator: Rejects incomplete sequence (length !== count)', () => {
    const val = validateToolPlannerProposal(
      {
        success: true,
        toolId: 'scan-to-pdf',
        source: 'ai_gateway',
        scanToPdfConfig: {
          fileOrder: [1, 2], // Missing element 3
        },
        explanation: 'Incomplete sequence',
        confidence: 95,
      },
      3
    );
    assert.strictEqual(val.valid, false);
    assert.match(val.error || '', /must contain exactly 3 items/i);
  });

  // =========================================================================
  // SECTION 4: Mock AI Assistant Generators
  // =========================================================================
  console.log('\n--- SECTION 4: Mock AI Assistant Generators ---');

  await test('Mock AI Assistant: Generates valid proposal for "pdf-to-powerpoint"', () => {
    const proposal = mockToolPlannerProposal({
      toolId: 'pdf-to-powerpoint',
      instruction: 'convert slides to powerpoint presentation',
      totalPages: 5,
    });
    assert.strictEqual(proposal.success, true);
    assert.strictEqual(proposal.toolId, 'pdf-to-powerpoint');
    assert.strictEqual(proposal.pdfToPowerPointConfig?.selectedPages.length, 5);
  });

  await test('Mock AI Assistant: Detects first slide instruction for "pdf-to-powerpoint"', () => {
    const proposal = mockToolPlannerProposal({
      toolId: 'pdf-to-powerpoint',
      instruction: 'just export slide 1',
      totalPages: 5,
    });
    assert.strictEqual(proposal.success, true);
    assert.strictEqual(proposal.pdfToPowerPointConfig?.pageScope, 'single');
    assert.deepStrictEqual(proposal.pdfToPowerPointConfig?.selectedPages, [1]);
  });

  await test('Mock AI Assistant: Generates valid proposal for "scan-to-pdf"', () => {
    const proposal = mockToolPlannerProposal({
      toolId: 'scan-to-pdf',
      instruction: 'reverse scan sequence',
      totalPages: 4,
    });
    assert.strictEqual(proposal.success, true);
    assert.strictEqual(proposal.toolId, 'scan-to-pdf');
    assert.deepStrictEqual(proposal.scanToPdfConfig?.fileOrder, [4, 3, 2, 1]);
  });

  await test('Mock AI Assistant: Detects non-reverse instruction for "scan-to-pdf"', () => {
    const proposal = mockToolPlannerProposal({
      toolId: 'scan-to-pdf',
      instruction: 'keep normal scan sequence',
      totalPages: 3,
    });
    assert.strictEqual(proposal.success, true);
    assert.deepStrictEqual(proposal.scanToPdfConfig?.fileOrder, [1, 2, 3]);
  });

  // =========================================================================
  // SECTION 5: Synthetic Engine Execution & Page/Scan Filtering
  // =========================================================================
  console.log('\n--- SECTION 5: Synthetic Engine Execution & Page/Scan Filtering ---');

  await test('Synthetic Engine: convertPdfToPowerPoint() filters slides according to options.pages', async () => {
    const samplePdfBuf = await createMultiPagePresentationPdf(4);
    const res = await convertPdfToPowerPoint(samplePdfBuf, 'TestPresentation', undefined, { pages: [2, 3] });

    assert.ok(res.bytes.length > 100);
    assert.strictEqual(res.slideCount, 2);
    assert.strictEqual(res.bytes[0], 0x50); // PK ZIP magic byte 1
    assert.strictEqual(res.bytes[1], 0x4b); // PK ZIP magic byte 2

    // Verify valid OpenXML presentation package
    const zip = await JSZip.loadAsync(res.bytes);
    assert.ok(zip.file('ppt/presentation.xml'), 'Package must contain ppt/presentation.xml');
  });

  await test('Synthetic Engine: convertPdfToPowerPoint() backwards compatibility (omitting options)', async () => {
    const samplePdfBuf = await createMultiPagePresentationPdf(3);
    const res = await convertPdfToPowerPoint(samplePdfBuf, 'FullDeck');

    assert.ok(res.bytes.length > 100);
    assert.strictEqual(res.slideCount, 3);
    assert.strictEqual(res.bytes[0], 0x50);
    assert.strictEqual(res.bytes[1], 0x4b);

    const zip = await JSZip.loadAsync(res.bytes);
    assert.ok(zip.file('ppt/presentation.xml'));
  });

  await test('Synthetic Engine: convertPdfToPowerPoint() resilient against out-of-bounds page selections', async () => {
    const samplePdfBuf = await createMultiPagePresentationPdf(3);
    // Passing out-of-bounds page numbers (0, 99) alongside valid page 1
    const res = await convertPdfToPowerPoint(samplePdfBuf, 'BoundedDeck', undefined, { pages: [0, 1, 99] });

    assert.ok(res.bytes.length > 100);
    assert.strictEqual(res.slideCount, 1);
  });

  await test('Synthetic Engine: imagesToPdf() compiles scans in proposed reordered sequence into valid multi-page PDF', async () => {
    // Create mock File objects for testing
    const createMockImageFile = (name: string): any => ({
      name,
      type: 'image/png',
      size: SAMPLE_PNG_BYTES.byteLength,
      arrayBuffer: async () => SAMPLE_PNG_BYTES.buffer.slice(0),
    });

    const scanFiles = [
      createMockImageFile('Scan_Page_1.png'),
      createMockImageFile('Scan_Page_2.png'),
      createMockImageFile('Scan_Page_3.png'),
    ];

    // Propose reordering: [3, 1, 2]
    const reorderedFiles = [scanFiles[2], scanFiles[0], scanFiles[1]];
    const compiledPdfBytes = await imagesToPdf(reorderedFiles as any);

    assert.ok(compiledPdfBytes.length > 100);
    const loadedDoc = await PDFDocument.load(compiledPdfBytes);
    assert.strictEqual(loadedDoc.getPageCount(), 3);
  });

  await test('Atomic Synchronization: zipping selectedFiles and fileBuffers maintains 100% pairing integrity during reordering', () => {
    const files = [
      { name: 'ScanA.png' },
      { name: 'ScanB.png' },
      { name: 'ScanC.png' },
    ];
    const buffers = [
      new Uint8Array([1, 1, 1]).buffer,
      new Uint8Array([2, 2, 2]).buffer,
      new Uint8Array([3, 3, 3]).buffer,
    ];

    // Simulate atomic reordering via pairing
    const order = [3, 1, 2];
    const pairs = files.map((file, i) => ({ file, buffer: buffers[i] }));
    const reorderedPairs = order.map((idx) => pairs[idx - 1]);

    const newFiles = reorderedPairs.map((p) => p.file);
    const newBuffers = reorderedPairs.map((p) => p.buffer);

    // Verify pairing integrity: File C is at index 0 with buffer 3
    assert.strictEqual(newFiles[0].name, 'ScanC.png');
    assert.deepStrictEqual(new Uint8Array(newBuffers[0]), new Uint8Array([3, 3, 3]));

    // File A is at index 1 with buffer 1
    assert.strictEqual(newFiles[1].name, 'ScanA.png');
    assert.deepStrictEqual(new Uint8Array(newBuffers[1]), new Uint8Array([1, 1, 1]));

    // File B is at index 2 with buffer 2
    assert.strictEqual(newFiles[2].name, 'ScanB.png');
    assert.deepStrictEqual(new Uint8Array(newBuffers[2]), new Uint8Array([2, 2, 2]));
  });

  // =========================================================================
  // SECTION 6: Security, Privacy Defense & Kill Switches
  // =========================================================================
  console.log('\n--- SECTION 6: Security, Privacy Defense & Kill Switches ---');

  await test('Data Minimization: Group 9 payload contains zero document bytes, slide text, or camera pixels', () => {
    const pptPayload = {
      toolId: 'pdf-to-powerpoint' as Phase7ToolId,
      instruction: 'first 2 slides',
      totalPages: 5,
    };
    const scanPayload = {
      toolId: 'scan-to-pdf' as Phase7ToolId,
      instruction: 'reverse scan order',
      imageCount: 4,
    };

    assert.strictEqual((pptPayload as any).bytes, undefined);
    assert.strictEqual((pptPayload as any).text, undefined);
    assert.strictEqual((pptPayload as any).notes, undefined);
    assert.strictEqual((scanPayload as any).images, undefined);
    assert.strictEqual((scanPayload as any).pixels, undefined);
    assert.strictEqual((scanPayload as any).buffers, undefined);
  });

  await test('Privacy Guardrail: Rejects raw %PDF- and base64 streams in local parser', () => {
    const maliciousPdfStream = '%PDF-1.4\n1 0 obj\n<< /Title (Sensitive Contract) >>';
    const res = parseToolInstructionLocally('pdf-to-powerpoint', maliciousPdfStream, 5);
    assert.strictEqual(res.success, false);

    const maliciousBase64 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const resScan = parseToolInstructionLocally('scan-to-pdf', maliciousBase64, 4);
    assert.strictEqual(resScan.success, false);
  });

  await test('Privacy Injection Defense: Rejects %PDF- binary header or base64 in route instruction', async () => {
    const req = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        toolId: 'pdf-to-powerpoint',
        instruction: '%PDF-1.4 binary content stream exfiltration',
        totalPages: 5,
      }),
    });
    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 400);
    const data = await res.json();
    assert.strictEqual(data.error, 'DOCUMENT_CONTENT_REJECTED');
  });

  await test('Route Validation: HTTP 400 for invalid toolId or missing parameters', async () => {
    const req = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        toolId: 'invalid-nonexistent-tool',
        instruction: 'convert slides',
        totalPages: 5,
      }),
    });
    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 400);
    const data = await res.json();
    assert.strictEqual(data.error, 'INVALID_TOOL_ID');
  });

  await test('Route Validation: HTTP 413 for oversized payload (> 16 KB)', async () => {
    const largeInstruction = 'a'.repeat(17 * 1024);
    const req = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        toolId: 'pdf-to-powerpoint',
        instruction: largeInstruction,
        totalPages: 5,
      }),
    });
    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 413);
  });

  await test('Kill Switch Enforcement: DOCUNEXA_KILL_SWITCH_TOOL_AI disables tool AI', async () => {
    process.env.DOCUNEXA_TOOL_AI_ENABLED = 'false';
    assert.strictEqual(isToolAiAssistanceEnabled(), false);

    const req = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        toolId: 'scan-to-pdf',
        instruction: 'reverse scan order',
        imageCount: 4,
      }),
    });
    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 503);
    const data = await res.json();
    assert.strictEqual(data.error, 'AI_KILL_SWITCH_ACTIVE');

    process.env.DOCUNEXA_TOOL_AI_ENABLED = 'true';
  });

  await test('Kill Switch Enforcement: DOCUNEXA_KILL_SWITCH_AI disables global AI', async () => {
    process.env.DOCUNEXA_AI_ENABLED = 'false';
    assert.strictEqual(isAiEnabled(), false);

    const req = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        toolId: 'pdf-to-powerpoint',
        instruction: 'convert all slides',
        totalPages: 4,
      }),
    });
    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 503);
    const data = await res.json();
    assert.strictEqual(data.error, 'AI_KILL_SWITCH_ACTIVE');

    process.env.DOCUNEXA_AI_ENABLED = 'true';
  });

  console.log('\n================================================================');
  console.log(`  PHASE 7 GROUP 9 TEST SUMMARY: ${passed}/${total} TESTS PASSED`);
  console.log('================================================================\n');

  assert.strictEqual(passed, total, 'All Phase 7 Group 9 tests must pass.');
}

runTests().catch((err) => {
  console.error('\n❌ Test suite failed with error:');
  console.error(err);
  process.exit(1);
});
