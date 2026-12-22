import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isDocuNexaPublicBetaMode } from '../src/lib/security/deploymentContext';

assert.equal(isDocuNexaPublicBetaMode({ DOCUNEXA_PUBLIC_BETA_MODE: 'true', CONTEXT: 'production' }), true);
assert.equal(isDocuNexaPublicBetaMode({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'release/phase8-integration-preview' }), true);
assert.equal(isDocuNexaPublicBetaMode({ VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'main' }), false);

const layout = readFileSync(resolve(process.cwd(), 'src/app/layout.tsx'), 'utf8');
assert.match(layout, /isDocuNexaPublicBetaMode\(\)/);
assert.match(layout, /Public Beta Preview/);
assert.match(layout, /accounts and data are separate from the live site/);
assert.match(layout, /Paid checkout is disabled; do not send cryptocurrency here/);
assert.match(layout, /https:\/\/docunexa\.pro\.et/);

console.log('PASS: Beta banner appears on the explicit Netlify Beta or exact Vercel release Preview only.');
console.log('PASS: Vercel Production does not activate the Beta notice.');
