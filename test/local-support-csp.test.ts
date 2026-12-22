import assert from 'node:assert/strict';
import { buildContentSecurityPolicy } from '../src/lib/security/csp';

const csp = buildContentSecurityPolicy('https://staging.example.supabase.co');
for (const host of [
  'https://huggingface.co',
  'https://cas-server.xethub.hf.co',
  'https://cas-server.xethub-eu.hf.co',
  'https://transfer.xethub.hf.co',
  'https://raw.githubusercontent.com',
]) {
  assert.equal(csp.includes(host), false, 'Browser CSP must not permit model artifact downloads: ' + host);
}
assert.equal(csp.includes("'wasm-unsafe-eval'"), false);
assert.equal(csp.includes("worker-src 'self' blob:"), true);
assert.equal(csp.includes('https://api.groq.com'), false, 'Inference remains server-to-server.');

console.log('[support-api-csp] Browser no longer downloads model artifacts or requires WebGPU WASM eval.');
console.log('[support-api-csp] API provider credentials and requests remain server-side.');
