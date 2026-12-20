import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sitemap from '../src/app/sitemap';

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const base = 'https://docunexa.pro.et';

const canonicalOwners: Array<{ path: string; source: string }> = [
  { path: '/', source: 'src/app/layout.tsx' },
  { path: '/tools', source: 'src/app/tools/layout.tsx' },
  { path: '/guides/split-textbook-pdf-into-chapters', source: 'src/app/guides/split-textbook-pdf-into-chapters/page.tsx' },
  { path: '/guides', source: 'src/app/guides/page.tsx' },
  { path: '/guides/ocr-scanned-pdf-extract-text', source: 'src/app/guides/ocr-scanned-pdf-extract-text/page.tsx' },
  { path: '/guides/convert-pdf-to-word-excel-powerpoint', source: 'src/app/guides/convert-pdf-to-word-excel-powerpoint/page.tsx' },
  { path: '/guides/unlock-pdf-with-password', source: 'src/app/guides/unlock-pdf-with-password/page.tsx' },
  { path: '/how-it-works', source: 'src/app/how-it-works/page.tsx' },
  { path: '/about', source: 'src/app/about/page.tsx' },
  { path: '/contact', source: 'src/app/contact/page.tsx' },
  { path: '/support', source: 'src/app/support/page.tsx' },
  { path: '/pricing', source: 'src/app/pricing/page.tsx' },
  { path: '/legal', source: 'src/app/legal/page.tsx' },
  { path: '/terms-of-service', source: 'src/app/terms-of-service/page.tsx' },
  { path: '/privacy-policy', source: 'src/app/privacy-policy/page.tsx' },
  { path: '/refund-policy', source: 'src/app/refund-policy/page.tsx' },
  { path: '/acceptable-use', source: 'src/app/acceptable-use/page.tsx' },
  { path: '/payment-policy', source: 'src/app/payment-policy/page.tsx' },
  { path: '/cookie-policy', source: 'src/app/cookie-policy/page.tsx' },
  { path: '/copyright-policy', source: 'src/app/copyright-policy/page.tsx' },
  { path: '/security-policy', source: 'src/app/security-policy/page.tsx' },
  { path: '/accessibility', source: 'src/app/accessibility/page.tsx' },
  { path: '/subprocessors', source: 'src/app/subprocessors/page.tsx' },
  { path: '/security', source: 'src/app/security/page.tsx' },
  { path: '/telegram-app', source: 'src/app/telegram-app/page.tsx' },
];

const canonicalUrls = canonicalOwners.map(({ path, source }) => {
  const content = read(source);
  const canonical = `${base}${path === '/' ? '/' : path}`;
  assert.ok(
    content.includes(canonical),
    `${path} must declare its own canonical URL ${canonical}`,
  );
  return canonical;
});

const textbookGuide = read('src/app/guides/split-textbook-pdf-into-chapters/page.tsx');
assert.match(textbookGuide, /HowTo/);
assert.match(textbookGuide, /FAQPage/);
assert.match(textbookGuide, /PDF Unit Cutter/);
assert.match(textbookGuide, /Split PDF/);
assert.match(textbookGuide, /Crop PDF/);
assert.match(textbookGuide, /PDF chapter splitter/);
assert.match(textbookGuide, /split a PDF by its table of contents/i);
assert.match(textbookGuide, /separate lesson PDFs/i);


const guideIndex = read('src/app/guides/page.tsx');
assert.match(guideIndex, /CollectionPage/);
assert.match(guideIndex, /split-textbook-pdf-into-chapters/);
assert.match(guideIndex, /ocr-scanned-pdf-extract-text/);
assert.match(guideIndex, /convert-pdf-to-word-excel-powerpoint/);
assert.match(guideIndex, /unlock-pdf-with-password/);

const ocrGuide = read('src/app/guides/ocr-scanned-pdf-extract-text/page.tsx');
assert.match(ocrGuide, /'@type': 'HowTo'/);
assert.match(ocrGuide, /'@type': 'FAQPage'/);
assert.match(ocrGuide, /UTF-8/);
assert.match(ocrGuide, /Amharic/);
assert.match(ocrGuide, /80 PDF pages/);
assert.match(ocrGuide, /20-million-pixel/);

