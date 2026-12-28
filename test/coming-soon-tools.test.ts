import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ALL_TOOLS, getToolBySlug } from '../src/config/tools';
import { COMING_SOON_TOOLS } from '../src/config/comingSoonTools';
import { REGISTERED_TOOLS, getTotalRegisteredToolsCount } from '../src/lib/tools/toolRegistry';
import { filterToolDiscovery, getToolCatalogIssues } from '../src/lib/toolDiscovery';
import { hasProTestAccess, requiresProTestAccess } from '../src/lib/tools/featureEntitlements';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const all = filterToolDiscovery(ALL_TOOLS, COMING_SOON_TOOLS, '', 'all');
const expectedAvailable = ALL_TOOLS.filter((tool) => !tool.isHidden && tool.status !== 'hidden');

const openBetaIds = [
  'ai-humanizer',
  'ai-writing-detector',
  'chat-with-pdf',
  'secure-pdf-redaction',
  'pdf-metadata-editor',
  'flatten-pdf',
  'pdf-accessibility-checker',
  'extract-images-from-pdf',
];

assert.equal(all.available.length, expectedAvailable.length, 'All visible tools should be present');
assert.deepEqual(all.available.map((tool) => tool.id), expectedAvailable.map((tool) => tool.id));
assert.equal(COMING_SOON_TOOLS.length, 0, 'No tool may remain in a non-openable Coming Soon state');
assert.equal(all.upcoming.length, 0);
assert.equal(getToolCatalogIssues(ALL_TOOLS, COMING_SOON_TOOLS).length, 0, 'Tool ids and names must be unique');
assert.equal(getTotalRegisteredToolsCount(), ALL_TOOLS.length, 'Every catalogue tool, including hidden tools, must have a registry entry.');
for (const tool of ALL_TOOLS) {
  assert.ok(REGISTERED_TOOLS[tool.id], tool.id + ' must have an execution/verification registry entry');
  assert.equal(REGISTERED_TOOLS[tool.id].name, tool.name, tool.id + ' registry name must match the public catalogue name');
}

for (const id of openBetaIds) {
  const tool = ALL_TOOLS.find((candidate) => candidate.id === id);
  assert.ok(tool, id + ' must be in the live tool catalogue');
  assert.equal(tool.status, 'beta', id + ' must be visibly labelled as beta');
  assert.equal(tool.badge, 'Beta', id + ' must show a Beta badge');
  assert.equal(getToolBySlug(id)?.id, id, id + ' must resolve to an openable tool route');
  assert.ok(all.available.some((candidate) => candidate.id === id), id + ' must appear in available discovery results');
}

assert.ok(all.available.some((tool) => tool.id === 'batch-pdf-processing'));

assert.equal(ALL_TOOLS.find((tool) => tool.id === 'ai-pdf-translator')?.name, 'English–Amharic Glossary Translator');
assert.equal(ALL_TOOLS.find((tool) => tool.id === 'ai-pdf-translator')?.status, 'hidden');
assert.equal(ALL_TOOLS.find((tool) => tool.id === 'ai-pdf-translator')?.isHidden, true);
assert.equal(ALL_TOOLS.find((tool) => tool.id === 'translate-pdf')?.status, 'hidden');
assert.equal(ALL_TOOLS.find((tool) => tool.id === 'translate-pdf')?.isHidden, true);
assert.equal(ALL_TOOLS.find((tool) => tool.id === 'ai-humanizer')?.name, 'Text Clarity Improver');
assert.equal(ALL_TOOLS.find((tool) => tool.id === 'ai-writing-detector')?.name, 'Writing Pattern Analyzer');
assert.equal(ALL_TOOLS.find((tool) => tool.id === 'chat-with-pdf')?.name, 'Search Inside PDF');

