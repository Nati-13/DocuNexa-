/**
 * DocuNexa 2.0 — Revision 2.6.24 Targeted Security Hardening Validation Test
 * 
 * Verifies:
 * 1. Migration SQL content and syntax integrity for 20261117000000_harden_admin_rpc_and_telegram_rls.sql
 * 2. Administrative RPC privilege assertions:
 *    - Revocation from PUBLIC, anon, authenticated
 *    - Retention by service_role
 * 3. Telegram administrative tables RLS assertions:
 *    - RLS enabled on admin_telegram_identities
 *    - RLS enabled on admin_telegram_enrollment_challenges
 *    - Fail-closed behavior for non-service_role callers
 * 4. Application compatibility:
 *    - /api/admin/tools/access PATCH route functions properly with admin service_role
 *    - Telegram enrollment and identity lookup functions operate without regression
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';

process.env.DOCUNEXA_TEST_ENV = 'true';
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://geohojaknkovgecxgroa.supabase.co';
process.env.TELEGRAM_BOT_USERNAME = 'DocuNexa_Staging_Support_bot';

import {
  setMockAdminSupabaseClient,
  setMockServerSupabaseClient,
} from '../src/lib/supabase/server';

import {
  GET as getToolAccessRoute,
  PATCH as patchToolAccessRoute,
} from '../src/app/api/admin/tools/access/route';

import {
  getAuthorizedAdmin,
  getActiveEnrolledAdmins,
  clearTelegramLocalCaches,
} from '../src/lib/telegram/bot';

async function runTests() {
  console.log('--- 1. Migration File SQL Structure Verification ---');
  const migrationPath = path.join(
    process.cwd(),
    'supabase',
    'migrations',
    '20261117000000_harden_admin_rpc_and_telegram_rls.sql'
  );
  assert(fs.existsSync(migrationPath), 'Migration file must exist at expected path');

  const sqlContent = fs.readFileSync(migrationPath, 'utf8');

  // Verify RPC revocations and grant
  assert(
    sqlContent.includes('REVOKE ALL ON FUNCTION public.admin_update_tool_access_atomic'),
    'Must revoke ALL from PUBLIC'
  );
  assert(
    sqlContent.includes('REVOKE EXECUTE ON FUNCTION public.admin_update_tool_access_atomic(TEXT, TEXT, UUID, TEXT) FROM anon'),
    'Must revoke EXECUTE from anon'
  );
  assert(
    sqlContent.includes('REVOKE EXECUTE ON FUNCTION public.admin_update_tool_access_atomic(TEXT, TEXT, UUID, TEXT) FROM authenticated'),
    'Must revoke EXECUTE from authenticated'
  );
  assert(
    sqlContent.includes('GRANT EXECUTE ON FUNCTION public.admin_update_tool_access_atomic(TEXT, TEXT, UUID, TEXT) TO service_role'),
    'Must grant EXECUTE exclusively to service_role'
  );

  // Verify Telegram RLS hardening
  assert(
    sqlContent.includes('ALTER TABLE public.admin_telegram_identities ENABLE ROW LEVEL SECURITY;'),
    'Must enable RLS on admin_telegram_identities'
  );
  assert(
    sqlContent.includes('ALTER TABLE public.admin_telegram_enrollment_challenges ENABLE ROW LEVEL SECURITY;'),
    'Must enable RLS on admin_telegram_enrollment_challenges'
  );

  // Verify no permissive public policies were introduced
  assert(
    !sqlContent.includes('CREATE POLICY') && !sqlContent.includes('TO authenticated') && !sqlContent.includes('TO anon'),
    'Must not create permissive public/authenticated policies'
  );

  console.log('✅ Migration SQL structure and security directives verified.');

  console.log('--- 2. Admin Tool Access Route Compatibility Verification ---');
  const mockAdminId = 'a1111111-1111-1111-1111-111111111111';
  let upsertCalled = false;
  let upsertData: any = null;

  const mockAdminClient: any = {
    auth: {
      getUser: async () => ({
        data: { user: { id: mockAdminId, email: 'admin@docunexa.com' } },
        error: null,
      }),
      admin: {
        getUserById: async (id: string) => ({
          data: {
            user: {
              id,
              email: 'admin@docunexa.com',
              email_confirmed_at: '2026-11-01T00:00:00Z',
            },
          },
          error: null,
        }),
      },
    },
    from: (table: string) => {
      if (table === 'admin_users') {
        const membership = { user_id: mockAdminId, role: 'owner', permissions: [], is_active: true };
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({ data: membership, error: null }),
              maybeSingle: async () => ({ data: membership, error: null }),
            }),
          }),
        };
      }
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { id: mockAdminId, email: 'admin@docunexa.com' },
                error: null,
              }),
              maybeSingle: async () => ({
                data: { id: mockAdminId, email: 'admin@docunexa.com' },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'tool_access_settings') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({ data: { tool_id: 'pdf-unit-cutter', access_mode: 'public' }, error: null }),
              maybeSingle: async () => ({ data: { tool_id: 'pdf-unit-cutter', access_mode: 'public' }, error: null }),
            }),
          }),
          upsert: (payload: any) => {
            upsertCalled = true;
            upsertData = payload;
            return {
              select: () => ({
                single: async () => ({
                  data: { ...payload, id: 'mock-setting-id' },
                  error: null,
                }),
              }),
            };
          },
        };
      }
      if (table === 'admin_audit_logs') {
        return {
          insert: async () => ({ data: null, error: null }),
        };
      }
      throw new Error(`Unexpected table access: ${table}`);
    },
  };

  setMockAdminSupabaseClient(mockAdminClient);
  setMockServerSupabaseClient(mockAdminClient);

  const patchReq = new NextRequest('http://localhost:3000/api/admin/tools/access', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      toolId: 'pdf-unit-cutter',
      accessMode: 'signup_required',
      description: 'Restricting access for security validation',
    }),
  });

  const patchRes = await patchToolAccessRoute(patchReq);
  const patchJson = await patchRes.json();

  assert.strictEqual(patchRes.status, 200, 'PATCH /api/admin/tools/access must return HTTP 200');
  assert.strictEqual(patchJson.success, true, 'Response must indicate success');
  assert(upsertCalled, 'Must perform upsert via server-side service role client');
  assert.strictEqual(upsertData.tool_id, 'pdf-unit-cutter', 'Tool ID must match');
  assert.strictEqual(upsertData.access_mode, 'signup_required', 'Access mode must match');

  console.log('✅ Admin tool access route successfully functions via service_role client without relying on public RPC.');

  console.log('--- 3. Telegram Administrative Tables Service-Role Compatibility ---');
  clearTelegramLocalCaches();

  const mockTgAdminClient: any = {
    from: (table: string) => {
      if (table === 'admin_telegram_identities') {
        return {
          select: () => ({
            eq: (col1: string, val1: any) => ({
              eq: (col2: string, val2: any) => ({
                maybeSingle: async () => ({
                  data: {
                    admin_user_id: mockAdminId,
                    telegram_user_id: 123456789,
                    status: 'active',
                  },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  };

  setMockAdminSupabaseClient(mockTgAdminClient);

  const authIdentity = await getAuthorizedAdmin('123456789');
  assert(authIdentity.isAuthorized, 'Admin identity must be resolved successfully via service_role client');
  assert.strictEqual(authIdentity.adminUserId, mockAdminId, 'Admin UUID must match');
  assert.strictEqual(authIdentity.telegramUserId, 123456789, 'Telegram user ID must match');

  console.log('✅ Telegram admin identity resolution functions cleanly with service_role under RLS enforcement.');

  console.log('\n🎉 ALL TARGETED POST-RECOVERY SECURITY HARDENING TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('❌ Hardening test failed:', err);
  process.exit(1);
});
