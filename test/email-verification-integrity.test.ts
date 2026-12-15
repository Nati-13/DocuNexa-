import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getAuthConfirmationRedirectUrl } from '../src/lib/auth/emailConfirmation';

const signupRoute = readFileSync(
  resolve(process.cwd(), 'src/app/api/auth/signup/route.ts'),
  'utf8',
);
const resendRoute = readFileSync(
  resolve(process.cwd(), 'src/app/api/auth/resend-confirmation/route.ts'),
  'utf8',
);
const signupForm = readFileSync(
  resolve(process.cwd(), 'src/app/signup/SignupForm.tsx'),
  'utf8',
);
const helperSource = readFileSync(
  resolve(process.cwd(), 'src/lib/auth/emailConfirmation.ts'),
  'utf8',
);

assert.match(signupRoute, /email_confirm:\s*false/);
assert.match(signupRoute, /auth\.resend\(\s*\{\s*type:\s*'signup'/);
assert.match(signupRoute, /needsEmailConfirmation:\s*true/);
assert.match(signupRoute, /confirmationEmailSent/);
assert.doesNotMatch(signupRoute, /signInWithPassword/);
assert.doesNotMatch(signupRoute, /sendWelcomeEmail/);
assert.match(signupRoute, /getAuthConfirmationRedirectUrl\(req\)/);

assert.match(resendRoute, /auth\.resend\(\s*\{\s*type:\s*'signup'/);
assert.match(resendRoute, /getAuthConfirmationRedirectUrl\(req\)/);
assert.match(signupForm, /confirmationPending/);
assert.match(signupForm, /data\.needsEmailConfirmation === true/);
assert.match(signupForm, /Resend confirmation email/);
assert.match(signupForm, /Go to login/);
assert.match(helperSource, /NEXT_PUBLIC_SITE_URL/);
assert.match(helperSource, /allowedOrigins\.has\(parsedOrigin\)/);

const originalNodeEnv = process.env.NODE_ENV;
const originalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;
const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;

try {
  process.env.NODE_ENV = 'production';
  process.env.NEXT_PUBLIC_SITE_URL = 'https://docunexa.pro.et';
  delete process.env.NEXT_PUBLIC_APP_URL;

  const allowedOriginRequest = new Request('https://docunexa.pro.et/api/auth/signup', {
    headers: { origin: 'https://docunexa.pro.et' },
  });
  assert.equal(
    getAuthConfirmationRedirectUrl(allowedOriginRequest),
    'https://docunexa.pro.et/auth/callback?next=%2Flogin%3Fconfirmed%3Dtrue',
  );

  const untrustedOriginRequest = new Request('https://attacker.example/api/auth/signup', {
    headers: { origin: 'https://attacker.example' },
  });
  assert.equal(
    getAuthConfirmationRedirectUrl(untrustedOriginRequest),
    'https://docunexa.pro.et/auth/callback?next=%2Flogin%3Fconfirmed%3Dtrue',
  );

  process.env.NODE_ENV = 'development';
  const localRequest = new Request('http://localhost:3000/api/auth/signup', {
    headers: { origin: 'http://localhost:3000' },
  });
  assert.equal(
    getAuthConfirmationRedirectUrl(localRequest),
    'http://localhost:3000/auth/callback?next=%2Flogin%3Fconfirmed%3Dtrue',
  );
} finally {
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
  if (originalSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
  else process.env.NEXT_PUBLIC_SITE_URL = originalSiteUrl;
  if (originalAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
  else process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
}

console.log('PASS: Signup creates unconfirmed accounts and does not establish a session.');
console.log('PASS: Initial signup and resend use the same safe callback URL.');
console.log('PASS: Confirmation redirects reject untrusted origins and preserve the local-dev callback.');
console.log('PASS: Signup UI holds users at the verification step and supports resend.');
