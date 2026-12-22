import crypto from 'crypto';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { AnalyticsEventType, DbAnalyticsEvent } from '@/lib/supabase/types';
import { recordSystemError, sanitizeRoute } from '@/lib/monitoring/errorTracker';

import {
  getCountryName,
  getCountryFlag,
  normalizeCountryCode,
  ISO_COUNTRY_NAMES,
} from '@/lib/countryNames';

export const COUNTRY_NAMES = ISO_COUNTRY_NAMES;
export { getCountryName, getCountryFlag, normalizeCountryCode };

// In-memory fallback vault for resilient metric reporting
interface MemoryEvent {
  eventType: AnalyticsEventType;
  path: string;
  countryCode: string | null;
  visitorIdHash: string;
  userId: string | null;
  createdAt: number;
}

const memoryAnalyticsVault: MemoryEvent[] = [];

const NON_TRACKABLE_ANALYTICS_IPS = new Set([
  '0.0.0.0',
  '127.0.0.1',
  '::',
  '::1',
  'localhost',
]);

export function isTrackableAnalyticsIp(ip?: string | null): ip is string {
  const normalized = typeof ip === 'string' ? ip.trim().toLowerCase() : '';
  return Boolean(normalized) && !NON_TRACKABLE_ANALYTICS_IPS.has(normalized);
}

/**
 * Computes a privacy-preserving daily rotating visitor hash.
 * Raw IP addresses are NEVER stored in memory or in the database.
 */
export function hashVisitorIdentifier(
  ip: string | null = null,
  dateStr: string = new Date().toISOString().slice(0, 10)
): string {
  const normalizedIp = typeof ip === 'string' ? ip.trim() : '';
  if (!normalizedIp) return 'anonymous-untracked';

  const isProduction =
    process.env.NODE_ENV === 'production' ||
    process.env.NEXT_PUBLIC_VERCEL_ENV === 'production' ||
    process.env.VERCEL_ENV === 'production';

  const salt = process.env.ANALYTICS_SALT?.trim();

  if (!salt) {
    if (isProduction) {
      // In production, never fall back to any hardcoded public salt.
      // Fail safely to protect visitor privacy without throwing runtime exceptions.
      return 'anonymous-untracked';
    }
    // In local development or testing environments without an explicit secret, use local dev salt
    const devSalt = 'docunexa-dev-local-salt';
    return crypto
      .createHmac('sha256', devSalt)
      .update(normalizedIp + '-' + dateStr)
      .digest('hex')
      .slice(0, 32);
  }

  return crypto
    .createHmac('sha256', salt)
    .update(normalizedIp + '-' + dateStr)
    .digest('hex')
    .slice(0, 32);
}

export interface RecordEventParams {
  eventType: AnalyticsEventType;
  path: string;
  countryCode?: string | null;
  ip?: string | null;
  userId?: string | null;
}

/**
 * Records an analytics event (pageview, signup, or login) in a privacy-preserving manner.
 */
export async function recordAnalyticsEvent({
  eventType,
  path,
  countryCode,
  ip,
  userId,
}: RecordEventParams): Promise<void> {
  const now = Date.now();
  const dateStr = new Date(now).toISOString().slice(0, 10);
  // Share the route sanitizer with error monitoring so emails, account IDs, and token-like path segments never enter analytics.
  const cleanPath = sanitizeRoute(path)?.toLowerCase() || '/';
  // Never turn a missing/untrusted proxy identity into a fake shared visitor.
  // Page-view and country aggregates remain countable; the visitor stays untracked.
  const visitorHash = isTrackableAnalyticsIp(ip)
    ? hashVisitorIdentifier(ip, dateStr)
    : 'anonymous-untracked';
  const cleanCountry = normalizeCountryCode(countryCode);

  // Save in memory vault
  memoryAnalyticsVault.push({
    eventType,
    path: cleanPath,
    countryCode: cleanCountry,
    visitorIdHash: visitorHash,
    userId: userId || null,
    createdAt: now,
  });

  // Keep in-memory vault bounded (last 5,000 events)
  if (memoryAnalyticsVault.length > 5000) {
    memoryAnalyticsVault.splice(0, memoryAnalyticsVault.length - 5000);
  }

  // Persist to database if available
  try {
    const admin = createAdminSupabaseClient();
    const { error } = await admin.from('analytics_events').insert({
      event_type: eventType,
      path: cleanPath,
      country_code: cleanCountry,
      visitor_id_hash: visitorHash,
      user_id: userId || null,
      created_at: new Date(now).toISOString(),
    });
    if (error) {
      await recordSystemError({
        source: 'database',
        severity: 'warning',
        code: 'ANALYTICS_EVENT_PERSIST_FAILED',
        message: 'Analytics event persistence returned a database error.',
        route: '/api/analytics/track',
        userId: userId || null,
        details: { databaseCode: error.code || 'ANALYTICS_INSERT_FAILED' },
      });
    }
  } catch (cause) {
    await recordSystemError({
      source: 'database',
      severity: 'warning',
      code: 'ANALYTICS_EVENT_PERSIST_FAILED',
      message: 'Analytics event persistence threw an unexpected exception.',
      route: '/api/analytics/track',
      userId: userId || null,
      details: { errorType: cause instanceof Error ? cause.name : 'UNKNOWN' },
    });
    // In-memory fallback continues; persistence failure is no longer invisible.
  }
}

