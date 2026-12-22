import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const server = read('src/lib/supabase/server.ts');
const client = read('src/lib/supabase/client.ts');

assert.match(server, /^import ['"]server-only['"];/);
assert.match(server, /if \(typeof window !== 'undefined'\)/);
assert.match(server, /NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY/);
assert.match(server, /NEXT_PUBLIC_SUPABASE_SECRET_KEY/);
assert.match(server, /const serviceKey =\s*process\.env\.SUPABASE_SECRET_KEY\s*\|\|\s*process\.env\.SUPABASE_SERVICE_ROLE_KEY/);
assert.match(server, /classifySupabaseKey\(serviceKey\) !== 'secret'/);

assert.match(client, /NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY/);
assert.match(client, /NEXT_PUBLIC_SUPABASE_ANON_KEY/);
assert.match(client, /classifySupabaseKey\(key\) !== 'public'/);
assert.doesNotMatch(client, /SUPABASE_SERVICE_ROLE_KEY|SUPABASE_SECRET_KEY|NEXT_PUBLIC_SUPABASE_ADMIN_KEY/);

console.log('PASS: privileged Supabase server module is marked server-only and refuses browser execution.');
console.log('PASS: browser client can only initialize with public publishable/anon keys.');
console.log('PASS: privileged keys are read only inside the server client factory.');
