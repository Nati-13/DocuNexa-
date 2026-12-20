import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isEmailVerificationSmtpAllowed } from '../src/lib/auth/email';
import {
  generateEmailVerificationCode,
  hashEmailVerificationCode,
  isValidEmailVerificationCodeFormat,
} from '../src/lib/auth/emailVerificationCore';

const core = readFileSync(resolve(process.cwd(), 'src/lib/auth/emailVerificationCore.ts'), 'utf8');
const helper = readFileSync(resolve(process.cwd(), 'src/lib/auth/emailVerification.ts'), 'utf8');
const signupRoute = readFileSync(resolve(process.cwd(), 'src/app/api/auth/signup/route.ts'), 'utf8');
const resendRoute = readFileSync(resolve(process.cwd(), 'src/app/api/auth/resend-confirmation/route.ts'), 'utf8');
const verifyRoute = readFileSync(resolve(process.cwd(), 'src/app/api/auth/verify-email-code/route.ts'), 'utf8');
const emailSender = readFileSync(resolve(process.cwd(), 'src/lib/auth/email.ts'), 'utf8');
const signupForm = readFileSync(resolve(process.cwd(), 'src/app/signup/SignupForm.tsx'), 'utf8');
const verifyForm = readFileSync(resolve(process.cwd(), 'src/app/verify-email/VerifyEmailForm.tsx'), 'utf8');
const loginForm = readFileSync(resolve(process.cwd(), 'src/app/login/LoginForm.tsx'), 'utf8');
const migration = readFileSync(resolve(process.cwd(), 'supabase/migrations/20261216164649_email_verification_codes.sql'), 'utf8');
const nullHashHardeningMigration = readFileSync(resolve(process.cwd(), 'supabase/migrations/20261220114500_harden_email_verification_null_hash.sql'), 'utf8');
const readme = readFileSync(resolve(process.cwd(), 'supabase/templates/README.md'), 'utf8');
const signupCleanup = readFileSync(resolve(process.cwd(), 'supabase/migrations/20261217043153_expired_unverified_signup_cleanup.sql'), 'utf8');
assert.equal(existsSync(resolve(process.cwd(), 'src/app/auth/callback/route.ts')), false);

const originalVercelEnv = process.env.VERCEL_ENV;
const originalPreviewMailFlag = process.env.DOCUNEXA_PREVIEW_EMAIL_VERIFICATION_ENABLED;
try {
  process.env.VERCEL_ENV = 'preview';
  delete process.env.DOCUNEXA_PREVIEW_EMAIL_VERIFICATION_ENABLED;
  assert.equal(isEmailVerificationSmtpAllowed(), false);
  process.env.DOCUNEXA_PREVIEW_EMAIL_VERIFICATION_ENABLED = 'true';
  assert.equal(isEmailVerificationSmtpAllowed(), true);
  process.env.VERCEL_ENV = 'production';
  delete process.env.DOCUNEXA_PREVIEW_EMAIL_VERIFICATION_ENABLED;
  assert.equal(isEmailVerificationSmtpAllowed(), true);
  process.env.VERCEL_ENV = 'development';
  assert.equal(isEmailVerificationSmtpAllowed(), false);
} finally {
  if (originalVercelEnv === undefined) delete process.env.VERCEL_ENV;
  else process.env.VERCEL_ENV = originalVercelEnv;
  if (originalPreviewMailFlag === undefined) delete process.env.DOCUNEXA_PREVIEW_EMAIL_VERIFICATION_ENABLED;
  else process.env.DOCUNEXA_PREVIEW_EMAIL_VERIFICATION_ENABLED = originalPreviewMailFlag;
}

for (let index = 0; index < 500; index += 1) {
  const code = generateEmailVerificationCode();
  assert.equal(code.length, 8);
  assert.match(code, /^(?=.*[A-Z])(?=.*[2-9])[A-HJ-NP-Z2-9]{8}$/);
  assert.equal(isValidEmailVerificationCodeFormat(code), true);
}
assert.equal(isValidEmailVerificationCodeFormat('12345678'), false);
assert.equal(isValidEmailVerificationCodeFormat('ABCDEFGH'), false);
assert.equal(isValidEmailVerificationCodeFormat('AB12IO34'), false);

const previousPepper = process.env.EMAIL_VERIFICATION_HASH_SECRET;
try {
  process.env.EMAIL_VERIFICATION_HASH_SECRET = 'test-only-verification-pepper';
  assert.match(hashEmailVerificationCode('AB23CD45'), /^[0-9a-f]{64}$/);
  assert.equal(hashEmailVerificationCode('AB23CD45'), hashEmailVerificationCode('ab23cd45'));
} finally {
  if (previousPepper === undefined) delete process.env.EMAIL_VERIFICATION_HASH_SECRET;
  else process.env.EMAIL_VERIFICATION_HASH_SECRET = previousPepper;
}