const translator = filterToolDiscovery(ALL_TOOLS, COMING_SOON_TOOLS, '  ENGLISH AMHARIC GLOSSARY  ', 'all');
assert.deepEqual(translator.available.map((tool) => tool.id), [], 'Unvalidated glossary translation must remain hidden from public search');
assert.equal(translator.upcoming.length, 0);
const genericTranslationSearch = filterToolDiscovery(ALL_TOOLS, COMING_SOON_TOOLS, 'translate PDF', 'all');
assert.deepEqual(genericTranslationSearch.available.map((tool) => tool.id), [], 'Unvalidated Translate PDF must remain hidden from public search');
assert.equal(genericTranslationSearch.upcoming.length, 0);

const bulkSearch = filterToolDiscovery(ALL_TOOLS, COMING_SOON_TOOLS, 'bulk', 'all');
assert.deepEqual(bulkSearch.available.map((tool) => tool.id), ['batch-pdf-processing']);
assert.equal(bulkSearch.upcoming.length, 0);

for (const [query, id] of [
  ['metadata', 'pdf-metadata-editor'],
  ['flatten', 'flatten-pdf'],
  ['accessibility', 'pdf-accessibility-checker'],
  ['extract images', 'extract-images-from-pdf'],
  ['search inside PDF', 'chat-with-pdf'],
  ['text clarity', 'ai-humanizer'],
  ['writing statistics', 'ai-writing-detector'],
  ['redaction', 'secure-pdf-redaction'],
] as const) {
  const result = filterToolDiscovery(ALL_TOOLS, COMING_SOON_TOOLS, query, 'all');
  assert.ok(result.available.some((tool) => tool.id === id), id + ' must be searchable and openable');
  assert.equal(result.upcoming.length, 0);
}

const compareSearch = filterToolDiscovery(ALL_TOOLS, COMING_SOON_TOOLS, 'compare', 'all');
assert.ok(compareSearch.available.some((tool) => tool.name === 'Compare PDF'));
assert.equal(compareSearch.upcoming.length, 0);

const ocrSearch = filterToolDiscovery(ALL_TOOLS, COMING_SOON_TOOLS, 'OCR PDF', 'all');
assert.ok(ocrSearch.available.some((tool) => tool.name === 'OCR PDF'));
assert.equal(ocrSearch.upcoming.length, 0);

const securityCategory = filterToolDiscovery(ALL_TOOLS, COMING_SOON_TOOLS, '', 'security');
assert.ok(securityCategory.available.some((tool) => tool.id === 'secure-pdf-redaction'));
assert.ok(securityCategory.available.every((tool) => tool.category === 'security'));
assert.equal(securityCategory.upcoming.length, 0);

const intelligenceSearch = filterToolDiscovery(ALL_TOOLS, COMING_SOON_TOOLS, 'writing statistics', 'intelligence');
assert.deepEqual(intelligenceSearch.available.map((tool) => tool.id), ['ai-writing-detector']);

const noResults = filterToolDiscovery(ALL_TOOLS, COMING_SOON_TOOLS, 'no-such-docunexa-tool-123', 'all');
assert.equal(noResults.available.length, 0);
assert.equal(noResults.upcoming.length, 0);

