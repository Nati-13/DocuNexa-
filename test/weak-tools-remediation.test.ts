import { readFileSync } from 'node:fs';
import { ALL_TOOLS, getToolBySlug, getPublicTools } from '../src/config/tools';
import { SEO_TOOL_RECORDS, getToolSeoData } from '../src/config/seoInventory';
import { REGISTERED_TOOLS } from '../src/lib/tools/toolRegistry';
import { SUPPORTED_LANGUAGES_MATRIX, getLanguageInfo } from '../src/lib/tools/translationProvider';
import sitemap from '../src/app/sitemap';

async function runWeakToolsRemediationAudit() {
  console.log('================================================================');
  console.log('   DOCUNEXA — PHASE 7 GROUP 2: WEAK TOOLS REMEDIATION AUDIT    ');
  console.log('================================================================\n');

  let passed = 0;
  let total = 0;

  function assert(name: string, condition: boolean, details: string) {
    total++;
    if (condition) {
      console.log(`  ✓ [PASS] ${name}: ${details}`);
      passed++;
    } else {
      console.error(`  ✗ [FAIL] ${name}: ${details}`);
      process.exitCode = 1;
    }
  }

  // --------------------------------------------------------------------------
  // 1. VALIDATED PUBLIC BETA TOOLS STATUS & BADGE INTEGRITY
  // --------------------------------------------------------------------------
  const splitRouteSource = readFileSync('src/app/tools/[slug]/page.tsx', 'utf8');
  const splitEngineSource = readFileSync('src/lib/pdfEngine.ts', 'utf8');
  assert(
    'Split route rejects malformed page-range input',
    splitRouteSource.includes('parsePdfPageRanges(rangeInput, totalPages)') && splitRouteSource.includes('if (!validation.valid) throw new Error(validation.error)'),
    'Malformed user input can no longer silently export page one'
  );
  assert(
    'Split engine rejects out-of-range pages instead of clamping them',
    splitEngineSource.includes('Page range ') && !splitEngineSource.includes('Math.max(1, Math.min(r.start, totalPages))'),
    'The engine rejects invalid ranges before copying pages'
  );

  console.log('--- 1. VALIDATED PUBLIC BETA TOOLS STATUS & BADGING ---');

  const betaSlugs = [
    'word-to-pdf',
    'excel-to-pdf',
    'powerpoint-to-pdf',
    'repair-pdf',
    'ocr-pdf',
    'pdf-to-pdfa',
    'edit-pdf',
    'ai-summarizer',
  ];

  betaSlugs.forEach((slug) => {
    const tool = getToolBySlug(slug);
    assert(
      `${slug} Tool Status Beta`,
      tool?.status === 'beta' && tool?.badge === 'Beta',
      `tool.status = '${tool?.status}', tool.badge = '${tool?.badge}'`
    );
  });

  for (const slug of ['translate-pdf', 'ai-pdf-translator']) {
    const tool = getToolBySlug(slug);
    assert(
      `${slug} Tool Status Hidden`,
      tool?.status === 'hidden' && tool?.isHidden === true,
      `status = '${tool?.status}', isHidden = ${tool?.isHidden}`
    );
  }

  const redactTool = getToolBySlug('redact-pdf');
  assert(
    'Redact PDF Tool Status Hidden',
    redactTool?.status === 'hidden' && redactTool?.isHidden === true,
    `redact-pdf status = '${redactTool?.status}', isHidden = ${redactTool?.isHidden}`
  );

  // --------------------------------------------------------------------------
  // 2. REDACT PDF ISOLATION & HIDDEN ROUTING INTEGRITY
  // --------------------------------------------------------------------------
  console.log('\n--- 2. REDACT PDF ISOLATION & DISCOVERY EXCLUSION ---');

  const publicTools = getPublicTools();
  const publicSlugs = publicTools.map((t) => t.slug);
  assert(
    'Redact PDF Excluded From Public Tools',
    !publicSlugs.includes('redact-pdf') && !publicSlugs.includes('translate-pdf') && !publicSlugs.includes('ai-pdf-translator'),
    `Public tools count: ${publicTools.length} (41 validated public tools expected)`
  );

  const previousBetaMode = process.env.DOCUNEXA_PUBLIC_BETA_MODE;
  const previousVercelEnv = process.env.VERCEL_ENV;
  const previousVercelBranch = process.env.VERCEL_GIT_COMMIT_REF;
  process.env.DOCUNEXA_PUBLIC_BETA_MODE = 'false';
  process.env.VERCEL_ENV = 'production';
  process.env.VERCEL_GIT_COMMIT_REF = 'main';
  const sitemapItems = sitemap();
  if (previousBetaMode === undefined) delete process.env.DOCUNEXA_PUBLIC_BETA_MODE;
  else process.env.DOCUNEXA_PUBLIC_BETA_MODE = previousBetaMode;
  if (previousVercelEnv === undefined) delete process.env.VERCEL_ENV;
  else process.env.VERCEL_ENV = previousVercelEnv;
  if (previousVercelBranch === undefined) delete process.env.VERCEL_GIT_COMMIT_REF;
  else process.env.VERCEL_GIT_COMMIT_REF = previousVercelBranch;
  const sitemapUrls = sitemapItems.map((item) => item.url);
  assert(
    'All Hidden Tools Excluded From Public Sitemap',
    !sitemapUrls.some((u) => ['/tools/redact-pdf', '/tools/translate-pdf', '/tools/ai-pdf-translator'].some((route) => u.includes(route))),
    'No held tool URL present in the generated sitemap'
  );

  assert(
    'Public Sitemap Contains Exactly 41 Validated Tool URLs',
    sitemapItems.filter((i) => i.url.includes('/tools/')).length === 41,
    `Found ${sitemapItems.filter((i) => i.url.includes('/tools/')).length} tool URLs in sitemap`
  );

  assert(
    'Unvalidated PDF translation URLs are excluded from the public sitemap',
    !sitemapUrls.some((url) => url.includes('/tools/translate-pdf') || url.includes('/tools/ai-pdf-translator')),
    'Neither glossary-based translation URL is indexed while translation validation is pending'
  );

  const redactRegistry = REGISTERED_TOOLS['redact-pdf'];
  assert(
    'Redact PDF Engine Preserved in Registry',
    redactRegistry !== undefined && redactRegistry.classification === 'LIMITED BY TECHNICAL CONSTRAINT',
    `Registered engine classification: ${redactRegistry?.classification}`
  );

  // --------------------------------------------------------------------------
  // 3. EDIT PDF RE-ALIGNMENT: TEXT ANNOTATION STAMP (BETA)
  // --------------------------------------------------------------------------
  console.log('\n--- 3. EDIT PDF RE-ALIGNMENT TO TEXT ANNOTATION STAMP ---');

  const editTool = getToolBySlug('edit-pdf');
  assert(
    'Edit PDF Renamed to Text Annotation Stamp (Beta)',
    editTool?.name === 'Text Annotation Stamp (Beta)',
    `tool.name is '${editTool?.name}'`
  );

  const editSeo = getToolSeoData('edit-pdf');
  assert(
    'SEO Record Name Matches',
    editSeo.name === 'Text Annotation Stamp (Beta)' && editSeo.h1 === 'Text Annotation Stamp (Beta)',
    `seo.name = '${editSeo.name}', seo.h1 = '${editSeo.h1}'`
  );

  assert(
    'Edit PDF Honest Limitation Disclosed',
    editSeo.limitations.some(
      (l) => l.toLowerCase().includes('text annotation stamping') && l.toLowerCase().includes('vector drawing')
    ),
    'Discloses text annotation stamping only without full vector drawing'
  );

  const editRegistry = REGISTERED_TOOLS['edit-pdf'];
  assert(
    'Tool Registry Classification Updated',
    editRegistry.name === 'Text Annotation Stamp (Beta)' && editRegistry.classification === 'PARTIALLY WORKING',
    `Registry name: '${editRegistry.name}', classification: '${editRegistry.classification}'`
  );

  // --------------------------------------------------------------------------
  // 4. HONEST BETA LIMITATION DISCLOSURES FOR CONVERSION & REPAIR
  // --------------------------------------------------------------------------
  console.log('\n--- 4. BETA LIMITATIONS & CONFORMANCE DISCLOSURES ---');

  // Word to PDF
  const wordSeo = getToolSeoData('word-to-pdf');
  assert(
    'Word to PDF Limitations Disclosed',
    wordSeo.limitations.some((l) => l.includes('Word to PDF (Beta)') && l.toLowerCase().includes('xml')),
    'Accurately discloses .docx XML text reconstruction and typography variance'
  );

  // PowerPoint to PDF
  const pptSeo = getToolSeoData('powerpoint-to-pdf');
  assert(
    'PowerPoint to PDF Limitations Disclosed',
    pptSeo.limitations.some((l) => l.includes('PowerPoint to PDF (Beta)') && l.toLowerCase().includes('slide')),
    'Accurately discloses slide layout and lack of vector/transition support'
  );

  // Excel to PDF
  const excelSeo = getToolSeoData('excel-to-pdf');
  assert(
    'Excel to PDF Limitations Disclosed',
    excelSeo.limitations.some((l) => l.includes('Excel to PDF (Beta)') && l.toLowerCase().includes('table')),
    'Accurately discloses table grids and spreadsheet wrapping constraints'
  );

  // Repair PDF
  const repairSeo = getToolSeoData('repair-pdf');
  assert(
    'Repair PDF Limitations Disclosed',
    repairSeo.limitations.some((l) => l.includes('Repair PDF (Beta)') && l.toLowerCase().includes('xref')),
    'Accurately discloses XREF and trailer structural repair scope'
  );

  // PDF to PDF/A
  const pdfaSeo = getToolSeoData('pdf-to-pdfa');
  assert(
    'PDF to PDF/A Non-Certified veraPDF Disclaimer',
    pdfaSeo.limitations.some((l) => l.toLowerCase().includes('verapdf') && l.toLowerCase().includes('not certified')),
    'Explicitly requires veraPDF validation and disclaims ISO 19005 certification'
  );

  // OCR PDF
  const ocrSeo = getToolSeoData('ocr-pdf');
  const ocrLimitations = ocrSeo.limitations.join(' ').toLowerCase();
  assert(
    'OCR PDF Limitations Disclosed',
    ocrLimitations.includes('ocr pdf (beta)') &&
      ocrLimitations.includes('80 pages') &&
      ocrLimitations.includes('20 million rendered pixels per page') &&
      ocrLimitations.includes('100 million total rendered pixels') &&
      ocrLimitations.includes('scan quality'),
    'Discloses enforced 80-page, per-page/whole-run pixel budgets and scan quality dependency'
  );

  // AI Summarizer
  const summarizerSeo = getToolSeoData('ai-summarizer');
  assert(
    'AI Summarizer Heuristic Extraction Disclosed',
    summarizerSeo.limitations.some((l) => l.includes('Document Summarizer (Beta)') && l.toLowerCase().includes('heuristics')),
    'Discloses rule-based sentence ranking heuristics without generative LLMs'
  );

  // --------------------------------------------------------------------------
  // 5. TRANSLATION LANGUAGE CLASSIFICATION MATRIX
  // --------------------------------------------------------------------------
  console.log('\n--- 5. TRANSLATION LANGUAGE MATRIX TIERS ---');

  assert(
    'Translation Matrix Count is Exactly 25',
    SUPPORTED_LANGUAGES_MATRIX.length === 25,
    `Found ${SUPPORTED_LANGUAGES_MATRIX.length} language definitions`
  );

  const enLang = getLanguageInfo('en');
  assert(
    'English Classified as Primary',
    enLang?.statusTier === 'Primary',
    `English statusTier: ${enLang?.statusTier}`
  );

  const amhLang = getLanguageInfo('amh');
  assert(
    'Amharic Classified as Beta',
    amhLang?.statusTier === 'Beta' && amhLang?.isLocallySupported === true,
    `Amharic statusTier: ${amhLang?.statusTier}, isLocallySupported: ${amhLang?.isLocallySupported}`
  );

  const ormLang = getLanguageInfo('orm');
  assert(
    'Afaan Oromo Classified as Unsupported',
    ormLang?.statusTier === 'Unsupported' && ormLang?.isLocallySupported === false,
    `Afaan Oromo statusTier: ${ormLang?.statusTier}, isLocallySupported: ${ormLang?.isLocallySupported}`
  );

  const tirLang = getLanguageInfo('tir');
  assert(
    'Tigrinya Classified as Unsupported',
    tirLang?.statusTier === 'Unsupported' && tirLang?.isLocallySupported === false,
    `Tigrinya statusTier: ${tirLang?.statusTier}, isLocallySupported: ${tirLang?.isLocallySupported}`
  );

  const unsupportedLanguages = SUPPORTED_LANGUAGES_MATRIX.filter(
    (l) => !['en', 'amh'].includes(l.code)
  );
  assert(
    'Remaining 23 Languages Classified as Unsupported',
    unsupportedLanguages.length === 23 && unsupportedLanguages.every((l) => l.statusTier === 'Unsupported'),
    `All ${unsupportedLanguages.length} other languages have statusTier: 'Unsupported'`
  );

  // --------------------------------------------------------------------------
  // SUMMARY
  // --------------------------------------------------------------------------
  console.log('\n================================================================');
  console.log(`WEAK TOOLS REMEDIATION AUDIT: ${passed} OF ${total} TESTS PASSED (${((passed / total) * 100).toFixed(0)}%)`);
  console.log('================================================================\n');

  if (passed !== total) {
    process.exit(1);
  }
}

runWeakToolsRemediationAudit().catch((err) => {
  console.error('Fatal audit failure:', err);
  process.exit(1);
});