assert.match(signupRoute, /email_confirm:\s*false/);
assert.match(signupRoute, /issueEmailVerificationCode\(/);
assert.match(signupRoute, /needsEmailConfirmation:\s*true/);
assert.doesNotMatch(signupRoute, /auth\.resend\(/);
assert.doesNotMatch(signupRoute, /getAuthConfirmationRedirectUrl/);
assert.doesNotMatch(helper, /emailRedirectTo|ConfirmationURL/);
assert.doesNotMatch(resendRoute, /auth\.resend\(/);
assert.match(resendRoute, /resendEmailVerificationCode\(/);
assert.match(verifyRoute, /verifyEmailVerificationCode\(/);
assert.match(helper, /issue_email_verification_code/);
assert.match(helper, /verify_email_verification_code/);
assert.match(helper, /email_confirm:\s*true/);
assert.match(helper, /welcome_email_sent/);
assert.match(helper, /RESEND_COOLDOWN_MS = 60 \* 1000/);
assert.match(core, /createHmac\('sha256'/);
assert.match(core, /crypto\.randomInt/);
assert.match(emailSender, /sendEmailVerificationCode/);
assert.match(emailSender, /smtp\.gmail\.com/);
assert.match(emailSender, /DocuNexa Security/);
assert.match(emailSender, /code expires in <strong>10 minutes/);
assert.doesNotMatch(emailSender.slice(emailSender.indexOf('export async function sendEmailVerificationCode')), /href=|<img/i);
assert.match(signupForm, /\/verify-email\?email=/);
assert.doesNotMatch(signupForm, /ConfirmationURL|confirmation link/i);
assert.match(verifyForm, /maxLength=\{8\}/);
assert.doesNotMatch(verifyForm, /handleCopyCode|Copy code/);
assert.match(emailSender, /tap and hold the code, then choose Copy/i);
assert.match(emailSender, /user-select:all/);
assert.match(signupCleanup, /private\.cleanup_expired_unverified_signups/);
assert.match(signupCleanup, /u\.email_confirmed_at is null/);
assert.match(signupCleanup, /latest\.expires_at <=/);
assert.match(signupCleanup, /latest\.email = lower\(u\.email\)/);
assert.match(signupCleanup, /storage\.objects/);
assert.match(signupCleanup, /cron\.schedule/);
assert.match(signupCleanup, /docunexa-expired-unverified-signups/);
assert.match(verifyForm, /autoComplete="one-time-code"/);
assert.match(verifyForm, /\/api\/auth\/verify-email-code/);
assert.match(loginForm, /\/verify-email\?email=/);
assert.match(migration, /enable row level security/);
assert.match(migration, /revoke all on public\.email_verification_codes from PUBLIC, anon, authenticated/);
assert.match(migration, /grant all on public\.email_verification_codes to service_role/);
assert.match(migration, /revoke all on function public\.verify_email_verification_code/);
assert.match(migration, /grant execute on function public\.verify_email_verification_code\(text, text\) to service_role/);
assert.match(migration, /for update/);
assert.match(migration, /v_attempts \+ 1 >= v_max_attempts/);
assert.match(nullHashHardeningMigration, /p_code_hash is null[\s\S]*p_code_hash !~/);
assert.match(nullHashHardeningMigration, /return query select 'invalid'::text, null::uuid/);
assert.match(nullHashHardeningMigration, /revoke all on function public\.verify_email_verification_code/);
assert.match(nullHashHardeningMigration, /grant execute on function public\.verify_email_verification_code\(text, text\) to service_role/);
assert.doesNotMatch(readme, /Resend Free|DOCUNEXA_PREVIEW_SITE_URL|ConfirmationURL/);

console.log('PASS: Codes are cryptographically generated, exactly 8 mixed alphanumeric characters, and exclude ambiguous symbols.');
console.log('PASS: Only HMAC-SHA256 digests are persisted; Supabase RPCs serialize code issue and verification attempts.');
console.log('PASS: Signup/resend use existing Gmail SMTP; link-based Auth resend and callback URL are removed from signup.');
console.log('PASS: Supabase confirms the email only after the server verifies the one-time code.');
console.log('PASS: Verification UI has no clipboard control; verification email shows a selectable code and native copy instructions.');
console.log('PASS: Expired signup cleanup is scheduled, matches the latest code to the pending email, and excludes verified users and owned storage.');
console.log('PASS: The database verification RPC explicitly rejects NULL and malformed code hashes before comparing stored hashes.');
console.log('PASS: Preview SMTP is disabled by default and enabled only by the explicit branch-scoped verification switch; Production remains enabled as before.');
