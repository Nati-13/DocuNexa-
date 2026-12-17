import assert from 'node:assert/strict';
import { buildContentSecurityPolicy } from '../src/lib/security/csp';

const baseline = buildContentSecurityPolicy('https://staging.example.supabase.co', false);
for (const host of [
  'https://huggingface.co',
  'https://cas-server.xethub.hf.co',
  'https://transfer.xethub.hf.co',
  'https://raw.githubusercontent.com',
]) {
  assert.equal(baseline.includes(host), false, 'Production/default CSP must not allow ' + host);
}
assert.equal(baseline.includes("'wasm-unsafe-eval'"), false);

const localPreview = buildContentSecurityPolicy('https://staging.example.supabase.co', true);
for (const host of [
  'https://huggingface.co',
  'https://cas-server.xethub.hf.co',
  'https://cas-server.xethub-eu.hf.co',
  'https://transfer.xethub.hf.co',
  'https://transfer.xethub-eu.hf.co',
  'https://us.aws.cdn.hf.co',
  'https://us.gcp.cdn.hf.co',
  'https://cdn-lfs-us-1.hf.co',
  'https://cdn-lfs-eu-1.hf.co',
  'https://raw.githubusercontent.com',
]) {
  assert.equal(localPreview.includes(host), true, 'Preview CSP must allow ' + host);
}
assert.equal(localPreview.includes("'wasm-unsafe-eval'"), true);
assert.equal(localPreview.includes("worker-src 'self' blob:"), true);

console.log('[local-support-csp] Preview download/worker/WASM sources are scoped correctly.');
console.log('[local-support-csp] Default/Production CSP contains no model download origins.');
