import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nextConfig from '../next.config';
import { PLAN_CATALOG } from '../src/lib/planCatalog';
import { ALL_LEGAL_LINKS } from '../src/components/legal/LegalPageLayout';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

console.log('--- RUNNING PHASE 8 GROUP 1 LEGAL & CANONICAL HARMONY TESTS ---');

// Test 1: next.config.ts permanent redirects
console.log('Test 1: next.config.ts permanent redirects for /privacy and /terms');
(async () => {
  assert.ok(typeof nextConfig.redirects === 'function', 'nextConfig must define redirects() function');
  const redirects = await nextConfig.redirects();
  
  const privacyRedirect = redirects.find(r => r.source === '/privacy');
  assert.ok(privacyRedirect, 'Must have a redirect for /privacy');
  assert.equal(privacyRedirect.destination, '/privacy-policy', '/privacy must redirect to /privacy-policy');
  assert.equal(privacyRedirect.permanent, true, '/privacy redirect must be permanent (308/301)');

  const termsRedirect = redirects.find(r => r.source === '/terms');
  assert.ok(termsRedirect, 'Must have a redirect for /terms');
  assert.equal(termsRedirect.destination, '/terms-of-service', '/terms must redirect to /terms-of-service');
  assert.equal(termsRedirect.permanent, true, '/terms redirect must be permanent (308/301)');
  console.log('✓ Test 1 Passed: next.config.ts redirects configured permanently.');
})();

