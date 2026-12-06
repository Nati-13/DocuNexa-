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

console.log('PASS: tool access policy defaults only on an absent row and fails closed on lookup errors or invalid values.');
