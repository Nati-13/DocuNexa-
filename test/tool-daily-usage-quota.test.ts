import assert from 'node:assert/strict';
import { getPublicTools, ALL_TOOLS } from '../src/config/tools';
import { PLAN_CATALOG } from '../src/lib/planCatalog';
import {
  DAILY_TOOL_RUN_LIMITS,
  getDailyRunLimitSummary,
  getToolDailyRunLimit,
  getToolQuotaPolicyCoverage,
  getToolWorkloadClass,
  isMissingSupabaseSessionError,
  resolveQuotaTier,
  secondsUntilUtcMidnight,
} from '../src/lib/tools/toolUsagePolicy';
import { isRateLimited, resetInMemoryRateLimits } from '../src/lib/security/rateLimit';

function test(name: string, fn: () => void): void {
  fn();
  console.log('PASS ' + name);
}

async function main() {
  const publicTools = getPublicTools();
  const coverage = getToolQuotaPolicyCoverage();

  test('Daily quota policy covers every public tool exactly once', () => {
    assert.equal(publicTools.length, 41);
    assert.equal(coverage.publicTools, 41);
    assert.deepEqual(coverage.missing, []);
    assert.deepEqual(coverage.extra, []);
    for (const tool of publicTools) {
      assert.ok(getToolWorkloadClass(tool.id), tool.id + ' must have a workload class');
      for (const tier of Object.keys(DAILY_TOOL_RUN_LIMITS) as Array<keyof typeof DAILY_TOOL_RUN_LIMITS>) {
        assert.ok(getToolDailyRunLimit(tool.id, tier) > 0, tool.id + ' must have a positive daily allowance for ' + tier);
      }
    }
    assert.equal(getToolDailyRunLimit('redact-pdf', 'free'), 0, 'The hidden legacy redact-pdf route must not be exposed as a public quota tool.');
    assert.equal(getToolDailyRunLimit('translate-pdf', 'free'), 0, 'Unvalidated Translate PDF must not receive a public quota.');
    assert.equal(getToolDailyRunLimit('ai-pdf-translator', 'free'), 0, 'Unvalidated glossary translation must not receive a public quota.');
  });

  test('Workload classes separate cheap text tasks from resource-intensive tools', () => {
    assert.equal(getToolWorkloadClass('ai-humanizer'), 'light');
    assert.equal(getToolWorkloadClass('ai-writing-detector'), 'light');
    assert.equal(getToolWorkloadClass('ocr-pdf'), 'heavy');
    assert.equal(getToolWorkloadClass('secure-pdf-redaction'), 'heavy');
    assert.equal(getToolWorkloadClass('extract-images-from-pdf'), 'heavy');
    assert.equal(getToolWorkloadClass('batch-pdf-processing'), 'heavy');
    assert.equal(getToolWorkloadClass('word-to-pdf'), 'conversion');
  });

  test('Free, Standard, Pro and Lifetime daily limits match the published policy', () => {
    assert.deepEqual(DAILY_TOOL_RUN_LIMITS.free, { light: 15, standard: 5, conversion: 3, heavy: 1 });
    assert.deepEqual(DAILY_TOOL_RUN_LIMITS.standard, { light: 60, standard: 25, conversion: 15, heavy: 8 });
    assert.deepEqual(DAILY_TOOL_RUN_LIMITS.pro, { light: 120, standard: 60, conversion: 30, heavy: 15 });
    assert.deepEqual(DAILY_TOOL_RUN_LIMITS.lifetime, { light: 60, standard: 25, conversion: 15, heavy: 8 });
  });

  test('Subscription plan descriptions publish the corresponding daily limits', () => {
    for (const id of ['free', 'weekly', 'monthly', 'yearly'] as const) {
      const features = PLAN_CATALOG[id].features.join(' ').toLowerCase();
      assert.match(features, /per-tool daily run limits/);
      assert.match(features, /runs\/day/);
    }

    // Grandfathered lifetime is an ad-free entitlement, not an unlimited compute plan.
    const lifetimeFeatures = PLAN_CATALOG.ad_free.features.join(' ').toLowerCase();
    assert.match(lifetimeFeatures, /lifetime access does not mean unlimited processing/);
    assert.match(lifetimeFeatures, /100% ad-free experience/);
    assert.match(lifetimeFeatures, /60 runs\/day/);
    assert.match(lifetimeFeatures, /25 runs\/day/);
    assert.match(lifetimeFeatures, /15 runs\/day/);
    assert.match(lifetimeFeatures, /8 runs\/day/);
    for (const id of ['weekly_pro', 'monthly_pro', 'yearly_pro'] as const) {
      const features = PLAN_CATALOG[id].features.join(' ').toLowerCase();
      assert.match(features, /per-tool daily run limits/);
      assert.match(features, /runs\/day/);
    }
    assert.match(getDailyRunLimitSummary('free'), /Light text: 15 runs\/day.*Standard PDF: 5 runs\/day.*Conversions: 3 runs\/day.*Resource-intensive: 1 run\/day/i);
    assert.match(getDailyRunLimitSummary('standard'), /Light text: 60 runs\/day.*Standard PDF: 25 runs\/day.*Conversions: 15 runs\/day.*Resource-intensive: 8 runs\/day/i);
    assert.match(getDailyRunLimitSummary('pro'), /Light text: 120 runs\/day.*Standard PDF: 60 runs\/day.*Conversions: 30 runs\/day.*Resource-intensive: 15 runs\/day/i);
  });

  test('Only an explicit missing Supabase session qualifies for anonymous Free quota', () => {
    assert.equal(isMissingSupabaseSessionError({ name: 'AuthSessionMissingError', message: 'Auth session missing!' }), true);
    assert.equal(isMissingSupabaseSessionError({ code: 'AuthSessionMissingError' }), true);
    assert.equal(isMissingSupabaseSessionError({ name: 'AuthRetryableFetchError', message: 'Network request failed' }), false);
    assert.equal(isMissingSupabaseSessionError({ message: 'Invalid JWT' }), false);
    assert.equal(isMissingSupabaseSessionError(null), false);
  });

  test('Subscription tier resolution rejects expired paid access and recognises grandfathered lifetime', () => {
    const now = new Date('2026-12-06T12:00:00.000Z');
    assert.equal(resolveQuotaTier(null, now), 'free');
    assert.equal(resolveQuotaTier({ plan: 'free' }, now), 'free');
    assert.equal(resolveQuotaTier({ plan: 'monthly', subscription_expires_at: '2026-12-07T00:00:00.000Z' }, now), 'standard');
    assert.equal(resolveQuotaTier({ plan: 'monthly_pro', subscription_expires_at: '2026-12-07T00:00:00.000Z' }, now), 'pro');
    assert.equal(resolveQuotaTier({ plan: 'yearly_pro', subscription_expires_at: '2026-12-05T00:00:00.000Z' }, now), 'free');
    assert.equal(resolveQuotaTier({ plan: 'ad_free' }, now), 'lifetime');
    assert.equal(resolveQuotaTier({ plan: 'free', is_lifetime_ad_free: true }, now), 'lifetime');
    assert.equal(
      resolveQuotaTier({
        plan: 'weekly_pro',
        subscription_expires_at: '2026-12-07T00:00:00.000Z',
        is_lifetime_ad_free: true,
      }, now),
      'pro',
      'An active paid Pro upgrade must receive Pro limits even when lifetime ad-free remains grandfathered.'
    );
    assert.equal(
      resolveQuotaTier({
        plan: 'weekly_pro',
        subscription_expires_at: '2026-12-05T00:00:00.000Z',
        is_lifetime_ad_free: true,
      }, now),
      'lifetime',
      'After Pro expires, the permanent lifetime ad-free entitlement must resume.'
    );
  });

  test('Daily allowance reset is calculated against the next UTC midnight', () => {
    assert.equal(secondsUntilUtcMidnight(new Date('2026-12-06T12:00:00.000Z')), 43200);
    assert.equal(secondsUntilUtcMidnight(new Date('2026-12-06T23:59:59.500Z')), 1);
    assert.equal(secondsUntilUtcMidnight(new Date('2026-12-06T00:00:00.000Z')), 86400);
  });

  test('Daily run limiter blocks starts beyond the per-tool cap in the offline harness', async () => {
    process.env.DOCUNEXA_TEST_ENV = 'true';
    resetInMemoryRateLimits();
    const limit = getToolDailyRunLimit('merge-pdf', 'free');
    for (let index = 0; index < limit; index += 1) {
      const result = await isRateLimited('docunexa-quota-test-free-merge-pdf', limit, 86400, { failClosedOnUnavailable: true });
      assert.equal(result.limited, false, 'run ' + (index + 1) + ' should be accepted');
    }
    const denied = await isRateLimited('docunexa-quota-test-free-merge-pdf', limit, 86400, { failClosedOnUnavailable: true });
    assert.equal(denied.limited, true, 'the next run must be denied');
    resetInMemoryRateLimits();
  });

  test('The tool registry and published catalogue counts are consistent', () => {
    assert.equal(ALL_TOOLS.length, 44);
    assert.equal(publicTools.length, 41);
  });

  console.log('PASS: per-tool policy coverage, tier limits, active subscription resolution, UTC reset, daily cap enforcement, and plan-description consistency.');
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
