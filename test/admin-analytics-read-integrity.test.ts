import assert from 'node:assert/strict';

process.env.DOCUNEXA_TEST_ENV = 'true';

import { getAnalyticsSummary } from '../src/lib/analytics/tracker';
import { setMockAdminSupabaseClient } from '../src/lib/supabase/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

async function run() {
  const dbError = { code: 'DB_OFFLINE', message: 'synthetic analytics DB outage' };
  const query: any = {
    select() { return this; },
    gte() { return this; },
    order() { return this; },
    limit: async () => ({ data: null, error: dbError }),
  };

  setMockAdminSupabaseClient({
    from: (table: string) => {
      assert.equal(table, 'analytics_events');
      return query;
    },
    rpc: async () => ({ data: null, error: null }),
  });

  try {
    await assert.rejects(
      () => getAnalyticsSummary(7),
      (error: any) => error?.statusCode === 503,
      'A persistent analytics query failure must not return memory-only totals as a successful report.',
    );
  } finally {
    setMockAdminSupabaseClient(null);
  }

  const tracker = readFileSync(resolve(process.cwd(), 'src/lib/analytics/tracker.ts'), 'utf8');
  const api = readFileSync(resolve(process.cwd(), 'src/app/api/admin/analytics/route.ts'), 'utf8');
  const page = readFileSync(resolve(process.cwd(), 'src/app/admin/analytics/page.tsx'), 'utf8');

  assert.ok(tracker.includes('ANALYTICS_SUMMARY_QUERY_FAILED'));
  assert.ok(tracker.includes('Persistent analytics data is temporarily unavailable.'));
  assert.ok(tracker.includes('statusCode = 503'));
  assert.ok(!tracker.includes('persistent analytics summary query failed; the temporary in-memory fallback was used.'));
  assert.ok(api.includes('getAnalyticsSummary(rangeDays)'));
  assert.ok(api.includes('const status = err?.statusCode === 401'));
  assert.ok(page.includes('The metrics shown below are from the last successful load and may be stale.'));
  assert.ok(page.includes('onClick={() => void fetchAnalytics()}'));

  console.log('PASS: Admin analytics database outages reject with 503 instead of reporting process-local partial metrics as success.');
  console.log('PASS: Analytics UI identifies stale previously loaded data after a failed refresh.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
