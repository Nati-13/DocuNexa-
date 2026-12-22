import assert from 'node:assert/strict';
import { isDocuNexaPublicBetaMode } from '../src/lib/security/deploymentContext';
import { isPaymentCheckoutAllowed } from '../src/lib/payments/cryptoConfig';

assert.equal(isDocuNexaPublicBetaMode({ DOCUNEXA_PUBLIC_BETA_MODE: 'true', CONTEXT: 'production' }), true);
assert.equal(isDocuNexaPublicBetaMode({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'release/phase8-integration-preview' }), true);
assert.equal(isDocuNexaPublicBetaMode({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'another-preview-branch' }), false);
assert.equal(isDocuNexaPublicBetaMode({ VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'main' }), false);
assert.equal(isPaymentCheckoutAllowed({ DOCUNEXA_PUBLIC_BETA_MODE: 'true', CONTEXT: 'production' }), false);
assert.equal(isPaymentCheckoutAllowed({ VERCEL_ENV: 'preview' }), false);
assert.equal(isPaymentCheckoutAllowed({ VERCEL_ENV: 'production' }), true);
console.log('PASS: Beta deployment detection is provider-neutral; paid checkout stays disabled on Beta.');
