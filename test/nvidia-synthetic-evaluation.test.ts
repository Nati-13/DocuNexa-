import assert from 'node:assert/strict';
import {
  NVIDIA_SYNTHETIC_EVAL_BASE_URL,
  NVIDIA_SYNTHETIC_EVAL_MARKER,
  NVIDIA_SYNTHETIC_EVAL_MODEL,
  isNvidiaSyntheticEvaluationEnabled,
  runNvidiaSyntheticEvaluation,
} from '../src/lib/ai/nvidiaSyntheticEvaluation';

const enabledEnvironment: Record<string, string | undefined> = {
  VERCEL_ENV: 'preview',
  VERCEL_GIT_COMMIT_REF: 'release/phase8-integration-preview',
  DOCUNEXA_NVIDIA_SYNTHETIC_EVAL_ENABLED: 'true',
  DOCUNEXA_KILL_SWITCH_NVIDIA_SYNTHETIC_EVAL: 'false',
  NVIDIA_ALLOW_PROTOTYPE_ENDPOINT: 'true',
  NVIDIA_PROTOTYPE_ZERO_COST: 'true',
  NVIDIA_API_KEY: 'synthetic-nvidia-api-key',
  NVIDIA_API_BASE_URL: NVIDIA_SYNTHETIC_EVAL_BASE_URL,
  NVIDIA_MODEL: NVIDIA_SYNTHETIC_EVAL_MODEL,
};

async function run(): Promise<void> {
  assert.equal(isNvidiaSyntheticEvaluationEnabled(enabledEnvironment), true);
  assert.equal(isNvidiaSyntheticEvaluationEnabled({ ...enabledEnvironment, VERCEL_ENV: 'production' }), false);
  assert.equal(isNvidiaSyntheticEvaluationEnabled({ ...enabledEnvironment, VERCEL_ENV: 'development' }), false);
  assert.equal(isNvidiaSyntheticEvaluationEnabled({ ...enabledEnvironment, VERCEL_GIT_COMMIT_REF: 'main' }), false);
  assert.equal(isNvidiaSyntheticEvaluationEnabled({ ...enabledEnvironment, DOCUNEXA_NVIDIA_SYNTHETIC_EVAL_ENABLED: 'false' }), false);
  assert.equal(isNvidiaSyntheticEvaluationEnabled({ ...enabledEnvironment, DOCUNEXA_KILL_SWITCH_NVIDIA_SYNTHETIC_EVAL: 'true' }), false);
  assert.equal(isNvidiaSyntheticEvaluationEnabled({ ...enabledEnvironment, NVIDIA_ALLOW_PROTOTYPE_ENDPOINT: 'false' }), false);
  assert.equal(isNvidiaSyntheticEvaluationEnabled({ ...enabledEnvironment, NVIDIA_PROTOTYPE_ZERO_COST: 'false' }), false);

  let requests = 0;
  let capturedUrl = '';
  let capturedPayload: any = null;
  const mockFetch: typeof fetch = async (input, init) => {
    requests += 1;
    capturedUrl = String(input);
    capturedPayload = JSON.parse(String(init?.body || '{}'));
    return new Response(JSON.stringify({
      choices: [{
        message: {
          role: 'assistant',
          content: NVIDIA_SYNTHETIC_EVAL_MARKER,
        },
      }],
      usage: { prompt_tokens: 31, completion_tokens: 9, total_tokens: 40 },
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const result = await runNvidiaSyntheticEvaluation(enabledEnvironment, mockFetch);
  assert.equal(requests, 1);
  assert.equal(capturedUrl, `${NVIDIA_SYNTHETIC_EVAL_BASE_URL}/chat/completions`);
  assert.equal(capturedPayload.model, NVIDIA_SYNTHETIC_EVAL_MODEL);
  assert.equal(capturedPayload.max_tokens, 64);
  assert.equal(capturedPayload.messages.length, 2);
  assert.ok(capturedPayload.messages.every((message: any) => message.content.includes(NVIDIA_SYNTHETIC_EVAL_MARKER)));
  assert.equal(JSON.stringify(capturedPayload).includes('visitor'), false);
  assert.deepEqual(result.usage, { promptTokens: 31, completionTokens: 9, totalTokens: 40 });
  assert.equal(result.markerConfirmed, true);

  let unauthorizedFetches = 0;
  await assert.rejects(
    () => runNvidiaSyntheticEvaluation(
      { ...enabledEnvironment, VERCEL_ENV: 'production' },
      (async () => {
        unauthorizedFetches += 1;
        return new Response('{}', { status: 200 });
      }) as typeof fetch,
    ),
    /disabled for this environment/,
  );
  assert.equal(unauthorizedFetches, 0, 'The trial endpoint must never be called outside the designated Preview.');

  await assert.rejects(
    () => runNvidiaSyntheticEvaluation(
      { ...enabledEnvironment, NVIDIA_API_KEY: '' },
      (async () => {
        unauthorizedFetches += 1;
        return new Response('{}', { status: 200 });
      }) as typeof fetch,
    ),
    /NVIDIA_API_KEY is not configured/,
  );
  assert.equal(unauthorizedFetches, 0, 'Missing credentials must fail before any outbound request.');

  await assert.rejects(
    () => runNvidiaSyntheticEvaluation(
      { ...enabledEnvironment, NVIDIA_API_BASE_URL: 'https://example.com/v1' },
      mockFetch,
    ),
    /approved NVIDIA API Catalog trial endpoint/,
  );

  await assert.rejects(
    () => runNvidiaSyntheticEvaluation(
      enabledEnvironment,
      (async () => new Response(JSON.stringify({
        choices: [{ message: { content: 'unexpected provider response' } }],
        usage: { prompt_tokens: 2, completion_tokens: 2, total_tokens: 4 },
      }), { status: 200 })) as typeof fetch,
    ),
    /did not confirm the synthetic marker/,
  );

  console.log('NVIDIA synthetic Preview evaluation tests passed.');
}

run().catch((error) => {
  console.error('NVIDIA synthetic Preview evaluation tests failed:', error);
  process.exitCode = 1;
});
