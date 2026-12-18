import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const layout = readFileSync(resolve(process.cwd(), 'src/app/layout.tsx'), 'utf8');

assert.match(
  layout,
  /process\.env\.VERCEL_ENV === 'preview'[\s\S]*?process\.env\.VERCEL_GIT_COMMIT_REF === 'release\/phase8-integration-preview'/,
  'The public Beta notice must appear only on the exact release Preview branch.',
);
assert.match(layout, /Public Beta Preview/);
assert.match(layout, /accounts and data are separate from the live site/);
assert.match(layout, /Paid checkout is disabled; do not send cryptocurrency here/);
assert.match(layout, /https:\/\/docunexa\.pro\.et/);

console.log('PASS: Public Beta visitors are told that Preview accounts/data are separate and paid checkout is disabled.');
console.log('PASS: The notice is restricted to the designated release Preview branch; Production is unaffected.');
