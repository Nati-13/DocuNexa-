import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ALL_TOOLS, TOOL_CATEGORIES } from '../src/config/tools';
import {
  OWNER_ERROR_GUIDES,
  OWNER_MANUAL_REVISION,
  OWNER_OPERATIONS_SECTIONS,
  buildOwnerToolDiagnostics,
} from '../src/lib/admin/ownerOperationsManual';

const tools = buildOwnerToolDiagnostics();
const publicTools = ALL_TOOLS.filter((tool) => !tool.isHidden && tool.status !== 'hidden');

assert.equal(tools.length, publicTools.length, 'Owner diagnostics cover every public tool');
assert.ok(tools.length > 0, 'Owner diagnostics cover at least one published tool');
assert.equal(new Set(tools.map((tool) => tool.slug)).size, tools.length, 'Tool slugs are unique');
assert.deepEqual(
  [...tools.map((tool) => tool.slug)].sort(),
  [...publicTools.map((tool) => tool.slug)].sort(),
  'Owner diagnostics match the published tool registry exactly',
);
assert.equal(new Set(tools.map((tool) => tool.categoryId)).size, TOOL_CATEGORIES.length, 'All seven categories are represented');
for (const tool of tools) {
  assert.ok(tool.route === '/tools/' + tool.slug, tool.slug + ' has an exact route');
  assert.ok(tool.diagnosticChecks.length >= 5, tool.slug + ' has owner diagnostic checks');
  assert.ok(tool.categoryCaution.trim(), tool.slug + ' has a verified category caution');
  assert.ok(tool.inputFormat.trim() && tool.outputFormat.trim(), tool.slug + ' has format reference data');
  assert.ok(tool.limitations.length > 0, tool.slug + ' exposes limitations');
}
assert.ok(OWNER_OPERATIONS_SECTIONS.length >= 12, 'Owner runbook covers core operational domains');
const sectionIds = new Set(OWNER_OPERATIONS_SECTIONS.map((section) => section.id));
for (const id of [
  'first-response', 'severity', 'http-errors', 'tool-failures', 'page-failures',
  'auth-signup', 'plans-payments', 'database', 'cron', 'ai-providers',
  'security', 'deployment', 'seo', 'release-gates', 'verification',
]) {
  assert.ok(sectionIds.has(id), 'Owner manual includes section ' + id);
}
assert.ok(OWNER_ERROR_GUIDES.length >= 10, 'Known Admin/monitoring error codes have guides');
assert.equal(new Set(OWNER_ERROR_GUIDES.map((item) => item.code)).size, OWNER_ERROR_GUIDES.length, 'Error-code guides are unique');
for (const guide of OWNER_ERROR_GUIDES) {
  assert.ok(guide.investigate.length > 0 && guide.safeResponse.length > 0, guide.code + ' has investigation and response instructions');
}

const pageSource = readFileSync('src/app/admin/owner-manual/page.tsx', 'utf8');
const gateSource = readFileSync('src/components/admin/AdminOwnerGate.tsx', 'utf8');
const navSource = readFileSync('src/components/admin/AdminNav.tsx', 'utf8');
const publicFooter = readFileSync('src/components/layout/Footer.tsx', 'utf8');
const sitemapSource = readFileSync('src/app/sitemap.ts', 'utf8');
const downloadRouteSource = readFileSync('src/app/api/admin/owner-manual/download-pdf/route.ts', 'utf8');
const ownerPdfSource = readFileSync('src/lib/admin/ownerOperationsManualPdf.ts', 'utf8');
const ownerComponentSource = readFileSync('src/components/admin/OwnerOperationsManual.tsx', 'utf8');

