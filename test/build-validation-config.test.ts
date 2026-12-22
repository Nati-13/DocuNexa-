import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const configPath = path.join(process.cwd(), 'next.config.ts');
const config = fs.readFileSync(configPath, 'utf8');

assert.doesNotMatch(
  config,
  /ignoreBuildErrors\s*:\s*true/,
  'Production/Preview builds must not ignore TypeScript errors'
);
assert.doesNotMatch(
  config,
  /ignoreDuringBuilds\s*:\s*true/,
  'Production/Preview builds must not ignore ESLint errors'
);

console.log('PASS: Next.js builds enforce TypeScript and ESLint validation.');
