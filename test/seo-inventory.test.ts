import { ALL_TOOLS, TOOL_CATEGORIES, getToolBySlug, getPublicTools } from '../src/config/tools';
import { SEO_TOOL_RECORDS, getToolSeoData, CANONICAL_BASE } from '../src/config/seoInventory';
import sitemap from '../src/app/sitemap';
import robots from '../src/app/robots';
import { GET as getAiToolIndex } from '../src/app/llms.txt/route';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SUPPORTED_LANGUAGES, SUPPORTED_OCR_LANGUAGES } from '../src/lib/multilingual';
import { getFaqs } from '../src/config/faqs';

async function runSeoInventoryAudit() {
  console.log('================================================================');
  console.log('    DOCUNEXA — 41-PUBLIC-TOOL / 44-REGISTRY-RECORD SEO AUDIT        ');
  console.log('================================================================\n');

  let passed = 0;
  let total = 0;

  function assert(name: string, condition: boolean, details: string) {
    total++;
    if (condition) {
      console.log(`✓ [PASS] ${name}: ${details}`);
      passed++;
    } else {
      console.error(`✗ [FAIL] ${name}: ${details}`);
      process.exitCode = 1;
    }
  }

  // These five workspaces render inside the shared dynamic tool layout, which owns the page H1.
  // Keep their local workspace headings at H2 so each crawled tool page has one top-level heading.
  const singleH1WorkspaceFiles = [
    ['Add Page Numbers', 'src/components/tools/PageNumbersTool.tsx'],
    ['Add Watermark', 'src/components/tools/WatermarkPdfTool.tsx'],
    ['Text Annotation Stamp', 'src/components/tools/EditPdfTool.tsx'],
    ['PDF Forms', 'src/components/tools/PdfFormsTool.tsx'],
    ['Rotate PDF', 'src/components/tools/RotatePdfTool.tsx'],
  ] as const;
  const sharedToolLayout = readFileSync(resolve(process.cwd(), 'src/app/tools/[slug]/layout.tsx'), 'utf8');
  const sharedPageH1Count = sharedToolLayout.split('<h1').length - 1;
  for (const [toolName, filePath] of singleH1WorkspaceFiles) {
    const workspaceSource = readFileSync(resolve(process.cwd(), filePath), 'utf8');
    assert(
      `${toolName} workspace avoids a duplicate top-level heading`,
      sharedPageH1Count === 1 && !workspaceSource.includes('<h1') && workspaceSource.includes('<h2'),
      'The shared tool-page layout owns the single H1; the workspace heading uses H2'
    );
  }

  // Keep public SEO landing pages on a valid heading progression. Policy pages inherit
  // their H1 from LegalPageLayout; other pages declare their own H1.
  function hasNoSkippedHeadingLevels(source: string, parentHeadingLevel = 0): boolean {
    const levels = (source.match(/<h[1-6]/g) || []).map((tag) => Number(tag[2]));
    if (parentHeadingLevel > 0) levels.unshift(parentHeadingLevel);
    return levels.length > 0 && levels.every((level, index) => index === 0 || level <= levels[index - 1] + 1);
  }

  const legalLayoutSource = readFileSync(resolve(process.cwd(), 'src/components/legal/LegalPageLayout.tsx'), 'utf8');
  assert(
    'Shared legal pages put the page H1 inside the main landmark',
    /<main[^>]*>[\s\S]*<h1\b/.test(legalLayoutSource) &&
      legalLayoutSource.includes('<article className="lg:col-span-8 space-y-8">') &&
      !legalLayoutSource.includes('<main className="lg:col-span-8 space-y-8">') &&
      hasNoSkippedHeadingLevels(legalLayoutSource),
    'LegalPageLayout has one main landmark, an article for policy content, and a valid heading hierarchy'
  );

  const publicHeadingAuditPages = [
    { label: 'Homepage', path: 'src/app/page.tsx', parentHeadingLevel: 0 },
    { label: 'How DocuNexa Works', path: 'src/app/how-it-works/page.tsx', parentHeadingLevel: 0 },
    { label: 'Legal & Policies Hub', path: 'src/app/legal/page.tsx', parentHeadingLevel: 0 },
    { label: 'Privacy Policy', path: 'src/app/privacy-policy/page.tsx', parentHeadingLevel: 1 },
    { label: 'Security Policy', path: 'src/app/security-policy/page.tsx', parentHeadingLevel: 1 },
  ] as const;
  for (const page of publicHeadingAuditPages) {
    const source = readFileSync(resolve(process.cwd(), page.path), 'utf8');
    assert(
      `${page.label} has no skipped heading levels`,
      hasNoSkippedHeadingLevels(source, page.parentHeadingLevel),
      'Public page headings progress one level at a time'
    );
  }

  // --------------------------------------------------
  // 1. TOOL INVENTORY CONSISTENCY
  // --------------------------------------------------
  const ocrFaq = getFaqs().find((item) => item.question === 'What are the limits on OCR PDF?');
  assert(
    'OCR FAQ documents Ethiopic font embedding and verified transcript fallback',
    Boolean(
      ocrFaq &&
      ocrFaq.answer.includes('UTF-8 transcript') &&
      ocrFaq.answer.includes('provides a UTF-8 transcript when recognition completes') &&
      ocrFaq.answer.includes('Noto Sans Ethiopic font') &&
      ocrFaq.answer.includes('independently verifies that the Ethiopic character sequence extracted from the generated PDF exactly matches the sequence recognized by OCR') &&
      ocrFaq.answer.includes('If the Ethiopic text layer cannot be verified')
    ),
    'The FAQ must explain the optional Ethiopic text layer and preserve the transcript as the reliable fallback'
  );

  console.log('--- 1. TOOL INVENTORY & REGISTRY INTEGRITY ---');

  assert(
    'Exact 44 Registered Tools',
    ALL_TOOLS.length === 44,
    `Registered tool count is exactly ${ALL_TOOLS.length} (expected 44)`
  );

  assert(
    'Exact 44 SEO Records',
    SEO_TOOL_RECORDS.length === 44,
    `SEO tool record count is exactly ${SEO_TOOL_RECORDS.length} (expected 44)`
  );

  const overlongSeoTitles = SEO_TOOL_RECORDS.filter((record) => record.title.length > 60);
  assert(
    'SEO titles fit the 60-character title budget',
    overlongSeoTitles.length === 0,
    overlongSeoTitles.map((record) => record.slug + ': ' + record.title.length).join(', ') || 'All tool titles are 60 characters or fewer'
  );

  const registeredSlugs = new Set(ALL_TOOLS.map((t) => t.slug));
  const seoSlugs = new Set(SEO_TOOL_RECORDS.map((s) => s.slug));

  assert(
    'No Duplicate Registered Slugs',
    registeredSlugs.size === ALL_TOOLS.length,
    `All ${registeredSlugs.size} registered slugs are unique`
  );

  assert(
    'No Duplicate SEO Slugs',
    seoSlugs.size === SEO_TOOL_RECORDS.length,
    `All ${seoSlugs.size} SEO slugs are unique`
  );

  let missingInSeo = 0;
  let nonexistentInRegistry = 0;

  ALL_TOOLS.forEach((tool) => {
    if (!seoSlugs.has(tool.slug)) missingInSeo++;
  });

  SEO_TOOL_RECORDS.forEach((seo) => {
    if (!registeredSlugs.has(seo.slug)) nonexistentInRegistry++;
  });

  assert(
    'Registered Tools Match SEO Records 1:1',
    missingInSeo === 0 && nonexistentInRegistry === 0,
    `Missing in SEO: ${missingInSeo}, Nonexistent in registry: ${nonexistentInRegistry}`
  );

  const incompleteAnswerRecords = SEO_TOOL_RECORDS.filter((record) =>
    !record.whatItDoes?.trim() ||
    !record.inputFormat?.trim() ||
    !record.outputFormat?.trim() ||
    record.capabilities.length < 2 ||
    record.limitations.length < 1 ||
    record.howToSteps.length < 3
  );
  const uniqueToolExplanations = new Set(SEO_TOOL_RECORDS.map((record) => record.whatItDoes));
  assert(
    'Every tool has substantive answer content',
    incompleteAnswerRecords.length === 0 && uniqueToolExplanations.size === SEO_TOOL_RECORDS.length,
    `Incomplete records: ${incompleteAnswerRecords.map((record) => record.slug).join(', ') || 'none'}; unique tool explanations: ${uniqueToolExplanations.size}`
  );

  const weakSearchIntentRecords = SEO_TOOL_RECORDS.filter((record) => {
    const publicTool = ALL_TOOLS.find((tool) => tool.slug === record.slug);
    if (!publicTool || publicTool.isHidden || publicTool.status === 'hidden') return false;
    const normalized = record.keywords.map((keyword) => keyword.trim().toLowerCase());
    return normalized.length < 7 || new Set(normalized).size !== normalized.length;
  });
  assert(
    'Every public tool covers multiple distinct task-search phrases',
    weakSearchIntentRecords.length === 0,
    weakSearchIntentRecords.map((record) => record.slug).join(', ') || 'All public tool records have at least seven distinct task-specific search phrases'
  );

  const absolutePrivacyClaims = SEO_TOOL_RECORDS.filter((record) => {
    const publicTool = ALL_TOOLS.find((tool) => tool.slug === record.slug);
    if (!publicTool || publicTool.isHidden || publicTool.status === 'hidden') return false;
    const searchableCopy = [
      record.description,
      record.whatItDoes,
      ...record.capabilities,
      ...record.limitations,
      ...record.howToSteps,
    ].join(' ');
    return /unlimited|zero (?:file|document|server|cloud)? ?uploads?|100%\s*(?:client|browser|local)|completely free|never uploaded|complete privacy|completely private|without upload/i.test(searchableCopy);
  });
  assert(
    'Public tool SEO copy avoids absolute privacy and unlimited-use claims',
    absolutePrivacyClaims.length === 0,
    absolutePrivacyClaims.map((record) => record.slug).join(', ') || 'No blanket zero-upload, all-local, or unlimited-use claims in public tool records'
  );

  const ocrTool = getToolBySlug('ocr-pdf');
  const ocrSeo = getToolSeoData('ocr-pdf');
  const ocrFormatClaimsMatch =
    ocrTool !== undefined &&
    ['.pdf', '.jpg', '.png', '.webp'].every((extension) => ocrTool.supportedInputTypes.includes(extension)) &&
    ocrSeo.inputFormat.includes('.webp') &&
    ocrSeo.outputFormat.includes('.pdf') &&
    ocrSeo.outputFormat.includes('.txt') &&
    ocrSeo.limitations.some((limit) => limit.includes('exact recognized Ethiopic sequence verification')) &&
    ocrSeo.capabilities.some((capability) => capability.includes('Noto Sans Ethiopic')) &&
    ocrSeo.capabilities.some((capability) => capability.includes('UTF-8 transcript'));
  assert(
    'OCR Search Content Matches Implemented Inputs and Outputs',
    ocrFormatClaimsMatch,
    'OCR SEO record includes PDF/JPG/PNG/WebP inputs, both PDF/TXT outputs, Ethiopic font embedding, independent verification, and transcript fallback'
  );

  const scannedOcrGuide = readFileSync(
    resolve(process.cwd(), 'src/app/guides/ocr-scanned-pdf-extract-text/page.tsx'),
    'utf8',
  );
  assert(
    'Scanned OCR Guide Explains Ethiopic Font Verification',
    scannedOcrGuide.includes('Noto Sans Ethiopic font') &&
      scannedOcrGuide.includes('the Ethiopic character sequence extracted from the generated PDF exactly matches the sequence recognized by OCR') &&
      scannedOcrGuide.includes('complete transcript') &&
      !scannedOcrGuide.includes('currently limited to Latin/WinAnsi characters'),
    'The public OCR guide explains conditional font embedding, independent verification, and the UTF-8 transcript fallback',
  );

  // --------------------------------------------------
  // 2. METADATA UNIQUENESS & INTEGRITY
  // --------------------------------------------------
  console.log('\n--- 2. METADATA UNIQUENESS & INTEGRITY ---');

  const titles = new Set<string>();
  const descriptions = new Set<string>();
  const canonicals = new Set<string>();
  const h1s = new Set<string>();

  let duplicateTitles = 0;
  let duplicateDescriptions = 0;
  let invalidCanonicals = 0;
  let mismatchedH1s = 0;

  SEO_TOOL_RECORDS.forEach((record) => {
    // Unique Title
    if (titles.has(record.title)) duplicateTitles++;
    titles.add(record.title);

    // Unique Description
    if (descriptions.has(record.description)) duplicateDescriptions++;
    descriptions.add(record.description);

    // Canonical format: https://docunexa.pro.et/tools/<slug>
    const expectedCanonical = `${CANONICAL_BASE}/tools/${record.slug}`;
    if (record.canonicalUrl !== expectedCanonical) invalidCanonicals++;
    canonicals.add(record.canonicalUrl);

    // H1 check: must match tool name
    if (record.h1 !== record.name) mismatchedH1s++;
    h1s.add(record.h1);
  });

  assert(
    '44 Unique Titles',
    duplicateTitles === 0 && titles.size === 44,
    `Found ${titles.size} unique titles (duplicates: ${duplicateTitles})`
  );

  assert(
    '44 Unique Descriptions',
    duplicateDescriptions === 0 && descriptions.size === 44,
    `Found ${descriptions.size} unique descriptions (duplicates: ${duplicateDescriptions})`
  );

  assert(
    '44 Correct Canonical URLs',
    invalidCanonicals === 0 && canonicals.size === 44,
    `All canonicals strictly map to ${CANONICAL_BASE}/tools/<slug>`
  );

  assert(
    '44 Matching H1 Headings',
    mismatchedH1s === 0 && h1s.size === 44,
    `All H1s match the corresponding registered tool name exactly`
  );

  const guideMetadataTitleChecks = [
    {
      path: 'src/app/guides/ocr-scanned-pdf-extract-text/page.tsx',
      expected: 'How to OCR a Scanned PDF and Extract Text',
    },
    {
      path: 'src/app/guides/split-textbook-pdf-into-chapters/page.tsx',
      expected: 'Split a Textbook PDF into Chapters & Units',
    },
    {
      path: 'src/app/guides/convert-pdf-to-word-excel-powerpoint/page.tsx',
      expected: 'Convert PDF to Word, Excel, or PowerPoint: Which Tool?',
    },
    {
      path: 'src/app/guides/unlock-pdf-with-password/page.tsx',
      expected: 'How to Remove a PDF Password and Save an Unlocked PDF',
    },
    {
      path: 'src/app/guides/page.tsx',
      expected: 'PDF Guides for Split, OCR & Convert',
    },
  ];
  const guideTitlesWithDuplicateBrand = guideMetadataTitleChecks.filter(({ path, expected }) => {
    const source = readFileSync(resolve(process.cwd(), path), 'utf8');
    const declaredTitle = source.match(/\btitle:\s*'([^']+)'/)?.[1];
    return declaredTitle !== expected || declaredTitle.endsWith('| DocuNexa');
  });
  assert(
    'Guide and guide-index titles use the global DocuNexa suffix exactly once',
    guideTitlesWithDuplicateBrand.length === 0,
    guideTitlesWithDuplicateBrand.map(({ path }) => path).join(', ') || 'All four guide detail pages and the guides index leave brand suffixing to the root metadata template'
  );

  const toolMetadataLayout = readFileSync(resolve(process.cwd(), 'src/app/tools/[slug]/layout.tsx'), 'utf8');
  assert(
    'Tool HTML titles use the root brand suffix exactly once',
    toolMetadataLayout.includes('title: { absolute: seo.title }') &&
      (toolMetadataLayout.match(/title: seo\.title/g) || []).length === 2,
    'The HTML title is emitted as the complete branded absolute title; Open Graph and Twitter retain the same branded SEO title'
  );

  const publicMetaDescriptionPages = [
    { label: 'Homepage', path: 'src/app/layout.tsx' },
    { label: 'Textbook splitting guide', path: 'src/app/guides/split-textbook-pdf-into-chapters/page.tsx' },
    { label: 'PDF password guide', path: 'src/app/guides/unlock-pdf-with-password/page.tsx' },
    { label: 'How it works', path: 'src/app/how-it-works/page.tsx' },
    { label: 'Security overview', path: 'src/app/security/page.tsx' },
    { label: 'Privacy Policy', path: 'src/app/privacy-policy/page.tsx' },
    { label: 'Security Policy', path: 'src/app/security-policy/page.tsx' },
  ] as const;
  for (const page of publicMetaDescriptionPages) {
    const source = readFileSync(resolve(process.cwd(), page.path), 'utf8');
    const description = source.match(/^  description:\s*'([^']+)'/m)?.[1] || '';
    assert(
      page.label + ' meta description is concise',
      description.length >= 80 && description.length <= 155,
      'Meta description length is ' + description.length + ' characters (expected 80–155)'
    );
  }

  const publicToolSlugs = new Set(getPublicTools().map((tool) => tool.slug));
  const metadataLengthIssues = SEO_TOOL_RECORDS.filter((record) =>
    publicToolSlugs.has(record.slug) && (
      record.title.length > 70 ||
      record.description.length < 80 ||
      record.description.length > 155
    )
  );
  assert(
    'Public search titles and descriptions stay concise',
    metadataLengthIssues.length === 0,
    metadataLengthIssues.length === 0
      ? 'All public tool titles are at most 70 characters and descriptions are 80–155 characters; hidden records are excluded from public SEO scoring'
      : metadataLengthIssues.map((record) => `${record.slug} (title ${record.title.length}, description ${record.description.length})`).join('; ')
  );

  // --------------------------------------------------
  // 3. SITEMAP AUDIT
  // --------------------------------------------------
  console.log('\n--- 3. SITEMAP INTEGRITY ---');

  const publicToolCount = ALL_TOOLS.filter((tool) => !tool.isHidden && tool.status !== 'hidden').length;
  const fixedPublicSitemapCount = 26;
  const expectedSitemapCount = fixedPublicSitemapCount + publicToolCount;
  const sitemapItems = sitemap();
  const sitemapUrls = sitemapItems.map((item) => item.url);
  const sitemapUrlSet = new Set(sitemapUrls);

  assert(
    'Sitemap Contains Exactly the Expected Public URLs',
    sitemapItems.length === expectedSitemapCount,
    `Sitemap has ${sitemapItems.length} URLs; ${expectedSitemapCount} expected from ${fixedPublicSitemapCount} fixed public URLs plus ${publicToolCount} validated public tools`
  );

  assert(
    'No Duplicate Sitemap URLs',
    sitemapUrlSet.size === sitemapItems.length,
    `All ${sitemapUrlSet.size} sitemap URLs are unique`
  );

  assert(
    'Sitemap Includes Canonical Homepage',
    sitemapUrlSet.has(CANONICAL_BASE),
    `Found homepage: ${CANONICAL_BASE}`
  );

  assert(
    'Sitemap Includes Tools Directory',
    sitemapUrlSet.has(`${CANONICAL_BASE}/tools`),
    `Found tools directory: ${CANONICAL_BASE}/tools`
  );

  assert(
    'Sitemap Includes User Manual',
    sitemapUrlSet.has(`${CANONICAL_BASE}/manual`),
    'The canonical customer manual is included in the production sitemap'
  );
  const faqSitemapItem = sitemapItems.find((item) => item.url === `${CANONICAL_BASE}/faq`);
  assert(
    'FAQ Sitemap Last-Modified Matches Latest Content',
    faqSitemapItem?.lastModified instanceof Date &&
      faqSitemapItem.lastModified.toISOString().startsWith('2026-12-28'),
    'The FAQ sitemap date matches its latest verified content update on 2026-12-28'
  );
  const sitemapDate = (url: string) => sitemapItems.find((item) => item.url === url)?.lastModified;
  for (const [url, label, expectedDate] of [
    [`${CANONICAL_BASE}/tools`, 'tool catalogue', '2026-12-30T00:00:00.000Z'],
    [`${CANONICAL_BASE}/manual`, 'public manual', '2026-12-31T00:00:00.000Z'],
    [`${CANONICAL_BASE}/guides/split-textbook-pdf-into-chapters`, 'textbook guide', '2026-12-30T00:00:00.000Z'],
    [`${CANONICAL_BASE}/tools/pdf-unit-cutter`, 'PDF Unit Cutter', '2026-12-30T00:00:00.000Z'],
    [`${CANONICAL_BASE}/guides/ocr-scanned-pdf-extract-text`, 'scanned OCR guide', '2026-12-31T00:00:00.000Z'],
  ] as const) {
    const lastModified = sitemapDate(url);
    assert(
      label + ' sitemap date matches its verified source revision',
      lastModified instanceof Date && lastModified.toISOString() === expectedDate,
      label + ' sitemap lastModified must reflect its verified source revision ' + expectedDate,
    );
  }

  assert(
    'Sitemap Excludes Manual Download Route',
    !sitemapUrlSet.has(`${CANONICAL_BASE}/manual/download`),
    'The downloadable HTML attachment endpoint is not indexed as a separate canonical page'
  );
  assert(
    'Sitemap Includes Textbook PDF Chapter Guide',
    sitemapUrlSet.has(`${CANONICAL_BASE}/guides/split-textbook-pdf-into-chapters`),
    'Found the practical textbook chapter-splitting guide'
  );

  assert(
    'Sitemap Includes Guides Directory',
    sitemapUrlSet.has(`${CANONICAL_BASE}/guides`),
    'Found the practical PDF guide directory'
  );
  assert(
    'Sitemap Includes Scanned PDF OCR Guide',
    sitemapUrlSet.has(`${CANONICAL_BASE}/guides/ocr-scanned-pdf-extract-text`),
    'Found the scanned PDF OCR guide'
  );
  assert(
    'Sitemap Includes PDF to Office Comparison Guide',
    sitemapUrlSet.has(`${CANONICAL_BASE}/guides/convert-pdf-to-word-excel-powerpoint`),
    'Found the PDF to Office comparison guide'
  );

  const guideRoutesAreCanonical = [
    '/guides',
    '/guides/split-textbook-pdf-into-chapters',
    '/guides/ocr-scanned-pdf-extract-text',
    '/guides/convert-pdf-to-word-excel-powerpoint',
  ].every((path) => sitemapUrlSet.has(`${CANONICAL_BASE}${path}`));
  assert(
    'All PDF Guide Routes Are Indexed in Sitemap',
    guideRoutesAreCanonical,
    'The guide index and all three specialist guides are submitted in the production sitemap'
  );

  const trustPages = ['how-it-works', 'about', 'security', 'privacy-policy', 'terms-of-service', 'contact', 'pricing'];
  trustPages.forEach((slug) => {
    assert(
      `Sitemap Includes /${slug}`,
      sitemapUrlSet.has(`${CANONICAL_BASE}/${slug}`),
      `Found trust/info page: ${CANONICAL_BASE}/${slug}`
    );
  });

  let missingToolsInSitemap = 0;
  ALL_TOOLS.filter((t) => !t.isHidden && t.status !== 'hidden').forEach((tool) => {
    const expectedUrl = `${CANONICAL_BASE}/tools/${tool.slug}`;
    if (!sitemapUrlSet.has(expectedUrl)) missingToolsInSitemap++;
  });

  assert(
    'All 41 Validated Public Tool URLs Present in Sitemap',
    missingToolsInSitemap === 0,
    `Missing public tools in sitemap: ${missingToolsInSitemap}`
  );

  const originalDeploymentEnv = {
    betaMode: process.env.DOCUNEXA_PUBLIC_BETA_MODE,
    vercelEnv: process.env.VERCEL_ENV,
    vercelBranch: process.env.VERCEL_GIT_COMMIT_REF,
  };
  let aiIndexResponse: Response;
  try {
    delete process.env.DOCUNEXA_PUBLIC_BETA_MODE;
    delete process.env.VERCEL_ENV;
    delete process.env.VERCEL_GIT_COMMIT_REF;
    aiIndexResponse = getAiToolIndex();
  } finally {
    if (originalDeploymentEnv.betaMode === undefined) delete process.env.DOCUNEXA_PUBLIC_BETA_MODE;
    else process.env.DOCUNEXA_PUBLIC_BETA_MODE = originalDeploymentEnv.betaMode;
    if (originalDeploymentEnv.vercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = originalDeploymentEnv.vercelEnv;
    if (originalDeploymentEnv.vercelBranch === undefined) delete process.env.VERCEL_GIT_COMMIT_REF;
    else process.env.VERCEL_GIT_COMMIT_REF = originalDeploymentEnv.vercelBranch;
  }
  const aiIndexText = await aiIndexResponse.text();
  assert(
    'AI Tool Index Is Public Plain Text',
    aiIndexResponse.status === 200 && aiIndexResponse.headers.get('content-type')?.includes('text/plain') === true,
    'The production /llms.txt route serves a plain-text tool index'
  );
  assert(
    'AI Tool Index Lists Every Public Tool',
    ALL_TOOLS.filter((tool) => !tool.isHidden && tool.status !== 'hidden')
      .every((tool) => aiIndexText.includes(`/tools/${tool.slug}`)),
    `The AI index contains all ${ALL_TOOLS.filter((tool) => !tool.isHidden && tool.status !== 'hidden').length} public tool URLs`
  );

  assert(
    'AI Tool Index Lists All PDF Guides',
    [
      '/guides',
      '/guides/split-textbook-pdf-into-chapters',
      '/guides/ocr-scanned-pdf-extract-text',
      '/guides/convert-pdf-to-word-excel-powerpoint',
    ].every((path) => aiIndexText.includes(path)),
    'The AI index contains the guide directory and all three specialist guides'
  );
  assert(
    'AI Tool Index Excludes Hidden Redaction Tool',
    !aiIndexText.includes('/tools/redact-pdf'),
    'Hidden Redact PDF is not advertised in the public AI index'
  );
  assert(
    'AI Tool Index Excludes Unvalidated Translation Tools',
    !aiIndexText.includes('/tools/translate-pdf') && !aiIndexText.includes('/tools/ai-pdf-translator'),
    'Unvalidated translation tools are not advertised in the public AI index'
  );

  const previousBetaMode = process.env.DOCUNEXA_PUBLIC_BETA_MODE;
  let betaAiIndexStatus = 0;
  try {
    process.env.DOCUNEXA_PUBLIC_BETA_MODE = 'true';
    betaAiIndexStatus = getAiToolIndex().status;
  } finally {
    if (previousBetaMode === undefined) delete process.env.DOCUNEXA_PUBLIC_BETA_MODE;
    else process.env.DOCUNEXA_PUBLIC_BETA_MODE = previousBetaMode;
  }
  assert(
    'AI Tool Index Is Disabled In Public Beta Preview',
    betaAiIndexStatus === 404,
    'The noindex Preview does not expose the public AI catalogue'
  );

  assert(
    'Hidden Tool (Redact PDF) Excluded From Sitemap',
    !sitemapUrlSet.has(`${CANONICAL_BASE}/tools/redact-pdf`),
    'Redact PDF is strictly excluded from public sitemap'
  );

  // Nonexistent slug test: e.g. png-to-pdf
  const invalidSlugTest = `${CANONICAL_BASE}/tools/png-to-pdf`;
  assert(
    'Zero Nonexistent Slugs in Sitemap',
    !sitemapUrlSet.has(invalidSlugTest),
    `Verified nonexistent slug "${invalidSlugTest}" is absent from sitemap`
  );

  // --------------------------------------------------
  // 4. ROBOTS.TXT AUDIT
  // --------------------------------------------------
  console.log('\n--- 4. ROBOTS.TXT COMPLIANCE ---');

  const robotsConfig = robots();
  const rules = Array.isArray(robotsConfig.rules) ? robotsConfig.rules[0] : robotsConfig.rules;
  const allowed = Array.isArray(rules?.allow) ? rules.allow : [rules?.allow];

  assert(
    'Robots Allows Root /',
    allowed.includes('/'),
    `Allowed paths include "/"`
  );

  assert(
    'Robots Allows /tools and /tools/',
    allowed.includes('/tools') || allowed.includes('/tools/'),
    `Allowed paths include tool directories without accidental blocking`
  );

  const robotRuleList = Array.isArray(robotsConfig.rules) ? robotsConfig.rules : [robotsConfig.rules];
  const openAiSearchRule = robotRuleList.find((rule) =>
    Array.isArray(rule.userAgent)
      ? rule.userAgent.includes('OAI-SearchBot')
      : rule.userAgent === 'OAI-SearchBot'
  );
  assert(
    'OAI-SearchBot Can Crawl Public Pages',
    Boolean(openAiSearchRule) && (Array.isArray(openAiSearchRule?.allow) ? openAiSearchRule.allow.includes('/') : openAiSearchRule?.allow === '/'),
    'OAI-SearchBot has an explicit allow rule for public pages'
  );

  assert(
    'Robots Specifies Sitemap URL',
    robotsConfig.sitemap === `${CANONICAL_BASE}/sitemap.xml`,
    `Sitemap directive points to ${robotsConfig.sitemap}`
  );

  // --------------------------------------------------
  // 5. FLAGSHIP TOOL (PDF UNIT CUTTER) SEO AUDIT
  // --------------------------------------------------
  console.log('\n--- 5. PDF UNIT CUTTER FLAGSHIP SEO AUDIT ---');

  const unitCutterSeo = getToolSeoData('pdf-unit-cutter');

  assert(
    'Flagship Status Flag',
    unitCutterSeo.isFlagship === true,
    'PDF Unit Cutter is marked as flagship'
  );

  assert(
    'Flagship Title Quality',
    unitCutterSeo.title.includes('PDF Unit Cutter') && unitCutterSeo.title.includes('Textbooks'),
    `Title: "${unitCutterSeo.title}"`
  );

  assert(
    'Genuine Multi-Engine Capabilities Documented',
    unitCutterSeo.capabilities.some((c) => c.toLowerCase().includes('outline')) &&
      unitCutterSeo.capabilities.some((c) => c.toLowerCase().includes('table of contents')) &&
      unitCutterSeo.capabilities.some((c) => c.toLowerCase().includes('offset')),
    'Captures outline, TOC parsing, and offset calibration'
  );

  assert(
    'Visual Workspace & Section Editing Documented',
    unitCutterSeo.capabilities.some((c) => c.toLowerCase().includes('visual')) &&
      unitCutterSeo.capabilities.some((c) => c.toLowerCase().includes('manual')),
    'Captures visual preview, split/merge section editing, and manual sections'
  );

  const unsupportedOcrLanguages = Object.values(SUPPORTED_LANGUAGES).filter((language) => !language.ocrSupported);
  assert(
    'Scanned-PDF OCR Uses the Current Verified Model Catalogue',
    unitCutterSeo.capabilities.some((c) => c.toLowerCase().includes('client-side ocr')) &&
      unitCutterSeo.capabilities.some((c) => c.includes(SUPPORTED_OCR_LANGUAGES.length + ' verified Tesseract OCR models')) &&
      SUPPORTED_OCR_LANGUAGES.every((code) => SUPPORTED_LANGUAGES[code].ocrSupported && !!SUPPORTED_LANGUAGES[code].tesseractCode) &&
      unsupportedOcrLanguages.every((language) => unitCutterSeo.capabilities.some((capability) => capability.includes(language.name + ' has no official Tesseract OCR model'))),
    'The flagship SEO record reflects every configured official model and does not advertise languages without one'
  );

  assert(
    'Scanned-PDF Instructions Match The Automatic OCR Handoff',
    unitCutterSeo.howToSteps.some((step) =>
        step.includes('Analyze & Detect Units') &&
        step.includes('automatically starts browser OCR') &&
        step.includes('Run OCR Recognition')
      ) &&
      unitCutterSeo.limitations.some((limit) => limit.includes('downloaded on demand')) &&
      unitCutterSeo.limitations.some((limit) => limit.includes('automatically starts browser OCR')) &&
      !unitCutterSeo.limitations.some((limit) => limit.includes('OCR is user-triggered')) &&
      !unitCutterSeo.limitations.some((limit) => limit.includes('OCR PDF first')),
    'Scanned documents are routed into OCR by the initial analysis action, with a retry action and on-demand model limits disclosed'
  );


  assert(
    'No Fabricated AI Claims in Unit Cutter Description',
    !unitCutterSeo.description.toLowerCase().includes('ai-powered'),
    'PDF Unit Cutter honestly presents structure detection without false AI claims'
  );

  // Homepage privacy, output-quality, and offline claims must stay within documented tool behavior.
  const homepageSource = readFileSync(resolve(process.cwd(), 'src/app/page.tsx'), 'utf8');
  assert(
    'Homepage privacy copy avoids blanket local-processing promises',
    !/zero uploads? to external servers|your files never touch an external server|core PDF tools run entirely client-side|everything is parsed.*locally/i.test(homepageSource) &&
      homepageSource.includes("q: 'Are my uploaded files and PDFs kept private?'") &&
      homepageSource.includes('Many supported PDF transformations run locally') &&
      homepageSource.includes('use network services'),
    'Homepage FAQ distinguishes supported browser-local transformations from network-backed website features'
  );
  assert(
    'Homepage output and offline claims disclose format and browser limits',
    homepageSource.includes('Some conversions create image-based output') &&
      homepageSource.includes('browsers that support the File System Access API') &&
      homepageSource.includes('Some local tools may work offline after required assets load') &&
      !/Works offline once loaded|No rasterization to low-resolution JPGs/i.test(homepageSource),
    'Homepage avoids universal vector-preservation, folder API, and offline claims'
  );
  assert(
    'Homepage does not advertise unvalidated PDF translation',
    !homepageSource.includes('Translate PDF (Beta)') &&
      !homepageSource.includes('translate-pdf') &&
      !homepageSource.includes('ai-pdf-translator'),
    'Unvalidated glossary-based PDF translation routes are absent from homepage promotion'
  );

  // --------------------------------------------------
  // 6. HONEST DISCLOSURES (SECURITY, AI, PRIVACY)
  // --------------------------------------------------
  console.log('\n--- 6. HONEST CAPABILITY & LIMITATION DISCLOSURES ---');

  // Sign PDF check: appearance stamping only
  const signSeo = getToolSeoData('sign-pdf');
  assert(
    'Sign PDF Honest Disclosure',
    signSeo.limitations.some((l) => l.toLowerCase().includes('cryptographic') || l.toLowerCase().includes('appearance')),
    'Sign PDF explicitly notes signature appearance stamping vs cryptographic certificates'
  );

  // Redact PDF check: visual blackout only
  const redactSeo = getToolSeoData('redact-pdf');
  assert(
    'Redact PDF Honest Disclosure',
    redactSeo.limitations.some((l) => l.toLowerCase().includes('visual blackout') || l.toLowerCase().includes('underlying')),
    'Redact PDF explicitly notes visual blackout vs raw binary stream sanitation'
  );

  // Document Summarizer check: local heuristic extraction
  const summarizerSeo = getToolSeoData('ai-summarizer');
  assert(
    'Document Summarizer Honest Disclosure',
    summarizerSeo.limitations.some((l) => l.toLowerCase().includes('local') || l.toLowerCase().includes('heuristics') || l.toLowerCase().includes('llm')),
    'Document Summarizer explicitly notes local heuristic layout analysis without cloud LLMs'
  );

  // Compress PDF check: genuine byte delta
  const compressSeo = getToolSeoData('compress-pdf');
  assert(
    'Compress PDF Honest Disclosure',
    compressSeo.capabilities.some((c) => c.toLowerCase().includes('unfabricated') || c.toLowerCase().includes('delta')),
    'Compress PDF documents genuine byte delta reporting and dual-parser verification'
  );

  // --------------------------------------------------
  // 7. DYNAMIC ROUTING AUDIT (INVALID SLUGS)
  // --------------------------------------------------
  console.log('\n--- 7. DYNAMIC ROUTING & INVALID SLUG AUDIT ---');

  const invalidSlugs = ['png-to-pdf', 'fake-tool', 'convert-anything', 'pdf-to-cad'];
  let invalidAccepted = 0;

  invalidSlugs.forEach((slug) => {
    const found = getToolBySlug(slug);
    if (found) invalidAccepted++;
  });

  assert(
    'Invalid Slugs Reject from Registry',
    invalidAccepted === 0,
    `Tested ${invalidSlugs.length} invalid slugs; none are recognized in tool registry`
  );

  // --------------------------------------------------
  // SUMMARY
  // --------------------------------------------------
  console.log('\n================================================================');
  console.log(`SEO AUDIT SUMMARY: ${passed} OF ${total} TESTS PASSED (${((passed / total) * 100).toFixed(0)}%)`);
  console.log('================================================================\n');

  if (passed !== total) {
    process.exit(1);
  }
}

runSeoInventoryAudit();
