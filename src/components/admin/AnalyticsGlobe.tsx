'use client';

import { useMemo, useState } from 'react';
import type { CountryStat } from '@/lib/analytics/tracker';

type CountryCentroid = {
  latitude: number;
  longitude: number;
};

type ProjectedPoint = {
  x: number;
  y: number;
  depth: number;
};

export type GlobeCountryMarker = {
  countryCode: string;
  countryName: string;
  flag: string;
  pageViews: number;
  uniqueVisitors: number;
  percentage: number;
  x: number;
  y: number;
  radius: number;
};

/**
 * Approximate country centers, used only to place aggregated country totals.
 * These are intentionally not precise visitor coordinates or city locations.
 */
export const COUNTRY_CENTROIDS: Readonly<Record<string, CountryCentroid>> = {
  ET: { latitude: 9.1, longitude: 40.5 },
  KE: { latitude: 0.0, longitude: 37.9 },
  UG: { latitude: 1.4, longitude: 32.3 },
  TZ: { latitude: -6.4, longitude: 34.9 },
  NG: { latitude: 9.1, longitude: 8.7 },
  GH: { latitude: 8.0, longitude: -1.0 },
  ZA: { latitude: -30.6, longitude: 22.9 },
  EG: { latitude: 26.8, longitude: 30.8 },
  MA: { latitude: 31.8, longitude: -7.1 },
  US: { latitude: 39.8, longitude: -98.6 },
  CA: { latitude: 56.1, longitude: -106.3 },
  MX: { latitude: 23.6, longitude: -102.5 },
  BR: { latitude: -14.2, longitude: -51.9 },
  AR: { latitude: -38.4, longitude: -63.6 },
  CL: { latitude: -35.7, longitude: -71.5 },
  CO: { latitude: 4.6, longitude: -74.3 },
  PE: { latitude: -9.2, longitude: -75.0 },
  GB: { latitude: 55.4, longitude: -3.4 },
  IE: { latitude: 53.1, longitude: -8.0 },
  FR: { latitude: 46.2, longitude: 2.2 },
  DE: { latitude: 51.2, longitude: 10.5 },
  ES: { latitude: 40.4, longitude: -3.7 },
  IT: { latitude: 41.9, longitude: 12.6 },
  NL: { latitude: 52.1, longitude: 5.3 },
  BE: { latitude: 50.5, longitude: 4.5 },
  CH: { latitude: 46.8, longitude: 8.2 },
  SE: { latitude: 60.1, longitude: 18.6 },
  NO: { latitude: 60.5, longitude: 8.5 },
  PL: { latitude: 51.9, longitude: 19.1 },
  UA: { latitude: 48.4, longitude: 31.2 },
  PT: { latitude: 39.4, longitude: -8.2 },
  GR: { latitude: 39.1, longitude: 21.8 },
  TR: { latitude: 38.9, longitude: 35.2 },
  RU: { latitude: 60.0, longitude: 90.0 },
  IN: { latitude: 20.6, longitude: 78.9 },
  PK: { latitude: 30.4, longitude: 69.3 },
  BD: { latitude: 23.7, longitude: 90.4 },
  LK: { latitude: 7.9, longitude: 80.7 },
  CN: { latitude: 35.9, longitude: 104.2 },
  JP: { latitude: 36.2, longitude: 138.3 },
  KR: { latitude: 36.0, longitude: 127.8 },
  ID: { latitude: -0.8, longitude: 113.9 },
  TH: { latitude: 15.9, longitude: 100.9 },
  VN: { latitude: 14.1, longitude: 108.3 },
  PH: { latitude: 12.9, longitude: 121.8 },
  MY: { latitude: 4.2, longitude: 102.0 },
  SG: { latitude: 1.4, longitude: 103.8 },
  AE: { latitude: 24.0, longitude: 54.0 },
  SA: { latitude: 23.9, longitude: 45.1 },
  IL: { latitude: 31.0, longitude: 34.9 },
  AU: { latitude: -25.3, longitude: 133.8 },
  NZ: { latitude: -40.9, longitude: 174.9 },
};

const DEG_TO_RAD = Math.PI / 180;
const VIEW_SIZE = 340;
const CENTER = VIEW_SIZE / 2;
const RADIUS = 132;
const CENTER_LATITUDE = 18;

