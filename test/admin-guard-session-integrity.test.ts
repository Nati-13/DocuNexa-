import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const auth = readFileSync(resolve(process.cwd(), 'src/lib/admin/auth.ts'), 'utf8');
const layout = readFileSync(resolve(process.cwd(), 'src/app/admin/layout.tsx'), 'utf8');

assert.match(auth, /createServerSupabaseClient\(\)/);
assert.match(auth, /export function isAuthSessionMissingError/);
assert.match(auth, /error && isAuthSessionMissingError\(error\) && !data\?\.user/);
assert.match(layout, /error && isAuthSessionMissingError\(error\) && !data\?\.user/);
assert.match(auth, /ADMIN_SESSION_VERIFICATION_FAILED/);
assert.match(auth, /ADMIN_PROFILE_RESOLUTION_FAILED/);
assert.match(auth, /if \(!user\)[\s\S]*statusCode = 401/);
assert.match(auth, /if \(!profile\)[\s\S]*statusCode = 503/);
assert.match(auth, /statusCode = 503/);
assert.match(auth, /const membership = await getAdminMembership\(profile\.id\)/);
assert.match(auth, /export async function requireAdminPermission/);
assert.match(auth, /export async function requireOwner/);
assert.match(auth, /membership\.is_active !== true/);

assert.match(layout, /createServerSupabaseClient\(\)/);
assert.match(layout, /from ['"]@\/lib\/admin\/auth['"]/);
assert.match(layout, /if \(!sessionUser\)[\s\S]*redirect\('\/login\?redirect=\/admin'\)/);
assert.match(layout, /AdminAccessUnavailable message="Account permissions could not be loaded\."/);
assert.match(layout, /Administrator verification temporarily unavailable/);
assert.match(layout, /getAdminMembership\(profile!\.id\)/);
assert.doesNotMatch(auth, /\n\s*\}\s*\n\s*\}\s*else\s*\{/);
assert.doesNotMatch(layout, /\n\s*\}\s*\n\s*\}\s*else\s*\{/);
assert.doesNotMatch(layout, /<a href="\//);
assert.match(layout, /<Link href="\/admin"/);
assert.match(layout, /<Link href="\/"(?:\s|>)/);
assert.doesNotMatch(layout, /if \(!profile\) \{\s*redirect\('\/login\?redirect=\/admin'\)/);

console.log('PASS: Admin API guard distinguishes a genuine guest from profile/session service outages.');
console.log('PASS: Admin layout no longer redirects authenticated users to login when profile reads fail.');
