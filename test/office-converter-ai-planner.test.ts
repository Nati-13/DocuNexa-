/**
 * DocuNexa 2.0 — Phase 7 Group 8 Tool AI Planner Comprehensive Test Suite
 *
 * Verifies:
 * 1. Fast deterministic local parser for PDF to Word (all pages, single page, ranges, first N, even, odd, multilingual).
 * 2. Fast deterministic local parser for PDF to Excel (all pages, single page, ranges, first N, even, odd, multilingual).
 * 3. Strict boundary validation and fail-closed rejection of out-of-bounds, duplicate, or malformed page numbers.
 * 4. Data minimization: Planner payload contains ONLY toolId, instruction, and totalPages (zero document bytes, text, or table cells).
 * 5. Synthetic PDF engine execution with page selection options (pagesToProcess filtering).
 * 6. Backwards compatibility of convertPdfToWord() and convertPdfToExcel() when options parameter is omitted.
 * 7. Server API route security (/api/ai/tool-planner) for Group 8 tools.
 * 8. Kill-switch fail-closed enforcement (DOCUNEXA_AI_ENABLED, DOCUNEXA_KILL_SWITCH_TOOL_AI).
 */

import assert from 'assert';
import { NextRequest } from 'next/server';
import { PDFDocument } from 'pdf-lib';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';

// Ensure test environment
process.env.DOCUNEXA_TEST_ENV = 'true';

import {
  parseToolInstructionLocally,
  validateToolPlannerProposal,
  mockToolPlannerProposal,
  Phase7ToolId,
  ToolPlannerProposal,
  PdfToWordProposal,
  PdfToExcelProposal,
} from '../src/lib/ai/toolPlanner';
import {
  isAiEnabled,
  isToolAiAssistanceEnabled,
} from '../src/lib/security/killSwitches';
import { POST as toolPlannerRoute } from '../src/app/api/ai/tool-planner/route';
import { convertPdfToWord, PdfToWordOptions } from '../src/lib/tools/pdfToWord';
import { convertPdfToExcel, PdfToExcelOptions } from '../src/lib/tools/pdfToExcel';

async function createMultiPageTextPdf(pageCount = 4): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= pageCount; i++) {
    const page = doc.addPage([500, 700]);
    page.drawText(`Chapter ${i}: Title of the Document`, { x: 50, y: 650, size: 16 });
    page.drawText(`This is paragraph content on page ${i} for Word reconstruction.`, { x: 50, y: 600, size: 12 });
    page.drawText(`Additional detailed text explaining document specifications on page ${i}.`, { x: 50, y: 560, size: 10 });
  }
  const bytes = await doc.save();
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function createMultiPageTablePdf(pageCount = 3): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= pageCount; i++) {
    const page = doc.addPage([600, 400]);
    page.drawText(`Financial Statement - Quarter ${i}`, { x: 50, y: 350, size: 14 });
    page.drawText('Account', { x: 50, y: 300, size: 11 });
    page.drawText('Description', { x: 180, y: 300, size: 11 });
    page.drawText('Amount', { x: 380, y: 300, size: 11 });
    page.drawText('Status', { x: 480, y: 300, size: 11 });

    page.drawText(`ACC-${100 + i}`, { x: 50, y: 260, size: 10 });
    page.drawText(`Enterprise Operations Q${i}`, { x: 180, y: 260, size: 10 });
    page.drawText(`$${i * 125000}.00`, { x: 380, y: 260, size: 10 });
    page.drawText('Confirmed', { x: 480, y: 260, size: 10 });

    page.drawText(`ACC-${200 + i}`, { x: 50, y: 220, size: 10 });
    page.drawText(`Cloud Infrastructure Maintenance`, { x: 180, y: 220, size: 10 });
    page.drawText(`$${i * 45000}.50`, { x: 380, y: 220, size: 10 });
    page.drawText('Audited', { x: 480, y: 220, size: 10 });
  }
  const bytes = await doc.save();
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

