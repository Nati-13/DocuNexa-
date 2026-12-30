import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getPublicTools, getPublicToolCount } from '@/config/tools';
import { getFaqs } from '@/config/faqs';

const ROOT = process.cwd();

function run() {
  console.log('1. Testing shared public tool count...');
  const tools = getPublicTools();
  const count = getPublicToolCount();
  assert.equal(count, tools.length);
  assert.equal(count, 41, 'Only validated public tools are included in public discovery');
  assert.ok(
    tools.every((t) => !t.isHidden && t.status !== 'hidden'),
    'getPublicTools() must exclude both isHidden and status=hidden',
  );

  console.log('2. Testing not-found.tsx uses getPublicToolCount()...');
  const notFoundSrc = fs.readFileSync(path.join(ROOT, 'src/app/not-found.tsx'), 'utf8');
  assert.ok(!notFoundSrc.includes('Browse All 34 Tools'), 'not-found.tsx must not hardcode 34');
  assert.match(notFoundSrc, /getPublicToolCount\(\)/);

  console.log('3. Testing Organization JSON-LD in layout.tsx...');
  const layoutSrc = fs.readFileSync(path.join(ROOT, 'src/app/layout.tsx'), 'utf8');
  assert.match(layoutSrc, /docunexa-brandmark\.png/, 'Organization.logo must use raster PNG');
  assert.match(layoutSrc, /https:\/\/t\.me\/docunexa_bot/, 'Organization.sameAs must include official Telegram bot');

  console.log('4. Testing search-result title and description lengths...');
  const titleBudgetFiles = [
    'src/app/contact/page.tsx',
    'src/app/guides/page.tsx',
    'src/app/guides/split-textbook-pdf-into-chapters/page.tsx',
    'src/app/how-it-works/page.tsx',
    'src/app/security/page.tsx',
    'src/app/subprocessors/page.tsx',
    'src/app/support/page.tsx',
    'src/app/tools/layout.tsx',
  ];
  const brandSuffix = ' | DocuNexa';
  for (const rel of titleBudgetFiles) {
    const pageSource = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const titleMatch = pageSource.match(/(?:export const metadata|export function generateMetadata)[\s\S]*?title:\s*(['"`])([^'"`]+)\1/);
    assert.ok(titleMatch, `metadata.title must exist in ${rel}`);
    assert.ok(
      titleMatch[2].length + brandSuffix.length <= 60,
      `${rel} rendered title must be <=60 characters; got ${titleMatch[2].length + brandSuffix.length}`,
    );
  }

  const descriptionBudgetFiles = [
    'src/app/accessibility/page.tsx',
    'src/app/copyright-policy/page.tsx',
    'src/app/payment-policy/page.tsx',
    'src/app/terms-of-service/page.tsx',
  ];
  for (const rel of descriptionBudgetFiles) {
    const pageSource = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const descriptionMatch = pageSource.match(/description:\s*(['"])([\s\S]*?)\1,/);
    assert.ok(descriptionMatch, `metadata.description must exist in ${rel}`);
    assert.ok(
      descriptionMatch[2].length <= 160,
      `${rel} meta description must be <=160 characters; got ${descriptionMatch[2].length}`,
    );
  }

  console.log('5. Testing no duplicate | DocuNexa in metadata.title...');
  const titleFiles = [
    'src/app/not-found.tsx',
    'src/app/tools/layout.tsx',
    'src/app/security/page.tsx',
    'src/app/accept-terms/page.tsx',
    'src/app/admin/layout.tsx',
    'src/app/admin-setup/page.tsx',
    'src/app/forgot-password/page.tsx',
    'src/app/reset-password/page.tsx',
  ];
  for (const rel of titleFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const metaMatch = src.match(/export const metadata[\s\S]*?title:\s*(['"`])(.*?)\1/);
    assert.ok(metaMatch, `metadata.title must exist in ${rel}`);
    assert.ok(!metaMatch[2].includes('| DocuNexa'), `${rel} metadata.title must not duplicate | DocuNexa`);
  }

  console.log('6. Testing /faq route, shared FAQs, and sitemap...');
  const faqs = getFaqs();
  assert.ok(faqs.length >= 5);
  assert.ok(fs.existsSync(path.join(ROOT, 'src/app/faq/page.tsx')));
  const sitemapSrc = fs.readFileSync(path.join(ROOT, 'src/app/sitemap.ts'), 'utf8');
  assert.match(sitemapSrc, /\/faq/, 'sitemap.ts must include /faq');
  assert.match(
    sitemapSrc,
    /FAQ_LAST_MODIFIED\s*=\s*new Date\('2026-12-23T00:00:00\.000Z'\)/,
    'sitemap.ts must use 2026-12-23T00:00:00.000Z for FAQ_LAST_MODIFIED',
  );
  const faqMatches = sitemapSrc.match(/`\$\{CANONICAL_BASE\}\/faq`/g) ?? [];
  assert.equal(faqMatches.length, 1, '/faq must appear exactly once in sitemap.ts');

  console.log('7. Testing llms.txt and llms-full.txt /faq links...');
  const llmsTxtSrc = fs.readFileSync(path.join(ROOT, 'src/app/llms.txt/route.ts'), 'utf8');
  assert.match(llmsTxtSrc, /https:\/\/docunexa\.pro\.et\/faq/, 'llms.txt must include /faq');
  const llmsFullSrc = fs.readFileSync(path.join(ROOT, 'src/app/llms-full.txt/route.ts'), 'utf8');
  assert.match(llmsFullSrc, /https:\/\/docunexa\.pro\.et\/faq/, 'llms-full.txt must link to /faq');
  assert.ok(
    !llmsFullSrc.includes('[Frequently asked questions](https://docunexa.pro.et/)'),
    'llms-full.txt must not link FAQ to homepage',
  );

  console.log('8. Testing homepage links to /faq...');
  const homeSrc = fs.readFileSync(path.join(ROOT, 'src/app/page.tsx'), 'utf8');
  assert.match(homeSrc, /href="\/faq"/, 'Homepage must link to /faq');
  assert.match(homeSrc, /Read all FAQs/, 'Homepage must display Read all FAQs link');

  console.log('✅ All seo-brand-discovery checks passed!');
}

run();
