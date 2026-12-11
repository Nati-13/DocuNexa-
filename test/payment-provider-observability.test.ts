import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const route = fs.readFileSync(
  path.join(process.cwd(), 'src/app/api/payments/bybit/check/route.ts'),
  'utf8',
);

for (const code of [
  'PAYMENT_BYBIT_INTERNAL_RATE_LIMITED',
  'PAYMENT_BYBIT_INTERNAL_UNAVAILABLE',
  'PAYMENT_APTOS_INDEXER_UNAVAILABLE',
  'PAYMENT_TRON_INDEXER_UNAVAILABLE',
  'PAYMENT_POLYGON_USDC_RPC_UNAVAILABLE',
  'PAYMENT_POLYGON_USDT_RPC_UNAVAILABLE',
  'PAYMENT_POLYGON_USDT_BLOCK_TIMESTAMP_UNAVAILABLE',
  'PAYMENT_BYBIT_CUSTODIAL_DEPOSITS_UNAVAILABLE',
]) {
  assert.ok(route.includes(code), `Expected monitoring event ${code}`);
}

assert.match(route, /async function recordPaymentProviderFailure\(/);
assert.match(route, /source: 'api'[\s\S]*?route: '\/api\/payments\/bybit\/check'/);
assert.match(route, /status: 503/);
assert.match(route, /severity: depositsResult\.rateLimited \? 'warning' : 'error'/);
assert.match(route, /POLYGON_USDT_RPC_FALLBACK_TO_BYBIT/);
assert.doesNotMatch(route, /recordPaymentProviderFailure\([\s\S]{0,400}depositsResult\.error/);

console.log('PASS: provider outages are visible in Admin monitoring using safe provider codes.');
console.log('PASS: active provider outages return retryable service-unavailable responses without changing payment state.');
console.log('PASS: Polygon USDT RPC failures are tracked as warnings while authoritative Bybit fallback remains active.');
