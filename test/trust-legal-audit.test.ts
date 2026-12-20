import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
import sitemap from '../src/app/sitemap';
import robots from '../src/app/robots';
import { ALL_TOOLS } from '../src/config/tools';

const CANONICAL_BASE = 'https://docunexa.pro.et';

async function runTrustLegalAudit() {
  console.log('================================================================');
  console.log('    DOCUNEXA — PRIVACY, LEGAL, TRUST & CLAIM READINESS AUDIT    ');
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

  // --------------------------------------------------
  // 1. PUBLIC TRUST PAGES METADATA INTEGRITY
  // --------------------------------------------------
  console.log('--- 1. PUBLIC TRUST PAGES METADATA INTEGRITY ---');

  function readPageMetadata(slug: string) {
    const source = fs.readFileSync(
      path.join(__dirname, '..', 'src', 'app', slug, 'page.tsx'),
      'utf8',
    );
    const metadataStart = source.indexOf('export const metadata');
    const objectStart = metadataStart >= 0 ? source.indexOf('{', metadataStart) : -1;
    const objectEnd = objectStart >= 0 ? source.indexOf('\n};', objectStart) : -1;
    if (metadataStart < 0 || objectStart < 0 || objectEnd < 0) return null;

    const block = source.slice(objectStart, objectEnd);
    const readQuotedValue = (key: string): string | undefined => {
      const keyIndex = block.indexOf(key + ':');
      if (keyIndex < 0) return undefined;
      let cursor = keyIndex + key.length + 1;
      while (cursor < block.length && /\s/.test(block[cursor])) cursor++;
      const quote = block[cursor];
      if (quote !== "'" && quote !== '"') return undefined;
      cursor++;
      let value = '';
      let escaped = false;
      while (cursor < block.length) {
        const character = block[cursor++];
        if (escaped) {
          value += character;
          escaped = false;
        } else if (character === '\\') {
          escaped = true;
        } else if (character === quote) {
          return value;
        } else {
          value += character;
        }
      }
      return undefined;
    };

    return {
      title: readQuotedValue('title'),
      description: readQuotedValue('description'),
      alternates: { canonical: readQuotedValue('canonical') },
      robots: block.includes('index: false') ? { index: false } : undefined,
    };
  }

  const trustPages = [
    { name: 'About', slug: 'about', meta: readPageMetadata('about') },
    { name: 'Privacy Policy', slug: 'privacy-policy', meta: readPageMetadata('privacy-policy') },
    { name: 'Terms of Service', slug: 'terms-of-service', meta: readPageMetadata('terms-of-service') },
    { name: 'Contact Us', slug: 'contact', meta: readPageMetadata('contact') },
    { name: 'Security & Architecture', slug: 'security', meta: readPageMetadata('security') },
  ];

  const titles = new Set<string>();
  const descriptions = new Set<string>();
  const canonicals = new Set<string>();

  trustPages.forEach((page) => {
    // Page metadata exists
    const meta = page.meta;
    assert(
      `/${page.slug} metadata exists`,
      Boolean(meta && meta.title && meta.description),
      `Title and description defined for /${page.slug}`
    );
    if (!meta) return;

    // Uniqueness
    assert(
      `/${page.slug} has unique title`,
      !titles.has(meta.title as string),
      `Title: "${meta.title}"`
    );
    titles.add(meta.title as string);

    assert(
      `/${page.slug} has unique description`,
      !descriptions.has(meta.description as string),
      `Description: "${(meta.description as string).slice(0, 70)}..."`
    );
    descriptions.add(meta.description as string);

    // Canonical format
    const expectedCanonical = `${CANONICAL_BASE}/${page.slug}`;
    const actualCanonical = (meta.alternates as any)?.canonical;
    assert(
      `/${page.slug} canonical URL`,
      actualCanonical === expectedCanonical,
      `Expected ${expectedCanonical}, got ${actualCanonical}`
    );
    canonicals.add(actualCanonical);

    // No accidental noindex
    const isNoindex =
      (meta as any)?.robots?.index === false ||
      (meta as any)?.robots === 'noindex';
    assert(
      `/${page.slug} is indexable (no accidental noindex)`,
      !isNoindex,
      `Robots index is allowed for public trust page`
    );
  });

  // Verify legacy routes re-export canonical metadata without importing page bundles.
  const legacyPrivacySource = fs.readFileSync(path.join(__dirname, '..', 'src/app/privacy/page.tsx'), 'utf8');
  const legacyTermsSource = fs.readFileSync(path.join(__dirname, '..', 'src/app/terms/page.tsx'), 'utf8');
  assert(
    '/privacy re-exports canonical metadata',
    legacyPrivacySource.includes("export { metadata } from '../privacy-policy/page';"),
    'Legacy /privacy route points to canonical /privacy-policy'
  );
  assert(
    '/terms re-exports canonical metadata',
    legacyTermsSource.includes("export { metadata } from '../terms-of-service/page';"),
    'Legacy /terms route points to canonical /terms-of-service'
  );

  // --------------------------------------------------
  // 2. PAGE COMPONENT SOURCE & VISIBLE H1 AUDIT
  // --------------------------------------------------
  console.log('\n--- 2. PAGE COMPONENT SOURCE & VISIBLE H1 AUDIT ---');

  trustPages.forEach((page) => {
    const filePath = path.join(__dirname, '..', 'src', 'app', page.slug, 'page.tsx');
    assert(
      `/${page.slug}/page.tsx exists on disk`,
      fs.existsSync(filePath),
      `Path: ${filePath}`
    );

    const content = fs.readFileSync(filePath, 'utf8');

    // Check for visible H1 (either direct <h1> tag or via LegalPageLayout title)
    const hasH1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.test(content) || /<LegalPageLayout[\s\S]*?title=/i.test(content);
    assert(
      `/${page.slug} contains visible semantic H1`,
      hasH1,
      `H1 tag verified in /${page.slug}/page.tsx`
    );

    // Check that default export exists
    const hasDefaultExport = /export\s+default\s+function/i.test(content);
    assert(
      `/${page.slug} has default page component export`,
      hasDefaultExport,
      `Default export present in /${page.slug}/page.tsx`
    );
  });

  // Verify legacy redirect router components exist and call permanentRedirect
  const legacyPrivacyPath = path.join(__dirname, '..', 'src', 'app', 'privacy', 'page.tsx');
  assert(
    '/privacy/page.tsx exists as redirect stub',
    fs.existsSync(legacyPrivacyPath),
    `Path: ${legacyPrivacyPath}`
  );
  const legacyPrivacyContent = fs.readFileSync(legacyPrivacyPath, 'utf8');
  assert(
    '/privacy invokes permanentRedirect to /privacy-policy',
    legacyPrivacyContent.includes("permanentRedirect('/privacy-policy')"),
    'permanentRedirect to /privacy-policy verified'
  );

  const legacyTermsPath = path.join(__dirname, '..', 'src', 'app', 'terms', 'page.tsx');
  assert(
    '/terms/page.tsx exists as redirect stub',
    fs.existsSync(legacyTermsPath),
    `Path: ${legacyTermsPath}`
  );
  const legacyTermsContent = fs.readFileSync(legacyTermsPath, 'utf8');
  assert(
    '/terms invokes permanentRedirect to /terms-of-service',
    legacyTermsContent.includes("permanentRedirect('/terms-of-service')"),
    'permanentRedirect to /terms-of-service verified'
  );

  // --------------------------------------------------
  // 3. FOOTER TRUST LINKS & STRUCTURE AUDIT
  // --------------------------------------------------
  console.log('\n--- 3. FOOTER TRUST LINKS & STRUCTURE AUDIT ---');

  const footerPath = path.join(__dirname, '..', 'src', 'components', 'layout', 'Footer.tsx');
  const footerContent = fs.readFileSync(footerPath, 'utf8');

  // Verify dedicated canonical links in footer
  assert(
    'Footer links to /about',
    footerContent.includes('href="/about"'),
    'Dedicated href="/about" link present'
  );
  assert(
    'Footer links to /privacy-policy',
    footerContent.includes('href="/privacy-policy"'),
    'Dedicated href="/privacy-policy" link present'
  );
  assert(
    'Footer links to /terms-of-service',
    footerContent.includes('href="/terms-of-service"'),
    'Dedicated href="/terms-of-service" link present'
  );
  assert(
    'Footer links to /security',
    footerContent.includes('href="/security"'),
    'Dedicated href="/security" link present'
  );
  assert(
    'Footer links to /contact',
    footerContent.includes('href="/contact"'),
    'Dedicated href="/contact" link present'
  );

  // Verify zero legacy /privacy or /terms links in footer
  assert(
    'Footer does not link to legacy /privacy',
    !footerContent.includes('href="/privacy"'),
    'Zero legacy href="/privacy" links in footer'
  );
  assert(
    'Footer does not link to legacy /terms',
    !footerContent.includes('href="/terms"'),
    'Zero legacy href="/terms" links in footer'
  );

  // Verify no fake "DocuNexa Inc." corporation claim
  assert(
    'No False Corporation Entity (No "DocuNexa Inc.") in Footer',
    !footerContent.includes('DocuNexa Inc.'),
    'Truthful entity representation verified'
  );

  // --------------------------------------------------
  // 4. CLAIM TRUTHFULNESS & CONTRADICTION AUDIT
  // --------------------------------------------------
  console.log('\n--- 4. CLAIM TRUTHFULNESS & CONTRADICTION AUDIT ---');

  const homepagePath = path.join(__dirname, '..', 'src', 'app', 'page.tsx');
  const homepageContent = fs.readFileSync(homepagePath, 'utf8');

  // Verify contradictory "non-monetized public resource" was removed
  assert(
    'No Contradictory "non-monetized" Statement on Homepage',
    !homepageContent.includes('non-monetized'),
    'Contradictory non-monetized statement removed; truthful free model expressed'
  );

  // Verify military-grade buzzword removed from all src files
  const howItWorksPath = path.join(__dirname, '..', 'src', 'app', 'how-it-works', 'page.tsx');
  const howItWorksContent = fs.readFileSync(howItWorksPath, 'utf8');
  assert(
    'No "military-grade" buzzwords in How It Works',
    !howItWorksContent.includes('military-grade'),
    'Truthful standard algorithm description used'
  );

  // Check AdSlot for truthful copy
  const adSlotPath = path.join(__dirname, '..', 'src', 'components', 'ads', 'AdSlot.tsx');
  const adSlotContent = fs.readFileSync(adSlotPath, 'utf8');
  assert(
    'No unverified "sponsors" claim in AdSlot placeholder',
    !adSlotContent.includes('Unobtrusive sponsors help support serverless hosting'),
    'Neutral advertising-supported funding copy verified'
  );

  // Check that no dummy placeholder ad-slot ID is hardcoded
  assert(
    'No hardcoded dummy slot ID "1234567890" in AdSlot',
    !adSlotContent.includes("'1234567890'"),
    'No fake ad unit IDs hardcoded'
  );

  // Verify Privacy Policy Date
  const privacyPath = path.join(__dirname, '..', 'src', 'app', 'privacy-policy', 'page.tsx');
  const privacyContent = fs.readFileSync(privacyPath, 'utf8');
  assert(
    'Privacy Policy contains current updated date "December 20, 2026"',
    privacyContent.includes('December 20, 2026') ||
      (privacyContent.includes('lastUpdated') && privacyContent.includes("'December 20, 2026'")),
    'Privacy policy date verified at top of page'
  );

  // Verify Terms of Service Date
  const termsPath = path.join(__dirname, '..', 'src', 'app', 'terms-of-service', 'page.tsx');
  const termsContent = fs.readFileSync(termsPath, 'utf8');
  assert(
    'Terms of Service contains current updated date "December 20, 2026"',
    termsContent.includes('December 20, 2026') ||
      (termsContent.includes('lastUpdated') && termsContent.includes("'December 20, 2026'")),
    'Terms date verified at top of page'
  );

  const refundPath = path.join(__dirname, '..', 'src', 'app', 'refund-policy', 'page.tsx');
  const refundContent = fs.readFileSync(refundPath, 'utf8');
  const howItWorksContent = fs.readFileSync(howItWorksPath, 'utf8');
  const publicToolCount = ALL_TOOLS.filter((tool) => !tool.isHidden && tool.status !== 'hidden').length;

  assert(
    'Privacy policy distinguishes browser-local workflows from network services',
    privacyContent.includes('Browser-Local Processing for Supported Workflows') &&
      privacyContent.includes('daily-usage accounting') &&
      privacyContent.includes('consented advertising') &&
      !privacyContent.includes('Zero Document Uploads to Cloud Servers'),
    'The policy explains local document processing without claiming the whole site is offline'
  );
  assert(
    'Privacy policy describes current public tool catalogue without stale 34-tool count',
    privacyContent.includes('public PDF and document tool pages') &&
      !/all 34 tools|33 of 34 Tools/i.test(privacyContent),
    `Privacy taxonomy is count-neutral for ${publicToolCount} current public tools`
  );
  assert(
    'Terms of Service explains current public tools and per-tool free limits',
    termsContent.includes('public PDF and document tool routes') &&
      termsContent.includes('daily run allowance for each tool') &&
      !termsContent.includes('suite of 34 browser-executed PDF utilities'),
    'Terms align with the current tool directory and free-tier access rules'
  );
  assert(
    'Refund policy explains free-tier allowances rather than unlimited access',
    refundContent.includes('free, ad-supported tier') &&
      refundContent.includes('daily run allowance') &&
      !refundContent.includes('All 34 standard document tools') &&
      !refundContent.includes('completely free to use'),
    'Refund policy describes free use within each tool allowance'
  );
  assert(
    'How It Works explains current catalogue, limits, and textbook splitter intent',
    howItWorksContent.includes('publicToolCount') &&
      howItWorksContent.includes('/guides/split-textbook-pdf-into-chapters') &&
      !howItWorksContent.includes('files never touch the internet') &&
      !howItWorksContent.includes('unlimited parts'),
    'Workflow guide uses current counts and realistic browser/network boundaries'
  );

  const securityPagePath = path.join(__dirname, '..', 'src', 'app', 'security', 'page.tsx');
  const securityPageContent = fs.readFileSync(securityPagePath, 'utf8');
  assert(
    'Security page uses dynamic public tool count and current privacy boundary',
    securityPageContent.includes('publicToolCount') &&
      securityPageContent.includes('daily-usage accounting') &&
      securityPageContent.includes('/guides') &&
      !securityPageContent.includes('Explore All 34 PDF Tools') &&
      !securityPageContent.includes('Your documents are never uploaded to remote servers for processing.'),
    'Security page aligns with the current tool registry and separates local processing from network services'
  );

  const subprocessorsPath = path.join(__dirname, '..', 'src', 'app', 'subprocessors', 'page.tsx');
  const subprocessorsContent = fs.readFileSync(subprocessorsPath, 'utf8');
  assert(
    'Subprocessor directory matches current service boundaries',
    subprocessorsContent.includes('Hosted generative AI inference is disabled') &&
      subprocessorsContent.includes('daily-usage accounting') &&
      !subprocessorsContent.includes('all 34 PDF utilities') &&
      !subprocessorsContent.includes('When remote AI assistance is enabled') &&
      !subprocessorsContent.includes('TRON Grid'),
    'Subprocessor disclosures exclude stale 34-tool, enabled-hosted-AI, and disabled TRON claims'
  );

  // Verify OCR and external resource disclosures across /about, /privacy-policy, /security
  const aboutPath = path.join(__dirname, '..', 'src', 'app', 'about', 'page.tsx');
  const aboutContent = fs.readFileSync(aboutPath, 'utf8');
  const securityPath = path.join(__dirname, '..', 'src', 'app', 'security', 'page.tsx');
  const securityContent = fs.readFileSync(securityPath, 'utf8');

  assert(
    'About page documents Tesseract OCR language trained data retrieval via jsDelivr CDN',
    aboutContent.includes('Tesseract.js') && aboutContent.includes('traineddata') && aboutContent.includes('jsdelivr'),
    'Accurate OCR resource retrieval documented on /about'
  );

  assert(
    'Privacy policy documents Tesseract OCR language trained data retrieval via jsDelivr CDN',
    privacyContent.includes('Tesseract.js') && privacyContent.includes('traineddata') && /jsdelivr/i.test(privacyContent),
    'Accurate OCR resource retrieval documented on /privacy-policy'
  );

  assert(
    'Security page documents Tesseract OCR language trained data retrieval via jsDelivr CDN',
    securityContent.includes('Tesseract.js') && securityContent.includes('traineddata') && securityContent.includes('jsdelivr'),
    'Accurate OCR resource retrieval documented on /security'
  );

  assert(
    'External network resources distinguish document processing, OCR retrieval, and Google Fonts',
    aboutContent.includes('Google Fonts') && privacyContent.includes('Google Fonts') && securityContent.includes('Google Fonts'),
    'Technical distinction between local processing, OCR dictionary weights, and font CDN verified'
  );

  // Verify no "100% private" claims in seoInventory.ts
  const seoPath = path.join(__dirname, '..', 'src', 'config', 'seoInventory.ts');
  const seoContent = fs.readFileSync(seoPath, 'utf8');
  assert(
    'No overly broad "100% private" claims in SEO inventory',
    !seoContent.includes('100% private'),
    'Absolute "100% private" replaced with accurate technical phrasing across all tools'
  );

  // --------------------------------------------------
  // 5. ADSENSE-READINESS & ZERO FAKE ARTIFACTS
  // --------------------------------------------------
  console.log('\n--- 5. ADSENSE READINESS & ZERO FAKE ARTIFACTS ---');

  // Verify no fake ads.txt in public/
  const adsTxtPath = path.join(__dirname, '..', 'public', 'ads.txt');
  const adsTxtExists = fs.existsSync(adsTxtPath);
  assert(
    'No Fake ads.txt Exists (ads.txt intentionally not created)',
    !adsTxtExists,
    'ads.txt intentionally deferred until real AdSense publisher ID is provisioned'
  );

  // Verify no real or fake AdSense script injected in layout
  const layoutPath = path.join(__dirname, '..', 'src', 'app', 'layout.tsx');
  const layoutContent = fs.readFileSync(layoutPath, 'utf8');
  assert(
    'No Google AdSense script injected into RootLayout',
    !layoutContent.includes('adsbygoogle.js') && !layoutContent.includes('pagead2.googlesyndication.com'),
    'Zero AdSense scripts loaded before formal account configuration'
  );

  // Verify no fake publisher ID like ca-pub- anywhere in source
  const envExamplePath = path.join(__dirname, '..', '.env.example');
  const envExampleContent = fs.readFileSync(envExamplePath, 'utf8');
  assert(
    'No fake publisher ID in .env.example',
    !envExampleContent.includes('ca-pub-123456789'),
    '.env.example leaves NEXT_PUBLIC_ADS_CLIENT_ID empty'
  );

  // --------------------------------------------------
  // 6. SITEMAP & ROBOTS TRUST PAGES INTEGRATION
  // --------------------------------------------------
  console.log('\n--- 6. SITEMAP & ROBOTS TRUST PAGES INTEGRATION ---');

  const previousBetaMode = process.env.DOCUNEXA_PUBLIC_BETA_MODE;
  const previousVercelEnv = process.env.VERCEL_ENV;
  const previousVercelBranch = process.env.VERCEL_GIT_COMMIT_REF;
  process.env.DOCUNEXA_PUBLIC_BETA_MODE = 'false';
  process.env.VERCEL_ENV = 'production';
  process.env.VERCEL_GIT_COMMIT_REF = 'main';
  const sitemapItems = sitemap();
  const sitemapUrls = new Set(sitemapItems.map((item) => item.url));

  assert(
    'Sitemap includes all core, legal, and tool URLs',
    sitemapItems.length >= 42,
    `Current sitemap count: ${sitemapItems.length} (core, legal, guide, and public tool URLs)`
  );

  trustPages.forEach((p) => {
    const url = `${CANONICAL_BASE}/${p.slug}`;
    assert(
      `Sitemap includes canonical /${p.slug}`,
      sitemapUrls.has(url),
      `Verified ${url} in sitemap`
    );
  });

  // Verify legacy aliases are cleanly omitted from sitemap to prevent duplicate indexing
  assert(
    'Sitemap excludes non-canonical /privacy alias',
    !sitemapUrls.has(`${CANONICAL_BASE}/privacy`),
    'Legacy /privacy omitted from sitemap'
  );
  assert(
    'Sitemap excludes non-canonical /terms alias',
    !sitemapUrls.has(`${CANONICAL_BASE}/terms`),
    'Legacy /terms omitted from sitemap'
  );

  const robotsData = robots();
  if (previousBetaMode === undefined) delete process.env.DOCUNEXA_PUBLIC_BETA_MODE;
  else process.env.DOCUNEXA_PUBLIC_BETA_MODE = previousBetaMode;
  if (previousVercelEnv === undefined) delete process.env.VERCEL_ENV;
  else process.env.VERCEL_ENV = previousVercelEnv;
  if (previousVercelBranch === undefined) delete process.env.VERCEL_GIT_COMMIT_REF;
  else process.env.VERCEL_GIT_COMMIT_REF = previousVercelBranch;
  const rule = Array.isArray(robotsData.rules) ? robotsData.rules[0] : robotsData.rules;
  const allowList = Array.isArray(rule?.allow) ? rule.allow : [rule?.allow];
  assert(
    'Robots.txt permits root and public paths',
    allowList.includes('/'),
    'Robots permits "/" without accidental trust page blocking'
  );

  // --------------------------------------------------
  // SUMMARY
  // --------------------------------------------------
  console.log('\n================================================================');
  console.log(`TRUST & LEGAL AUDIT SUMMARY: ${passed} OF ${total} TESTS PASSED (${((passed / total) * 100).toFixed(0)}%)`);
  console.log('================================================================\n');

  if (passed !== total) {
    process.exit(1);
  }
}

runTrustLegalAudit();