// Test 2: src/app/privacy/page.tsx and src/app/terms/page.tsx use permanentRedirect
console.log('Test 2: Page components invoke permanentRedirect');
{
  const privacyPageContent = fs.readFileSync(path.join(ROOT, 'src/app/privacy/page.tsx'), 'utf8');
  assert.match(privacyPageContent, /permanentRedirect\(['"]\/privacy-policy['"]\)/, 'Privacy page must call permanentRedirect to /privacy-policy');

  const termsPageContent = fs.readFileSync(path.join(ROOT, 'src/app/terms/page.tsx'), 'utf8');
  assert.match(termsPageContent, /permanentRedirect\(['"]\/terms-of-service['"]\)/, 'Terms page must call permanentRedirect to /terms-of-service');
  console.log('✓ Test 2 Passed: Page components call permanentRedirect.');
}

// Test 3: Sitemap excludes legacy redirected paths and includes canonical policies
console.log('Test 3: Sitemap contains canonical routes and excludes aliases');
{
  const sitemapContent = fs.readFileSync(path.join(ROOT, 'src/app/sitemap.ts'), 'utf8');
  assert.match(sitemapContent, /\/privacy-policy/, 'Sitemap must contain /privacy-policy');
  assert.match(sitemapContent, /\/terms-of-service/, 'Sitemap must contain /terms-of-service');
  assert.match(sitemapContent, /\/refund-policy/, 'Sitemap must contain /refund-policy');
  assert.match(sitemapContent, /\/cookie-policy/, 'Sitemap must contain /cookie-policy');

  assert.doesNotMatch(sitemapContent, /\$\{CANONICAL_BASE\}\/privacy['"]/, 'Sitemap must not contain /privacy alias');
  assert.doesNotMatch(sitemapContent, /\$\{CANONICAL_BASE\}\/terms['"]/, 'Sitemap must not contain /terms alias');
  console.log('✓ Test 3 Passed: Sitemap correctly configured for canonical indexing.');
}

// Test 4: Zero occurrences of href="/privacy" or href="/terms" across src/
console.log('Test 4: Zero legacy internal links across src/');
{
  function scanDir(dir: string, fileList: string[] = []): string[] {
    const files = fs.readdirSync(dir);
    for (const file of files) {
      const fullPath = path.join(dir, file);
      const stat = fs.statSync(fullPath);
      if (stat.isDirectory()) {
        scanDir(fullPath, fileList);
      } else if (file.endsWith('.ts') || file.endsWith('.tsx')) {
        fileList.push(fullPath);
      }
    }
    return fileList;
  }

  const allSourceFiles = scanDir(path.join(ROOT, 'src'));
  const legacyPrivacyMatches: string[] = [];
  const legacyTermsMatches: string[] = [];

  for (const file of allSourceFiles) {
    const content = fs.readFileSync(file, 'utf8');
    if (/href=["']\/privacy["']/.test(content)) {
      legacyPrivacyMatches.push(path.relative(ROOT, file));
    }
    if (/href=["']\/terms["']/.test(content)) {
      legacyTermsMatches.push(path.relative(ROOT, file));
    }
  }

  assert.equal(legacyPrivacyMatches.length, 0, `Found legacy /privacy links in: ${legacyPrivacyMatches.join(', ')}`);
  assert.equal(legacyTermsMatches.length, 0, `Found legacy /terms links in: ${legacyTermsMatches.join(', ')}`);
  console.log('✓ Test 4 Passed: Zero legacy href="/privacy" or href="/terms" in src/.');
}

// Test 5: Legal Navigation Hub includes all 4 canonical policies
console.log('Test 5: LegalPageLayout navigation hub');
{
  const hrefs = ALL_LEGAL_LINKS.map(l => l.href);
  assert.ok(hrefs.includes('/privacy-policy'), 'ALL_LEGAL_LINKS must include /privacy-policy');
  assert.ok(hrefs.includes('/terms-of-service'), 'ALL_LEGAL_LINKS must include /terms-of-service');
  assert.ok(hrefs.includes('/refund-policy'), 'ALL_LEGAL_LINKS must include /refund-policy');
  assert.ok(hrefs.includes('/cookie-policy'), 'ALL_LEGAL_LINKS must include /cookie-policy');
  console.log('✓ Test 5 Passed: LegalPageLayout links verified.');
}

// Test 6: Policy contents: AI tool assistant disclosure & zero-content rule
console.log('Test 6: Privacy policy AI tool assistance disclosures');
{
  const privacyContent = fs.readFileSync(path.join(ROOT, 'src/app/privacy-policy/page.tsx'), 'utf8');
  assert.match(privacyContent, /Category C: Natural-Language AI Tool Instruction Assistance/i, 'Must have AI assistance category in privacy policy');
  assert.match(privacyContent, /ZERO document bytes/i, 'Must state zero document bytes transmitted');
  assert.match(privacyContent, /toolId, instruction, totalPages/i, 'Must disclose exact minimal metadata fields');
  assert.match(privacyContent, /Redact PDF has been removed from public navigation/i, 'Must disclose Redact PDF hidden status');
  assert.match(privacyContent, /awaiting final Product Owner confirmation/i, 'Must honestly state corporate registration is pending owner confirmation');
  console.log('✓ Test 6 Passed: Privacy policy accurately reflects Phase 7 AI architecture & honest business details.');
}

// Test 7: Terms of service: triage, pricing, and AI terms
console.log('Test 7: Terms of service disclosures');
{
  const termsContent = fs.readFileSync(path.join(ROOT, 'src/app/terms-of-service/page.tsx'), 'utf8');
  assert.match(termsContent, /Natural-Language AI Assistance/i, 'Terms must include AI assistance rules');
  assert.match(termsContent, /DocuNexa does NOT claim certified PDF\/A-1b archiving proofs/i, 'Must disclose absence of certified PDF/A claims');
  assert.match(termsContent, /PLAN_CATALOG|Plan Catalog/i, 'Terms must reference authoritative plan catalog');
  assert.match(termsContent, /pending Product Owner confirmation/i, 'Must disclose business registration details pending owner confirmation');
  console.log('✓ Test 7 Passed: Terms of service disclosures verified.');
}

// Test 8: Pricing source of truth consistency
console.log('Test 8: Plan Catalog consistency');
{
  assert.equal(PLAN_CATALOG.free.priceUsd, 0, 'Free plan must be $0');
  assert.equal(PLAN_CATALOG.weekly.priceUsd, 1, 'Weekly plan must be $1');
  assert.equal(PLAN_CATALOG.monthly.priceUsd, 3, 'Monthly plan must be $3');
  assert.equal(PLAN_CATALOG.yearly.priceUsd, 27, 'Yearly plan must be $27');
  assert.equal(PLAN_CATALOG.yearly.isProvisional, true, 'Yearly plan must be marked provisional');
  assert.equal(PLAN_CATALOG.ad_free.formattedPrice, 'Grandfathered', 'Past $2 purchasers must be marked grandfathered');
  console.log('✓ Test 8 Passed: Plan catalog structure verified.');
}

// Test 9: Legal consent links in forms
console.log('Test 9: SignupForm and AcceptTermsForm canonical links');
{
  const signupContent = fs.readFileSync(path.join(ROOT, 'src/app/signup/SignupForm.tsx'), 'utf8');
  assert.match(signupContent, /href="\/terms-of-service"/, 'Signup form must link to /terms-of-service');
  assert.match(signupContent, /href="\/privacy-policy"/, 'Signup form must link to /privacy-policy');

  const acceptTermsContent = fs.readFileSync(path.join(ROOT, 'src/app/accept-terms/AcceptTermsForm.tsx'), 'utf8');
  assert.match(acceptTermsContent, /href="\/terms-of-service"/, 'AcceptTermsForm must link to /terms-of-service');
  assert.match(acceptTermsContent, /href="\/privacy-policy"/, 'AcceptTermsForm must link to /privacy-policy');
  console.log('✓ Test 9 Passed: Signup and AcceptTerms forms use canonical policy routes.');
}

console.log('\n======================================================');
console.log('ALL PHASE 8 GROUP 1 LEGAL & CANONICAL TESTS PASSED!');
console.log('======================================================\n');