export function projectCountryToGlobe(
  latitude: number,
  longitude: number,
  centerLongitude = -20,
): ProjectedPoint | null {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    !Number.isFinite(centerLongitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180 ||
    centerLongitude < -180 ||
    centerLongitude > 180
  ) {
    return null;
  }

  const lat = latitude * DEG_TO_RAD;
  const lon = (longitude - centerLongitude) * DEG_TO_RAD;
  const centerLat = CENTER_LATITUDE * DEG_TO_RAD;

  // Orthographic projection: hide points on the far side of the sphere.
  const depth =
    Math.sin(lat) * Math.sin(centerLat) +
    Math.cos(lat) * Math.cos(centerLat) * Math.cos(lon);

  if (depth < 0) return null;

  const x = Math.cos(lat) * Math.sin(lon);
  const y =
    Math.sin(lat) * Math.cos(centerLat) -
    Math.cos(lat) * Math.cos(lon) * Math.sin(centerLat);

  return { x, y, depth };
}

export function getProjectedCountryMarkers(
  countries: CountryStat[],
  centerLongitude = -20,
): GlobeCountryMarker[] {
  const maxVisitors = Math.max(
    1,
    ...countries.map((country) =>
      Number.isFinite(country.uniqueVisitors) ? Math.max(0, country.uniqueVisitors) : 0,
    ),
  );

  return countries.flatMap((country) => {
    const centroid = COUNTRY_CENTROIDS[country.countryCode.toUpperCase()];
    if (!centroid) return [];

    const point = projectCountryToGlobe(
      centroid.latitude,
      centroid.longitude,
      centerLongitude,
    );
    if (!point) return [];

    const pageViews = Number.isFinite(country.pageViews) ? Math.max(0, country.pageViews) : 0;
    const uniqueVisitors = Number.isFinite(country.uniqueVisitors)
      ? Math.max(0, country.uniqueVisitors)
      : 0;
    const percentage = Number.isFinite(country.percentage)
      ? Math.min(100, Math.max(0, country.percentage))
      : 0;

    return [{
      countryCode: country.countryCode,
      countryName: country.countryName,
      flag: country.flag,
      pageViews,
      uniqueVisitors,
      percentage,
      x: CENTER + point.x * RADIUS,
      y: CENTER - point.y * RADIUS,
      radius: 4 + Math.sqrt(uniqueVisitors / maxVisitors) * 6,
    }];
  });
}

interface AnalyticsGlobeProps {
  countries: CountryStat[];
}

