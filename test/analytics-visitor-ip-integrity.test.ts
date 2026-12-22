import assert from 'node:assert/strict';

process.env.DOCUNEXA_TEST_ENV = 'true';
process.env.ANALYTICS_SALT = 'analytics-test-salt-long-enough';

import {
  hashVisitorIdentifier,
  isTrackableAnalyticsIp,
  recordAnalyticsEvent,
} from '../src/lib/analytics/tracker';
import { setMockAdminSupabaseClient } from '../src/lib/supabase/server';

async function run() {
  assert.equal(hashVisitorIdentifier(null, '2026-12-09'), 'anonymous-untracked');
  assert.equal(isTrackableAnalyticsIp(null), false);
  assert.equal(isTrackableAnalyticsIp(''), false);
  assert.equal(isTrackableAnalyticsIp('0.0.0.0'), false);
  assert.equal(isTrackableAnalyticsIp('127.0.0.1'), false);
  assert.equal(isTrackableAnalyticsIp('::1'), false);
  assert.equal(isTrackableAnalyticsIp('203.0.113.40'), true);

  const saved: any[] = [];
  const rpcEvents: any[] = [];
  let shouldFailInsert = false;

  setMockAdminSupabaseClient({
    from: (table: string) => ({
      insert: async (value: any) => {
        assert.equal(table, 'analytics_events');
        saved.push(value);
        return {
          data: null,
          error: shouldFailInsert ? { code: 'ANALYTICS_WRITE_FAILED' } : null,
        };
      },
    }),
    rpc: async (name: string, args: any) => {
      rpcEvents.push({ name, args });
      return { data: null, error: null };
    },
  });

  try {
    for (const ip of [null, undefined, '0.0.0.0', '127.0.0.1', '::1'] as const) {
      await recordAnalyticsEvent({ eventType: 'pageview', path: '/anonymous', ip });
    }

    await recordAnalyticsEvent({
      eventType: 'pageview',
      path: '/known',
      ip: '203.0.113.40',
    });

    assert.equal(saved.length, 6);
    for (const row of saved.slice(0, 5)) {
      assert.equal(row.visitor_id_hash, 'anonymous-untracked');
    }
    assert.match(saved[5].visitor_id_hash, /^[a-f0-9]{32}$/);
    assert.notEqual(saved[5].visitor_id_hash, '203.0.113.40');

    // Client-provided page paths must not persist query strings or sensitive path IDs.
    await recordAnalyticsEvent({
      eventType: 'pageview',
      path: '/account/123456?email=owner%40example.com&token=synthetic-secret',
      ip: '203.0.113.42',
    });
    assert.equal(saved[6].path, '/account/[redacted]');
    assert.ok(!saved[6].path.includes('owner@example.com'));
    assert.ok(!saved[6].path.includes('synthetic-secret'));

    shouldFailInsert = true;
    await recordAnalyticsEvent({
      eventType: 'pageview',
      path: '/persist-error',
      ip: '203.0.113.41',
    });

    assert.ok(rpcEvents.some((event) =>
      event.name === 'record_system_error_event' &&
      event.args?.p_error_code === 'ANALYTICS_EVENT_PERSIST_FAILED'
    ));
  } finally {
    setMockAdminSupabaseClient(null);
  }

  console.log('PASS: Missing, loopback and rate-limit placeholder IPs remain anonymous-untracked.');
  console.log('PASS: Verified IPs continue to use daily rotating HMAC hashes.');
  console.log('PASS: Supabase analytics insert return errors create a monitoring event.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
