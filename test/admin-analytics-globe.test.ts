import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import AnalyticsGlobe from '../src/components/admin/AnalyticsGlobe';
import {
  ANALYTICS_COUNTRY_CENTROIDS,
  buildAnalyticsGlobeMarkers,
  projectAnalyticsGlobeMarker,
} from '../src/lib/analytics/globe';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');

const rows = [
  {
    countryCode: ' et ',
    countryName: 'Ethiopia',
    uniqueVisitors: 12,
    pageViews: 40,
    ip: '203.0.113.10',
    userId: 'private-user-id',
    visitorIdHash: 'private-hash',
    email: 'private@example.invalid',
    documentName: 'private.pdf',
  },
  { countryCode: 'ET', countryName: 'Ethiopia', uniqueVisitors: 3, pageViews: 5 },
  { countryCode: 'US', countryName: 'United States', uniqueVisitors: '7', pageViews: '21' },
  { countryCode: 'Unknown', countryName: 'Unknown location', uniqueVisitors: 8, pageViews: 8 },
  { countryCode: 'XX', countryName: 'Proxy', uniqueVisitors: 9, pageViews: 9 },
  { countryCode: 'ZZ', countryName: 'Reserved', uniqueVisitors: 1, pageViews: 1 },
  { countryCode: 'ETR', countryName: 'Invalid code', uniqueVisitors: 1, pageViews: 1 },
  { countryCode: 'CA', countryName: 'Canada', uniqueVisitors: -4, pageViews: Number.NaN },
];

const markers = buildAnalyticsGlobeMarkers(rows);
assert.deepEqual(markers.map((marker) => marker.countryCode), ['ET', 'US', 'CA']);
assert.equal(markers[0].uniqueVisitors, 15);
assert.equal(markers[0].pageViews, 45);
assert.equal(markers[1].uniqueVisitors, 7);
assert.equal(markers[2].uniqueVisitors, 0);
assert.equal(markers[2].pageViews, 0);
assert.deepEqual(
  Object.keys(markers[0]).sort(),
  ['countryCode', 'countryName', 'lat', 'lng', 'pageViews', 'uniqueVisitors'].sort(),
  'Only aggregate country metrics and approximate coordinates should reach the globe',
);
assert.equal(ANALYTICS_COUNTRY_CENTROIDS.ET.lat, 9.1);

const ethiopia = projectAnalyticsGlobeMarker(markers[0]);
assert.ok(ethiopia, 'Ethiopia should project on the visible hemisphere');
assert.ok(ethiopia.x >= 160 && ethiopia.x <= 480);
assert.ok(ethiopia.y >= 50 && ethiopia.y <= 370);
assert.equal(projectAnalyticsGlobeMarker({ lat: 0, lng: 160 }), null);
assert.equal(projectAnalyticsGlobeMarker({ lat: 91, lng: 0 }), null);
assert.equal(projectAnalyticsGlobeMarker({ lat: 0, lng: 181 }), null);
assert.deepEqual(buildAnalyticsGlobeMarkers(null), []);
assert.deepEqual(buildAnalyticsGlobeMarkers(undefined), []);

const html = renderToStaticMarkup(createElement(AnalyticsGlobe, { markers }));
assert.ok(html.includes('<svg') && html.includes('role="img"'));
assert.ok(html.includes('Aggregated country-level visitor activity'));
assert.ok(html.includes('data-country-code="ET"'));
assert.ok(html.includes('Ethiopia (ET): 15 aggregate visitors, 45 page views'));
assert.ok(html.includes('No individual visitors, IP addresses or exact visitor locations'));
for (const privateValue of ['203.0.113.10', 'private-user-id', 'private-hash', 'private@example.invalid', 'private.pdf']) {
  assert.equal(html.includes(privateValue), false, 'Private source fields must never reach rendered SVG markup');
}

const emptyHtml = renderToStaticMarkup(createElement(AnalyticsGlobe, { markers: [] }));
assert.ok(emptyHtml.includes('role="status"'));
assert.ok(emptyHtml.includes('No supported country aggregates are available'));
assert.ok(emptyHtml.includes('ranking table remain available below'));

const page = read('src/app/admin/analytics/page.tsx');
const api = read('src/app/api/admin/analytics/route.ts');
const adminLayout = read('src/app/admin/layout.tsx');
const tracker = read('src/lib/analytics/tracker.ts');
const packageJson = JSON.parse(read('package.json')) as {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  scripts?: Record<string, string>;
};

assert.ok(page.includes('@/components/admin/AnalyticsGlobe'));
assert.ok(page.includes('buildAnalyticsGlobeMarkers(countries)'));
assert.ok(page.includes('<AnalyticsGlobe markers={globeMarkers} />'));
assert.ok(page.includes('aria-pressed={range === r}'));
assert.ok(page.includes('Globe visualization unavailable'));
assert.equal(page.includes('originkit'), false);
assert.equal(page.includes('GlobeVisualization'), false);
assert.ok(api.includes("await requireAdminPermission('analytics.view')"));
assert.ok(api.includes('getAnalyticsSummary(rangeDays)'));
assert.ok(api.includes("rateLimitAction: 'admin-analytics'"));
assert.ok(adminLayout.includes('getAdminMembership(profile!.id)'));
assert.ok(adminLayout.includes("redirect('/login?redirect=/admin')"));
assert.ok(tracker.includes('const countryList: CountryStat[]'));
assert.ok(tracker.includes('countryCode: code'));
assert.ok(tracker.includes('uniqueVisitors: visitors'));
assert.ok(tracker.includes('pageViews: views'));
assert.equal(Object.keys(packageJson.dependencies || {}).some((name) => /originkit/i.test(name)), false);
assert.equal(Object.keys(packageJson.devDependencies || {}).some((name) => /originkit/i.test(name)), false);
assert.equal(Object.keys(packageJson.scripts || {}).some((name) => /originkit/i.test(name)), false);
assert.equal(existsSync(new URL('../src/components/originkit/ui/globe.tsx', import.meta.url)), false);

const css = read('src/app/globals.css');
assert.ok(css.includes('dnx-analytics-globe-halo'));
assert.ok(css.includes('prefers-reduced-motion: reduce'));

console.log('PASS: aggregate-only globe data, safe projection, accessible SVG/no-data state, admin guards and copied Originkit source removal.');