export function AnalyticsGlobe({ countries }: AnalyticsGlobeProps) {
  const [centerLongitude, setCenterLongitude] = useState(-20);
  const markers = useMemo(
    () => getProjectedCountryMarkers(countries, centerLongitude),
    [countries, centerLongitude],
  );
  const mappedCountries = countries.filter(
    (country) => Boolean(COUNTRY_CENTROIDS[country.countryCode.toUpperCase()]),
  ).length;

  return (
    <section
      aria-labelledby="analytics-globe-title"
      className="overflow-hidden rounded-md border border-border bg-surface shadow-xs"
    >
      <div className="flex flex-col gap-2 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="analytics-globe-title" className="text-sm font-bold text-ink">
            Global visitor origins
          </h2>
          <p className="mt-1 text-[11px] text-muted">
            Aggregated country activity · approximate country centers
          </p>
        </div>
        <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-brand/20 bg-brand/5 px-2.5 py-1 text-[10px] font-semibold text-brand">
          <span className="h-1.5 w-1.5 rounded-full bg-brand" />
          {countries.length} country records
        </span>
      </div>

      {countries.length === 0 ? (
        <div className="flex min-h-[260px] flex-col items-center justify-center gap-2 px-6 py-12 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-paper text-muted">
            <span aria-hidden="true" className="text-xl">◎</span>
          </span>
          <h3 className="text-sm font-semibold text-ink">No country activity yet</h3>
          <p className="max-w-sm text-xs leading-relaxed text-muted">
            The globe will appear when privacy-preserving country totals are available.
            The country ranking below remains available as a data table.
          </p>
        </div>
      ) : mappedCountries === 0 ? (
        <div className="flex min-h-[260px] flex-col items-center justify-center gap-2 px-6 py-12 text-center">
          <h3 className="text-sm font-semibold text-ink">Globe view unavailable for these records</h3>
          <p className="max-w-sm text-xs leading-relaxed text-muted">
            These country codes do not have a local map center yet. No locations are guessed;
            the country ranking below remains the authoritative view.
          </p>
        </div>
      ) : (
        <div className="grid gap-5 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_220px] lg:items-center">
          <div className="flex min-w-0 flex-col items-center">
            <svg
              viewBox={`0 0 ${VIEW_SIZE} ${VIEW_SIZE}`}
              role="img"
              aria-labelledby="analytics-globe-svg-title analytics-globe-svg-desc"
              className="h-auto w-full max-w-[340px] overflow-visible"
            >
              <title id="analytics-globe-svg-title">Country-level visitor activity globe</title>
              <desc id="analytics-globe-svg-desc">
                Approximate country-center markers sized by unique visitor totals.
                These are aggregated country metrics, not individual visitor locations.
              </desc>
              <defs>
                <radialGradient id="dnx-analytics-globe-ocean" cx="34%" cy="28%" r="76%">
                  <stop offset="0%" stopColor="rgb(var(--brand) / 0.13)" />
                  <stop offset="72%" stopColor="rgb(var(--brand) / 0.06)" />
                  <stop offset="100%" stopColor="rgb(var(--paper))" />
                </radialGradient>
                <clipPath id="dnx-analytics-globe-clip">
                  <circle cx={CENTER} cy={CENTER} r={RADIUS} />
                </clipPath>
              </defs>

              <circle
                cx={CENTER}
                cy={CENTER}
                r={RADIUS + 5}
                fill="none"
                stroke="rgb(var(--accent) / 0.18)"
                strokeWidth="1"
              />
              <circle
                cx={CENTER}
                cy={CENTER}
                r={RADIUS}
                fill="url(#dnx-analytics-globe-ocean)"
                stroke="rgb(var(--brand) / 0.45)"
                strokeWidth="1.5"
              />

              <g
                clipPath="url(#dnx-analytics-globe-clip)"
                fill="none"
                stroke="rgb(var(--brand) / 0.19)"
                strokeWidth="0.8"
              >
                <ellipse cx={CENTER} cy={CENTER} rx={RADIUS} ry={RADIUS * 0.31} />
                <ellipse cx={CENTER} cy={CENTER} rx={RADIUS} ry={RADIUS * 0.64} />
                <ellipse cx={CENTER} cy={CENTER} rx={RADIUS * 0.42} ry={RADIUS} />
                <ellipse cx={CENTER} cy={CENTER} rx={RADIUS * 0.72} ry={RADIUS} />
                <path d={`M ${CENTER - RADIUS} ${CENTER} H ${CENTER + RADIUS}`} />
              </g>

              <g clipPath="url(#dnx-analytics-globe-clip)">
                {markers.map((marker) => (
                  <g
                    key={marker.countryCode}
                    transform={`translate(${marker.x} ${marker.y})`}
                    tabIndex={0}
                    role="img"
                    aria-label={`${marker.countryName}: ${marker.uniqueVisitors} unique visitors, ${marker.pageViews} page views, ${marker.percentage}% of page views`}
                    className="cursor-help outline-none"
                  >
                    <title>
                      {marker.flag} {marker.countryName}: {marker.uniqueVisitors} unique visitors · {marker.pageViews} page views
                    </title>
                    <circle r={marker.radius + 5} fill="rgb(var(--accent) / 0.12)" />
                    <circle
                      r={marker.radius}
                      fill="rgb(var(--accent))"
                      fillOpacity={0.92}
                      stroke="rgb(var(--surface))"
                      strokeWidth="1.5"
                    />
                  </g>
                ))}
              </g>
            </svg>

            <div className="mt-1 flex flex-wrap items-center justify-center gap-3 text-[10px] text-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-accent" />
                Country-level aggregate
              </span>
              <span>Marker size = unique visitors</span>
            </div>
          </div>

          <div className="space-y-4">
            <div className="space-y-1">
              <p className="text-xs font-semibold text-ink">Rotate the globe</p>
              <p className="text-[11px] leading-relaxed text-muted">
                Move the center longitude to bring other regions into view.
              </p>
              <input
                type="range"
                min={-180}
                max={180}
                step={5}
                value={centerLongitude}
                onChange={(event) => setCenterLongitude(Number(event.target.value))}
                aria-label="Rotate globe center longitude"
                aria-valuetext={`${centerLongitude} degrees longitude`}
                className="mt-2 w-full accent-[rgb(var(--brand))]"
              />
              <div className="flex justify-between font-mono text-[10px] text-muted">
                <span>-180°</span>
                <span>{centerLongitude}°</span>
                <span>180°</span>
              </div>
            </div>

            <div className="rounded-md border border-border bg-paper/70 p-3">
              <div className="font-mono text-lg font-bold tabular-nums text-ink">
                {markers.length} / {mappedCountries}
              </div>
              <p className="mt-0.5 text-[10px] text-muted">Mapped country centers in view</p>
            </div>

            <p className="text-[10px] leading-relaxed text-muted">
              Country markers use fixed, approximate geographic centers. They do not represent
              a visitor&apos;s exact position, IP address, or identity. Countries outside the
              current hemisphere remain in the ranking table below.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
