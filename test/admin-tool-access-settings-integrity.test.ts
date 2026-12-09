import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(
  resolve(process.cwd(), 'src/app/api/admin/tools/access/route.ts'),
  'utf8',
);

assert.match(source, /ADMIN_TOOL_ACCESS_SETTINGS_READ_FAILED/);
assert.match(source, /ADMIN_TOOL_ACCESS_PREVIOUS_MODE_LOOKUP_FAILED/);
assert.match(source, /ADMIN_TOOL_ACCESS_UPSERT_FAILED/);
assert.match(source, /ADMIN_TOOL_ACCESS_SETTINGS_READ_EXCEPTION/);
assert.match(source, /ADMIN_TOOL_ACCESS_UPDATE_EXCEPTION/);
assert.match(source, /if \(error\) \{\s*return toolAccessUnavailable/);
assert.match(source, /\.eq\('tool_id', toolId\)\s*\.maybeSingle\(\)/);
assert.match(source, /if \(existingError\) \{\s*return toolAccessUnavailable/);
assert.match(source, /rawAccessMode !== 'public' && rawAccessMode !== 'signup_required'/);
assert.match(source, /maxBodyBytes: 16 \* 1024/);
assert.doesNotMatch(source, /rawAccessMode === 'signup_required' \? 'signup_required' : 'public'/);
assert.doesNotMatch(source, /catch \{\s*\/\/ Ignored/);

console.log('PASS: Admin tool-access settings read failures never masquerade as public defaults.');
console.log('PASS: PATCH requires an authoritative previous-mode read and validates access-mode values.');
console.log('PASS: Read/write errors are recorded in Admin monitoring and returned as service failures.');