const home = read('../src/app/page.tsx');
const directory = read('../src/app/tools/page.tsx');
const routes = read('../src/app/tools/[slug]/page.tsx');
const workspaces = read('../src/components/tools/ActivatedComingSoonTools.tsx');
assert.match(home, /filterToolDiscovery/);
assert.match(directory, /filterToolDiscovery/);
assert.ok(home.includes('tool.slug'));
assert.ok(directory.includes('tool.slug'));
assert.match(home, /data-tool-discovery-empty="true"/);
assert.match(directory, /data-tool-discovery-empty="true"/);
assert.match(home, /tool.status === 'beta'/);
assert.match(directory, /tool.status === 'beta'/);
assert.match(routes, /PdfMetadataEditorTool/);
assert.match(routes, /FlattenPdfTool/);
assert.match(routes, /PdfAccessibilityCheckerTool/);
assert.match(routes, /ExtractImagesFromPdfTool/);
assert.match(routes, /ChatWithPdfTool/);
assert.match(routes, /AiHumanizerTool/);
assert.match(routes, /AiWritingDetectorTool/);
assert.match(routes, /AiPdfTranslatorTool/);
assert.match(routes, /RedactPdfTool toolId="secure-pdf-redaction"/);
for (const exportName of [
  'PdfMetadataEditorTool',
  'FlattenPdfTool',
  'PdfAccessibilityCheckerTool',
  'ExtractImagesFromPdfTool',
  'ChatWithPdfTool',
  'AiHumanizerTool',
  'AiWritingDetectorTool',
  'AiPdfTranslatorTool',
]) {
  assert.match(workspaces, new RegExp('export function ' + exportName));
}
assert.doesNotMatch(home, /Upcoming tools are shown for discovery only and cannot be opened yet/);
assert.doesNotMatch(directory, /Upcoming entries are not available to open yet/);

const pdfIntelligenceTools = ALL_TOOLS.filter((tool) => tool.category === 'intelligence');
assert.equal(pdfIntelligenceTools.length, 8, 'All eight PDF Intelligence tools must stay in the restricted test category');
for (const tool of pdfIntelligenceTools) {
  assert.equal(requiresProTestAccess(tool.category), true, tool.id + ' must require Pro/Admin test access');
}
assert.equal(requiresProTestAccess('organize'), false, 'Ordinary PDF tools must not inherit the Pro test gate');
assert.equal(hasProTestAccess({ plan: 'free' }, false), false, 'Free users must not access PDF Intelligence');
assert.equal(hasProTestAccess({ plan: 'weekly' }, false), false, 'Standard paid users must not access PDF Intelligence');
assert.equal(hasProTestAccess({ plan: 'ad_free' }, false), false, 'Lifetime ad-free access is not a Pro entitlement');
assert.equal(
  hasProTestAccess({ plan: 'yearly_pro', subscription_expires_at: '2999-01-01T00:00:00.000Z' }, false),
  true,
  'An active Pro subscription must grant PDF Intelligence access'
);
assert.equal(
  hasProTestAccess({ plan: 'monthly_pro', subscription_expires_at: '2000-01-01T00:00:00.000Z' }, false),
  false,
  'An expired Pro subscription must not grant PDF Intelligence access'
);
assert.equal(hasProTestAccess({ plan: 'free' }, true), true, 'Verified administrators must be able to access test tools');

const serverAccess = read('../src/lib/tools/accessControl.ts');
const protectedLayout = read('../src/app/tools/[slug]/layout.tsx');
const verifyAccessRoute = read('../src/app/api/tools/[slug]/verify-access/route.ts');
const accessSnapshotRoute = read('../src/app/api/tools/[slug]/access/route.ts');
const directoryPage = read('../src/app/tools/page.tsx');
assert.match(serverAccess, /requiresProTestAccess\(tool\.category\)/, 'The shared server access policy must classify PDF Intelligence');
assert.match(serverAccess, /hasProTestAccess\(profile, isAdmin\)/, 'The shared server access policy must verify Pro/Admin entitlement');
assert.match(protectedLayout, /hasProTestAccess\(profile, isAdmin\)/, 'Direct tool pages must enforce Pro/Admin access server-side');
assert.match(verifyAccessRoute, /verifyServerToolAccess/, 'Execution verification must use the shared server gate');
assert.match(accessSnapshotRoute, /verifyServerToolAccess/, 'Access snapshots must use the shared server gate');
assert.match(directoryPage, /data-tool-access-badge="pro-admin-test"/, 'The directory must disclose the Pro-only testing restriction');

console.log('PASS: validated tools are open-beta workspaces; unvalidated translation tools remain hidden; PDF Intelligence requires active Pro or verified Admin access.');
