import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';

process.env.DOCUNEXA_TEST_ENV = 'true';

import { GET } from '../src/app/api/admin/check-access/route';
import {
  setMockAdminSupabaseClient,
  setMockServerSupabaseClient,
} from '../src/lib/supabase/server';

function serverClient(
  user: any,
  profileResult: any = { data: { id: user?.id, email: user?.email, plan: 'free' }, error: null },
  sessionError: any = null,
) {
  return {
    auth: {
      getUser: async () => ({ data: { user }, error: sessionError }),
    },
    from: (table: string) => {
      const chain: any = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => table === 'profiles' ? profileResult : ({ data: null, error: null }),
      };
      return chain;
    },
  };
}

function request() {
  return new NextRequest('http://localhost/api/admin/check-access', { method: 'GET' });
}

async function run() {
  try {
    setMockServerSupabaseClient(serverClient(null, undefined, {
      name: 'AuthSessionMissingError',
      message: 'Auth session missing!',
      status: 400,
    }));
    setMockAdminSupabaseClient({ from: () => ({}), rpc: async () => ({ data: null, error: null }) });
    const guest = await GET(request());
    const guestBody = await guest.json();
    assert.equal(guest.status, 200);
    assert.deepEqual(guestBody, { isAdmin: false, authenticated: false });

    const user = { id: '4d592f70-6fc3-42b2-a58e-3d3d2fc28bf1', email: 'user@example.test', app_metadata: {} };

    setMockServerSupabaseClient(serverClient(null, undefined, {
      name: 'AuthApiError',
      message: 'synthetic Auth service outage',
      status: 503,
    }));
    const authUnavailable = await GET(request());
    assert.equal(authUnavailable.status, 503);
    assert.equal((await authUnavailable.json()).authenticated, false);
    setMockServerSupabaseClient(serverClient(user, { data: null, error: { code: 'DB_OFFLINE' } }));
    const profileUnavailable = await GET(request());
    const profileBody = await profileUnavailable.json();
    assert.equal(profileUnavailable.status, 503);
    assert.equal(profileBody.authenticated, true);
    assert.equal(profileBody.isAdmin, false);

    setMockServerSupabaseClient(serverClient(user));
    setMockAdminSupabaseClient({
      from: () => {
        const chain: any = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () => ({ data: null, error: { code: 'ADMIN_TABLE_OFFLINE' } }),
        };
        return chain;
      },
      rpc: async () => ({ data: null, error: null }),
    });
    const membershipUnavailable = await GET(request());
    const membershipBody = await membershipUnavailable.json();
    assert.equal(membershipUnavailable.status, 503);
    assert.equal(membershipBody.authenticated, true);
    assert.equal(membershipBody.isAdmin, false);

    setMockAdminSupabaseClient({
      from: () => {
        const chain: any = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () => ({ data: null, error: null }),
        };
        return chain;
      },
      rpc: async () => ({ data: null, error: null }),
      auth: { admin: { getUserById: async () => ({ data: { user: { email_confirmed_at: null } }, error: null }) } },
    });
    const regularUser = await GET(request());
    const regularBody = await regularUser.json();
    assert.equal(regularUser.status, 200);
    assert.deepEqual(regularBody, { isAdmin: false, authenticated: true });
  } finally {
    setMockServerSupabaseClient(null);
    setMockAdminSupabaseClient(null);
  }

  console.log('PASS: Real guests, authenticated non-admins and Admin lookup outages return distinct results.');
  console.log('PASS: Authenticated users are never mislabeled as guests when profile or Admin membership reads fail.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
