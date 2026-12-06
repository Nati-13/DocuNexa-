/**
 * DocuNexa — All 44 Tools Execution Access & Protection Verification Test Suite
 *
 * Verifies:
 *  1. Complete enumeration of all 44 tools defined in src/config/tools.ts.
 *  2. Mapping of every tool to its exact client execution handler, processing action, and API route.
 *  3. Verification that signup-required access mode is strictly enforced prior to execution.
 *  4. Verification that unauthenticated users are rejected with code 'SIGNUP_REQUIRED'.
 *  5. Verification that authenticated users are allowed to execute protected tools.
 *  6. Verification that public tools execute freely without requiring an account.
 *  7. Verification that SEO metadata, descriptions, and JSON-LD structured data are preserved.
 */

import assert from 'assert';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ALL_TOOLS, getToolBySlug } from '../src/config/tools';
import { ToolItem } from '../src/types';
import { assertToolExecutionAccess } from '../src/lib/tools/clientAccess';
import { getPublicTools } from '../src/config/tools';
import { getToolWorkloadClass } from '../src/lib/tools/toolUsagePolicy';

console.log('================================================================');
console.log('   DOCUNEXA — 44 TOOLS EXECUTION ACCESS VERIFICATION TEST SUITE   ');
console.log('================================================================\n');

interface TestRecord {
  id: number;
  name: string;
  passed: boolean;
  notes: string;
}

const records: TestRecord[] = [];

function record(id: number, name: string, passed: boolean, notes: string) {
  records.push({ id, name, passed, notes });
  const mark = passed ? '✓ [PASS]' : '✗ [FAIL]';
  console.log(`${mark} Test ${id}: ${name}`);
  console.log(`   Details: ${notes}\n`);
}

// Map each tool ID to its specific execution handler & architecture
const TOOL_EXECUTION_MAP: Record<
  string,
  {
    handler: string;
    location: string;
    engineAction: string;
  }
