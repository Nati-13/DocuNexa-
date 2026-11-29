'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import GlobeVisualization from '@/components/originkit/ui/globe';
import {
  Globe,
  Users,
  Eye,
  Activity,
  UserCheck,
  UserPlus,
  RefreshCw,
  Loader2,
  AlertTriangle,
  FileText,
  ShieldCheck,
  TrendingUp,
  MapPin,
} from 'lucide-react';


class AnalyticsGlobeErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[Admin Analytics Globe] Visualization failed:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="status"
          className="flex min-h-[220px] flex-col items-center justify-center gap-2 px-5 py-8 text-center"
        >
          <AlertTriangle className="text-amber-500" size={24} />
          <p className="text-sm font-semibold text-ink">3D globe unavailable</p>
          <p className="max-w-lg text-xs text-muted">
            This browser or device could not initialize the 3D visualization. Your analytics dashboard and country-level reports are still available below.
          </p>
        </div>
      );
    }

    return this.props.children;
  }
}

export default function AdminAnalyticsPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = useState<'7d' | '30d' | '90d' | 'all'>('30d');

  const fetchAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/analytics?range=${range}`);
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Failed to fetch analytics');
      }
      const json = await res.json();
      setData(json);
    } catch (err: any) {
      setError(err.message || 'Error loading analytics');
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  // Derive stable, validated arrays before rendering and before any early return.
  // Every hook must run in the same order on the loading, error, and data renders.
  const {
    totalPageViews = 0,
    uniqueVisitors = 0,
    activeVisitorsLast15m = 0,
    successfulLogins = 0,
    signups = 0,
    countries: rawCountries,
    popularPages: rawPopularPages,
  } = data || {};

  const countries = Array.isArray(rawCountries) ? rawCountries : [];
  const popularPages = Array.isArray(rawPopularPages) ? rawPopularPages : [];

  // Approximate country centroids used only to visualize aggregated country totals.
  // These are not visitor coordinates or individual-user locations.
  const countryCentroids: Record<string, { lat: number; lng: number }> = {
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

  const globeMarkers = useMemo(
    () => countries.flatMap((country: any) => {
      const point = countryCentroids[country.countryCode];
      return point ? [point] : [];
    }),
    [countries]
  );
  const globeMarkerConfig = useMemo(
    () => ({ markers: globeMarkers, color: '#22d3ee', size: 48 }),
    [globeMarkers]
  );
  const globeDots = useMemo(
    () => ({ color: '#dbeafe', size: 4, density: 7, allDots: false }),
    []
  );

  if (loading && !data) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] space-y-3">
        <Loader2 className="animate-spin text-brand" size={32} />
        <p className="text-xs text-muted">Aggregating privacy-preserving analytics...</p>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="p-6 rounded-md bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-center space-y-3">
        <AlertTriangle className="mx-auto text-rose-500" size={32} />
        <h3 className="font-bold text-ink text-base">Error Loading Analytics</h3>
        <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
        <button
          onClick={fetchAnalytics}
          className="px-4 py-2 rounded-md bg-brand-600 text-white text-xs font-semibold hover:bg-brand-500 transition-colors cursor-pointer"
        >
          Try Again
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Top Header & Range Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-ink">
            Country-Level Analytics & Traffic
          </h1>
          <p className="text-xs sm:text-sm text-muted mt-1">
            Privacy-preserving geolocation metrics, unique visitors, page views, and conversion activity.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          {/* Date Range Selector */}
          <div className="flex items-center p-1 rounded-md bg-paper border border-border/60 text-xs">
            {(['7d', '30d', '90d', 'all'] as const).map((r) => (
              <button
                key={r}
                onClick={() => setRange(r)}
                className={`px-3 py-1 rounded-lg font-semibold transition-all cursor-pointer ${
                  range === r
                    ? 'bg-surface text-brand shadow-xs'
                    : 'text-muted hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {r === '7d' && '7 Days'}
                {r === '30d' && '30 Days'}
                {r === '90d' && '90 Days'}
                {r === 'all' && 'All Time'}
              </button>
            ))}
          </div>

          <button
            onClick={fetchAnalytics}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border bg-surface text-xs font-medium text-ink hover:bg-slate-50 dark:hover:bg-surface transition-colors cursor-pointer"
          >
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      </div>

      {/* KPI Stats Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
        <div className="p-4 rounded-md bg-surface border border-border shadow-xs space-y-1">
          <div className="flex items-center justify-between text-muted text-xs">
            <span>Page Views</span>
            <Eye size={14} className="text-brand" />
          </div>
          <div className="text-2xl font-black font-mono text-ink">
            {totalPageViews}
          </div>
        </div>

        <div className="p-4 rounded-md bg-surface border border-border shadow-xs space-y-1">
          <div className="flex items-center justify-between text-muted text-xs">
            <span>Unique Visitors</span>
            <Users size={14} className="text-cyan-500" />
          </div>
          <div className="text-2xl font-black font-mono text-ink">
            {uniqueVisitors}
          </div>
        </div>

        <div className="p-4 rounded-md bg-surface border border-border shadow-xs space-y-1">
          <div className="flex items-center justify-between text-muted text-xs">
            <span>Active Now</span>
            <Activity size={14} className="text-emerald-500 animate-pulse" />
          </div>
          <div className="text-2xl font-black font-mono text-emerald-600 dark:text-emerald-400">
            {activeVisitorsLast15m}
          </div>
        </div>

        <div className="p-4 rounded-md bg-surface border border-border shadow-xs space-y-1">
          <div className="flex items-center justify-between text-muted text-xs">
            <span>Countries</span>
            <Globe size={14} className="text-brand" />
          </div>
          <div className="text-2xl font-black font-mono text-ink">
            {countries.length}
          </div>
        </div>

        <div className="p-4 rounded-md bg-surface border border-border shadow-xs space-y-1">
          <div className="flex items-center justify-between text-muted text-xs">
            <span>Logins</span>
            <UserCheck size={14} className="text-brand" />
          </div>
          <div className="text-2xl font-black font-mono text-brand">
            {successfulLogins}
          </div>
        </div>

        <div className="p-4 rounded-md bg-surface border border-border shadow-xs space-y-1">
          <div className="flex items-center justify-between text-muted text-xs">
            <span>Signups</span>
            <UserPlus size={14} className="text-amber-500" />
          </div>
          <div className="text-2xl font-black font-mono text-amber-600 dark:text-amber-400">
            {signups}
          </div>
        </div>
      </div>

      {/* Official Originkit Globe — country-level aggregates only */}
      <section className="rounded-md bg-surface border border-border shadow-xs overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-5 pt-5">
          <div>
            <h3 className="text-sm font-bold text-ink">Global Visitor Activity</h3>
            <p className="text-xs text-muted mt-1">
              Approximate country-level activity for the selected reporting period.
            </p>
          </div>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
            {globeMarkers.length} mapped of {countries.length} countries
          </span>
        </div>
        <div className="relative h-[300px] sm:h-[390px] w-full overflow-hidden">
          <AnalyticsGlobeErrorBoundary>
            <GlobeVisualization
            speed={1.2}
            smoothing={7}
            dots={globeDots}
            fill="dots"
            scale={8}
            stopOnHover
            markerConfig={globeMarkerConfig}
            direction="left"
            initialLatitude={18}
            initialLongitude={-18}
            oceanColor="#071426"
            outlineColor="#60a5fa"
            showOutline
            graticuleColor="#29445f"
            showGrid
            outlineWidth={1}
            dragSpeed={5}
            detail={5}
            style={{ width: '100%', height: '100%' }}
            />
          </AnalyticsGlobeErrorBoundary>
        </div>
        <div className="px-5 pb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-cyan-400" />
            Approximate country centroid
          </span>
          <span>Markers represent country aggregates, not exact visitor locations.</span>
          {globeMarkers.length === 0 && (
            <span>No supported country markers are available for this range.</span>
          )}
        </div>
      </section>

      {/* Visual Top Country Cards Grid */}
      {countries.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <MapPin size={16} className="text-brand" />
            <h3 className="text-sm font-bold text-ink">
              Primary Regional Origins
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {countries.slice(0, 4).map((c: any) => (
              <div
                key={c.countryCode}
                className="p-4 rounded-md bg-surface border border-border space-y-2"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-2xl">{c.flag}</span>
                    <div>
                      <div className="font-bold text-xs text-ink">
                        {c.countryName}
                      </div>
                      {c.countryCode !== 'Unknown' && (
                        <div className="font-mono text-[10px] text-muted">
                          ISO: {c.countryCode}
                        </div>
                      )}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-brand-500/10 text-brand font-bold text-[10px]">
                    {c.percentage}%
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border/80 text-[11px]">
                  <div>
                    <span className="text-muted">Visitors:</span>
                    <div className="font-mono font-bold text-ink">
                      {c.uniqueVisitors}
                    </div>
                  </div>
                  <div>
                    <span className="text-muted">Page Views:</span>
                    <div className="font-mono font-bold text-ink">
                      {c.pageViews}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Ranking Table & Traffic Trend */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Country Ranking Table (2 cols on lg) */}
        <div className="lg:col-span-2 rounded-md bg-surface border border-border overflow-hidden shadow-xs space-y-4 p-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Globe size={16} className="text-brand" />
              <h3 className="text-sm font-bold text-ink">
                Country Traffic Ranking
              </h3>
            </div>
            <span className="text-xs text-muted">
              Sorted by Page Views
            </span>
          </div>

          {countries.length === 0 ? (
            <p className="text-xs text-muted py-12 text-center">
              No country traffic events recorded for this time range.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border text-muted font-semibold">
                  <tr>
                    <th className="pb-3 px-2 w-10">#</th>
                    <th className="pb-3 px-2">Country / Region</th>
                    <th className="pb-3 px-2">Unique Visitors</th>
                    <th className="pb-3 px-2">Page Views</th>
                    <th className="pb-3 px-2 w-36">Traffic Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/80 text-ink">
                  {countries.map((c: any, idx: number) => (
                    <tr key={c.countryCode} className="hover:bg-slate-50 dark:hover:bg-surface/40">
                      <td className="py-3 px-2 font-mono text-muted text-[11px] font-bold">
                        {idx + 1}
                      </td>
                      <td className="py-3 px-2">
                        <div className="flex items-center gap-2">
                          <span className="text-base">{c.flag}</span>
                          <div>
                            <span className="font-semibold text-ink">
                              {c.countryName}
                            </span>
                            {c.countryCode !== 'Unknown' && (
                              <span className="font-mono text-[10px] text-muted ml-1.5 uppercase">
                                [{c.countryCode}]
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-2 font-mono font-semibold text-ink">
                        {c.uniqueVisitors}
                      </td>
                      <td className="py-3 px-2 font-mono font-semibold text-ink">
                        {c.pageViews}
                      </td>
                      <td className="py-3 px-2">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 rounded-full bg-paper overflow-hidden">
                            <div
                              style={{ width: `${Math.max(2, c.percentage)}%` }}
                              className="h-full rounded-full bg-brand-500"
                            />
                          </div>
                          <span className="font-mono font-bold text-[10px] text-muted w-8 text-right">
                            {c.percentage}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Popular Pages & Conversion Activity */}
        <div className="space-y-6">
          <div className="p-6 rounded-md bg-surface border border-border shadow-xs space-y-4">
            <div className="flex items-center gap-2">
              <FileText size={16} className="text-cyan-500" />
              <h3 className="text-sm font-bold text-ink">
                Popular Site Paths
              </h3>
            </div>

            {popularPages.length === 0 ? (
              <p className="text-xs text-muted py-6 text-center">No page traffic recorded.</p>
            ) : (
              <div className="divide-y divide-border/80 text-xs">
                {popularPages.map((p: any) => (
                  <div key={p.path} className="py-2.5 flex items-center justify-between">
                    <span className="font-mono text-ink truncate max-w-[170px]">
                      {p.path}
                    </span>
                    <div className="text-right font-mono text-[11px]">
                      <span className="font-bold text-ink">{p.views} views</span>
                      <span className="text-muted ml-1.5">({p.uniqueVisitors} users)</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Privacy Guarantee Card */}
          <div className="p-5 rounded-md bg-slate-50 dark:bg-ink/40 border border-border space-y-2 text-xs">
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-bold">
              <ShieldCheck size={16} />
              <h4>Privacy-Preserving Telemetry</h4>
            </div>
            <p className="text-muted text-[11px] leading-relaxed">
              DocuNexa strictly avoids retaining raw client IP addresses. Geolocation is resolved via trusted edge headers (<code className="font-mono text-[10px] bg-border px-1 py-0.5 rounded">x-vercel-ip-country</code>). Visitor identifiers are pseudonymized with daily rotating cryptographic salt hashes.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
