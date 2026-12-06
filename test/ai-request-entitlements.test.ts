import assert from 'node:assert/strict';
import { AiUsageLedger } from '../src/lib/ai/usageLedger';
import { setMockAdminSupabaseClient } from '../src/lib/supabase/server';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

const helper = read('../src/lib/ai/requestEntitlements.ts');
const supportChat = read('../src/app/api/ai/support-chat/route.ts');
const toolPlanner = read('../src/app/api/ai/tool-planner/route.ts');
const instructionParser = read('../src/app/api/ai/instruction-parser/route.ts');
const usageLedger = read('../src/lib/ai/usageLedger.ts');

assert.match(helper, /supabase\.auth\.getUser\(\)/, 'AI identity must come from a server-verified Supabase session.');
assert.match(helper, /\.from\('profiles'\)/, 'AI subscription tier must be read from the server-side profile.');
assert.match(helper, /resolveQuotaTier\(profile\)/, 'AI tier must use the central active-subscription resolver.');
assert.match(helper, /hashClientIdentifier\(getClientIp\(req\)/, 'Anonymous Free AI usage must be keyed to a hashed client IP.');
assert.doesNotMatch(helper, /headers\.get\(['"]x-(user|plan)-id/i, 'Never trust user/plan headers for billing identity.');

assert.match(supportChat, /getAiRequesterEntitlement\(req\)/);
assert.match(supportChat, /userId: requester\.userId/);
assert.match(supportChat, /planId: requester\.planId/);

assert.match(toolPlanner, /getAiRequesterEntitlement\(req\)/);
assert.match(toolPlanner, /userId: requester\.userId/);
assert.match(toolPlanner, /planId: requester\.planId/);
assert.doesNotMatch(toolPlanner, /planId:\s*['"]free['"]/, 'The planner must not hardcode Free for every customer.');

assert.match(instructionParser, /getAiRequesterEntitlement\(req\)/);
assert.match(instructionParser, /userId: requester\.userId/);
assert.match(instructionParser, /planId: requester\.planId/);
assert.doesNotMatch(instructionParser, /headers\.get\(['"]x-(user|plan)-id/i, 'Client-supplied identity headers must never affect AI quota.');

assert.match(usageLedger, /private isPersistentRuntime\(\): boolean[\s\S]*?VERCEL_ENV === 'preview'[\s\S]*?VERCEL_ENV === 'production'/,
  'Vercel Preview and Production must use persistent database accounting.');
assert.match(usageLedger, /reserve_ai_usage_v2/, 'Persistent reservations must use the atomic Supabase RPC.');
assert.match(usageLedger, /settle_ai_usage_v2/, 'Provider usage must be durably settled in Supabase.');
assert.match(usageLedger, /createAdminSupabaseClient\(\)/, 'Ledger RPCs must use the server-only service-role client.');

async function verifyProductionLedgerUsesPersistentSupabaseAccounting() {
  const mutableEnv = process.env as Record<string, string | undefined>;
  const keys = ['NODE_ENV', 'VERCEL_ENV', 'DOCUNEXA_TEST_ENV', 'AI_DAILY_TOKEN_LIMIT_PRO', 'AI_MONTHLY_SPEND_LIMIT_USD'];
  const previous: Record<string, string | undefined> = {};
  for (const key of keys) previous[key] = mutableEnv[key];

  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const mockAdmin = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      return { data: { success: true, reservation_id: '22222222-2222-4222-8222-222222222222' }, error: null };
    },
  };

  try {
    mutableEnv.NODE_ENV = 'production';
    mutableEnv.VERCEL_ENV = 'production';
    mutableEnv.DOCUNEXA_TEST_ENV = 'true';
    mutableEnv.AI_DAILY_TOKEN_LIMIT_PRO = '1000';
    mutableEnv.AI_MONTHLY_SPEND_LIMIT_USD = '2';
    setMockAdminSupabaseClient(mockAdmin);

    const ledger = AiUsageLedger.resetInstance();
    const result = await ledger.reserve({
      userId: '11111111-1111-4111-8111-111111111111',
      requestId: 'production-persistent-ledger-synthetic-test',
      tier: 'pro',
      estimatedTokens: 100,
      estimatedCostUsd: 0.001,
      provider: 'nvidia',
      model: 'nvidia/nemotron-3-ultra-550b-a55b',
    });
    assert.equal(result.reservationId, '22222222-2222-4222-8222-222222222222');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].name, 'reserve_ai_usage_v2');
    assert.equal(calls[0].args.p_user_id, '11111111-1111-4111-8111-111111111111');
  } finally {
    setMockAdminSupabaseClient(null);
    for (const key of keys) {
      if (previous[key] === undefined) delete mutableEnv[key];
      else mutableEnv[key] = previous[key]!;
    }
    AiUsageLedger.resetInstance();
  }
  console.log('PASS: AI routes use server-trusted subscription identity and Vercel Production ledger calls durable Supabase accounting.');
}

void verifyProductionLedgerUsesPersistentSupabaseAccounting().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
