import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ALL_TOOLS, TOOL_CATEGORIES } from '../src/config/tools';
import { SEO_TOOL_RECORDS } from '../src/config/seoInventory';
import { buildManualCatalog, MANUAL_CHAPTERS, MANUAL_FAQ, MANUAL_REVISION, renderStandaloneManualHtml } from '../src/lib/manual/manualContent';
import { getToolQuotaPolicyCoverage } from '../src/lib/tools/toolUsagePolicy';
import { SUPPORTED_LANGUAGES, SUPPORTED_OCR_LANGUAGES } from '../src/lib/multilingual';
import sitemap from '../src/app/sitemap';
import { GET as downloadManual } from '../src/app/manual/download/route';

async function run() {
  const publicTools = ALL_TOOLS.filter((tool) => !tool.isHidden && tool.status !== 'hidden');
  const manualTools = buildManualCatalog();
  const manualSlugs = manualTools.map((tool) => tool.slug);
  const publicSlugs = publicTools.map((tool) => tool.slug);
  const seoSlugs = new Set(SEO_TOOL_RECORDS.map((record) => record.slug));
  const unitCutterSeo = SEO_TOOL_RECORDS.find((record) => record.slug === 'pdf-unit-cutter');
  assert.ok(unitCutterSeo?.capabilities.some((item) => item.includes('automatically started by Analyze & Detect Units') && item.includes('Run OCR Recognition')), 'SEO tool reference documents automatic scanned-PDF OCR and the retry action');
  assert.ok(unitCutterSeo?.howToSteps.some((step) => step.includes('automatically starts browser OCR') && step.includes('Run OCR Recognition')), 'SEO tool instructions describe the automatic OCR handoff and retry action');
  assert.ok(!unitCutterSeo?.limitations.some((item) => /require running OCR PDF first/i.test(item)), 'SEO metadata must not claim a separate OCR PDF step is required for Unit Cutter');

  assert.equal(publicTools.length, 41, 'The published directory contains 41 validated public tools; held translation routes are excluded');
  assert.equal(TOOL_CATEGORIES.length, 7, 'The public catalogue contains seven categories');
  assert.equal(manualTools.length, publicTools.length, 'The manual contains every public tool exactly once');
  assert.equal(new Set(manualSlugs).size, manualSlugs.length, 'Manual tool slugs are unique');
  assert.deepEqual([...manualSlugs].sort(), [...publicSlugs].sort(), 'Manual and public registry contain exactly the same slugs');

  for (const tool of manualTools) {
    assert.ok(seoSlugs.has(tool.slug), tool.slug + ' has a matching SEO/reference record');
    assert.ok(tool.inputFormat.trim(), tool.slug + ' documents accepted inputs');
    assert.ok(tool.outputFormat.trim(), tool.slug + ' documents generated outputs');
    assert.ok(tool.whatItDoes.trim(), tool.slug + ' has a clear purpose');
    assert.ok(tool.howToSteps.length > 0, tool.slug + ' has usage steps');
    assert.ok(tool.limitations.length > 0, tool.slug + ' documents limitations');
    for (const tier of ['free', 'standard', 'pro', 'lifetime'] as const) {
      assert.ok(tool.quotas[tier] > 0, tool.slug + ' has a positive ' + tier + ' daily allowance');
    }
  }

  assert.ok(!manualSlugs.includes('redact-pdf'), 'Hidden legacy Redact PDF is excluded');
  assert.ok(!manualSlugs.includes('translate-pdf'), 'Unvalidated PDF translation is excluded from the manual');
  assert.ok(!manualSlugs.includes('ai-pdf-translator'), 'Unvalidated Amharic glossary translation is excluded from the manual');
  assert.ok(manualSlugs.includes('secure-pdf-redaction'), 'Published Secure PDF Redaction beta remains documented');
  assert.ok(manualTools.some((tool) => tool.categoryId === 'intelligence' && tool.access.includes('Pro subscription')), 'PDF Intelligence access gate is disclosed');
  assert.ok(manualTools.some((tool) => tool.status === 'Beta'), 'Beta tools are distinguished from generally available tools');

  const quotaCoverage = getToolQuotaPolicyCoverage();
  assert.equal(quotaCoverage.publicTools, publicTools.length, 'Quota policy covers the public tool count');
  assert.deepEqual(quotaCoverage.missing, [], 'Every public tool has a quota classification');
  assert.deepEqual(quotaCoverage.extra, [], 'Quota mapping contains no hidden or stale tool entries');

  const chapterIds = MANUAL_CHAPTERS.map((chapter) => chapter.id);
  for (const id of ['overview', 'getting-started', 'tool-catalogue', 'unit-cutter', 'accounts', 'plans-quotas', 'privacy-security', 'support', 'troubleshooting', 'service-recovery', 'glossary', 'revision-history']) {
    assert.ok(chapterIds.includes(id), 'Manual contains required chapter: ' + id);
  }
  const unitCutterChapter = MANUAL_CHAPTERS.find((chapter) => chapter.id === 'unit-cutter');
  assert.ok((unitCutterChapter?.steps?.length || 0) >= 7, 'PDF Unit Cutter has detailed step-by-step instructions');
  assert.ok(
    unitCutterChapter?.steps?.some((step) =>
      step.includes('browser OCR starts automatically') && step.includes('Run OCR & Detect Units'),
    ),
    'Manual explains automatic scanned-PDF OCR and the combined primary action',
  );
  assert.ok(
    unitCutterChapter?.steps?.some((step) => step.includes('Run OCR Recognition to retry')),
    'Manual explains the explicit language retry action',
  );
  const unitCutterManualText = [
    ...(unitCutterChapter?.steps || []),
    ...(unitCutterChapter?.bullets || []),
  ].join(' ');
  assert.ok(
    unitCutterManualText.includes(SUPPORTED_OCR_LANGUAGES.length + ' verified Tesseract OCR models'),
    'Unit Cutter model count is derived from the shared OCR language registry',
  );
  for (const code of SUPPORTED_OCR_LANGUAGES) {
    assert.ok(
      unitCutterManualText.includes(SUPPORTED_LANGUAGES[code].name),
      'Unit Cutter manual lists supported OCR model: ' + SUPPORTED_LANGUAGES[code].name,
    );
  }
  for (const language of Object.values(SUPPORTED_LANGUAGES).filter((item) => !item.ocrSupported)) {
    assert.ok(
      unitCutterManualText.includes(language.name + ' has no official Tesseract OCR model'),
      'Unit Cutter manual discloses unsupported OCR language: ' + language.name,
    );
  }
  assert.ok(
    !unitCutterManualText.includes('OCR is not automatic') && !unitCutterManualText.includes('scanned-document prompt'),
    'Unit Cutter manual does not retain the superseded prompt-only OCR instructions',
  );
  assert.ok(!SUPPORTED_OCR_LANGUAGES.includes('om'), 'Afaan Oromo is not advertised as an OCR-supported language without an official model');
  assert.ok(MANUAL_FAQ.length >= 7, 'Manual includes a useful FAQ after hidden-tool questions are filtered');
  const amharicFaq = MANUAL_FAQ.find((item) => item.question.includes('Can OCR read Amharic'));
  assert.ok(
    amharicFaq?.answer.includes('Noto Sans Ethiopic font') &&
      amharicFaq.answer.includes('exact Ethiopic character sequence') &&
      amharicFaq.answer.includes('complete UTF-8 transcript'),
    'Amharic OCR FAQ explains exact Ethiopic verification and transcript fallback',
  );
  const revisionHistory = MANUAL_CHAPTERS.find((chapter) => chapter.id === 'revision-history');
  assert.ok(revisionHistory?.bullets?.some((item) => item.includes('Initial release-candidate edition')), 'Manual provides a dated initial revision entry');
  assert.ok(revisionHistory?.bullets?.some((item) => item.includes('41-tool public catalogue')), 'Manual revision history records the current validated 41-tool public catalogue');
  assert.ok(revisionHistory?.bullets?.some((item) => item.includes('automatic browser OCR') && item.includes('exact Ethiopic sequence verification') && item.includes('transcript fallback')), 'Manual revision history records the December 31 OCR workflow and exact text-layer verification');
  assert.ok(!revisionHistory?.bullets?.some((item) => item.includes('43-tool public catalogue')), 'Manual revision history does not publish the superseded 43-tool count');
  assert.equal(MANUAL_REVISION, '2026-12-31', 'Manual revision date reflects the December 31, 2026 OCR and catalogue corrections');
  for (const chapter of MANUAL_CHAPTERS) {
    for (const link of chapter.links || []) {
      assert.ok(link.href.startsWith('/') && !link.href.startsWith('//'), 'Manual link is a same-site path: ' + link.href);
      assert.ok(link.label.trim(), 'Manual link has a descriptive label for ' + link.href);
    }
  }

  const html = renderStandaloneManualHtml();
  assert.ok(html.startsWith('<!doctype html>'), 'Offline download is a complete HTML document');
  assert.equal((html.match(/<article class="tool-card" data-tool-card/g) || []).length, publicTools.length, 'Offline document contains every public tool once');
  assert.ok(html.includes('<style>') && html.includes('window.print()'), 'Offline manual includes embedded styles and print support');
  assert.ok(html.includes('tool-search') && html.includes('addEventListener("input"'), 'Offline search filter works without a remote script');
  assert.ok(html.includes('00:00 UTC') && html.includes('10 minutes'), 'Important account and quota timing is documented');
  assert.ok(html.includes('20-minute validity window') || html.includes('20-minute'), 'Payment order expiry guidance is included');
  assert.ok(!html.includes('/tools/redact-pdf'), 'Offline manual does not expose the hidden legacy tool');
  assert.ok(!html.includes('/tools/translate-pdf'), 'Offline manual does not expose unvalidated PDF translation');
  assert.ok(!html.includes('/tools/ai-pdf-translator'), 'Offline manual does not expose unvalidated Amharic glossary translation');
  assert.ok(!/<script[^>]+src=|<link[^>]+stylesheet/i.test(html), 'Offline manual does not depend on external scripts or stylesheets');

  const originalEnv = {
    betaMode: process.env.DOCUNEXA_PUBLIC_BETA_MODE,
    vercelEnv: process.env.VERCEL_ENV,
    vercelBranch: process.env.VERCEL_GIT_COMMIT_REF,
  };
  let sitemapItems: ReturnType<typeof sitemap> = [];
  try {
    delete process.env.DOCUNEXA_PUBLIC_BETA_MODE;
    delete process.env.VERCEL_ENV;
    delete process.env.VERCEL_GIT_COMMIT_REF;
    sitemapItems = sitemap();
  } finally {
    if (originalEnv.betaMode === undefined) delete process.env.DOCUNEXA_PUBLIC_BETA_MODE;
    else process.env.DOCUNEXA_PUBLIC_BETA_MODE = originalEnv.betaMode;
    if (originalEnv.vercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = originalEnv.vercelEnv;
    if (originalEnv.vercelBranch === undefined) delete process.env.VERCEL_GIT_COMMIT_REF;
    else process.env.VERCEL_GIT_COMMIT_REF = originalEnv.vercelBranch;
  }

  const sitemapUrls = sitemapItems.map((item) => item.url);
  assert.ok(sitemapUrls.includes('https://docunexa.pro.et/manual'), 'Canonical manual page is included in the production sitemap');
  assert.ok(!sitemapUrls.includes('https://docunexa.pro.et/manual/download'), 'Download attachment is excluded from the sitemap');
  assert.equal(sitemapUrls.length, 26 + publicTools.length, 'Production sitemap contains 26 fixed public URLs plus 41 validated public tools; hidden translators are excluded');
  const sitemapByUrl = new Map(sitemapItems.map((item) => [item.url, item]));
  for (const [url, expectedDate] of [
    ['https://docunexa.pro.et/tools', '2026-12-30T00:00:00.000Z'],
    ['https://docunexa.pro.et/manual', '2026-12-31T00:00:00.000Z'],
    ['https://docunexa.pro.et/guides/split-textbook-pdf-into-chapters', '2026-12-30T00:00:00.000Z'],
    ['https://docunexa.pro.et/tools/pdf-unit-cutter', '2026-12-30T00:00:00.000Z'],
    ['https://docunexa.pro.et/guides/ocr-scanned-pdf-extract-text', '2026-12-31T00:00:00.000Z'],
  ] as const) {
    assert.equal(
      new Date(sitemapByUrl.get(url)?.lastModified ?? 0).toISOString(),
      expectedDate,
      url + ' sitemap lastModified matches its verified source revision',
    );
  }
  assert.equal(
    new Date(sitemapByUrl.get('https://docunexa.pro.et/faq')?.lastModified ?? 0).toISOString(),
    '2026-12-28T00:00:00.000Z',
    'FAQ sitemap lastModified matches its verified December 28 content update',
  );

  const manualPage = readFileSync('src/app/manual/page.tsx', 'utf8');
  const manualClient = readFileSync('src/app/manual/ManualClient.tsx', 'utf8');
  const footer = readFileSync('src/components/layout/Footer.tsx', 'utf8');
  const shortAiIndex = readFileSync('src/app/llms.txt/route.ts', 'utf8');
  const fullAiIndex = readFileSync('src/app/llms-full.txt/route.ts', 'utf8');
  const downloadSource = readFileSync('src/app/manual/download/route.ts', 'utf8');
  const textbookGuide = readFileSync('src/app/guides/split-textbook-pdf-into-chapters/page.tsx', 'utf8');
  const unitCutterPage = readFileSync('src/app/tools/pdf-unit-cutter/page.tsx', 'utf8');

  assert.ok(manualPage.includes('canonical: CANONICAL_URL'), 'Online manual has a canonical URL');
  assert.ok(manualPage.includes("'@type': 'TechArticle'") && manualPage.includes("'@type': 'HowTo'") && manualPage.includes("'@type': 'FAQPage'"), 'Online manual provides article, HowTo, and FAQ structured data');
  assert.ok(manualClient.includes('value={search}') && manualClient.includes('value={category}'), 'Online manual search and category filters are controlled');
  assert.ok(manualClient.includes('window.print()') && manualClient.includes('manual-print-details'), 'Online manual provides print layout');
  assert.ok(footer.includes('href="/manual"'), 'Footer provides a discoverable manual link');
  assert.ok(shortAiIndex.includes('https://docunexa.pro.et/manual') && fullAiIndex.includes('https://docunexa.pro.et/manual'), 'Both AI-readable indexes point to the manual');
  assert.ok(downloadSource.includes('Content-Disposition') && downloadSource.includes('renderStandaloneManualHtml'), 'Download endpoint streams the generated standalone HTML');
  assert.ok(textbookGuide.includes('OCR starts automatically as part of Analyze & Detect Units'), 'Textbook guide explains automatic scanned-PDF OCR handoff');
  assert.ok(textbookGuide.includes('Run OCR Recognition to retry'), 'Textbook guide explains the language retry action');
  assert.ok(!textbookGuide.includes('does not start OCR automatically'), 'Textbook guide must not retain superseded prompt-only OCR wording');
  assert.ok(unitCutterPage.includes('{fileInfo.isScanned && ('), 'Scanned PDFs must retain the OCR prompt even when initial detection produced provisional section rows');
  assert.ok(!unitCutterPage.includes('{fileInfo.isScanned && parts.length === 0 && ('), 'Provisional detected sections must not hide the scanned-PDF OCR action');

  const download = downloadManual();
  assert.equal(download.status, 200, 'Offline manual download responds successfully');
  assert.match(download.headers.get('content-type') || '', /text\/html/, 'Offline manual download is served as HTML');
  assert.match(download.headers.get('content-disposition') || '', /DocuNexa-User-Manual\.html/, 'Offline manual uses a descriptive filename');
  const downloadedHtml = await download.text();
  assert.ok(downloadedHtml.includes('DocuNexa User Manual'), 'Download endpoint returns the generated manual content');

  console.log('Manual integrity: ' + manualTools.length + ' tools across ' + TOOL_CATEGORIES.length + ' categories, access/quota/SEO coverage, standalone HTML, download route, sitemap, navigation, and structured data passed.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