assert.ok(pageSource.includes('AdminOwnerGate'), 'Owner manual page is wrapped in the server-side Owner gate');
assert.ok(pageSource.includes('index: false') && pageSource.includes('follow: false'), 'Owner manual is explicitly noindex/nofollow');
assert.ok(gateSource.includes('requireOwner()'), 'Owner gate verifies owner membership server-side');
assert.ok(navSource.includes("href: '/admin/owner-manual'") && navSource.includes("label: 'Owner Manual'") && navSource.includes('ownerOnly: true'), 'Navigation entry is Owner-only');
assert.ok(!publicFooter.includes('/admin/owner-manual'), 'Public footer does not link to private owner manual');
assert.ok(!sitemapSource.includes('/admin/owner-manual'), 'Private owner manual is not added to public sitemap');
assert.ok(downloadRouteSource.includes('await requireOwner()'), 'Private PDF API verifies Owner membership server-side');
assert.ok(
  downloadRouteSource.indexOf('await requireOwner()') < downloadRouteSource.indexOf('renderOwnerOperationsManualPdf()'),
  'Owner authorization must complete before the PDF is generated',
);
assert.ok(downloadRouteSource.includes("rateLimitAction: 'admin-owner-manual-pdf'") && downloadRouteSource.includes('failClosedOnUnavailable: true'), 'Owner PDF downloads are rate-limited and fail closed');
assert.ok(downloadRouteSource.includes("'Cache-Control': 'private, no-store, max-age=0'"), 'Owner PDF response is private and never cached');
assert.ok(downloadRouteSource.includes("'X-Robots-Tag': 'noindex, nofollow, noarchive'"), 'Owner PDF response is excluded from indexing and archival');
assert.ok(downloadRouteSource.includes("filename=\"DocuNexa-Operations-Recovery-Manual-2026-12-31.pdf\""), 'Owner PDF uses a distinct private-runbook filename');
assert.ok(ownerComponentSource.includes('/api/admin/owner-manual/download-pdf'), 'Owner page links to the private download route');
assert.ok(ownerPdfSource.includes('PRIVATE - OWNER ONLY') && ownerPdfSource.includes('PRIVATE OWNER REFERENCE'), 'Generated PDF is labelled as private Owner content');
assert.ok(ownerPdfSource.includes('OWNER_OPERATIONS_SECTIONS') && ownerPdfSource.includes('OWNER_ERROR_GUIDES') && ownerPdfSource.includes('buildOwnerToolDiagnostics'), 'Generated PDF includes runbook chapters, error guides and tool diagnostics');
assert.ok(OWNER_MANUAL_REVISION === '2026-12-31', 'Owner manual has the current release-gate revision date');
const releaseGateSection = OWNER_OPERATIONS_SECTIONS.find((section) => section.id === 'release-gates');
assert.ok(
  releaseGateSection?.checks.some((item) =>
    item.includes('the Free plan') &&
    item.includes('do not receive automatic daily backups') &&
    item.includes('supabase db dump') &&
    item.includes('No Production backup was created, listed, downloaded or restore-tested'),
  ),
  'Release gates disclose the Free-plan manual backup prerequisite and unverified Production restore readiness',
);
assert.ok(releaseGateSection?.checks.some((item) => item.includes('authenticated also retains all those privileges on payment_receipts') && item.includes('TRUNCATE bypasses RLS')), 'Release gates disclose the verified Production receipt-table ACL risk');
assert.ok(releaseGateSection?.checks.some((item) => item.includes('PR #50') && item.includes('100/day provider-call cap')), 'Release gates record the proposed website-support quotas without implying Production enablement');
assert.ok(
  releaseGateSection?.checks.some((item) =>
    item.includes('does not contain WEBSITE_SUPPORT_API_KEY') &&
    item.includes('explicitly rejects the NVIDIA API Catalog trial endpoint') &&
    item.includes('non-zero per-token prices'),
  ),
  'Production Support Assistant credential, licensed endpoint and pricing gaps are explicit',
);
assert.ok(releaseGateSection?.checks.some((item) => item.includes('366 rate_limits rows, 365 older than the one-day threshold')), 'Release gates record current rate-limit table retention evidence');
assert.ok(
  releaseGateSection?.checks.some((item) =>
    item.includes('Staging anon/authenticated have no direct privileges') &&
    item.includes('authenticated retains owner-scoped SELECT only on coupon_redemptions, payment_orders, profiles, support_tickets and payment_receipts') &&
    item.includes('Production still grants anon and authenticated'),
  ),
  'Release gates distinguish verified Staging receipt privileges from the remaining Production ACL risk',
);
assert.ok(
  releaseGateSection?.checks.some((item) =>
    item.includes('legacy authenticated own-row SELECT policy has been removed from Staging') &&
    item.includes('Production still has the legacy authenticated own-row SELECT policy'),
  ),
  'Release gates record AI-ledger policy state by environment',
);
assert.ok(
  releaseGateSection?.checks.some((item) =>
    item.includes('active postgres-owned cron job every 15 minutes') &&
    item.includes('empty search_path') &&
    item.includes('SKIP LOCKED'),
  ),
  'Release gates record the verified Staging rate-limit cleanup function and schedule',
);
assert.ok(
  releaseGateSection?.checks.some((item) =>
    item.includes('PR #39 has 12/12 GitHub workflows green') &&
    item.includes('HTTP 402'),
  ),
  'Release gates record the current SEO CI and Vercel Preview build blocker',
);
assert.ok(
  releaseGateSection?.checks.some((item) =>
    item.includes('anon and authenticated SELECT/INSERT/UPDATE/DELETE/TRUNCATE on admin_audit_logs, analytics_events, coupon_redemptions, coupons, password_resets, payment_orders, profiles, rate_limits and tool_access_settings') &&
    item.includes('TRUNCATE bypasses RLS'),
  ),
  'Release gates disclose Production client TRUNCATE grants that bypass RLS',
);
assert.ok(releaseGateSection?.checks.some((item) => item.includes('Grade 11 290-page') && item.includes('Owner-authenticated browser session')), 'Release gates disclose pending live Grade 11 end-to-end acceptance');
assert.ok(
  releaseGateSection?.checks.some((item) =>
    item.includes('APPROVED reviews on exact current heads of PR #46') &&
    item.includes('PR #47 was approved on c922fc0') &&
    item.includes('approval was dismissed') &&
    item.includes('current head 27bb5301') &&
    item.includes('PR #50') &&
    item.includes('No review has been submitted on PRs #39, #41, #42, #44, #45, #48 or #49') &&
    item.includes('PR #52 also remains without review'),
  ),
  'Release gates distinguish current approvals from dismissed approvals on superseded heads',
);

assert.ok(releaseGateSection?.actions.some((item) => item.includes('explicit Owner authorization')), 'Release gates require explicit Owner authorization for Production migrations');
const unitCutterDiagnostics = tools.find((tool) => tool.slug === 'pdf-unit-cutter');
const ocrDiagnostics = tools.find((tool) => tool.slug === 'ocr-pdf');
assert.ok(unitCutterDiagnostics?.categoryCaution.includes('first Analyze & Detect Units action routes it through browser OCR'), 'Owner diagnostics describe the actual Unit Cutter OCR handoff');
assert.ok(ocrDiagnostics?.categoryCaution.includes('Noto Sans Ethiopic font') && ocrDiagnostics.categoryCaution.includes('the Ethiopic character sequence extracted from the generated PDF exactly matches the sequence recognized by OCR') && ocrDiagnostics.categoryCaution.includes('UTF-8 transcript remains the complete text deliverable'), 'Owner diagnostics disclose Ethiopic font verification and transcript fallback');

console.log('Owner operations manual integrity: ' + tools.length + ' published tools, ' + TOOL_CATEGORIES.length + ' categories, known error guides, owner-only page guard, noindex, private navigation, and no public footer/sitemap exposure passed.');
