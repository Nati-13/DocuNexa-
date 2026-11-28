import assert from 'node:assert/strict';
process.env.DOCUNEXA_TEST_ENV = 'true';
process.env.DOCUNEXA_AI_ENABLED = 'true';
delete process.env.DOCUNEXA_KILL_SWITCH_AI;

import { AiGateway } from '../src/lib/ai/gateway';
import { CloudflareProviderAdapter } from '../src/lib/ai/providers/cloudflareAdapter';
import {
  AiAuthenticationError,
  AiInvalidInputError,
  AiRateLimitError,
} from '../src/lib/ai/types';

const MODEL = '@cf/zai-org/glm-4.7-flash';

function makeAdapter() {
  return new CloudflareProviderAdapter({
    accountId: 'a'.repeat(32),
    apiToken: 'synthetic-cloudflare-test-token-123456',
    timeoutMs: 1000,
  });
}

async function withFetch(
  replacement: typeof fetch,
  run: () => Promise<void>
): Promise<void> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = replacement;
  try {
    await run();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

async function main() {
  console.log('CLOUDFLARE WORKERS AI PROVIDER TESTS');

  const unconfigured = new CloudflareProviderAdapter({ accountId: '', apiToken: '' });
  assert.equal(unconfigured.isConfigured(), false, 'Missing credentials must fail closed');
  assert.equal(unconfigured.getHealth(), 'UNHEALTHY');

  const adapter = makeAdapter();
  assert.equal(adapter.isConfigured(), true);
  assert.equal(adapter.defaultModel, MODEL);
  assert.ok(adapter.calculateCost(1000, 400) > 0, 'Ledger cost estimate must be non-zero');
  assert.throws(
    () => adapter.calculateCost(100, 100, '@cf/moonshotai/kimi-k2.6'),
    /not approved/,
    'Unapproved models must be rejected before billing'
  );

  await withFetch(async (input, init) => {
    assert.equal(String(input), `https://api.cloudflare.com/client/v4/accounts/${'a'.repeat(32)}/ai/v1/chat/completions`);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('authorization'), 'Bearer synthetic-cloudflare-test-token-123456');
    const payload = JSON.parse(String(init?.body));
    assert.equal(payload.model, MODEL);
    assert.equal(payload.max_completion_tokens, 300);
    assert.equal(payload.store, false);
    assert.equal(payload.temperature, 0.1);

    return Response.json({
      id: 'synthetic-response',
      choices: [{ message: { role: 'assistant', content: 'Use /tools/split-pdf to split a file.' } }],
      usage: { prompt_tokens: 1200, completion_tokens: 24, total_tokens: 1224 },
    });
  } as typeof fetch, async () => {
    const result = await adapter.executeChat({
      requestId: 'req_cloudflare_success',
      messages: [{ role: 'user', content: 'How do I split a PDF?' }],
      maxTokens: 300,
      temperature: 0.1,
    });

    assert.equal(result.providerId, 'cloudflare');
    assert.equal(result.model, MODEL);
    assert.equal(result.content, 'Use /tools/split-pdf to split a file.');
    assert.equal(result.usage.promptTokens, 1200);
    assert.equal(result.usage.completionTokens, 24);
    assert.ok(result.usage.estimatedCostUsd > 0);
    assert.equal(result.fallbackOccurred, false);
  });

  await withFetch(async () => new Response(
    JSON.stringify({ errors: [{ code: 3036, message: 'Account limited' }] }),
    { status: 429, headers: { 'Content-Type': 'application/json' } }
  ) as typeof fetch, async () => {
    await assert.rejects(
      () => adapter.executeChat({
        requestId: 'req_cloudflare_limited',
        messages: [{ role: 'user', content: 'Hello' }],
      }),
      AiRateLimitError
    );
  });

  await withFetch(async () => new Response(
    JSON.stringify({ errors: [{ code: 10000, message: 'Authentication failed' }] }),
    { status: 401, headers: { 'Content-Type': 'application/json' } }
  ) as typeof fetch, async () => {
    await assert.rejects(
      () => adapter.executeChat({
        requestId: 'req_cloudflare_auth',
        messages: [{ role: 'user', content: 'Hello' }],
      }),
      AiAuthenticationError
    );
  });

  await assert.rejects(
    () => adapter.executeChat({
      requestId: 'req_cloudflare_model_override',
      messages: [{ role: 'user', content: 'Hello' }],
      model: '@cf/moonshotai/kimi-k2.6',
    }),
    AiInvalidInputError
  );

  const originalProvider = process.env.DOCUNEXA_AI_PROVIDER;
  process.env.DOCUNEXA_AI_PROVIDER = 'cloudflare';
  try {
    const gateway = new AiGateway();
    assert.equal(gateway.primaryProvider.id, 'cloudflare', 'Gateway must select Cloudflare only when explicitly configured');
  } finally {
    if (originalProvider === undefined) delete process.env.DOCUNEXA_AI_PROVIDER;
    else process.env.DOCUNEXA_AI_PROVIDER = originalProvider;
  }

  // Free-plan quota exhaustion must not fall through to a configured secondary provider.
  const secondary = new (await import('../src/lib/ai/providers/mockAdapter')).MockProviderAdapter(
    'Potentially paid secondary',
    { mode: 'success' }
  );
  let cancelled = false;
  const fakeLedger = {
    reserve: async () => ({ reservationId: 'synthetic-free-reservation' }),
    cancel: async () => { cancelled = true; },
    settle: async () => { throw new Error('Free quota failure must not settle'); },
  } as any;
  const quotaGateway = new AiGateway({
    primaryProvider: adapter,
    secondaryProvider: secondary,
    usageLedger: fakeLedger,
  });
  await withFetch(async () => new Response(
    JSON.stringify({ errors: [{ code: 3036, message: 'You have used up your daily free allocation' }] }),
    { status: 429, headers: { 'Content-Type': 'application/json' } }
  ) as typeof fetch, async () => {
    await assert.rejects(
      () => quotaGateway.executeChat({
        requestId: 'req_cloudflare_no_paid_fallback',
        messages: [{ role: 'user', content: 'Hello' }],
      }),
      AiRateLimitError
    );
  });
  assert.equal(secondary.callCount, 0, 'Cloudflare Free quota exhaustion must never invoke a secondary provider');
  assert.equal(cancelled, true, 'The reserved usage must be cancelled after free quota exhaustion');

    console.log('PASS: Cloudflare adapter fail-closed config, fixed model, cost, API payload, auth, quota, and gateway selection');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
