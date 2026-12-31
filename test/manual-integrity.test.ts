import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { readFileSync } from 'node:fs';
import { ALL_TOOLS, TOOL_CATEGORIES } from '../src/config/tools';
import { SEO_TOOL_RECORDS } from '../src/config/seoInventory';
import { buildManualCatalog, MANUAL_CHAPTERS, MANUAL_FAQ, MANUAL_REVISION, renderStandaloneManualHtml } from '../src/lib/manual/manualContent';
import { GET as downloadManualPdf } from '../src/app/manual/download-pdf/route';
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

  assert.equal(MANUAL_REVISION, '2026-12-30', 'Public manual revision matches the refreshed release-gate edition');
  assert.ok(publicTools.length > 0, 'The published directory contains at least one public tool');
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
  assert.ok((MANUAL_CHAPTERS.find((chapter) => chapter.id === 'unit-cutter')?.steps?.length || 0) >= 7, 'PDF Unit Cutter has detailed step-by-step instructions');
  const unitCutterManual = MANUAL_CHAPTERS.find((chapter) => chapter.id === 'unit-cutter');
  assert.ok(
    unitCutterManual?.steps?.some((step) =>
      step.includes('automatically starts browser OCR') &&
      step.includes('Run OCR & Detect Units') &&
      step.includes('Run OCR Recognition'),
    ),
    'PDF Unit Cutter instructions explain automatic OCR handoff and the explicit retry action',
  );
  assert.ok(
    ![...(unitCutterManual?.steps || []), ...(unitCutterManual?.bullets || [])]
      .some((item) => /OCR is not automatic|scanned-document prompt/i.test(item)),
    'The manual must not describe the superseded prompt-only OCR workflow',
  );
  assert.ok(SUPPORTED_OCR_LANGUAGES.length > 0, 'At least one verified Tesseract OCR model is configured');
  const ocrModelNames = SUPPORTED_OCR_LANGUAGES.map((code) => SUPPORTED_LANGUAGES[code].name);
  const ocrManualText = [
    ...(unitCutterManual?.steps || []),
    ...(unitCutterManual?.bullets || []),
    ...MANUAL_FAQ.map((item) => item.answer),
  ].join(' ');
  assert.ok(ocrManualText.includes(SUPPORTED_OCR_LANGUAGES.length + ' verified Tesseract OCR models'), 'Manual model count is derived from the shipped OCR registry');
  for (const modelName of ocrModelNames) {
    assert.ok(ocrManualText.includes(modelName), 'Manual includes the shipped OCR model: ' + modelName);
  }
  for (const language of Object.values(SUPPORTED_LANGUAGES).filter((item) => !item.ocrSupported)) {
    assert.ok(ocrManualText.includes(language.name), 'Manual discloses languages without an official Tesseract model: ' + language.name);
  }
  assert.ok(
    !unitCutterManual?.bullets?.some((item) => item === 'Scanned image-only PDFs may need OCR first so that headings and table-of-contents text can be detected.'),
    'The manual must not imply that users need a separate OCR-first workflow',
  );
  const allManualText = MANUAL_CHAPTERS.flatMap((chapter) => [
    chapter.intro,
    ...(chapter.paragraphs || []),
    ...(chapter.bullets || []),
    ...(chapter.steps || []),
  ]).join(' ');
  assert.ok(
    !/scanned-document prompt|OCR is not automatic/i.test(allManualText),
    'No manual chapter retains the superseded prompt-only OCR instructions',
  );
  assert.ok(
    allManualText.includes('browser OCR starts automatically before chapter detection'),
    'Troubleshooting instructions explain the automatic OCR handoff',
  );
  assert.ok(MANUAL_FAQ.length >= 9, 'Manual includes a useful FAQ');
  assert.ok(MANUAL_FAQ.some((item) => item.question.includes('download a PDF')), 'Manual explains the direct PDF download');
  assert.equal(
    MANUAL_FAQ.some((item) => /translate pdf/i.test(item.question)),
    publicSlugs.includes('translate-pdf'),
    'The manual only advertises the Translate PDF FAQ while that tool is public',
  );
  const amharicOcrFaq = MANUAL_FAQ.find((item) => item.question === 'Can OCR read Amharic?');
  assert.ok(
    amharicOcrFaq?.answer.includes('UTF-8 transcript') &&
      amharicOcrFaq.answer.includes('Noto Sans Ethiopic font') &&
      amharicOcrFaq.answer.includes('independently verifies that the Ethiopic character sequence extracted from the generated PDF exactly matches the sequence recognized by OCR') &&
      amharicOcrFaq.answer.includes('If Ethiopic characters cannot be verified in the PDF'),
    'The Amharic FAQ must explain Ethiopic font embedding and the complete-transcript fallback',
  );
  const ocrLanguageFaq = MANUAL_FAQ.find((item) => item.question.includes('Which languages support OCR'));
  assert.ok(ocrLanguageFaq, 'Manual includes the Unit Cutter OCR language FAQ');
  for (const code of SUPPORTED_OCR_LANGUAGES) {
    assert.ok(
      ocrLanguageFaq.answer.includes(SUPPORTED_LANGUAGES[code].name),
      'OCR language FAQ includes the supported model: ' + SUPPORTED_LANGUAGES[code].name,
    );
  }
  for (const language of Object.values(SUPPORTED_LANGUAGES).filter((item) => !item.ocrSupported)) {
    assert.ok(
      ocrLanguageFaq.answer.includes(language.name + ' has no official Tesseract OCR model'),
      'OCR language FAQ discloses unsupported language: ' + language.name,
    );
  }
  assert.ok(MANUAL_CHAPTERS.find((chapter) => chapter.id === 'revision-history')?.bullets?.some((item) => item.includes('Initial release-candidate edition')), 'Manual provides a dated initial revision entry');
  assert.ok(MANUAL_CHAPTERS.find((chapter) => chapter.id === 'revision-history')?.bullets?.some((item) => item.includes('automatic OCR handoff') && item.includes('Noto Sans Ethiopic embedding') && item.includes('exact Ethiopic sequence verification') && item.includes('transcript fallback')), 'Manual revision history records the December 30 OCR workflow and Ethiopic verification changes');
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
  const manualSitemapEntry = sitemapItems.find((item) => item.url === 'https://docunexa.pro.et/manual');
  assert.ok(manualSitemapEntry?.lastModified instanceof Date, 'Manual sitemap entry has an explicit last-modified date');
  assert.equal(manualSitemapEntry.lastModified.toISOString(), '2026-12-30T00:00:00.000Z', 'Manual sitemap date matches the public manual revision');
  assert.ok(!sitemapUrls.includes('https://docunexa.pro.et/manual/download'), 'HTML download attachment is excluded from the sitemap');
  assert.ok(!sitemapUrls.includes('https://docunexa.pro.et/manual/download-pdf'), 'PDF download attachment is excluded from the sitemap');
  const sitemapToolSlugs = sitemapUrls
    .filter((url) => url.startsWith('https://docunexa.pro.et/tools/'))
    .map((url) => url.replace('https://docunexa.pro.et/tools/', ''));
  assert.deepEqual(
    [...sitemapToolSlugs].sort(),
    [...publicSlugs].sort(),
    'Production sitemap includes exactly the currently published tools',
  );

  const releasePrebuild = readFileSync('scripts/netlify-release-prebuild.mjs', 'utf8');
  assert.ok(
    releasePrebuild.includes("exactVercelManualDocsPreview") &&
    releasePrebuild.includes("docs/manual-pdf-export-and-operations-refresh-20261230"),
    'This exact documentation Preview runs the sanitized offline regression and dependency audits',
  );
  const manualPage = readFileSync('src/app/manual/page.tsx', 'utf8');
  const manualClient = readFileSync('src/app/manual/ManualClient.tsx', 'utf8');
  const footer = readFileSync('src/components/layout/Footer.tsx', 'utf8');
  const shortAiIndex = readFileSync('src/app/llms.txt/route.ts', 'utf8');
  const fullAiIndex = readFileSync('src/app/llms-full.txt/route.ts', 'utf8');
  const downloadSource = readFileSync('src/app/manual/download/route.ts', 'utf8');
  const pdfDownloadSource = readFileSync('src/app/manual/download-pdf/route.ts', 'utf8');
  const pdfRendererSource = readFileSync('src/lib/manual/manualPdf.ts', 'utf8');

  assert.ok(manualPage.includes('canonical: CANONICAL_URL'), 'Online manual has a canonical URL');
  assert.ok(manualPage.includes("'@type': 'TechArticle'") && manualPage.includes("'@type': 'HowTo'") && manualPage.includes("'@type': 'FAQPage'"), 'Online manual provides article, HowTo, and FAQ structured data');
  assert.ok(manualClient.includes('value={search}') && manualClient.includes('value={category}'), 'Online manual search and category filters are controlled');
  assert.ok(manualClient.includes('window.print()') && manualClient.includes('manual-print-details'), 'Online manual provides print layout');
  assert.ok(footer.includes('href="/manual"'), 'Footer provides a discoverable manual link');
  assert.ok(shortAiIndex.includes('https://docunexa.pro.et/manual') && fullAiIndex.includes('https://docunexa.pro.et/manual'), 'Both AI-readable indexes point to the manual');
  assert.ok(downloadSource.includes('Content-Disposition') && downloadSource.includes('renderStandaloneManualHtml'), 'Download endpoint streams the generated standalone HTML');
  assert.ok(manualClient.includes('href=\"/manual/download-pdf\"') && manualClient.includes('Download PDF'), 'Online manual exposes a direct PDF download link');
  assert.ok(pdfDownloadSource.includes('application/pdf') && pdfDownloadSource.includes('renderManualPdf'), 'PDF endpoint serves a generated PDF attachment');
  assert.ok(!pdfRendererSource.includes('ownerOperationsManual') && !pdfRendererSource.includes('/admin/owner-manual'), 'Public PDF renderer does not import or expose the private Owner runbook');

  const download = downloadManual();
  assert.equal(download.status, 200, 'Offline manual download responds successfully');
  assert.match(download.headers.get('content-type') || '', /text\/html/, 'Offline manual download is served as HTML');
  assert.match(download.headers.get('content-disposition') || '', /DocuNexa-User-Manual\.html/, 'Offline manual uses a descriptive filename');
  const downloadedHtml = await download.text();
  assert.ok(downloadedHtml.includes('DocuNexa User Manual'), 'Download endpoint returns the generated manual content');

  const pdfDownload = await downloadManualPdf();
  assert.equal(pdfDownload.status, 200, 'Public PDF manual endpoint responds successfully');
  assert.equal(pdfDownload.headers.get('content-type'), 'application/pdf', 'PDF manual endpoint uses the PDF media type');
  assert.ok((pdfDownload.headers.get('content-disposition') || '').includes('DocuNexa-User-Manual-2026-12-30.pdf'), 'PDF manual has a dated download filename');
  const pdfBytes = new Uint8Array(await pdfDownload.arrayBuffer());
  assert.equal(new TextDecoder().decode(pdfBytes.slice(0, 5)), '%PDF-', 'Downloaded manual starts with a valid PDF signature');
  const parsedPdf = await PDFDocument.load(pdfBytes);
  assert.ok(parsedPdf.getPageCount() >= 10, 'Generated manual PDF includes chapters and the complete public tool catalogue');
  assert.equal(parsedPdf.getTitle(), 'DocuNexa User Manual', 'Generated PDF metadata has the expected public title');

  console.log('Manual integrity: ' + manualTools.length + ' tools across ' + TOOL_CATEGORIES.length + ' categories, access/quota/SEO coverage, standalone HTML, download route, sitemap, navigation, and structured data passed.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
