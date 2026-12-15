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

const toolsDynamicLayout = read('src/app/tools/[slug]/layout.tsx');
const unitCutterLayout = read('src/app/tools/pdf-unit-cutter/layout.tsx');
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

const authAndPrivatePages = [
  'src/app/signup/page.tsx',
  'src/app/login/page.tsx',
  'src/app/account/page.tsx',
  'src/app/choose-plan/page.tsx',
  'src/app/accept-terms/page.tsx',
  'src/app/forgot-password/page.tsx',
  'src/app/reset-password/page.tsx',
  'src/app/verify-receipt/page.tsx',
  'src/app/admin/layout.tsx',
];
for (const source of authAndPrivatePages) {
  const content = read(source);
  assert.match(content, /index:\s*false/, `${source} must remain noindex`);
}

console.log(`PASS: ${canonicalUrls.length} core public routes have distinct canonical URLs.`);
console.log(`PASS: ${siteMapUrls.length} sitemap URLs are unique.`);
console.log('PASS: Dynamic tool URLs are keyed by their own tool slugs.');
console.log('PASS: PDF Unit Cutter review is self-canonical and noindex.');
console.log('PASS: Authentication, account and admin pages remain noindex.');
