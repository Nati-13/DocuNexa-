import assert from 'node:assert/strict';
import { AiUsageLedger } from '../src/lib/ai/usageLedger';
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

assert.match(usageLedger, /if\s*\(process\.env\.NODE_ENV === 'production'\)[\s\S]*?Production AI is blocked until durable, atomic Supabase token accounting/i,
  'Process-local accounting must not permit billable production inference.');

async function verifyProductionLedgerFailsClosed() {
  const mutableEnv = process.env as Record<string, string | undefined>;
  const previousNodeEnv = mutableEnv.NODE_ENV;
  mutableEnv.NODE_ENV = 'production';
  try {
    const ledger = AiUsageLedger.resetInstance();
    await assert.rejects(
      () => ledger.reserve({
        userId: 'test-user',
        requestId: 'production-in-memory-ledger-must-not-reserve',
        tier: 'pro',
        estimatedTokens: 100,
        estimatedCostUsd: 0.001,
      }),
      /Production AI is blocked until durable, atomic Supabase token accounting/
    );
  } finally {
    if (previousNodeEnv === undefined) delete mutableEnv.NODE_ENV;
    else mutableEnv.NODE_ENV = previousNodeEnv;
    AiUsageLedger.resetInstance();
  }
  console.log('PASS: AI routes use server-trusted subscription identity and production rejects the process-local token ledger.');
}

void verifyProductionLedgerFailsClosed().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
