import assert from 'node:assert/strict';

process.env.DOCUNEXA_TEST_ENV = 'true';

import { isUserAdmin, requireAdmin } from '../src/lib/admin/auth';
import {
  setMockAdminSupabaseClient,
  setMockServerSupabaseClient,
} from '../src/lib/supabase/server';

function adminClient(membershipResult: any, authResult: any = {
  data: { user: { email_confirmed_at: '2026-12-01T00:00:00.000Z' } },
  error: null,
}) {
  return {
    from: (table: string) => {
      assert.equal(table, 'admin_users');
      const chain: any = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => membershipResult?.data?.user_id
          ? { ...membershipResult, data: { ...membershipResult.data, role: membershipResult.data.role || 'owner', permissions: membershipResult.data.permissions || [], is_active: membershipResult.data.is_active ?? true } }
          : membershipResult,
      };
      return chain;
    },
    auth: { admin: { getUserById: async () => authResult } },
    rpc: async () => ({ data: null, error: null }),
  };
}

async function run() {
  try {
    setMockServerSupabaseClient({
      auth: {
        getUser: async () => ({
          data: { user: null },
          error: { name: 'AuthSessionMissingError', message: 'Auth session missing!', status: 400 },
        }),
      },
    });
    await assert.rejects(
      () => requireAdmin(),
      (error: any) => error?.statusCode === 401,
      'A genuinely signed-out visitor must be treated as 401, not 503.',
    );

    setMockServerSupabaseClient({
      auth: {
        getUser: async () => ({
          data: { user: null },
          error: { name: 'AuthApiError', message: 'Auth service unavailable', status: 503 },
        }),
      },
    });
    await assert.rejects(
      () => requireAdmin(),
      (error: any) => error?.statusCode === 503,
      'A real Auth service outage must remain 503.',
    );

    setMockAdminSupabaseClient(adminClient({ data: null, error: { code: 'DB_OFFLINE' } }));
    await assert.rejects(
      () => isUserAdmin('4d592f70-6fc3-42b2-a58e-3d3d2fc28bf1'),
      (error: any) => error?.statusCode === 503,
      'Membership query outage must not become false/non-admin.',
    );

    setMockAdminSupabaseClient(adminClient({ data: null, error: null }));
    assert.equal(await isUserAdmin('4d592f70-6fc3-42b2-a58e-3d3d2fc28bf1'), false,
      'A genuine missing admin_users row is a normal authorization denial.');

    setMockAdminSupabaseClient(adminClient(
      { data: { user_id: '4d592f70-6fc3-42b2-a58e-3d3d2fc28bf1' }, error: null },
      { data: null, error: { code: 'AUTH_OFFLINE' } },
    ));
    await assert.rejects(
      () => isUserAdmin('4d592f70-6fc3-42b2-a58e-3d3d2fc28bf1'),
      (error: any) => error?.statusCode === 503,
      'Auth metadata outage must not become false/non-admin.',
    );

    setMockAdminSupabaseClient(adminClient(
      { data: { user_id: '4d592f70-6fc3-42b2-a58e-3d3d2fc28bf1' }, error: null },
      { data: { user: { email_confirmed_at: null } }, error: null },
    ));
    assert.equal(await isUserAdmin('4d592f70-6fc3-42b2-a58e-3d3d2fc28bf1'), false,
      'An unconfirmed Admin Auth user must remain denied.');

    setMockAdminSupabaseClient(adminClient(
      { data: { user_id: '4d592f70-6fc3-42b2-a58e-3d3d2fc28bf1' }, error: null },
    ));
    assert.equal(await isUserAdmin('4d592f70-6fc3-42b2-a58e-3d3d2fc28bf1'), true);

  } finally {
    setMockAdminSupabaseClient(null);
    setMockServerSupabaseClient(null);
  }

  console.log('PASS: Admin membership/Auth lookup outages throw monitored 503s, not false 403s.');
  console.log('PASS: Genuine missing membership or unconfirmed email continues to deny Admin access.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
