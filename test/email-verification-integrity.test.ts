import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getAuthConfirmationRedirectUrl } from '../src/lib/auth/emailConfirmation';
const confirmationTemplate = readFileSync(
  resolve(process.cwd(), 'supabase/templates/confirmation.html'),
  'utf8',
);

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
const callbackRoute = readFileSync(
  resolve(process.cwd(), 'src/app/auth/callback/route.ts'),
  'utf8',
);
assert.ok(
  callbackRoute.indexOf('exchangeCodeForSession(code)') <
  callbackRoute.indexOf('sendWelcomeEmail({ to: data.user.email })'),
);
assert.match(callbackRoute, /process\.env\.VERCEL_ENV === 'production'/);
assert.match(callbackRoute, /welcome_email_sent/);

assert.match(signupForm, /confirmationPending/);
assert.match(signupForm, /data\.needsEmailConfirmation === true/);
assert.match(signupForm, /Resend confirmation email/);
assert.match(signupForm, /Go to login/);
assert.match(helperSource, /NEXT_PUBLIC_SITE_URL/);
assert.match(helperSource, /allowedOrigins\.has\(parsedOrigin\)/);
assert.match(helperSource, /process\.env\.DOCUNEXA_PREVIEW_SITE_URL/);
assert.match(helperSource, /endsWith\('\.docunexa\.pro\.et'\)/);
assert.doesNotMatch(helperSource, /VERCEL_BRANCH_URL|VERCEL_URL/);
assert.equal(
  (confirmationTemplate.match(/href="{{ \.ConfirmationURL }}"/g) || []).length,
  1,
);
assert.doesNotMatch(confirmationTemplate, /href="{{ \.SiteURL }}/);
assert.match(confirmationTemplate, /Confirm your email/);
assert.match(confirmationTemplate, /#1f3a5f/);
assert.doesNotMatch(confirmationTemplate, /<img\\b/i);
assert.doesNotMatch(confirmationTemplate, /Every PDF tool|Explore all|Website|Privacy Policy|Telegram Support/i);
assert.doesNotMatch(confirmationTemplate, /{{ \.Email }}/);
assert.equal(
  (confirmationTemplate.match(/<a\\s/g) || []).length,
  1,
);


const originalNodeEnv = process.env.NODE_ENV;
const originalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;
const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;

const originalVercelEnv = process.env.VERCEL_ENV;
const originalVercelUrl = process.env.VERCEL_URL;
const originalVercelBranchUrl = process.env.VERCEL_BRANCH_URL;
const originalPreviewSiteUrl = process.env.DOCUNEXA_PREVIEW_SITE_URL;

try {
  process.env.NODE_ENV = 'production';
  process.env.VERCEL_ENV = 'preview';
  process.env.VERCEL_URL = 'docunexa-preview-test.vercel.app';
  process.env.VERCEL_BRANCH_URL = 'docunexa-git-release-preview.vercel.app';
  process.env.NEXT_PUBLIC_SITE_URL = 'https://docunexa.pro.et';
  process.env.DOCUNEXA_PREVIEW_SITE_URL = 'https://staging.docunexa.pro.et';
  delete process.env.NEXT_PUBLIC_APP_URL;

  const previewRequest = new Request('https://docunexa-preview-test.vercel.app/api/auth/signup', {
    headers: { origin: 'https://docunexa-preview-test.vercel.app' },
  });
  assert.equal(
    getAuthConfirmationRedirectUrl(previewRequest),
    'https://staging.docunexa.pro.et/auth/callback?next=%2Flogin%3Fconfirmed%3Dtrue',
  );

  const spoofedProductionOriginRequest = new Request('https://attacker.example/api/auth/signup', {
    headers: { origin: 'https://docunexa.pro.et' },
  });
  assert.equal(
    getAuthConfirmationRedirectUrl(spoofedProductionOriginRequest),
    'https://staging.docunexa.pro.et/auth/callback?next=%2Flogin%3Fconfirmed%3Dtrue',
  );

  // Fail closed until an externally reachable, non-Production Preview domain exists.
  delete process.env.DOCUNEXA_PREVIEW_SITE_URL;
  assert.throws(
    () => getAuthConfirmationRedirectUrl(previewRequest),
    /public Staging custom domain must be configured/,
  );
  process.env.DOCUNEXA_PREVIEW_SITE_URL = 'https://staging.docunexa.pro.et';

  // Even when signup starts on the immutable deployment URL, confirmation stays
  // on the stable branch alias so the email remains valid after a new deploy.
  process.env.VERCEL_ENV = 'production';
  process.env.VERCEL_URL = 'docunexa-production-test.vercel.app';
  const productionRequest = new Request('https://docunexa.pro.et/api/auth/signup', {
    headers: { origin: 'https://docunexa.pro.et' },
  });
  assert.equal(
    getAuthConfirmationRedirectUrl(productionRequest),
    'https://docunexa.pro.et/auth/callback?next=%2Flogin%3Fconfirmed%3Dtrue',
  );

  process.env.NODE_ENV = 'development';
  process.env.VERCEL_ENV = 'development';
  delete process.env.VERCEL_URL;
  delete process.env.VERCEL_BRANCH_URL;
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
  if (originalVercelEnv === undefined) delete process.env.VERCEL_ENV;
  else process.env.VERCEL_ENV = originalVercelEnv;
  if (originalVercelUrl === undefined) delete process.env.VERCEL_URL;
  else process.env.VERCEL_URL = originalVercelUrl;
  if (originalVercelBranchUrl === undefined) delete process.env.VERCEL_BRANCH_URL;
  else process.env.VERCEL_BRANCH_URL = originalVercelBranchUrl;
  if (originalPreviewSiteUrl === undefined) delete process.env.DOCUNEXA_PREVIEW_SITE_URL;
  else process.env.DOCUNEXA_PREVIEW_SITE_URL = originalPreviewSiteUrl;
}

console.log('PASS: Signup creates unconfirmed accounts and does not establish a session.');
console.log('PASS: Initial signup and resend use the same safe callback URL.');
console.log('PASS: Preview confirmations use the public Staging custom domain, fail closed without it, and never target Production or SSO-protected Vercel hosts.');
console.log('PASS: The welcome email is deferred until successful confirmation and remains Production-only.');
console.log('PASS: Signup UI holds users at the verification step and supports resend.');
console.log('PASS: Confirmation email is concise, branded, and contains only one confirmation action.');
