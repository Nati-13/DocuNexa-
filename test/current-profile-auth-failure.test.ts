import assert from 'node:assert/strict';
import {
  getCurrentProfile,
  setMockAdminSupabaseClient,
  setMockServerSupabaseClient,
} from '../src/lib/supabase/server';

async function run() {
  const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  setMockAdminSupabaseClient({
    rpc: async (name: string, args: Record<string, unknown>) => {
      rpcCalls.push({ name, args });
      return { data: '00000000-0000-4000-8000-000000000001', error: null };
    },
  } as any);

  try {
    setMockServerSupabaseClient({
      auth: {
        getUser: async () => ({
          data: { user: null },
          error: Object.assign(new Error('private Auth gateway detail'), {
            name: 'AuthApiError',
            code: 'AUTH_GATEWAY_UNAVAILABLE',
          }),
        }),
      },
    } as any);

    assert.equal(await getCurrentProfile(), null);
    assert.equal(rpcCalls.length, 1,
      'A returned Auth service error must be recorded instead of silently looking like a guest.');
    assert.equal(rpcCalls[0].name, 'record_system_error_event');
    assert.equal(rpcCalls[0].args.p_error_code, 'AUTH_USER_LOOKUP_FAILED');
    assert.equal(rpcCalls[0].args.p_route, '/api/auth/me');
    assert.deepEqual(rpcCalls[0].args.p_details, { authCode: 'AUTH_GATEWAY_UNAVAILABLE' });
    assert.equal(JSON.stringify(rpcCalls[0].args).includes('private Auth gateway detail'), false,
      'Raw Auth service messages must not be persisted.');

    setMockServerSupabaseClient({
      auth: {
        getUser: async () => ({
          data: { user: null },
          error: Object.assign(new Error('No active session'), {
            name: 'AuthSessionMissingError',
          }),
        }),
      },
    } as any);

    assert.equal(await getCurrentProfile(), null);
    assert.equal(rpcCalls.length, 1,
      'A genuinely missing session must remain a quiet unauthenticated state.');
  } finally {
    setMockServerSupabaseClient(null);
    setMockAdminSupabaseClient(null);
  }

  console.log('PASS: Returned Supabase Auth service errors are recorded without persisting raw messages.');
  console.log('PASS: A genuinely missing session remains an ordinary unauthenticated state.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