export interface CountryStat {
  countryCode: string;
  countryName: string;
  flag: string;
  pageViews: number;
  uniqueVisitors: number;
  percentage: number;
}

export interface PageStat {
  path: string;
  views: number;
  uniqueVisitors: number;
}

export interface DailyTrend {
  date: string;
  pageViews: number;
  uniqueVisitors: number;
  signups: number;
  logins: number;
}

export interface AnalyticsSummary {
  totalPageViews: number;
  uniqueVisitors: number;
  activeVisitorsLast15m: number;
  successfulLogins: number;
  signups: number;
  countries: CountryStat[];
  popularPages: PageStat[];
  dailyTrends: DailyTrend[];
  dau: number; // Daily active users
  wau: number; // Weekly active users
  mau: number; // Monthly active users
}

/**
 * Computes an aggregated analytics summary over the requested days.
 */
export async function getAnalyticsSummary(rangeDays: number = 30): Promise<AnalyticsSummary> {
  const now = Date.now();
  const startTime = now - rangeDays * 24 * 60 * 60 * 1000;
  const startIso = new Date(startTime).toISOString();

  let events: Array<{
    eventType: AnalyticsEventType;
    path: string;
    countryCode: string | null;
    visitorIdHash: string;
    userId: string | null;
    createdAt: string | number;
  }> = [];

  // Try fetching from database first
  try {
    const admin = createAdminSupabaseClient();
    const { data, error } = await admin
      .from('analytics_events')
      .select('event_type, path, country_code, visitor_id_hash, user_id, created_at')
      .gte('created_at', startIso)
      .order('created_at', { ascending: false })
      .limit(10000);

    if (error) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'ANALYTICS_SUMMARY_QUERY_FAILED',
        message: 'The persistent analytics summary query failed; analytics were not reported as a valid empty result.',
        route: '/api/admin/analytics',
        details: { databaseCode: error.code || 'ANALYTICS_READ_FAILED' },
      });
      const unavailable = new Error('Persistent analytics data is temporarily unavailable.');
      (unavailable as Error & { statusCode?: number }).statusCode = 503;
      throw unavailable;
    }

    if (data && data.length > 0) {
      events = data.map((d) => ({
        eventType: d.event_type,
        path: d.path,
        countryCode: d.country_code,
        visitorIdHash: d.visitor_id_hash,
        userId: d.user_id,
        createdAt: d.created_at,
      }));
    }
  } catch (cause) {
    if ((cause as { statusCode?: number })?.statusCode === 503) {
      throw cause;
    }
    await recordSystemError({
      source: 'database',
      severity: 'error',
      code: 'ANALYTICS_SUMMARY_READ_FAILED',
      message: 'The analytics summary database read threw an unexpected exception.',
      route: '/api/admin/analytics',
      details: { errorType: cause instanceof Error ? cause.name : 'UNKNOWN' },
    });
    const unavailable = new Error('Persistent analytics data is temporarily unavailable.');
    (unavailable as Error & { statusCode?: number }).statusCode = 503;
    throw unavailable;
  }

  // Fallback to in-memory vault if DB was empty or unavailable
  if (events.length === 0) {
    events = memoryAnalyticsVault
      .filter((e) => e.createdAt >= startTime)
      .map((e) => ({
        eventType: e.eventType,
        path: e.path,
        countryCode: e.countryCode,
        visitorIdHash: e.visitorIdHash,
        userId: e.userId,
        createdAt: e.createdAt,
      }));
  }

  // Aggregation
  let totalPageViews = 0;
  let successfulLogins = 0;
  let signups = 0;
  const allUniqueVisitors = new Set<string>();
  const activeVisitors15mSet = new Set<string>();

  const fifteenMinutesAgo = now - 15 * 60 * 1000;
  const oneDayAgo = now - 24 * 60 * 60 * 1000;
  const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000;
  const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000;

  const dauSet = new Set<string>();
  const wauSet = new Set<string>();
  const mauSet = new Set<string>();

  const countryPageViews: Record<string, number> = {};
  const countryUniqueVisitors: Record<string, Set<string>> = {};
  const pageViewsMap: Record<string, number> = {};
  const pageVisitorsMap: Record<string, Set<string>> = {};
  const dailyBuckets: Record<string, { views: number; visitors: Set<string>; signups: number; logins: number }> = {};

  for (const ev of events) {
    const evTime = typeof ev.createdAt === 'number' ? ev.createdAt : new Date(ev.createdAt).getTime();
    const dateKey = new Date(evTime).toISOString().slice(0, 10);

    if (!dailyBuckets[dateKey]) {
      dailyBuckets[dateKey] = { views: 0, visitors: new Set(), signups: 0, logins: 0 };
    }

    if (ev.eventType === 'pageview') {
      totalPageViews++;
      // Visitors without a valid analytics hash must not be counted as one shared unique visitor
      const isValidVisitorHash = Boolean(ev.visitorIdHash && ev.visitorIdHash !== 'anonymous-untracked');
      if (isValidVisitorHash) {
        allUniqueVisitors.add(ev.visitorIdHash);
        dailyBuckets[dateKey].visitors.add(ev.visitorIdHash);

        if (evTime >= fifteenMinutesAgo) {
          activeVisitors15mSet.add(ev.visitorIdHash);
        }
      }

      // Country stats
      const c = normalizeCountryCode(ev.countryCode) || 'Unknown';
      countryPageViews[c] = (countryPageViews[c] || 0) + 1;
      if (!countryUniqueVisitors[c]) countryUniqueVisitors[c] = new Set();
      if (isValidVisitorHash) {
        countryUniqueVisitors[c].add(ev.visitorIdHash);
      }

      // Page stats
      pageViewsMap[ev.path] = (pageViewsMap[ev.path] || 0) + 1;
      if (!pageVisitorsMap[ev.path]) pageVisitorsMap[ev.path] = new Set();
      if (isValidVisitorHash) {
        pageVisitorsMap[ev.path].add(ev.visitorIdHash);
      }
    } else if (ev.eventType === 'login') {
      successfulLogins++;
      dailyBuckets[dateKey].logins++;
    } else if (ev.eventType === 'signup') {
      signups++;
      dailyBuckets[dateKey].signups++;
    }

    // Active users tracking (by authenticated user_id)
    if (ev.userId) {
      if (evTime >= oneDayAgo) dauSet.add(ev.userId);
      if (evTime >= sevenDaysAgo) wauSet.add(ev.userId);
      if (evTime >= thirtyDaysAgo) mauSet.add(ev.userId);
    }
  }

  // Country ranking array
  const countryList: CountryStat[] = Object.keys(countryPageViews)
    .map((code) => {
      const views = countryPageViews[code];
      const visitors = countryUniqueVisitors[code]?.size || 0;
      const percentage = totalPageViews > 0 ? Math.round((views / totalPageViews) * 100) : 0;
      return {
        countryCode: code,
        countryName: getCountryName(code),
        flag: getCountryFlag(code),
        pageViews: views,
        uniqueVisitors: visitors,
        percentage,
      };
    })
    .sort((a, b) => b.pageViews - a.pageViews);

  // Popular pages array
  const popularPagesList: PageStat[] = Object.keys(pageViewsMap)
    .map((p) => ({
      path: p,
      views: pageViewsMap[p],
      uniqueVisitors: pageVisitorsMap[p]?.size || 0,
    }))
    .sort((a, b) => b.views - a.views)
    .slice(0, 10);

  // Daily trends array (sorted chronologically)
  const dailyTrendsList: DailyTrend[] = Object.keys(dailyBuckets)
    .sort()
    .map((d) => ({
      date: d,
      pageViews: dailyBuckets[d].views,
      uniqueVisitors: dailyBuckets[d].visitors.size,
      signups: dailyBuckets[d].signups,
      logins: dailyBuckets[d].logins,
    }));

  return {
    totalPageViews,
    uniqueVisitors: allUniqueVisitors.size,
    activeVisitorsLast15m: activeVisitors15mSet.size,
    successfulLogins,
    signups,
    countries: countryList,
    popularPages: popularPagesList,
    dailyTrends: dailyTrendsList,
    dau: dauSet.size,
    wau: wauSet.size,
    mau: mauSet.size,
  };
}
