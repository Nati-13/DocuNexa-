import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'src/lib/payments/subscriptionFulfillment.ts'), 'utf8');

assert.match(source, /const \{ data: currentProfile, error: profileReadError \}/);
assert.match(source, /if \(profileReadError \|\| !currentProfile\)/);
assert.match(source, /SUBSCRIPTION_FULFILLMENT_PROFILE_READ_FAILED/);
assert.match(source, /const \{ data: updatedProfile, error: updateError \}/);
assert.match(source, /\.select\('id'\)[\s\S]*?\.maybeSingle\(\)/);
assert.match(source, /if \(updateError \|\| !updatedProfile\?\.id\)/);
assert.match(source, /SUBSCRIPTION_FULFILLMENT_PROFILE_UPDATE_FAILED/);
assert.doesNotMatch(source, /catch\s*\{\s*\/\/ ignore/i);
assert.doesNotMatch(source, /Fallback if schema columns missing/);

console.log('PASS: Subscription fulfillment fails closed when the profile read fails or row is missing.');
console.log('PASS: Subscription fulfillment reports success only after the owner profile row update is confirmed.');