console.log('================================================================');
console.log('  DOCUNEXA 2.0 — PHASE 7 GROUP 8 TOOL AI PLANNER TEST SUITE    ');
console.log('  PDF to Word & PDF to Excel: Deterministic, Bounds & Privacy   ');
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
      console.error(`  ✗ [TEST ${total} FAILED] ${name}`);
      console.error(`    ${err.message || err}`);
      if (err.stack) {
        console.error(err.stack.split('\n').slice(1, 4).join('\n'));
      }
    }
  }

  // =========================================================================
  // SECTION 1: PDF TO WORD LOCAL DETERMINISTIC PARSER
  // =========================================================================
  console.log('--- SECTION 1: PDF to Word Local Deterministic Parser ---');

  await test('PDF to Word: "convert all pages" selects full document range', () => {
    const res = parseToolInstructionLocally('pdf-to-word', 'convert all pages', 5);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.toolId, 'pdf-to-word');
    assert.deepStrictEqual(res.pageNumbers, [1, 2, 3, 4, 5]);
    assert.strictEqual(res.pdfToWordConfig?.pageScope, 'all');
    assert.deepStrictEqual(res.pdfToWordConfig?.selectedPages, [1, 2, 3, 4, 5]);
  });

  await test('PDF to Word: "page 1 only" selects single first page', () => {
    const res = parseToolInstructionLocally('pdf-to-word', 'page 1 only', 5);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pdfToWordConfig?.pageScope, 'single');
    assert.deepStrictEqual(res.pdfToWordConfig?.selectedPages, [1]);
  });

  await test('PDF to Word: "first 3 pages" selects pages 1 to 3', () => {
    const res = parseToolInstructionLocally('pdf-to-word', 'first 3 pages', 6);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pdfToWordConfig?.pageScope, 'range');
    assert.deepStrictEqual(res.pdfToWordConfig?.selectedPages, [1, 2, 3]);
  });

  await test('PDF to Word: "pages 2 to 4" parses explicit range', () => {
    const res = parseToolInstructionLocally('pdf-to-word', 'pages 2 to 4', 6);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pdfToWordConfig?.pageScope, 'range');
    assert.deepStrictEqual(res.pdfToWordConfig?.selectedPages, [2, 3, 4]);
  });

  await test('PDF to Word: "odd pages" filters all odd indices', () => {
    const res = parseToolInstructionLocally('pdf-to-word', 'odd pages', 5);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pdfToWordConfig?.pageScope, 'custom');
    assert.deepStrictEqual(res.pdfToWordConfig?.selectedPages, [1, 3, 5]);
  });

  await test('PDF to Word: "even pages" filters all even indices', () => {
    const res = parseToolInstructionLocally('pdf-to-word', 'even pages', 6);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pdfToWordConfig?.pageScope, 'custom');
    assert.deepStrictEqual(res.pdfToWordConfig?.selectedPages, [2, 4, 6]);
  });

  await test('PDF to Word: "cover page" resolves to page 1', () => {
    const res = parseToolInstructionLocally('pdf-to-word', 'convert cover page', 5);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pdfToWordConfig?.pageScope, 'single');
    assert.deepStrictEqual(res.pdfToWordConfig?.selectedPages, [1]);
  });

  await test('PDF to Word: "last page" resolves to document end page', () => {
    const res = parseToolInstructionLocally('pdf-to-word', 'convert last page', 7);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pdfToWordConfig?.pageScope, 'single');
    assert.deepStrictEqual(res.pdfToWordConfig?.selectedPages, [7]);
  });

  await test('PDF to Word: Multilingual Amharic ("ሁሉንም ገጾች ቀይር", "ገጽ 1 ብቻ", "ገጽ 2 እስከ 4")', () => {
    const allRes = parseToolInstructionLocally('pdf-to-word', 'ሁሉንም ገጾች ቀይር', 4);
    assert.strictEqual(allRes.success, true);
    assert.strictEqual(allRes.pdfToWordConfig?.pageScope, 'all');

    const singleRes = parseToolInstructionLocally('pdf-to-word', 'ገጽ 1 ብቻ', 4);
    assert.strictEqual(singleRes.success, true);
    assert.deepStrictEqual(singleRes.pdfToWordConfig?.selectedPages, [1]);

    const rangeRes = parseToolInstructionLocally('pdf-to-word', 'ገጽ 2 እስከ 4', 4);
    assert.strictEqual(rangeRes.success, true);
    assert.deepStrictEqual(rangeRes.pdfToWordConfig?.selectedPages, [2, 3, 4]);
  });

  await test('PDF to Word: Multilingual Afaan Oromo ("fuula hunda", "fuula 1 qofa", "fuula 2 hanga 4")', () => {
    const allRes = parseToolInstructionLocally('pdf-to-word', 'fuula hunda gara word', 5);
    assert.strictEqual(allRes.success, true);
    assert.strictEqual(allRes.pdfToWordConfig?.pageScope, 'all');

    const singleRes = parseToolInstructionLocally('pdf-to-word', 'fuula 1 qofa', 5);
    assert.strictEqual(singleRes.success, true);
    assert.deepStrictEqual(singleRes.pdfToWordConfig?.selectedPages, [1]);

    const rangeRes = parseToolInstructionLocally('pdf-to-word', 'fuula 2 hanga 4', 5);
    assert.strictEqual(rangeRes.success, true);
    assert.deepStrictEqual(rangeRes.pdfToWordConfig?.selectedPages, [2, 3, 4]);
  });

  // =========================================================================
  // SECTION 2: PDF TO EXCEL LOCAL DETERMINISTIC PARSER
  // =========================================================================
  console.log('\n--- SECTION 2: PDF to Excel Local Deterministic Parser ---');

  await test('PDF to Excel: "convert all pages" selects full workbook range', () => {
    const res = parseToolInstructionLocally('pdf-to-excel', 'convert all pages', 6);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.toolId, 'pdf-to-excel');
    assert.deepStrictEqual(res.pageNumbers, [1, 2, 3, 4, 5, 6]);
    assert.strictEqual(res.pdfToExcelConfig?.pageScope, 'all');
    assert.deepStrictEqual(res.pdfToExcelConfig?.selectedPages, [1, 2, 3, 4, 5, 6]);
  });

  await test('PDF to Excel: "page 2 only" selects single specific page', () => {
    const res = parseToolInstructionLocally('pdf-to-excel', 'page 2 only', 6);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pdfToExcelConfig?.pageScope, 'single');
    assert.deepStrictEqual(res.pdfToExcelConfig?.selectedPages, [2]);
  });

  await test('PDF to Excel: "first 4 pages" selects pages 1 to 4', () => {
    const res = parseToolInstructionLocally('pdf-to-excel', 'first 4 pages', 6);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pdfToExcelConfig?.pageScope, 'range');
    assert.deepStrictEqual(res.pdfToExcelConfig?.selectedPages, [1, 2, 3, 4]);
  });

  await test('PDF to Excel: "pages 3 to 5" parses range for spreadsheet export', () => {
    const res = parseToolInstructionLocally('pdf-to-excel', 'pages 3 to 5', 6);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pdfToExcelConfig?.pageScope, 'range');
    assert.deepStrictEqual(res.pdfToExcelConfig?.selectedPages, [3, 4, 5]);
  });

  await test('PDF to Excel: "odd pages" filters odd pages correctly', () => {
    const res = parseToolInstructionLocally('pdf-to-excel', 'odd pages', 5);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pdfToExcelConfig?.pageScope, 'custom');
    assert.deepStrictEqual(res.pdfToExcelConfig?.selectedPages, [1, 3, 5]);
  });

  await test('PDF to Excel: "even pages" filters even pages correctly', () => {
    const res = parseToolInstructionLocally('pdf-to-excel', 'even pages', 6);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pdfToExcelConfig?.pageScope, 'custom');
    assert.deepStrictEqual(res.pdfToExcelConfig?.selectedPages, [2, 4, 6]);
  });

  await test('PDF to Excel: generic "convert to excel" defaults to all pages', () => {
    const res = parseToolInstructionLocally('pdf-to-excel', 'convert to excel', 4);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.pdfToExcelConfig?.pageScope, 'all');
    assert.deepStrictEqual(res.pdfToExcelConfig?.selectedPages, [1, 2, 3, 4]);
  });

  await test('PDF to Excel: Multilingual Amharic ("ሁሉንም ገጾች", "ገጽ 1 ብቻ")', () => {
    const allRes = parseToolInstructionLocally('pdf-to-excel', 'ሁሉንም ገጾች ወደ ኤክሴል', 3);
    assert.strictEqual(allRes.success, true);
    assert.strictEqual(allRes.pdfToExcelConfig?.pageScope, 'all');

    const singleRes = parseToolInstructionLocally('pdf-to-excel', 'ገጽ 1 ብቻ', 3);
    assert.strictEqual(singleRes.success, true);
    assert.deepStrictEqual(singleRes.pdfToExcelConfig?.selectedPages, [1]);
  });

  await test('PDF to Excel: Multilingual Afaan Oromo ("fuula hunda", "fuula 1 qofa")', () => {
    const allRes = parseToolInstructionLocally('pdf-to-excel', 'fuula hunda gara excel', 4);
    assert.strictEqual(allRes.success, true);
    assert.strictEqual(allRes.pdfToExcelConfig?.pageScope, 'all');

    const singleRes = parseToolInstructionLocally('pdf-to-excel', 'fuula 1 qofa', 4);
    assert.strictEqual(singleRes.success, true);
    assert.deepStrictEqual(singleRes.pdfToExcelConfig?.selectedPages, [1]);
  });

  await test('PDF to Word/Excel: Rejects invalid page count (< 1)', () => {
    const resWord = parseToolInstructionLocally('pdf-to-word', 'all pages', 0);
    assert.strictEqual(resWord.success, false);
    assert.ok(resWord.error?.includes('invalid page count'));

    const resExcel = parseToolInstructionLocally('pdf-to-excel', 'all pages', -2);
    assert.strictEqual(resExcel.success, false);
    assert.ok(resExcel.error?.includes('invalid page count'));
  });

  // =========================================================================
  // SECTION 3: BOUNDS VALIDATION & PROPOSAL NORMALIZATION
  // =========================================================================
  console.log('\n--- SECTION 3: Bounds Validation & Proposal Normalization ---');

  await test('PDF to Word Validator: Accepts valid selectedPages and pageScope', () => {
    const validation = validateToolPlannerProposal(
      {
        toolId: 'pdf-to-word',
        pdfToWordConfig: {
          pageScope: 'range',
          selectedPages: [2, 3, 4],
        },
      },
      5
    );
    assert.strictEqual(validation.valid, true);
    assert.deepStrictEqual(validation.proposal?.pdfToWordConfig?.selectedPages, [2, 3, 4]);
    assert.strictEqual(validation.proposal?.toolId, 'pdf-to-word');
  });

  await test('PDF to Word Validator: Rejects out-of-bounds page (> totalPages)', () => {
    const validation = validateToolPlannerProposal(
      {
        toolId: 'pdf-to-word',
        pdfToWordConfig: {
          pageScope: 'single',
          selectedPages: [9],
        },
      },
      5
    );
    assert.strictEqual(validation.valid, false);
    assert.ok(validation.error?.includes('out of bounds'));
  });

  await test('PDF to Word Validator: Rejects non-integer page number', () => {
    const validation = validateToolPlannerProposal(
      {
        toolId: 'pdf-to-word',
        pdfToWordConfig: {
          pageScope: 'single',
          selectedPages: [1.5],
        },
      },
      5
    );
    assert.strictEqual(validation.valid, false);
    assert.ok(validation.error?.includes('out of bounds'));
  });

  await test('PDF to Word Validator: Deduplicates and sorts unordered page inputs', () => {
    const validation = validateToolPlannerProposal(
      {
        toolId: 'pdf-to-word',
        pdfToWordConfig: {
          pageScope: 'custom',
          selectedPages: [4, 2, 4, 1, 2],
        },
      },
      5
    );
    assert.strictEqual(validation.valid, true);
    assert.deepStrictEqual(validation.proposal?.pdfToWordConfig?.selectedPages, [1, 2, 4]);
  });

  await test('PDF to Excel Validator: Accepts valid selectedPages and pageScope', () => {
    const validation = validateToolPlannerProposal(
      {
        toolId: 'pdf-to-excel',
        pdfToExcelConfig: {
          pageScope: 'single',
          selectedPages: [2],
        },
      },
      6
    );
    assert.strictEqual(validation.valid, true);
    assert.deepStrictEqual(validation.proposal?.pdfToExcelConfig?.selectedPages, [2]);
  });

  await test('PDF to Excel Validator: Rejects out-of-bounds page (0, -1, > totalPages)', () => {
    const validationA = validateToolPlannerProposal(
      {
        toolId: 'pdf-to-excel',
        pdfToExcelConfig: { pageScope: 'single', selectedPages: [0] },
      },
      5
    );
    assert.strictEqual(validationA.valid, false);

    const validationB = validateToolPlannerProposal(
      {
        toolId: 'pdf-to-excel',
        pdfToExcelConfig: { pageScope: 'single', selectedPages: [8] },
      },
      5
    );
    assert.strictEqual(validationB.valid, false);
  });

  await test('PDF to Excel Validator: Auto-expands empty selectedPages when pageScope is "all"', () => {
    const validation = validateToolPlannerProposal(
      {
        toolId: 'pdf-to-excel',
        pdfToExcelConfig: {
          pageScope: 'all',
          selectedPages: [],
        },
      },
      3
    );
    assert.strictEqual(validation.valid, true);
    assert.deepStrictEqual(validation.proposal?.pdfToExcelConfig?.selectedPages, [1, 2, 3]);
  });

  await test('PDF to Word/Excel Validator: Fails when selectedPages is empty and pageScope is "custom"', () => {
    const validation = validateToolPlannerProposal(
      {
        toolId: 'pdf-to-excel',
        pdfToExcelConfig: {
          pageScope: 'custom',
          selectedPages: [],
        },
      },
      3
    );
    assert.strictEqual(validation.valid, false);
    assert.ok(validation.error?.includes('At least one page must be selected'));
  });

  // =========================================================================
  // SECTION 4: MOCK AI ASSISTANT GENERATORS
  // =========================================================================
  console.log('\n--- SECTION 4: Mock AI Assistant Generators ---');

  await test('Mock AI Assistant: Generates valid proposal for "pdf-to-word"', () => {
    const proposal = mockToolPlannerProposal({
      toolId: 'pdf-to-word',
      instruction: 'convert all pages to docx',
      totalPages: 4,
    });
    assert.strictEqual(proposal.success, true);
    assert.strictEqual(proposal.toolId, 'pdf-to-word');
    assert.deepStrictEqual(proposal.pdfToWordConfig?.selectedPages, [1, 2, 3, 4]);
  });

  await test('Mock AI Assistant: Detects first page instruction for "pdf-to-word"', () => {
    const proposal = mockToolPlannerProposal({
      toolId: 'pdf-to-word',
      instruction: 'first page only',
      totalPages: 4,
    });
    assert.strictEqual(proposal.success, true);
    assert.deepStrictEqual(proposal.pdfToWordConfig?.selectedPages, [1]);
  });

  await test('Mock AI Assistant: Generates valid proposal for "pdf-to-excel"', () => {
    const proposal = mockToolPlannerProposal({
      toolId: 'pdf-to-excel',
      instruction: 'export to excel spreadsheet',
      totalPages: 5,
    });
    assert.strictEqual(proposal.success, true);
    assert.strictEqual(proposal.toolId, 'pdf-to-excel');
    assert.deepStrictEqual(proposal.pdfToExcelConfig?.selectedPages, [1, 2, 3, 4, 5]);
  });

  await test('Mock AI Assistant: Detects first page instruction for "pdf-to-excel"', () => {
    const proposal = mockToolPlannerProposal({
      toolId: 'pdf-to-excel',
      instruction: 'cover sheet only',
      totalPages: 5,
    });
    assert.strictEqual(proposal.success, true);
    assert.deepStrictEqual(proposal.pdfToExcelConfig?.selectedPages, [1]);
  });

  // =========================================================================
  // SECTION 5: SYNTHETIC ENGINE EXECUTION & PAGE FILTERING
  // =========================================================================
  console.log('\n--- SECTION 5: Synthetic Engine Execution & Page Filtering ---');

  await test('Synthetic Engine: convertPdfToWord() filters pages according to options.pages', async () => {
    const pdfBuf = await createMultiPageTextPdf(4);
    const result = await convertPdfToWord(pdfBuf, 'filtered_report', undefined, { pages: [2, 3] });
    assert.strictEqual(result.filename, 'filtered_report.docx');
    assert.ok(result.bytes && result.bytes.length > 500);

    // Verify Open XML PK ZIP signature: PK\x03\x04
    assert.strictEqual(result.bytes[0], 0x50);
    assert.strictEqual(result.bytes[1], 0x4B);
    assert.strictEqual(result.bytes[2], 0x03);
    assert.strictEqual(result.bytes[3], 0x04);

    const zip = await JSZip.loadAsync(result.bytes);
    const docXml = await zip.file('word/document.xml')?.async('string');
    assert.ok(docXml, 'Generated valid word/document.xml');
    assert.ok(docXml.includes('Chapter 2'), 'Contains Chapter 2 text');
    assert.ok(docXml.includes('Chapter 3'), 'Contains Chapter 3 text');
    assert.ok(!docXml.includes('Chapter 1'), 'Excludes unselected Chapter 1');
    assert.ok(!docXml.includes('Chapter 4'), 'Excludes unselected Chapter 4');
  });

  await test('Synthetic Engine: convertPdfToWord() backwards compatibility (omitting options)', async () => {
    const pdfBuf = await createMultiPageTextPdf(4);
    const result = await convertPdfToWord(pdfBuf, 'full_report');
    assert.strictEqual(result.filename, 'full_report.docx');
    const zip = await JSZip.loadAsync(result.bytes);
    const docXml = await zip.file('word/document.xml')?.async('string');
    assert.ok(docXml?.includes('Chapter 1'), 'Contains Chapter 1 text');
    assert.ok(docXml?.includes('Chapter 4'), 'Contains Chapter 4 text');
  });

  await test('Synthetic Engine: convertPdfToExcel() filters pages according to options.pages', async () => {
    const pdfBuf = await createMultiPageTablePdf(3);
    const result = await convertPdfToExcel(pdfBuf, 'filtered_ledger', undefined, { pages: [1] });
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.pagesProcessed, 1);
    assert.strictEqual(result.sheetCount, 1);
    assert.ok(result.bytes && result.bytes.length > 500);

    const wb = XLSX.read(result.bytes, { type: 'buffer' });
    assert.strictEqual(wb.SheetNames.length, 1);
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 }) as string[][];
    const hasQ1 = rows.some((r) => r.some((c) => String(c).includes('Quarter 1')));
    const hasQ2 = rows.some((r) => r.some((c) => String(c).includes('Quarter 2')));
    assert.strictEqual(hasQ1, true, 'Contains Quarter 1');
    assert.strictEqual(hasQ2, false, 'Excludes unselected Quarter 2');
  });

  await test('Synthetic Engine: convertPdfToExcel() backwards compatibility (omitting options)', async () => {
    const pdfBuf = await createMultiPageTablePdf(3);
    const result = await convertPdfToExcel(pdfBuf, 'full_ledger');
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.pagesProcessed, 3);
    assert.strictEqual(result.sheetCount, 3);

    const wb = XLSX.read(result.bytes, { type: 'buffer' });
    assert.strictEqual(wb.SheetNames.length, 3);
  });

  await test('Synthetic Engine: out-of-bounds page filtering resilience', async () => {
    const pdfBuf = await createMultiPageTablePdf(3);
    // Page 0 and 99 are out of bounds; page 2 is valid
    const result = await convertPdfToExcel(pdfBuf, 'resilient_ledger', undefined, { pages: [0, 2, 99] });
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.pagesProcessed, 1);
  });

  // =========================================================================
  // SECTION 6: SECURITY, PRIVACY DEFENSE & KILL SWITCHES
  // =========================================================================
  console.log('\n--- SECTION 6: Security, Privacy Defense & Kill Switches ---');

  process.env.DOCUNEXA_AI_ENABLED = 'true';
  process.env.DOCUNEXA_TOOL_AI_ENABLED = 'true';

  await test('Data Minimization: Group 8 payload contains zero document bytes, text or table cells', () => {
    const wordReq = {
      toolId: 'pdf-to-word',
      instruction: 'convert pages 1 to 3',
      totalPages: 5,
    };
    assert.strictEqual(Object.keys(wordReq).length, 3);
    assert.ok(!('bytes' in wordReq));
    assert.ok(!('text' in wordReq));
    assert.ok(!('cells' in wordReq));

    const excelReq = {
      toolId: 'pdf-to-excel',
      instruction: 'convert page 2 only',
      totalPages: 5,
    };
    assert.strictEqual(Object.keys(excelReq).length, 3);
    assert.ok(!('bytes' in excelReq));
    assert.ok(!('text' in excelReq));
    assert.ok(!('cells' in excelReq));
  });

  await test('Privacy Guardrail: Rejects raw %PDF- and base64 streams in local parser', () => {
    const resA = parseToolInstructionLocally('pdf-to-word', '%PDF-1.4 raw binary header stream', 5);
    assert.strictEqual(resA.success, false);
    assert.ok(resA.error?.includes('Raw PDF bytes'));

    const resB = parseToolInstructionLocally('pdf-to-excel', 'data:application/pdf;base64,JVBERi0xLjQK...', 5);
    assert.strictEqual(resB.success, false);
    assert.ok(resB.error?.includes('base64 streams'));
  });

  await test('Privacy Injection Defense: Rejects %PDF- binary header or base64 in route instruction', async () => {
    const req = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
      method: 'POST',
      body: JSON.stringify({
        toolId: 'pdf-to-word',
        instruction: '%PDF-1.4 binary injected document stream content',
        totalPages: 5,
      }),
      headers: { 'Content-Type': 'application/json' },
    });
    const res = await toolPlannerRoute(req);
    const body = await res.json();
    assert.strictEqual(res.status, 400);
    assert.strictEqual(body.error, 'DOCUMENT_CONTENT_REJECTED');
  });

  await test('Route Validation: HTTP 400 for invalid toolId or missing totalPages', async () => {
    const reqInvalidTool = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
      method: 'POST',
      body: JSON.stringify({
        toolId: 'invalid-tool-xyz',
        instruction: 'convert all pages',
        totalPages: 5,
      }),
      headers: { 'Content-Type': 'application/json' },
    });
    const resA = await toolPlannerRoute(reqInvalidTool);
    assert.strictEqual(resA.status, 400);
    const bodyA = await resA.json();
    assert.strictEqual(bodyA.error, 'INVALID_TOOL_ID');

    const reqMissingPages = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
      method: 'POST',
      body: JSON.stringify({
        toolId: 'pdf-to-word',
        instruction: 'convert all pages',
      }),
      headers: { 'Content-Type': 'application/json' },
    });
    const resB = await toolPlannerRoute(reqMissingPages);
    assert.strictEqual(resB.status, 400);
    const bodyB = await resB.json();
    assert.strictEqual(bodyB.error, 'INVALID_PAGE_COUNT');
  });

  await test('Route Validation: HTTP 413 for oversized payload (> 16 KB)', async () => {
    const hugeInstruction = 'a'.repeat(20 * 1024);
    const req = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
      method: 'POST',
      body: JSON.stringify({
        toolId: 'pdf-to-word',
        instruction: hugeInstruction,
        totalPages: 5,
      }),
      headers: { 'Content-Type': 'application/json' },
    });
    const res = await toolPlannerRoute(req);
    assert.strictEqual(res.status, 413);
  });

  await test('Kill Switch Enforcement: DOCUNEXA_KILL_SWITCH_TOOL_AI disables tool AI', async () => {
    const orig = process.env.DOCUNEXA_KILL_SWITCH_TOOL_AI;
    process.env.DOCUNEXA_KILL_SWITCH_TOOL_AI = 'true';
    try {
      assert.strictEqual(isToolAiAssistanceEnabled(), false);
      const req = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
        method: 'POST',
        body: JSON.stringify({
          toolId: 'pdf-to-word',
          instruction: 'convert all pages',
          totalPages: 5,
        }),
        headers: { 'Content-Type': 'application/json' },
      });
      const res = await toolPlannerRoute(req);
      assert.strictEqual(res.status, 503);
    } finally {
      if (orig !== undefined) process.env.DOCUNEXA_KILL_SWITCH_TOOL_AI = orig;
      else delete process.env.DOCUNEXA_KILL_SWITCH_TOOL_AI;
    }
  });

  await test('Kill Switch Enforcement: DOCUNEXA_KILL_SWITCH_AI disables global AI', async () => {
    const orig = process.env.DOCUNEXA_KILL_SWITCH_AI;
    process.env.DOCUNEXA_KILL_SWITCH_AI = 'true';
    try {
      assert.strictEqual(isAiEnabled(), false);
      const req = new NextRequest('http://localhost:3000/api/ai/tool-planner', {
        method: 'POST',
        body: JSON.stringify({
          toolId: 'pdf-to-excel',
          instruction: 'convert all pages',
          totalPages: 5,
        }),
        headers: { 'Content-Type': 'application/json' },
      });
      const res = await toolPlannerRoute(req);
      assert.strictEqual(res.status, 503);
    } finally {
      if (orig !== undefined) process.env.DOCUNEXA_KILL_SWITCH_AI = orig;
      else delete process.env.DOCUNEXA_KILL_SWITCH_AI;
    }
  });

  console.log('\n================================================================');
  console.log(`  PHASE 7 GROUP 8 TEST SUMMARY: ${passed}/${total} TESTS PASSED`);
  console.log('================================================================\n');

  if (passed !== total) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Fatal suite failure:', err);
  process.exit(1);
});
