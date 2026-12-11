import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const runner = readFileSync(resolve(process.cwd(), 'scripts/run-tests.mjs'), 'utf8');
const registerLoader = readFileSync(resolve(process.cwd(), 'scripts/register-test-server-only-loader.mjs'), 'utf8');
const resolveLoader = readFileSync(resolve(process.cwd(), 'scripts/server-only-empty-loader.mjs'), 'utf8');
const serverModule = readFileSync(resolve(process.cwd(), 'src/lib/supabase/server.ts'), 'utf8');

assert.match(runner, /--import[\s\S]*register-test-server-only-loader\.mjs/);
assert.match(runner, /const testOnlyLoader = '\.\/scripts\/register-test-server-only-loader\.mjs';/);
assert.match(runner, /const tsxCli = '\.\/node_modules\/tsx\/dist\/cli\.mjs';/);
assert.match(registerLoader, /register\(new URL\('\.\/server-only-empty-loader\.mjs', import\.meta\.url\)/);
assert.match(resolveLoader, /specifier === 'server-only'/);
assert.match(resolveLoader, /shortCircuit: true/);
assert.match(serverModule, /^import ['"]server-only['"];/);
assert.match(serverModule, /if \(typeof window !== 'undefined'\)/);
assert.match(serverModule, /process\.env\.SUPABASE_SECRET_KEY/);

console.log('PASS: Offline Node test runner resolves the Next.js server-only marker only through a test-local loader.');
console.log('PASS: Production source retains its server-only marker and runtime browser guard.');
