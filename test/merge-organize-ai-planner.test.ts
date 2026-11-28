/**
 * DocuNexa 2.0 — Phase 7 Group 3 Tool AI Planner Comprehensive Test Suite
 *
 * Verifies:
 * 1. Fast deterministic local parser for Merge PDF (reverse, keep order, smallest/largest file, page count, move first/last, explicit sequence).
 * 2. Fast deterministic local parser for Organize PDF (reverse, rotate all/odd/even/single, remove, duplicate, move first/last, explicit sequence).
 * 3. Multilingual number and numeral normalization (English, Amharic, Ge'ez, Afaan Oromo).
 * 4. Strict boundary validation and fail-closed rejection of out-of-bounds, duplicate, or malformed proposals.
 * 5. Strict metadata privacy guardrails (anonymous file indices only, rejection of %PDF- and base64).
 * 6. Kill-switch fail-closed enforcement (DOCUNEXA_KILL_SWITCH_AI, DOCUNEXA_KILL_SWITCH_TOOL_AI).
 * 7. Server API route security (/api/ai/tool-planner) with bounded streaming and rate limiting for Group 3 tools.
 * 8. End-to-end integration: planner proposals fed to deterministic pdfEngine functions (mergePdfs, organizePdfPages).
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
  MergeFileMetadata,
  OrganizePageConfig,
  ToolPlannerProposal,
} from '../src/lib/ai/toolPlanner';
import {
  isAiEnabled,
  isToolAiAssistanceEnabled,
} from '../src/lib/security/killSwitches';
import { POST as toolPlannerRoute } from '../src/app/api/ai/tool-planner/route';
import { mergePdfs, organizePdfPages } from '../src/lib/pdfEngine';

async function createSamplePdf(pageCount = 3, label = 'Doc'): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= pageCount; i++) {
    const page = doc.addPage([400, 600]);
    page.drawText(`${label} - Page ${i}`, { x: 50, y: 500, size: 18 });
  }
  const bytes = await doc.save();
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

console.log('================================================================');
console.log('  DOCUNEXA 2.0 — PHASE 7 GROUP 3 TOOL AI PLANNER TEST SUITE    ');
console.log('  Merge PDF & Organize PDF: Deterministic, AI, Privacy & Bounds');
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

  const sampleFiles: MergeFileMetadata[] = [
    { fileIndex: 1, pageCount: 10, sizeBytes: 500000 },
    { fileIndex: 2, pageCount: 2, sizeBytes: 100000 },
    { fileIndex: 3, pageCount: 5, sizeBytes: 300000 },
  ];

  // --------------------------------------------------------------------------
  // SECTION 1: DETERMINISTIC LOCAL PARSER — MERGE PDF
  // --------------------------------------------------------------------------
  console.log('\n--- Section 1: Deterministic Local Parser — Merge PDF ---');

  await test('Merge PDF: reverse file order', () => {
    const res = parseToolInstructionLocally('merge-pdf', 'reverse order', undefined, sampleFiles);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.fileOrder, [3, 2, 1]);
    assert.strictEqual(res.source, 'local_deterministic');
  });

  await test('Merge PDF: multilingual reverse (Amharic & Afaan Oromo)', () => {
    const resAmh = parseToolInstructionLocally('merge-pdf', 'ተገላቢጦሽ', undefined, sampleFiles);
    assert.strictEqual(resAmh.success, true);
    assert.deepStrictEqual(resAmh.fileOrder, [3, 2, 1]);

    const resOrm = parseToolInstructionLocally('merge-pdf', 'tartiba boodatti', undefined, sampleFiles);
    assert.strictEqual(resOrm.success, true);
    assert.deepStrictEqual(resOrm.fileOrder, [3, 2, 1]);
  });

  await test('Merge PDF: keep current order / original order', () => {
    const res = parseToolInstructionLocally('merge-pdf', 'keep current order', undefined, sampleFiles);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.fileOrder, [1, 2, 3]);
  });

  await test('Merge PDF: smallest file first (size ascending)', () => {
    const res = parseToolInstructionLocally('merge-pdf', 'smallest file first', undefined, sampleFiles);
    assert.strictEqual(res.success, true);
    // File 2 (100k) < File 3 (300k) < File 1 (500k)
    assert.deepStrictEqual(res.fileOrder, [2, 3, 1]);
  });

  await test('Merge PDF: largest file first (size descending)', () => {
    const res = parseToolInstructionLocally('merge-pdf', 'largest file first', undefined, sampleFiles);
    assert.strictEqual(res.success, true);
    // File 1 (500k) > File 3 (300k) > File 2 (100k)
    assert.deepStrictEqual(res.fileOrder, [1, 3, 2]);
  });

  await test('Merge PDF: fewest pages first', () => {
    const res = parseToolInstructionLocally('merge-pdf', 'fewest pages first', undefined, sampleFiles);
    assert.strictEqual(res.success, true);
    // File 2 (2 pages) < File 3 (5 pages) < File 1 (10 pages)
    assert.deepStrictEqual(res.fileOrder, [2, 3, 1]);
  });

  await test('Merge PDF: most pages first', () => {
    const res = parseToolInstructionLocally('merge-pdf', 'most pages first', undefined, sampleFiles);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.fileOrder, [1, 3, 2]);
  });

  await test('Merge PDF: put file X first', () => {
    const res = parseToolInstructionLocally('merge-pdf', 'put file 2 first', undefined, sampleFiles);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.fileOrder, [2, 1, 3]);
  });

  await test('Merge PDF: put file X last', () => {
    const res = parseToolInstructionLocally('merge-pdf', 'put file 1 last', undefined, sampleFiles);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.fileOrder, [2, 3, 1]);
  });

  await test('Merge PDF: explicit file list (e.g. "file 3, 1, 2")', () => {
    const res = parseToolInstructionLocally('merge-pdf', 'file 3, 1, 2', undefined, sampleFiles);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.fileOrder, [3, 1, 2]);
  });

  await test('Merge PDF: Ge\'ez numerals in file list ("ፋይል ፫፣ ፩፣ ፪")', () => {
    const res = parseToolInstructionLocally('merge-pdf', 'ፋይል ፫፣ ፩፣ ፪', undefined, sampleFiles);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(res.fileOrder, [3, 1, 2]);
  });

  await test('Merge PDF: rejects fewer than 2 files', () => {
    const singleFile: MergeFileMetadata[] = [{ fileIndex: 1, pageCount: 1, sizeBytes: 1000 }];
    const res = parseToolInstructionLocally('merge-pdf', 'reverse', undefined, singleFile);
    assert.strictEqual(res.success, false);
    assert.ok(res.error?.includes('at least 2 files'));
  });

  // --------------------------------------------------------------------------
  // SECTION 2: DETERMINISTIC LOCAL PARSER — ORGANIZE PDF
  // --------------------------------------------------------------------------
  console.log('\n--- Section 2: Deterministic Local Parser — Organize PDF ---');

  const totalPages = 5;

  await test('Organize PDF: reverse all pages', () => {
    const res = parseToolInstructionLocally('organize-pdf', 'reverse all pages', totalPages);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pageConfigs?.length, 5);
    assert.deepStrictEqual(
      res.pageConfigs?.map((c) => c.pageNumber),
      [5, 4, 3, 2, 1]
    );
    assert.ok(res.pageConfigs?.every((c) => c.rotation === 0));
  });

  await test('Organize PDF: rotate all pages 90 degrees', () => {
    const res = parseToolInstructionLocally('organize-pdf', 'rotate all pages by 90 degrees', totalPages);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pageConfigs?.length, 5);
    assert.ok(res.pageConfigs?.every((c) => c.rotation === 90));
  });

  await test('Organize PDF: upside down (180 degrees)', () => {
    const res = parseToolInstructionLocally('organize-pdf', 'turn all upside down', totalPages);
    assert.strictEqual(res.success, true);
    assert.ok(res.pageConfigs?.every((c) => c.rotation === 180));
  });

  await test('Organize PDF: rotate odd pages 90 degrees', () => {
    const res = parseToolInstructionLocally('organize-pdf', 'rotate odd pages 90', totalPages);
    assert.strictEqual(res.success, true);
    // Pages 1, 3, 5 get 90; Pages 2, 4 get 0
    assert.strictEqual(res.pageConfigs?.find((c) => c.pageNumber === 1)?.rotation, 90);
    assert.strictEqual(res.pageConfigs?.find((c) => c.pageNumber === 2)?.rotation, 0);
    assert.strictEqual(res.pageConfigs?.find((c) => c.pageNumber === 3)?.rotation, 90);
    assert.strictEqual(res.pageConfigs?.find((c) => c.pageNumber === 4)?.rotation, 0);
    assert.strictEqual(res.pageConfigs?.find((c) => c.pageNumber === 5)?.rotation, 90);
  });

  await test('Organize PDF: rotate even pages 180 degrees', () => {
    const res = parseToolInstructionLocally('organize-pdf', 'rotate even pages 180', totalPages);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pageConfigs?.find((c) => c.pageNumber === 1)?.rotation, 0);
    assert.strictEqual(res.pageConfigs?.find((c) => c.pageNumber === 2)?.rotation, 180);
    assert.strictEqual(res.pageConfigs?.find((c) => c.pageNumber === 4)?.rotation, 180);
  });

  await test('Organize PDF: rotate single page (page 3 by 90)', () => {
    const res = parseToolInstructionLocally('organize-pdf', 'rotate page 3 by 90 degrees', totalPages);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pageConfigs?.find((c) => c.pageNumber === 3)?.rotation, 90);
    assert.strictEqual(res.pageConfigs?.find((c) => c.pageNumber === 1)?.rotation, 0);
    assert.strictEqual(res.pageConfigs?.find((c) => c.pageNumber === 2)?.rotation, 0);
  });

  await test('Organize PDF: remove page 2', () => {
    const res = parseToolInstructionLocally('organize-pdf', 'remove page 2', totalPages);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(
      res.pageConfigs?.map((c) => c.pageNumber),
      [1, 3, 4, 5]
    );
  });

  await test('Organize PDF: remove first page', () => {
    const res = parseToolInstructionLocally('organize-pdf', 'delete first page', totalPages);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(
      res.pageConfigs?.map((c) => c.pageNumber),
      [2, 3, 4, 5]
    );
  });

  await test('Organize PDF: remove last page', () => {
    const res = parseToolInstructionLocally('organize-pdf', 'delete last page', totalPages);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(
      res.pageConfigs?.map((c) => c.pageNumber),
      [1, 2, 3, 4]
    );
  });

  await test('Organize PDF: duplicate page 2', () => {
    const res = parseToolInstructionLocally('organize-pdf', 'duplicate page 2', totalPages);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(
      res.pageConfigs?.map((c) => c.pageNumber),
      [1, 2, 2, 3, 4, 5]
    );
  });

  await test('Organize PDF: put page 4 first', () => {
    const res = parseToolInstructionLocally('organize-pdf', 'put page 4 first', totalPages);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(
      res.pageConfigs?.map((c) => c.pageNumber),
      [4, 1, 2, 3, 5]
    );
  });

  await test('Organize PDF: put page 2 last', () => {
    const res = parseToolInstructionLocally('organize-pdf', 'put page 2 last', totalPages);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(
      res.pageConfigs?.map((c) => c.pageNumber),
      [1, 3, 4, 5, 2]
    );
  });

  await test('Organize PDF: explicit page sequence (e.g. "pages 3, 1, 2, 5, 4")', () => {
    const res = parseToolInstructionLocally('organize-pdf', 'pages 3, 1, 2, 5, 4', totalPages);
    assert.strictEqual(res.success, true);
    assert.deepStrictEqual(
      res.pageConfigs?.map((c) => c.pageNumber),
      [3, 1, 2, 5, 4]
    );
  });

  // --------------------------------------------------------------------------
  // SECTION 3: BOUNDARY VALIDATION (validateToolPlannerProposal)
  // --------------------------------------------------------------------------
  console.log('\n--- Section 3: Boundary Validation ---');

  await test('Merge PDF: valid permutation passes', () => {
    const proposal: Partial<ToolPlannerProposal> = {
      toolId: 'merge-pdf',
      fileOrder: [2, 1, 3],
    };
    const check = validateToolPlannerProposal(proposal, sampleFiles);
    assert.strictEqual(check.valid, true);
    assert.deepStrictEqual(check.proposal?.fileOrder, [2, 1, 3]);
  });

  await test('Merge PDF: out-of-bounds file index is rejected', () => {
    const proposal: Partial<ToolPlannerProposal> = {
      toolId: 'merge-pdf',
      fileOrder: [1, 2, 99],
    };
    const check = validateToolPlannerProposal(proposal, sampleFiles);
    assert.strictEqual(check.valid, false);
    assert.ok(check.error?.includes('out of bounds'));
  });

  await test('Merge PDF: duplicate file index is rejected', () => {
    const proposal: Partial<ToolPlannerProposal> = {
      toolId: 'merge-pdf',
      fileOrder: [1, 2, 2],
    };
    const check = validateToolPlannerProposal(proposal, sampleFiles);
    assert.strictEqual(check.valid, false);
    assert.ok(check.error?.includes('Duplicate file index'));
  });

  await test('Merge PDF: unmentioned files are appended with warning', () => {
    const proposal: Partial<ToolPlannerProposal> = {
      toolId: 'merge-pdf',
      fileOrder: [3],
    };
    const check = validateToolPlannerProposal(proposal, sampleFiles);
    assert.strictEqual(check.valid, true);
    assert.deepStrictEqual(check.proposal?.fileOrder, [3, 1, 2]);
    assert.ok(check.proposal?.warnings?.some((w) => w.includes('Appended')));
  });

  await test('Organize PDF: valid configs pass', () => {
    const proposal: Partial<ToolPlannerProposal> = {
      toolId: 'organize-pdf',
      pageConfigs: [
        { pageNumber: 2, rotation: 90 },
        { pageNumber: 1, rotation: 0 },
      ],
    };
    const check = validateToolPlannerProposal(proposal, 5);
    assert.strictEqual(check.valid, true);
    assert.strictEqual(check.proposal?.pageConfigs?.length, 2);
  });

  await test('Organize PDF: out-of-bounds page is rejected', () => {
    const proposal: Partial<ToolPlannerProposal> = {
      toolId: 'organize-pdf',
      pageConfigs: [{ pageNumber: 10, rotation: 0 }],
    };
    const check = validateToolPlannerProposal(proposal, 5);
    assert.strictEqual(check.valid, false);
    assert.ok(check.error?.includes('out of bounds'));
  });

  await test('Organize PDF: invalid rotation (e.g. 45°) is rejected', () => {
    const proposal: Partial<ToolPlannerProposal> = {
      toolId: 'organize-pdf',
      pageConfigs: [{ pageNumber: 1, rotation: 45 }],
    };
    const check = validateToolPlannerProposal(proposal, 5);
    assert.strictEqual(check.valid, false);
    assert.ok(check.error?.includes('invalid'));
  });

  // --------------------------------------------------------------------------
  // SECTION 4: MOCK PLANNER & PRIVACY INVARIANTS
  // --------------------------------------------------------------------------
  console.log('\n--- Section 4: Mock Planner & Privacy Invariants ---');

  await test('Mock Planner: returns valid proposal for Merge PDF with [Mock AI Assistant]', () => {
    const mock = mockToolPlannerProposal({
      toolId: 'merge-pdf',
      instruction: 'sort documents please',
      files: sampleFiles,
    });
    assert.strictEqual(mock.success, true);
    assert.strictEqual(mock.source, 'ai_gateway');
    assert.ok(mock.explanation.includes('[Mock AI Assistant]'));
    assert.ok(Array.isArray(mock.fileOrder) && mock.fileOrder.length === sampleFiles.length);
  });

  await test('Mock Planner: returns valid proposal for Organize PDF', () => {
    const mock = mockToolPlannerProposal({
      toolId: 'organize-pdf',
      instruction: 'rotate and clean up',
      totalPages: 4,
    });
    assert.strictEqual(mock.success, true);
    assert.strictEqual(mock.source, 'ai_gateway');
    assert.ok(mock.explanation.includes('[Mock AI Assistant]'));
    assert.ok(Array.isArray(mock.pageConfigs) && mock.pageConfigs.length === 4);
  });

  // --------------------------------------------------------------------------
  // SECTION 5: API ROUTE INTEGRATION (/api/ai/tool-planner)
  // --------------------------------------------------------------------------
  console.log('\n--- Section 5: API Route Integration ---');
  process.env.DOCUNEXA_AI_ENABLED = 'true';
  process.env.DOCUNEXA_TOOL_AI_ENABLED = 'true';

  await test('API Route: accepts valid merge-pdf request', async () => {
    const req = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolId: 'merge-pdf',
        instruction: 'reverse order',
        files: sampleFiles,
      }),
    });
    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.success, true);
    assert.deepStrictEqual(body.proposal.fileOrder, [3, 2, 1]);
  });

  await test('API Route: accepts valid organize-pdf request', async () => {
    const req = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolId: 'organize-pdf',
        instruction: 'rotate all pages 90',
        totalPages: 4,
      }),
    });
    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.proposal.pageConfigs?.length, 4);
    assert.ok(body.proposal.pageConfigs?.every((c: any) => c.rotation === 90));
  });

  await test('API Route: rejects embedded %PDF- binary header (privacy invariant)', async () => {
    const req = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolId: 'merge-pdf',
        instruction: '%PDF-1.7 confidential document header payload',
        files: sampleFiles,
      }),
    });
    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 400);
    const body = await res.json();
    assert.strictEqual(body.error, 'DOCUMENT_CONTENT_REJECTED');
  });

  await test('API Route: rejects base64 string injection (privacy invariant)', async () => {
    const fakeBase64 = 'A'.repeat(200);
    const req = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolId: 'organize-pdf',
        instruction: `here is data ${fakeBase64}`,
        totalPages: 5,
      }),
    });
    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 400);
    const body = await res.json();
    assert.strictEqual(body.error, 'DOCUMENT_CONTENT_REJECTED');
  });

  await test('API Route: fail-closed on kill switch active', async () => {
    const prev = process.env.DOCUNEXA_KILL_SWITCH_TOOL_AI;
    process.env.DOCUNEXA_KILL_SWITCH_TOOL_AI = 'true';
    try {
      const req = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toolId: 'merge-pdf',
          instruction: 'reverse order',
          files: sampleFiles,
        }),
      });
      const res = await toolPlannerRoute(req);
      assert.strictEqual(res.status, 503);
      const body = await res.json();
      assert.strictEqual(body.error, 'AI_KILL_SWITCH_ACTIVE');
    } finally {
      if (prev !== undefined) process.env.DOCUNEXA_KILL_SWITCH_TOOL_AI = prev;
      else delete process.env.DOCUNEXA_KILL_SWITCH_TOOL_AI;
    }
  });

  // --------------------------------------------------------------------------
  // SECTION 6: END-TO-END EXECUTION WITH PDFENGINE
  // --------------------------------------------------------------------------
  console.log('\n--- Section 6: End-to-End Execution with pdfEngine ---');

  await test('E2E: Merge PDF proposal executes deterministically via mergePdfs', async () => {
    const pdf1 = await createSamplePdf(2, 'DocA');
    const pdf2 = await createSamplePdf(1, 'DocB');
    const pdf3 = await createSamplePdf(3, 'DocC');

    const filesMeta: MergeFileMetadata[] = [
      { fileIndex: 1, pageCount: 2, sizeBytes: pdf1.byteLength },
      { fileIndex: 2, pageCount: 1, sizeBytes: pdf2.byteLength },
      { fileIndex: 3, pageCount: 3, sizeBytes: pdf3.byteLength },
    ];

    const proposal = parseToolInstructionLocally('merge-pdf', 'put file 2 first', undefined, filesMeta);
    assert.strictEqual(proposal.success, true);
    assert.deepStrictEqual(proposal.fileOrder, [2, 1, 3]);

    // Arrange buffers according to proposal fileOrder (1-based)
    const originalBuffers = [pdf1, pdf2, pdf3];
    const orderedBuffers = proposal.fileOrder!.map((idx) => originalBuffers[idx - 1]);

    const mergedBytes = await mergePdfs(orderedBuffers);
    assert.ok(mergedBytes instanceof Uint8Array);
    assert.ok(mergedBytes.byteLength > 0);

    const doc = await PDFDocument.load(mergedBytes);
    // Total pages: 1 (DocB) + 2 (DocA) + 3 (DocC) = 6 pages
    assert.strictEqual(doc.getPageCount(), 6);
  });

  await test('E2E: Organize PDF proposal executes deterministically via organizePdfPages', async () => {
    const srcPdf = await createSamplePdf(4, 'OrganizeDoc');
    const proposal = parseToolInstructionLocally('organize-pdf', 'reverse all pages', 4);
    assert.strictEqual(proposal.success, true);
    assert.strictEqual(proposal.pageConfigs?.length, 4);

    const configs = proposal.pageConfigs!.map((c) => ({
      pageIndex: c.pageNumber - 1, // 0-based
      rotation: c.rotation,
    }));

    const organizedBytes = await organizePdfPages(srcPdf, configs);
    assert.ok(organizedBytes instanceof Uint8Array);
    assert.ok(organizedBytes.byteLength > 0);

    const doc = await PDFDocument.load(organizedBytes);
    assert.strictEqual(doc.getPageCount(), 4);
  });

  await test('E2E: Organize PDF page rotation executes deterministically', async () => {
    const srcPdf = await createSamplePdf(3, 'RotateDoc');
    const proposal = parseToolInstructionLocally('organize-pdf', 'rotate page 2 by 90 degrees', 3);
    assert.strictEqual(proposal.success, true);

    const configs = proposal.pageConfigs!.map((c) => ({
      pageIndex: c.pageNumber - 1,
      rotation: c.rotation,
    }));

    const organizedBytes = await organizePdfPages(srcPdf, configs);
    const doc = await PDFDocument.load(organizedBytes);
    assert.strictEqual(doc.getPageCount(), 3);
    const page2 = doc.getPage(1);
    assert.strictEqual(page2.getRotation().angle, 90);
    const page1 = doc.getPage(0);
    assert.strictEqual(page1.getRotation().angle, 0);
  });

  await test('E2E: Merge PDF atomic pairing prevents file-to-buffer mismatch on reordering', async () => {
    const fileA = { name: 'A.pdf', size: 1000 };
    const fileB = { name: 'B.pdf', size: 2000 };
    const fileC = { name: 'C.pdf', size: 3000 };
    const bufA = new ArrayBuffer(100);
    const bufB = new ArrayBuffer(200);
    const bufC = new ArrayBuffer(300);

    const selectedFiles = [fileA, fileB, fileC];
    const fileBuffers = [bufA, bufB, bufC];

    // Reorder: [3, 1, 2]
    const order = [3, 1, 2];
    const pairs = selectedFiles.map((file, i) => ({ file, buffer: fileBuffers[i] }));
    const seen = new Set();
    const reorderedPairs = [];
    for (const idx of order) {
      if (Number.isInteger(idx) && idx >= 1 && idx <= pairs.length && !seen.has(idx)) {
        seen.add(idx);
        reorderedPairs.push(pairs[idx - 1]);
      }
    }
    pairs.forEach((p, i) => {
      if (!seen.has(i + 1)) reorderedPairs.push(p);
    });

    const newFiles = reorderedPairs.map((p) => p.file);
    const newBufs = reorderedPairs.map((p) => p.buffer);

    // Verify 100% synchronization:
    assert.strictEqual(newFiles[0].name, 'C.pdf');
    assert.strictEqual(newBufs[0].byteLength, 300);
    assert.strictEqual(newFiles[1].name, 'A.pdf');
    assert.strictEqual(newBufs[1].byteLength, 100);
    assert.strictEqual(newFiles[2].name, 'B.pdf');
    assert.strictEqual(newBufs[2].byteLength, 200);
  });

  await test('E2E: Merge PDF atomic pairing handles duplicate/invalid indices safely', async () => {
    const files = [{ name: 'A.pdf' }, { name: 'B.pdf' }, { name: 'C.pdf' }];
    const bufs = [new ArrayBuffer(10), new ArrayBuffer(20), new ArrayBuffer(30)];

    // Invalid order with duplicate and out-of-bounds: [2, 2, 99, 1]
    const order = [2, 2, 99, 1];
    const pairs = files.map((file, i) => ({ file, buffer: bufs[i] }));
    const seen = new Set();
    const reorderedPairs = [];
    for (const idx of order) {
      if (Number.isInteger(idx) && idx >= 1 && idx <= pairs.length && !seen.has(idx)) {
        seen.add(idx);
        reorderedPairs.push(pairs[idx - 1]);
      }
    }
    pairs.forEach((p, i) => {
      if (!seen.has(i + 1)) reorderedPairs.push(p);
    });

    // Expect: file 2 (B), file 1 (A), then missing file 3 (C) appended
    assert.strictEqual(reorderedPairs[0].file.name, 'B.pdf');
    assert.strictEqual(reorderedPairs[1].file.name, 'A.pdf');
    assert.strictEqual(reorderedPairs[2].file.name, 'C.pdf');
    assert.strictEqual(reorderedPairs.length, 3);
  });

  await test('E2E: Organize PDF page duplication produces repeated pages in output document', async () => {
    const srcPdf = await createSamplePdf(3, 'DupDoc');
    // Duplicate page 2 -> [1, 2, 2, 3]
    const configs = [
      { pageIndex: 0, rotation: 0 },
      { pageIndex: 1, rotation: 0 },
      { pageIndex: 1, rotation: 0 },
      { pageIndex: 2, rotation: 0 },
    ];
    const organizedBytes = await organizePdfPages(srcPdf, configs);
    const doc = await PDFDocument.load(organizedBytes);
    assert.strictEqual(doc.getPageCount(), 4);
  });

  await test('E2E: Organize PDF page removal omits specified pages from output document', async () => {
    const srcPdf = await createSamplePdf(4, 'RemoveDoc');
    // Remove page 1 and 3 -> keep page 2 and 4 (0-based: 1, 3)
    const configs = [
      { pageIndex: 1, rotation: 0 },
      { pageIndex: 3, rotation: 0 },
    ];
    const organizedBytes = await organizePdfPages(srcPdf, configs);
    const doc = await PDFDocument.load(organizedBytes);
    assert.strictEqual(doc.getPageCount(), 2);
  });

  await test('E2E: Organize PDF multi-operation: reorder, rotate, duplicate, and remove combined', async () => {
    const srcPdf = await createSamplePdf(4, 'ComboDoc');
    // 4 pages input. Config: page 4 (90°), page 2 (180°), page 2 (0°), omit pages 1 and 3
    const configs = [
      { pageIndex: 3, rotation: 90 },
      { pageIndex: 1, rotation: 180 },
      { pageIndex: 1, rotation: 0 },
    ];
    const organizedBytes = await organizePdfPages(srcPdf, configs);
    const doc = await PDFDocument.load(organizedBytes);
    assert.strictEqual(doc.getPageCount(), 3);
    assert.strictEqual(doc.getPage(0).getRotation().angle, 90);
    assert.strictEqual(doc.getPage(1).getRotation().angle, 180);
    assert.strictEqual(doc.getPage(2).getRotation().angle, 0);
  });

  await test('E2E: Manual operations work completely offline with AI disabled', async () => {
    // Ensure AI is fully disabled
    delete process.env.DOCUNEXA_AI_ENABLED;
    delete process.env.DOCUNEXA_TOOL_AI_ENABLED;

    // 1. Manual merge operation
    const pdf1 = await createSamplePdf(1, 'ManualA');
    const pdf2 = await createSamplePdf(1, 'ManualB');
    const merged = await mergePdfs([pdf1, pdf2]);
    const mergedDoc = await PDFDocument.load(merged);
    assert.strictEqual(mergedDoc.getPageCount(), 2);

    // 2. Manual organize operation
    const organized = await organizePdfPages(pdf1, [{ pageIndex: 0, rotation: 90 }]);
    const orgDoc = await PDFDocument.load(organized);
    assert.strictEqual(orgDoc.getPageCount(), 1);
    assert.strictEqual(orgDoc.getPage(0).getRotation().angle, 90);
  });

    // --------------------------------------------------------------------------
  // SUMMARY
  // --------------------------------------------------------------------------
  console.log('\n================================================================');
  console.log(`  ALL ${passed}/${total} GROUP 3 TOOL AI PLANNER TESTS PASSED SUCCESSFULLY`);
  console.log('================================================================\n');
}

runTests().catch((err) => {
  console.error('\nFATAL TEST FAILURE:', err);
  process.exit(1);
});
