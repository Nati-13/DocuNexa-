import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ALL_TOOLS } from '../src/config/tools';
import { COMING_SOON_TOOLS } from '../src/config/comingSoonTools';
import { filterToolDiscovery, getToolCatalogIssues } from '../src/lib/toolDiscovery';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const all = filterToolDiscovery(ALL_TOOLS, COMING_SOON_TOOLS, '', 'all');
const expectedAvailable = ALL_TOOLS.filter((tool) => !tool.isHidden && tool.status !== 'hidden');

assert.equal(all.available.length, expectedAvailable.length, 'All visible live tools should be present');
assert.deepEqual(all.available.map((tool) => tool.id), expectedAvailable.map((tool) => tool.id));
assert.equal(all.upcoming.length, 9);
assert.equal(getToolCatalogIssues(ALL_TOOLS, COMING_SOON_TOOLS).length, 0, 'Live/upcoming ids and names must be unique');

for (const tool of COMING_SOON_TOOLS) {
  assert.equal(tool.availability, 'coming-soon');
  assert.equal('slug' in tool, false, 'Upcoming entries must not define a route slug');
}

const expectedUpcomingIds = [
  'ai-pdf-translator',
  'ai-humanizer',
  'ai-writing-detector',
  'chat-with-pdf',
  'secure-pdf-redaction',
  'pdf-metadata-editor',
  'flatten-pdf',
  'pdf-accessibility-checker',
  'extract-images-from-pdf',
];
assert.deepEqual(all.upcoming.map((tool) => tool.id), expectedUpcomingIds);
assert.ok(all.available.some((tool) => tool.id === 'batch-pdf-processing'));
assert.equal(all.upcoming.some((tool) => tool.id === 'batch-pdf-processing'), false);

const translator = filterToolDiscovery(ALL_TOOLS, COMING_SOON_TOOLS, '  AI PDF TRANSLATOR  ', 'all');
assert.equal(translator.available.length, 0);
assert.deepEqual(translator.upcoming.map((tool) => tool.id), ['ai-pdf-translator']);

const bulkSearch = filterToolDiscovery(ALL_TOOLS, COMING_SOON_TOOLS, 'bulk', 'all');
assert.deepEqual(bulkSearch.available.map((tool) => tool.id), ['batch-pdf-processing']);
assert.equal(bulkSearch.upcoming.length, 0, 'Live Batch PDF Processing must not appear as upcoming');

for (const [query, id] of [
  ['metadata', 'pdf-metadata-editor'],
  ['flatten', 'flatten-pdf'],
  ['accessibility', 'pdf-accessibility-checker'],
  ['extract images', 'extract-images-from-pdf'],
] as const) {
  const result = filterToolDiscovery(ALL_TOOLS, COMING_SOON_TOOLS, query, 'all');
  assert.deepEqual(result.upcoming.map((tool) => tool.id), [id]);
}

const compareSearch = filterToolDiscovery(ALL_TOOLS, COMING_SOON_TOOLS, 'compare', 'all');
assert.ok(compareSearch.available.some((tool) => tool.name === 'Compare PDF'));
assert.equal(compareSearch.upcoming.length, 0, 'Live Compare must not be duplicated as upcoming');

const ocrSearch = filterToolDiscovery(ALL_TOOLS, COMING_SOON_TOOLS, 'OCR PDF', 'all');
assert.ok(ocrSearch.available.some((tool) => tool.name === 'OCR PDF'));
assert.equal(ocrSearch.upcoming.length, 0, 'Live OCR must not be duplicated as upcoming');

const securityCategory = filterToolDiscovery(ALL_TOOLS, COMING_SOON_TOOLS, '', 'security');
assert.ok(securityCategory.available.length > 0);
assert.deepEqual(securityCategory.upcoming.map((tool) => tool.id), ['secure-pdf-redaction']);
assert.ok(securityCategory.available.every((tool) => tool.category === 'security'));
assert.ok(securityCategory.upcoming.every((tool) => tool.category === 'security'));

const intelligenceSearch = filterToolDiscovery(ALL_TOOLS, COMING_SOON_TOOLS, 'detector', 'intelligence');
assert.deepEqual(intelligenceSearch.upcoming.map((tool) => tool.id), ['ai-writing-detector']);

const noResults = filterToolDiscovery(ALL_TOOLS, COMING_SOON_TOOLS, 'no-such-docunexa-tool-123', 'all');
assert.equal(noResults.available.length, 0);
assert.equal(noResults.upcoming.length, 0);

const home = read('../src/app/page.tsx');
const directory = read('../src/app/tools/page.tsx');
assert.match(home, /filterToolDiscovery/);
assert.match(directory, /filterToolDiscovery/);
assert.match(home, /data-tool-status="coming-soon"/);
assert.match(directory, /data-tool-status="coming-soon"/);
assert.ok(home.includes('tool.slug'));
assert.ok(directory.includes('tool.slug'));
assert.match(home, /data-tool-discovery-empty="true"/);
assert.match(directory, /data-tool-discovery-empty="true"/);
assert.doesNotMatch(directory, /AI-Powered Tools — Coming Soon|Advanced PDF Tools — Coming Soon/);

for (const [label, source] of [['homepage', home], ['tools directory', directory]] as const) {
  const upcomingStart = source.indexOf('filteredComingSoonTools.map');
  const upcomingEnd = source.indexOf('filteredTools.length === 0', upcomingStart);
  assert.ok(upcomingStart >= 0 && upcomingEnd > upcomingStart, `${label} should render distinct upcoming cards`);
  const upcomingBlock = source.slice(upcomingStart, upcomingEnd);
  assert.doesNotMatch(upcomingBlock, /<Link|href=|<button/, `${label} upcoming cards must not expose actions or routes`);
}

console.log('PASS: shared tool discovery search, categories, availability, deduplication, empty state and existing routes.');
