export interface AnalyticsCountryAggregate {
  countryCode?: unknown;
  countryName?: unknown;
  uniqueVisitors?: unknown;
  pageViews?: unknown;
}

export interface CountryCentroid {
  lat: number;
  lng: number;
}

export interface AnalyticsGlobeMarker {
  lat: number;
  lng: number;
  countryCode: string;
  countryName: string;
  uniqueVisitors: number;
  pageViews: number;
}

export interface ProjectedAnalyticsMarker {
  x: number;
  y: number;
  depth: number;
}

export const ANALYTICS_COUNTRY_CENTROIDS: Readonly<Record<string, CountryCentroid>> = {
  US: { lat: 39.8, lng: -98.6 }, CA: { lat: 56.1, lng: -106.3 },
  GB: { lat: 54.0, lng: -2.0 }, DE: { lat: 51.2, lng: 10.4 },
  FR: { lat: 46.2, lng: 2.2 }, IN: { lat: 21.0, lng: 78.0 },
  ET: { lat: 9.1, lng: 40.5 }, AU: { lat: -25.3, lng: 133.8 },
  BR: { lat: -10.8, lng: -52.9 }, NG: { lat: 9.1, lng: 8.7 },
  KE: { lat: 0.2, lng: 37.9 }, ZA: { lat: -29.0, lng: 24.0 },
  NL: { lat: 52.1, lng: 5.3 }, ES: { lat: 40.2, lng: -3.7 },
  IT: { lat: 41.9, lng: 12.6 }, JP: { lat: 36.2, lng: 138.3 },
  KR: { lat: 36.4, lng: 127.9 }, SG: { lat: 1.35, lng: 103.8 },
  AE: { lat: 24.0, lng: 54.0 }, SA: { lat: 24.0, lng: 45.0 },
  EG: { lat: 26.8, lng: 30.8 }, TR: { lat: 39.0, lng: 35.2 },
  MX: { lat: 23.6, lng: -102.5 }, ID: { lat: -2.0, lng: 118.0 },
  PK: { lat: 30.4, lng: 69.3 }, BD: { lat: 23.7, lng: 90.4 },
  SE: { lat: 60.1, lng: 18.6 }, NO: { lat: 60.5, lng: 8.5 },
  CH: { lat: 46.8, lng: 8.2 }, PL: { lat: 52.0, lng: 19.1 },
  UA: { lat: 48.4, lng: 31.2 }, NZ: { lat: -40.9, lng: 174.9 },
  AR: { lat: -38.4, lng: -63.6 }, PH: { lat: 12.9, lng: 121.8 },
  VN: { lat: 16.0, lng: 107.8 },
};

function toNonNegativeCount(value: unknown): number {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim()
        ? Number(value)
        : Number.NaN;
  return Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : 0;
}

function isValidCentroid(point: CountryCentroid | undefined): point is CountryCentroid {
  return Boolean(
    point && Number.isFinite(point.lat) && point.lat >= -90 && point.lat <= 90 &&
    Number.isFinite(point.lng) && point.lng >= -180 && point.lng <= 180,
  );
}

/**
 * Copies only approved aggregate fields to the globe. No IP, visitor hash, account,
 * URL, email, document name or per-event record is accepted by this display contract.
 */
export function buildAnalyticsGlobeMarkers(
  countries: readonly AnalyticsCountryAggregate[] | null | undefined,
): AnalyticsGlobeMarker[] {
  if (!Array.isArray(countries) || countries.length === 0) return [];

  const byCountry = new Map<string, AnalyticsGlobeMarker>();
  for (const country of countries) {
    const code = typeof country.countryCode === 'string'
      ? country.countryCode.trim().toUpperCase()
      : '';
    if (!/^[A-Z]{2}$/.test(code)) continue;

    const centroid = ANALYTICS_COUNTRY_CENTROIDS[code];
    if (!isValidCentroid(centroid)) continue;

    const countryName = typeof country.countryName === 'string' && country.countryName.trim()
      ? country.countryName.trim().slice(0, 80)
      : code;
    const uniqueVisitors = toNonNegativeCount(country.uniqueVisitors);
    const pageViews = toNonNegativeCount(country.pageViews);
    const existing = byCountry.get(code);

    if (existing) {
      existing.uniqueVisitors += uniqueVisitors;
      existing.pageViews += pageViews;
    } else {
      byCountry.set(code, {
        lat: centroid.lat,
        lng: centroid.lng,
        countryCode: code,
        countryName,
        uniqueVisitors,
        pageViews,
      });
    }
  }

  return [...byCountry.values()];
}

export function projectAnalyticsGlobeMarker(
  marker: Pick<AnalyticsGlobeMarker, 'lat' | 'lng'>,
): ProjectedAnalyticsMarker | null {
  if (
    !Number.isFinite(marker.lat) || marker.lat < -90 || marker.lat > 90 ||
    !Number.isFinite(marker.lng) || marker.lng < -180 || marker.lng > 180
  ) return null;

  const latitude = (marker.lat * Math.PI) / 180;
  const centerLongitude = -20;
  const longitudeDelta =
    ((((marker.lng - centerLongitude + 540) % 360) + 360) % 360) - 180;
  const longitude = (longitudeDelta * Math.PI) / 180;
  const depth = Math.cos(latitude) * Math.cos(longitude);

  // Hide the far hemisphere; a static 2D globe cannot show it without rotation.
  if (depth <= 0.025) return null;

  return {
    x: 320 + 160 * Math.cos(latitude) * Math.sin(longitude),
    y: 210 - 160 * Math.sin(latitude),
    depth,
  };
}