const officeGuide = read('src/app/guides/convert-pdf-to-word-excel-powerpoint/page.tsx');
assert.match(officeGuide, /'@type': 'HowTo'/);
assert.match(officeGuide, /'@type': 'FAQPage'/);
assert.match(officeGuide, /PDF to Word/);
assert.match(officeGuide, /PDF to Excel/);
assert.match(officeGuide, /PDF to PowerPoint/);
assert.match(officeGuide, /200 selected pages/);
assert.match(officeGuide, /75 slides/);

const unlockGuide = read('src/app/guides/unlock-pdf-with-password/page.tsx');
assert.match(unlockGuide, /'@type': 'Article'/);
assert.match(unlockGuide, /'@type': 'HowTo'/);
assert.match(unlockGuide, /'@type': 'FAQPage'/);
assert.match(unlockGuide, /correct document password/i);
assert.match(unlockGuide, /does not recover, guess, brute-force, or crack unknown passwords/i);
assert.match(unlockGuide, /unencrypted PDF/i);
assert.match(unlockGuide, /\/tools\/unlock-pdf/);


const toolsDirectoryLayout = read('src/app/tools/layout.tsx');
assert.match(toolsDirectoryLayout, /PUBLIC_TOOL_COUNT/);
assert.match(toolsDirectoryLayout, /PDF Tools Online/);
assert.doesNotMatch(toolsDirectoryLayout, /All 43 PDF Tools|Free & Private In-Browser/);

const footer = read('src/components/layout/Footer.tsx');
assert.match(footer, /PUBLIC_TOOL_COUNT|publicToolCount/);
assert.match(footer, /PDF Guides & Tutorials/);
assert.doesNotMatch(footer, /All 34 PDF Tools/);
assert.match(footer, /account, entitlement, usage/i);

const sharedToolLayout = read('src/components/tools/ToolLayout.tsx');
assert.match(sharedToolLayout, /publicToolCount/);
assert.match(sharedToolLayout, /status !== 'hidden'/);
assert.doesNotMatch(sharedToolLayout, /View all 43 tools|100% Free Option/);

assert.match(toolsDirectoryLayout, /keywords: seo\.keywords/);
const toolsDynamicLayout = read('src/app/tools/[slug]/layout.tsx');
assert.match(toolsDynamicLayout, /keywords: seo\.keywords/);
assert.match(toolsDynamicLayout, /IntelligenceToolPublicLanding/);
assert.match(toolsDynamicLayout, /requiresProTestAccess\(tool\.category\)/);
const metadataBlock = toolsDynamicLayout.slice(
  toolsDynamicLayout.indexOf('export async function generateMetadata'),
  toolsDynamicLayout.indexOf('export default async function ToolSlugLayout'),
);
assert.doesNotMatch(metadataBlock, /requiresProTestAccess/);

const toolSeoSection = read('src/components/tools/ToolSeoSection.tsx');
assert.match(toolSeoSection, /'@type': 'FAQPage'/);
assert.match(toolSeoSection, /seo\.whatItDoes/);
assert.match(toolSeoSection, /seo\.inputFormat/);
assert.match(toolSeoSection, /seo\.outputFormat/);
assert.match(toolSeoSection, /seo\.howToSteps/);
assert.match(toolSeoSection, /seo\.limitations/);
assert.match(toolSeoSection, /daily run allowance/);
assert.match(toolSeoSection, /Browser-based where supported/);
assert.match(toolSeoSection, /Can I use/);
assert.doesNotMatch(toolSeoSection, /No files or document contents ever leave your device/);
assert.doesNotMatch(toolSeoSection, /the document-processing operation for this tool runs in your browser/i);
assert.doesNotMatch(toolSeoSection, /<span>Local In-Browser<\/span>/);

assert.match(toolSeoSection, /ocr-scanned-pdf-extract-text/);
assert.match(toolSeoSection, /convert-pdf-to-word-excel-powerpoint/);

assert.doesNotMatch(toolSeoSection, /artificial limits|zero subscription paywalls/);

const homePage = read('src/app/page.tsx');
assert.match(homePage, /'@type': 'FAQPage'/);
assert.match(homePage, /<details/);
assert.match(homePage, /availableToolCount/);
assert.doesNotMatch(homePage, /no daily page limits|without daily quotas|All 34 PDF|100% Free Forever|forever free/i);

