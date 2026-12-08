import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resolveToolAccessMode } from '../src/lib/tools/toolAccessPolicy';

assert.equal(
  resolveToolAccessMode({ data: { access_mode: 'public' }, error: null }),
  'public',
  'A valid public policy remains public'
);

assert.equal(
  resolveToolAccessMode({ data: { access_mode: 'signup_required' }, error: null }),
  'signup_required',
  'A persisted signup-required policy stays protected'
);

assert.equal(
  resolveToolAccessMode({ data: null, error: null }),
  'public',
  'An absent row retains the documented public default'
);

assert.equal(
  resolveToolAccessMode({ data: null, error: new Error('database unavailable') }),
  'signup_required',
  'A database lookup failure must never fall back to public access'
);

assert.equal(
  resolveToolAccessMode({ data: { access_mode: 'unexpected-value' }, error: null }),
  'signup_required',
  'An invalid or unknown stored policy must fail closed'
);

const accessControlSource = readFileSync(
  resolve(process.cwd(), 'src/lib/tools/accessControl.ts'),
  'utf8'
);
assert.match(accessControlSource, /.maybeSingle()/, 'No-row and error cases must be distinguishable');
assert.match(accessControlSource, /resolveToolAccessMode\(\{\s*data,\s*error\s*\}\)/,
  'The execution lookup must use the tested policy resolver');
assert.match(accessControlSource, /catch\s*\{[\s\S]*?return 'signup_required';/,
  'Thrown lookup failures must also fail closed');

const toolLayoutSource = readFileSync(
  resolve(process.cwd(), 'src/components/tools/ToolLayout.tsx'),
  'utf8'
);
assert.match(
  toolLayoutSource,
  /tool\.category === 'intelligence'/,
  'PDF Intelligence must be identified as a Pro/Admin-only test category in the workspace UI'
);
assert.match(
  toolLayoutSource,
  /data\.requiresPro === true/,
  'The workspace must consume the server-provided Pro entitlement requirement'
);
assert.match(
  toolLayoutSource,
  /typeof data\.allowed === 'boolean'[\s\S]*?setAccessAllowed\(data\.allowed\)/,
  'The workspace must honor the server decision instead of relying only on the generic access mode'
);
assert.match(
  toolLayoutSource,
  /showProLoading[\s\S]*?showProPrompt/,
  'The Intelligence workspace must stay hidden while access is checked and when access is denied'
);
assert.match(
  toolLayoutSource,
  /PRO_REQUIRED[\s\S]*?choose-plan/,
  'A signed-in non-Pro user must be shown a Pro-plan path rather than a Free-account signup prompt'
);
assert.match(
  toolLayoutSource,
  /active Weekly Pro, Monthly Pro, or Yearly Pro subscribers and administrators/,
  'The guest prompt must accurately state the Pro/Admin entitlement requirement'
);

console.log('PASS: tool access policy defaults only on an absent row and fails closed on lookup errors or invalid values.');
console.log('PASS: PDF Intelligence workspace UI honors Pro/Admin authorization and keeps unverified workspaces locked.');
