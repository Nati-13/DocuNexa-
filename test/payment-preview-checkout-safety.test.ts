import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isPaymentCheckoutAllowed } from '../src/lib/payments/cryptoConfig';

assert.equal(
  isPaymentCheckoutAllowed({ VERCEL_ENV: 'preview' }),
  false,
  'All Vercel Preview deployments must reject paid checkout because they use Staging data.',
);
assert.equal(
  isPaymentCheckoutAllowed({ DOCUNEXA_PUBLIC_BETA_MODE: 'true', CONTEXT: 'production' }),
  false,
  'The public Netlify Beta must reject checkout even though Netlify labels its main deploy production.',
);
assert.equal(
  isPaymentCheckoutAllowed({ VERCEL_ENV: 'production' }),
  true,
  'This Preview-only guard must not disable the Production checkout environment.',
);
assert.equal(
  isPaymentCheckoutAllowed({ VERCEL_ENV: 'development' }),
  true,
  'Local development and isolated offline payment tests keep their existing behavior.',
);
assert.equal(
  isPaymentCheckoutAllowed({}),
  true,
  'An unspecified local environment does not silently disable the developer test path.',
);

const route = readFileSync(
  resolve(process.cwd(), 'src/app/api/payments/create-order/route.ts'),
  'utf8',
);
const apiGate = route.indexOf('if (!isPaymentCheckoutAllowed())');
const userProfileLookup = route.indexOf('const profile = await getCurrentProfile()');
assert.ok(apiGate >= 0, 'The payment-order API must enforce the Preview checkout guard.');
assert.ok(userProfileLookup > apiGate, 'The Preview payment guard must run before profile lookup or any order processing.');
assert.match(route, /CHECKOUT_DISABLED_IN_PREVIEW/);
assert.match(route, /Do not send cryptocurrency to a test environment/);

const legacyRoute = readFileSync(
  resolve(process.cwd(), 'src/app/api/payments/create/route.ts'),
  'utf8',
);
assert.match(legacyRoute, /\.\.\/create-order\/route/,
  'The legacy create endpoint must re-export the guarded create-order handler.');

console.log('PASS: Vercel Preview cannot create paid checkout orders.');
console.log('PASS: Production and isolated local/offline test behavior remain unchanged.');
console.log('PASS: The guard runs before authentication-dependent order processing and covers the legacy create route.');
