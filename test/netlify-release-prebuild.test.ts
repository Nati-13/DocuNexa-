import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8'));
const script = readFileSync(resolve(process.cwd(), 'scripts/netlify-release-prebuild.mjs'), 'utf8');
const config = readFileSync(resolve(process.cwd(), 'netlify.toml'), 'utf8');
const gitignore = readFileSync(resolve(process.cwd(), '.gitignore'), 'utf8');

assert.equal(pkg.scripts.prebuild, 'node scripts/netlify-release-prebuild.mjs');
assert.match(script, /process\.env\.NETLIFY === 'true'/);
assert.match(script, /process\.env\.DOCUNEXA_PUBLIC_BETA_MODE === 'true'/);
assert.match(script, /process\.env\.CONTEXT === 'production'/);
assert.match(script, /process\.env\.BRANCH === betaBranch/);
assert.match(script, /process\.env\.VERCEL === '1'/);
assert.match(script, /process\.env\.VERCEL_ENV === 'preview'/);
assert.match(script, /process\.env\.VERCEL_GIT_COMMIT_REF === betaBranch/);
assert.match(script, /scripts\/run-tests\.mjs/);
assert.match(script, /audit', '--json'/);
assert.match(script, /audit', '--omit=dev', '--json'/);
assert.match(script, /summary\.total > 0/);
assert.match(config, /command = "npm run build"/);
assert.match(config, /publish = "\.next"/);
assert.match(config, /NODE_VERSION = "24"/);
assert.match(gitignore, /^\.netlify\/$/m);
console.log('PASS: the exact Netlify Beta or Vercel release Preview runs offline regression and security gates before publication.');
