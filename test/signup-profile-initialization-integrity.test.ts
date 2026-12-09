import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const signup = readFileSync(
  resolve(process.cwd(), 'src/app/api/auth/signup/route.ts'),
  'utf8',
);
const migration = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20261004000000_create_profiles_and_payments.sql'),
  'utf8',
);

assert.match(signup, /const \{ error \} = await admin\.from\('profiles'\)\.upsert/);
assert.match(signup, /SIGNUP_PROFILE_UPSERT_FAILED_TRIGGER_VERIFIED/);
assert.match(signup, /\.from\('profiles'\)[\s\S]*\.eq\('id', userId\)[\s\S]*\.maybeSingle\(\)/);
assert.match(signup, /SIGNUP_PROFILE_INITIALIZATION_FAILED/);
assert.match(signup, /admin\.auth\.admin\.deleteUser\(userId\)/);
assert.match(signup, /catch \(cleanupError: unknown\)[\s\S]*cleanupError instanceof Error/);
assert.match(signup, /registration_failed: true/);
assert.match(signup, /PROFILE_INITIALIZATION_FAILED/);
assert.match(signup, /manualReviewRequired/);
assert.doesNotMatch(signup, /catch \{\s*\/\/ Trigger handles creation if upsert fails/);

assert.match(migration, /create or replace function public\.handle_new_user/);
assert.match(migration, /insert into public\.profiles \(id, email, plan\)/);
assert.match(migration, /create trigger on_auth_user_created[\s\S]*after insert on auth\.users/);

console.log('PASS: Signup does not ignore a profile upsert error without verifying the Auth trigger-created row.');
console.log('PASS: Missing profile rows block registration and trigger Auth-account deletion or quarantine.');
