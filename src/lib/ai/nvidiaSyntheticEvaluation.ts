/**
 * Owner-only DocuNexa Support Assistant provider smoke test.
 *
 * This module deliberately accepts no caller-provided prompt or document.
 * It sends one fixed synthetic string to the configured NVIDIA trial endpoint
 * using the Support Assistant's own key, base URL, and pinned Lightning model.
 */

export const NVIDIA_SYNTHETIC_EVAL_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';
export const NVIDIA_SYNTHETIC_EVAL_BASE_URL = 'https://integrate.api.nvidia.com/v1';
export const NVIDIA_SYNTHETIC_EVAL_MARKER = 'DOCUNEXA_NVIDIA_SYNTHETIC_EVAL_OK';
const EVALUATION_BRANCH = 'release/phase8-integration-preview';

export class NvidiaSyntheticEvaluationError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 503) {
    super(message);
    this.name = 'NvidiaSyntheticEvaluationError';
    this.statusCode = statusCode;
  }
}

export interface NvidiaSyntheticEvaluationResult {
  provider: 'NVIDIA API Catalog';
  model: typeof NVIDIA_SYNTHETIC_EVAL_MODEL;
  markerConfirmed: true;
  latencyMs: number;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}

/**
 * Requires explicit, branch-scoped Preview opt-in and two independent kill
 * switches. Production, local, other Preview branches, and default config fail closed.
 */
export function isNvidiaSyntheticEvaluationEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return (
    env.VERCEL_ENV === 'preview' &&
    env.VERCEL_GIT_COMMIT_REF === EVALUATION_BRANCH &&
    env.DOCUNEXA_NVIDIA_SYNTHETIC_EVAL_ENABLED === 'true' &&
    env.DOCUNEXA_KILL_SWITCH_NVIDIA_SYNTHETIC_EVAL !== 'true'
  );
}

/**
 * One fixed 64-token request. No input is accepted from a visitor or admin.
 * The API key is read only from the server environment.
 */
export async function runNvidiaSyntheticEvaluation(
  env: Record<string, string | undefined> = process.env,
  fetcher: typeof fetch = fetch,
): Promise<NvidiaSyntheticEvaluationResult> {
  if (!isNvidiaSyntheticEvaluationEnabled(env)) {
    throw new NvidiaSyntheticEvaluationError('NVIDIA synthetic evaluation is disabled for this environment.', 404);
  }

  const apiKey = env.WEBSITE_SUPPORT_API_KEY?.trim();
  if (!apiKey || apiKey.length < 10) {
    throw new NvidiaSyntheticEvaluationError('WEBSITE_SUPPORT_API_KEY is not configured in this Preview environment.', 503);
  }

  const baseUrl = env.WEBSITE_SUPPORT_API_BASE_URL?.trim();
  if (baseUrl !== NVIDIA_SYNTHETIC_EVAL_BASE_URL) {
    throw new NvidiaSyntheticEvaluationError('The Support Assistant synthetic check requires the approved NVIDIA API Catalog trial endpoint.', 503);
  }

  if (env.WEBSITE_SUPPORT_API_MODEL?.trim() !== NVIDIA_SYNTHETIC_EVAL_MODEL) {
    throw new NvidiaSyntheticEvaluationError('The Support Assistant model configuration does not match the approved Nemotron Lightning model.', 503);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  const startedAt = Date.now();

  try {
    const response = await fetcher(`${NVIDIA_SYNTHETIC_EVAL_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'X-Request-Id': `docunexa-synthetic-eval-${Date.now()}`,
      },
      body: JSON.stringify({
        model: NVIDIA_SYNTHETIC_EVAL_MODEL,
        messages: [
          {
            role: 'system',
            content: `This is an internal synthetic connectivity check. Reply with exactly ${NVIDIA_SYNTHETIC_EVAL_MARKER} and no other text.`,
          },
          {
            role: 'user',
            content: `Synthetic fixture only. Return ${NVIDIA_SYNTHETIC_EVAL_MARKER}.`,
          },
        ],
        temperature: 0,
        max_tokens: 64,
        reasoning_effort: 'none',
      }),
      signal: controller.signal,
      cache: 'no-store',
    });

    if (!response.ok) {
      const statusCode = response.status === 429 ? 429 : 502;
      throw new NvidiaSyntheticEvaluationError(
        `NVIDIA API Catalog did not accept the synthetic check (HTTP ${response.status}).`,
        statusCode,
      );
    }

    const payload = await response.json().catch(() => null) as any;
    const output = payload?.choices?.[0]?.message?.content;
    const usage = payload?.usage;
    if (typeof output !== 'string' || !output.includes(NVIDIA_SYNTHETIC_EVAL_MARKER)) {
      throw new NvidiaSyntheticEvaluationError('NVIDIA returned a response that did not confirm the synthetic marker.', 502);
    }

    const promptTokens = Number(usage?.prompt_tokens);
    const completionTokens = Number(usage?.completion_tokens);
    const totalTokens = Number(usage?.total_tokens);
    if (
      !Number.isInteger(promptTokens) || promptTokens < 0 ||
      !Number.isInteger(completionTokens) || completionTokens < 0 ||
      !Number.isInteger(totalTokens) || totalTokens !== promptTokens + completionTokens
    ) {
      throw new NvidiaSyntheticEvaluationError('NVIDIA did not return valid token-usage metadata.', 502);
    }

    return {
      provider: 'NVIDIA API Catalog',
      model: NVIDIA_SYNTHETIC_EVAL_MODEL,
      markerConfirmed: true,
      latencyMs: Math.max(0, Date.now() - startedAt),
      usage: { promptTokens, completionTokens, totalTokens },
    };
  } catch (error) {
    if (error instanceof NvidiaSyntheticEvaluationError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new NvidiaSyntheticEvaluationError('NVIDIA synthetic evaluation timed out after 20 seconds.', 504);
    }
    throw new NvidiaSyntheticEvaluationError('NVIDIA synthetic evaluation could not connect to the provider.', 503);
  } finally {
    clearTimeout(timeout);
  }
}
