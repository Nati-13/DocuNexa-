import assert from 'node:assert/strict';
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

console.log('PASS: AI API routes use server-verified identity and subscription tiers; process-local token ledger cannot authorize production inference.');