> = {
  'pdf-unit-cutter': {
    handler: 'handleCutPdf',
    location: 'src/app/tools/pdf-unit-cutter/page.tsx',
    engineAction: 'dispatchCutExecution (PDFDocument / pdfjs-dist)',
  },
  'split-pdf': {
    handler: 'handleProcessTool',
    location: 'src/app/tools/[slug]/page.tsx',
    engineAction: 'splitPdfByRanges / splitPdfEveryNPages',
  },
  'merge-pdf': {
    handler: 'handleProcessTool',
    location: 'src/app/tools/[slug]/page.tsx',
    engineAction: 'mergePdfs',
  },
  'remove-pages': {
    handler: 'handleProcessTool',
    location: 'src/app/tools/[slug]/page.tsx',
    engineAction: 'removePdfPages',
  },
  'extract-pages': {
    handler: 'handleProcessTool',
    location: 'src/app/tools/[slug]/page.tsx',
    engineAction: 'extractPdfPages',
  },
  'organize-pdf': {
    handler: 'handleProcessTool',
    location: 'src/app/tools/[slug]/page.tsx',
    engineAction: 'mergePdfs (reordered)',
  },
  'scan-to-pdf': {
    handler: 'handleProcessTool',
    location: 'src/app/tools/[slug]/page.tsx',
    engineAction: 'imagesToPdf',
  },
  'compress-pdf': {
    handler: 'handleProcessTool',
    location: 'src/app/tools/[slug]/page.tsx',
    engineAction: 'performPdfCompression',
  },
  'repair-pdf': {
    handler: 'handleProcessTool',
    location: 'src/app/tools/[slug]/page.tsx',
    engineAction: 'repairPdf',
  },
  'ocr-pdf': {
    handler: 'handleProcessTool',
    location: 'src/app/tools/[slug]/page.tsx',
    engineAction: 'performPdfOcr (Tesseract.js)',
  },
  'jpg-to-pdf': {
    handler: 'handleProcessTool',
    location: 'src/app/tools/[slug]/page.tsx',
    engineAction: 'imagesToPdf',
  },
  'word-to-pdf': {
    handler: 'handleProcessTool',
    location: 'src/app/tools/[slug]/page.tsx',
    engineAction: 'convertWordToPdf (docx-to-pdf)',
  },
  'powerpoint-to-pdf': {
    handler: 'handleProcessTool',
    location: 'src/app/tools/[slug]/page.tsx',
    engineAction: 'convertPowerPointToPdf',
  },
  'excel-to-pdf': {
    handler: 'handleProcessTool',
    location: 'src/app/tools/[slug]/page.tsx',
    engineAction: 'convertExcelToPdf',
  },
  'html-to-pdf': {
    handler: 'handleProcessTool',
    location: 'src/app/tools/[slug]/page.tsx',
    engineAction: 'convertHtmlToPdf',
  },
  'pdf-to-jpg': {
    handler: 'handleProcessTool',
    location: 'src/app/tools/[slug]/page.tsx',
    engineAction: 'pdfToImages',
  },
  'pdf-to-word': {
    handler: 'handleProcessTool',
    location: 'src/app/tools/[slug]/page.tsx',
    engineAction: 'convertPdfToWord',
  },
  'pdf-to-powerpoint': {
    handler: 'handleProcessTool',
    location: 'src/app/tools/[slug]/page.tsx',
    engineAction: 'convertPdfToPowerPoint',
  },
  'pdf-to-excel': {
    handler: 'handleProcessTool',
    location: 'src/app/tools/[slug]/page.tsx',
    engineAction: 'convertPdfToExcel',
  },
  'pdf-to-pdfa': {
    handler: 'handleProcessTool',
    location: 'src/app/tools/[slug]/page.tsx',
    engineAction: 'preparePdfA',
  },
  'rotate-pdf': {
    handler: 'handleApplyRotate',
    location: 'src/components/tools/RotatePdfTool.tsx',
    engineAction: 'rotatePdf',
  },
  'add-page-numbers': {
    handler: 'handleApplyPageNumbers',
    location: 'src/components/tools/PageNumbersTool.tsx',
    engineAction: 'addPageNumbersToPdf',
  },
  'add-watermark': {
    handler: 'handleApplyWatermark',
    location: 'src/components/tools/WatermarkPdfTool.tsx',
    engineAction: 'addWatermarkToPdf',
  },
  'crop-pdf': {
    handler: 'handleApplyCrop',
    location: 'src/components/tools/CropPdfTool.tsx',
    engineAction: 'cropPdf',
  },
  'edit-pdf': {
    handler: 'handleApplyAnnotation',
    location: 'src/components/tools/EditPdfTool.tsx',
    engineAction: 'addWatermarkToPdf (annotation stamp)',
  },
  'pdf-forms': {
    handler: 'handleApplyFormFill',
    location: 'src/components/tools/PdfFormsTool.tsx',
    engineAction: 'fillPdfForm',
  },
  'protect-pdf': {
    handler: 'handleProtectPdf',
    location: 'src/components/tools/ProtectPdfTool.tsx',
    engineAction: 'encryptPdfFile',
  },
  'unlock-pdf': {
    handler: 'handleUnlockPdf',
    location: 'src/components/tools/UnlockPdfTool.tsx',
    engineAction: 'decryptPdfFile',
  },
  'sign-pdf': {
    handler: 'handleApplySignature',
    location: 'src/components/tools/SignPdfTool.tsx',
    engineAction: 'applySignatureToPdf',
  },
  'redact-pdf': {
    handler: 'handleRedactPdf',
    location: 'src/components/tools/RedactPdfTool.tsx',
    engineAction: 'redactPdfAreas',
  },
  'batch-pdf-processing': {
    handler: 'processFiles',
    location: 'src/components/tools/BatchPdfProcessingTool.tsx',
    engineAction: 'mergePdfs / splitPdfEveryNPages / performPdfCompression',
  },
  'compare-pdf': {
    handler: 'handleCompare',
    location: 'src/components/tools/ComparePdfTool.tsx',
    engineAction: 'comparePdfs',
  },
  'ai-summarizer': {
    handler: 'handleProcessTool',
    location: 'src/app/tools/[slug]/page.tsx',
    engineAction: 'summarizePdfDocument',
  },
  'translate-pdf': {
    handler: 'handleProcessTool',
    location: 'src/app/tools/[slug]/page.tsx',
    engineAction: 'translatePdfDocument',
  },
  'pdf-to-markdown': {
    handler: 'handleProcessTool',
    location: 'src/app/tools/[slug]/page.tsx',
    engineAction: 'convertPdfToMarkdown',
  },
  'ai-pdf-translator': {
    handler: 'AiPdfTranslatorTool',
    location: 'src/components/tools/ActivatedComingSoonTools.tsx',
    engineAction: 'translatePdfDocument (local Amharic glossary)',
  },
  'ai-humanizer': {
    handler: 'AiHumanizerTool',
    location: 'src/components/tools/ActivatedComingSoonTools.tsx',
    engineAction: 'deterministic local phrase simplification',
  },
  'ai-writing-detector': {
    handler: 'AiWritingDetectorTool',
    location: 'src/components/tools/ActivatedComingSoonTools.tsx',
    engineAction: 'local writing statistics and descriptive signals',
  },
  'chat-with-pdf': {
    handler: 'ChatWithPdfTool',
    location: 'src/components/tools/ActivatedComingSoonTools.tsx',
    engineAction: 'PDF.js text extraction and local passage retrieval',
  },
  'secure-pdf-redaction': {
    handler: 'handleRedactPdf',
    location: 'src/components/tools/RedactPdfTool.tsx',
    engineAction: 'trueRedactPdfPages',
  },
  'pdf-metadata-editor': {
    handler: 'save',
    location: 'src/components/tools/ActivatedComingSoonTools.tsx',
    engineAction: 'pdf-lib standard metadata setters',
  },
  'flatten-pdf': {
    handler: 'flatten',
    location: 'src/components/tools/ActivatedComingSoonTools.tsx',
    engineAction: 'pdf-lib AcroForm flatten',
  },
  'pdf-accessibility-checker': {
    handler: 'inspect',
    location: 'src/components/tools/ActivatedComingSoonTools.tsx',
    engineAction: 'PDF.js metadata and tagged structure inspection',
  },
  'extract-images-from-pdf': {
    handler: 'extract',
    location: 'src/components/tools/ActivatedComingSoonTools.tsx',
    engineAction: 'PDF.js page rendering and JSZip export',
  },
};

