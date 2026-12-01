import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  COUNTRY_CENTROIDS,
  getProjectedCountryMarkers,
  projectCountryToGlobe,
} from '../src/components/admin/AnalyticsGlobe';
import type { CountryStat } from '../src/lib/analytics/tracker';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const component = read('../src/components/admin/AnalyticsGlobe.tsx');
const page = read('../src/app/admin/analytics/page.tsx');
const api = read('../src/app/api/admin/analytics/route.ts');

const centerPoint = projectCountryToGlobe(0, -20, -20);
assert.ok(centerPoint, 'A point on the visible center meridian should be projected');
assert.ok(Math.abs(centerPoint.x) < 0.0001, 'Center-meridian x coordinate should be centered');
assert.ok(centerPoint.depth > 0, 'Visible points must be on the front hemisphere');

assert.equal(projectCountryToGlobe(0, 160, -20), null, 'Far-side points must not be drawn through the globe');
assert.equal(projectCountryToGlobe(91, 0, 0), null, 'Invalid latitude must be rejected');
assert.equal(projectCountryToGlobe(0, 181, 0), null, 'Invalid longitude must be rejected');

assert.ok(COUNTRY_CENTROIDS.ET, 'Ethiopia country center must be available');
assert.ok(COUNTRY_CENTROIDS.US, 'United States country center must be available');

const sampleCountries: CountryStat[] = [
  {
    countryCode: 'ET',
    countryName: 'Ethiopia',
    flag: '🇪🇹',
    pageViews: 18,
    uniqueVisitors: 4,
    percentage: 36,
  },
  {
    countryCode: 'US',
    countryName: 'United States',
    flag: '🇺🇸',
    pageViews: 32,
    uniqueVisitors: 16,
    percentage: 64,
  },
  {
    countryCode: 'Unknown',
    countryName: 'Unknown',
    flag: '🌐',
    pageViews: 3,
    uniqueVisitors: 1,
    percentage: 6,
  },
];

const visibleMarkers = getProjectedCountryMarkers(sampleCountries, -20);
assert.equal(visibleMarkers.length, 2, 'Only supported country centers on the visible hemisphere should be plotted');
assert.deepEqual(
  visibleMarkers.map((marker) => marker.countryCode).sort(),
  ['ET', 'US'],
  'Markers must be grouped by aggregate country code only',
);
assert.ok(
  visibleMarkers.find((marker) => marker.countryCode === 'US')!.radius >
    visibleMarkers.find((marker) => marker.countryCode === 'ET')!.radius,
  'Marker size should scale with aggregate unique visitors',
);

const clampedMarker = getProjectedCountryMarkers([
  { ...sampleCountries[0], percentage: 140, pageViews: -1, uniqueVisitors: -5 },
], -20)[0];
assert.ok(clampedMarker, 'A country with valid country coordinates should still be projected');
assert.equal(clampedMarker.percentage, 100, 'Traffic share must be clamped to 100 percent');
assert.equal(clampedMarker.pageViews, 0, 'Negative page views must be clamped to zero');
assert.equal(clampedMarker.uniqueVisitors, 0, 'Negative visitor totals must be clamped to zero');

assert.match(page, /AnalyticsGlobe countries=\{countries\}/, 'The globe must be rendered only on the existing admin analytics page');
assert.match(api, /await requireAdmin\(\)/, 'The existing analytics endpoint must retain admin authorization');
assert.match(api, /getAnalyticsSummary\(rangeDays\)/, 'The globe must use the existing aggregated analytics summary');
assert.match(component, /aria-label="Rotate globe center longitude"/, 'Globe rotation must be keyboard-accessible');
assert.match(component, /role="img"/, 'The SVG globe must have accessible image semantics');
assert.match(page, /Country Traffic Ranking/, 'The accessible country ranking must remain as the metrics fallback');
assert.match(component, /approximate country centers/i, 'The UI must identify the country-center approximation');
assert.match(component, /not individual visitor locations/i, 'The UI must distinguish aggregate metrics from individual locations');
assert.doesNotMatch(component, /visitorIdHash|userId|clientIp|rawIp/i, 'The globe must not consume visitor identifiers or IP values');
assert.doesNotMatch(component, /https?:\/\//, 'The globe must not call external map or analytics services');

console.log('PASS: admin analytics globe uses aggregate country data, hides far-side markers, rejects invalid coordinates, and exposes accessible privacy-safe controls.');