const unitCutterLayout = read('src/app/tools/pdf-unit-cutter/layout.tsx');
assert.match(unitCutterLayout, /keywords: seo\.keywords/);
const seoInventory = read('src/config/seoInventory.ts');
assert.match(toolsDynamicLayout, /canonical:\s*seo\.canonicalUrl/);
assert.match(unitCutterLayout, /canonical:\s*seo\.canonicalUrl/);
assert.match(seoInventory, /canonicalUrl:\s*`\$\{CANONICAL_BASE\}\/tools\/\$\{tool\.slug\}`/);

const reviewLayoutContent = read('src/app/tools/pdf-unit-cutter/review/layout.tsx');
assert.ok(reviewLayoutContent.includes(`${base}/tools/pdf-unit-cutter/review`));
assert.match(reviewLayoutContent, /index:\s*false/);
assert.match(reviewLayoutContent, /follow:\s*false/);

const siteMapUrls = sitemap().map((entry) => entry.url);
assert.equal(new Set(siteMapUrls).size, siteMapUrls.length, 'Sitemap URLs must be unique');
for (const url of siteMapUrls) {
  assert.ok(url.startsWith(base), `Sitemap URL must use the canonical host: ${url}`);
}
// The Telegram mini-app is intentionally linked from Telegram entry points rather
// than listed in the public SEO sitemap, but it still owns a distinct canonical URL.
for (const { path } of canonicalOwners.filter((route) => route.path !== '/telegram-app')) {
  const expected = `${base}${path === '/' ? '' : path}`;
  assert.ok(siteMapUrls.includes(expected), `Public SEO route must be present in sitemap: ${expected}`);
}

const privateCanonicalOwners: Array<{ path: string; source: string }> = [
  { path: '/login', source: 'src/app/login/page.tsx' },
  { path: '/signup', source: 'src/app/signup/page.tsx' },
  { path: '/account', source: 'src/app/account/page.tsx' },
  { path: '/choose-plan', source: 'src/app/choose-plan/page.tsx' },
  { path: '/accept-terms', source: 'src/app/accept-terms/page.tsx' },
  { path: '/forgot-password', source: 'src/app/forgot-password/page.tsx' },
  { path: '/reset-password', source: 'src/app/reset-password/page.tsx' },
  { path: '/verify-receipt', source: 'src/app/verify-receipt/page.tsx' },
  { path: '/admin-setup', source: 'src/app/admin-setup/page.tsx' },
  { path: '/admin', source: 'src/app/admin/layout.tsx' },
  { path: '/admin/setup', source: 'src/app/admin/setup/page.tsx' },
  { path: '/admin/analytics', source: 'src/app/admin/analytics/layout.tsx' },
  { path: '/admin/audit', source: 'src/app/admin/audit/layout.tsx' },
  { path: '/admin/coupons', source: 'src/app/admin/coupons/layout.tsx' },
  { path: '/admin/monitoring', source: 'src/app/admin/monitoring/layout.tsx' },
  { path: '/admin/payments', source: 'src/app/admin/payments/layout.tsx' },
  { path: '/admin/plans', source: 'src/app/admin/plans/layout.tsx' },
  { path: '/admin/security', source: 'src/app/admin/security/layout.tsx' },
  { path: '/admin/settings', source: 'src/app/admin/settings/layout.tsx' },
  { path: '/admin/support', source: 'src/app/admin/support/layout.tsx' },
  { path: '/admin/tools', source: 'src/app/admin/tools/layout.tsx' },
  { path: '/admin/users', source: 'src/app/admin/users/layout.tsx' },
];
for (const { path, source } of privateCanonicalOwners) {
  const content = read(source);
  assert.ok(
    content.includes(`https://docunexa.pro.et${path}`),
    `${path} must declare its own private canonical URL`,
  );
  assert.match(content, /index:\s*false/);
}

console.log(`PASS: ${canonicalUrls.length} core public routes have distinct canonical URLs.`);
console.log(`PASS: ${siteMapUrls.length} sitemap URLs are unique.`);
console.log('PASS: Dynamic tool URLs are keyed by their own tool slugs.');
console.log('PASS: PDF Unit Cutter review is self-canonical and noindex.');
console.log('PASS: Authentication, account and every Admin section have distinct self-canonical URLs and remain noindex.');