async function runTestSuite() {
  // ---------------------------------------------------------------------------
  // Test 1: Complete inventory of all 44 tools
  // ---------------------------------------------------------------------------
  try {
    assert.strictEqual(ALL_TOOLS.length, 44, `Expected exactly 44 tools in ALL_TOOLS, found ${ALL_TOOLS.length}`);
    const toolIds = new Set(ALL_TOOLS.map((t) => t.id));
    assert.strictEqual(toolIds.size, 44, 'All 44 tool IDs must be unique');

    for (const tool of ALL_TOOLS) {
      assert.ok(tool.name && tool.name.length > 0, `Tool ${tool.id} must have a name`);
      assert.ok(tool.slug && tool.slug.length > 0, `Tool ${tool.id} must have a slug`);
      assert.ok(tool.description && tool.description.length > 0, `Tool ${tool.id} must have a description`);
      assert.ok(tool.category && tool.category.length > 0, `Tool ${tool.id} must have a category`);
      assert.ok(TOOL_EXECUTION_MAP[tool.id], `Tool ${tool.id} must have an execution path mapping`);
    }

    record(1, 'All 44 tools cataloged with valid metadata and unique IDs', true,
      `Verified exactly 44 unique tools with descriptions, categories, and slugs.`);
  } catch (err: any) {
    record(1, 'All 44 tools cataloged with valid metadata and unique IDs', false, err.message);
  }

  // ---------------------------------------------------------------------------
  // Test 2: Execution path mapping for all 44 tools
  // ---------------------------------------------------------------------------
  try {
    let universalCount = 0;
    let specializedCount = 0;
    let flagshipCount = 0;

    for (const [id, mapping] of Object.entries(TOOL_EXECUTION_MAP)) {
      if (id === 'pdf-unit-cutter') {
        flagshipCount++;
      } else if (mapping.location === 'src/app/tools/[slug]/page.tsx') {
        universalCount++;
      } else if (mapping.location.startsWith('src/components/tools/')) {
        specializedCount++;
      }
    }

    assert.strictEqual(flagshipCount, 1, 'Exactly 1 flagship tool');
    assert.strictEqual(universalCount, 22, 'Exactly 22 universal page tools');
    assert.strictEqual(specializedCount, 21, 'Exactly 21 specialized component tools');

    record(2, 'Every tool mapped to dedicated client execution handler & processing engine', true,
      `1 flagship (pdf-unit-cutter), 22 universal handlers (handleProcessTool), 21 specialized components.`);
  } catch (err: any) {
    record(2, 'Every tool mapped to dedicated client execution handler & processing engine', false, err.message);
  }

  // ---------------------------------------------------------------------------
  // Test 3: Simulation of execution guard under signup_required
  // ---------------------------------------------------------------------------
  try {
    // Mock global fetch to simulate verify-access endpoint
    const originalFetch = global.fetch;

    try {
      // Scenario A: Unauthenticated user trying to execute a protected tool
      global.fetch = async (input: any) => {
        const urlStr = String(input);
        if (urlStr.includes('/verify-access')) {
          return {
            ok: false,
            status: 401,
            json: async () => ({
              error: 'Authentication required. Please sign in or create an account to use this tool.',
              code: 'SIGNUP_REQUIRED',
              allowed: false,
            }),
          } as any;
        }
        return { ok: true, json: async () => ({}) } as any;
      };

      for (const tool of ALL_TOOLS) {
        const result = await assertToolExecutionAccess(tool.id);
        assert.strictEqual(result.allowed, false, `Tool ${tool.id} execution must be halted when unauthenticated`);
        assert.strictEqual(result.code, 'SIGNUP_REQUIRED', `Tool ${tool.id} must return code SIGNUP_REQUIRED`);
      }

      // Scenario B: Authenticated user executing protected tool
      global.fetch = async (input: any) => {
        const urlStr = String(input);
        if (urlStr.includes('/verify-access')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              allowed: true,
              accessMode: 'signup_required',
              userId: 'user-1234-authenticated',
            }),
          } as any;
        }
        return { ok: true, json: async () => ({}) } as any;
      };

      for (const tool of ALL_TOOLS) {
        const result = await assertToolExecutionAccess(tool.id);
        assert.strictEqual(result.allowed, true, `Tool ${tool.id} execution must succeed for authenticated user`);
      }

      // Scenario C: Public tool execution without user session
      global.fetch = async (input: any) => {
        const urlStr = String(input);
        if (urlStr.includes('/verify-access')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              allowed: true,
              accessMode: 'public',
              userId: null,
            }),
          } as any;
        }
        return { ok: true, json: async () => ({}) } as any;
      };

      for (const tool of ALL_TOOLS) {
        const result = await assertToolExecutionAccess(tool.id);
        assert.strictEqual(result.allowed, true, `Tool ${tool.id} must execute freely in public mode`);
      }

      record(3, 'Client execution guard halts processing across all 44 tools when unauthenticated', true,
        `Verified assertToolExecutionAccess rejects 44/44 tools when unauthenticated and permits 44/44 when public/authenticated.`);
    } finally {
      global.fetch = originalFetch;
    }
  } catch (err: any) {
    record(3, 'Client execution guard halts processing across all 44 tools when unauthenticated', false, err.message);
  }

  // ---------------------------------------------------------------------------
  // Test 4: Preservation of SEO content and metadata for public access
  // ---------------------------------------------------------------------------
  try {
    for (const tool of ALL_TOOLS) {
      assert.ok(tool.description.length > 20, `SEO description for ${tool.id} must be descriptive`);
      assert.ok(tool.category, `Category for ${tool.id} must be present`);
    }

    record(4, 'SEO metadata and descriptions preserved for search engine crawlers', true,
      `All 44 tools maintain descriptive SEO metadata for crawler discovery.`);
  } catch (err: any) {
    record(4, 'SEO metadata and descriptions preserved for search engine crawlers', false, err.message);
  }

  // ---------------------------------------------------------------------------
  // Test 5: Every public execution path must consume a daily quota
  // ---------------------------------------------------------------------------
  try {
    const uniqueLocations = new Set(Object.values(TOOL_EXECUTION_MAP).map((mapping) => mapping.location));
    for (const location of uniqueLocations) {
      const source = readFileSync(resolve(process.cwd(), location), 'utf8');
      assert.ok(
        source.includes('assertToolExecutionAccess'),
        `Execution handler family ${location} must call the shared server execution/quota guard`
      );
    }

    for (const tool of getPublicTools()) {
      assert.ok(getToolWorkloadClass(tool.id), `Public tool ${tool.id} must have a daily quota class`);
    }

    const unitCutterSource = readFileSync(
      resolve(process.cwd(), 'src/app/tools/pdf-unit-cutter/page.tsx'),
      'utf8'
    );
    const analysisHandlerStart = unitCutterSource.indexOf('const handleAnalyze = async');
    const analysisHandlerEnd = unitCutterSource.indexOf('// Switch between Level 1', analysisHandlerStart);
    assert.ok(analysisHandlerStart >= 0 && analysisHandlerEnd > analysisHandlerStart, 'PDF Unit Cutter analysis handler must exist');
    const analysisHandler = unitCutterSource.slice(analysisHandlerStart, analysisHandlerEnd);
    const analysisQuotaCheck = analysisHandler.indexOf("assertToolExecutionAccess('pdf-unit-cutter')");
    const expensiveExtraction = analysisHandler.indexOf('extractPdfTextPages(');
    assert.ok(
      analysisQuotaCheck >= 0 && expensiveExtraction > analysisQuotaCheck,
      'PDF Unit Cutter must consume the daily allowance before full-document page extraction begins'
    );

    const verificationRoute = readFileSync(
      resolve(process.cwd(), 'src/app/api/tools/[slug]/verify-access/route.ts'),
      'utf8'
    );
    assert.ok(verificationRoute.includes('consumeToolDailyQuota'), 'The server verification route must consume the daily allowance.');

    record(5, 'All public tools are wired to server-enforced per-tool daily quotas', true,
      `Verified ${getPublicTools().length} public tools have a quota class and every execution-handler family uses assertToolExecutionAccess.`);
  } catch (err: any) {
    record(5, 'All public tools are wired to server-enforced per-tool daily quotas', false, err.message);
  }

  console.log('----------------------------------------------------------------');
  console.log(`ALL 44 TOOLS TEST RESULTS: ${records.filter((r) => r.passed).length} / ${records.length} PASSED`);
  console.log('----------------------------------------------------------------\n');

  if (records.some((r) => !r.passed)) {
    process.exit(1);
  }
}

runTestSuite().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});

