/**
 * DocuNexa 2.0 — Primary AI Provider Adapter (NVIDIA API Catalog)
 *
 * Implements the OpenAI-compatible chat completion specification for the
 * single configured Nemotron 3 Ultra model used across all NVIDIA AI roles.
 *
 * COMPLIANCE & LEGAL NOTICE:
 * The NVIDIA API Catalog trial is strictly for internal development and synthetic
 * benchmark evaluation. In accordance with the NVIDIA API Trial Terms of Service,
 * real DocuNexa customer documents, customer text, and personal data must NEVER
 * be routed to this endpoint. A separate production commercial agreement is required.
 */

import {
  AiProviderAdapter,
  AiProviderId,
  AiProviderHealth,
  AiChatRequest,
  AiChatResponse,
  AiUsage,
  AiAuthenticationError,
  AiRateLimitError,
  AiProviderUnavailableError,
  AiTimeoutError,
  AiConnectionError,
  AiInvalidInputError,
  AiPricingError,
  AiKillSwitchError,
} from '../types';
import { isAiEnabled } from '../../security/killSwitches';
import { DEFAULT_NVIDIA_MODEL } from '../modelRouting';

export interface NvidiaAdapterOptions {
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  inputPricePerMillion?: number | string;
  outputPricePerMillion?: number | string;
}

export class NvidiaProviderAdapter implements AiProviderAdapter {
  public readonly id: AiProviderId = 'nvidia';
  public readonly name = 'NVIDIA API Catalog';
  public readonly defaultModel: string;

  private readonly apiKey: string | undefined;
  private readonly baseUrl: string;
  private readonly defaultTimeoutMs: number;
  private readonly optionsInputPrice?: number | string;
  private readonly optionsOutputPrice?: number | string;

  constructor(options?: NvidiaAdapterOptions) {
    this.apiKey = options?.apiKey ?? process.env.NVIDIA_API_KEY?.trim();
    this.defaultModel = DEFAULT_NVIDIA_MODEL;
    const envBase = process.env.NVIDIA_API_BASE_URL?.trim();
    this.baseUrl = (options?.baseUrl ?? envBase ?? 'https://integrate.api.nvidia.com/v1').replace(/\/+$/, '');
    this.defaultTimeoutMs = options?.timeoutMs ?? 15000;
    this.optionsInputPrice = options?.inputPricePerMillion;
    this.optionsOutputPrice = options?.outputPricePerMillion;
  }

  public isConfigured(): boolean {
    return Boolean(this.apiKey && this.apiKey.length >= 10);
  }

  public getHealth(): AiProviderHealth {
    if (!this.isConfigured()) {
      return 'UNHEALTHY';
    }
    return 'HEALTHY';
  }

  private isPrototypeEndpoint(): boolean {
    try {
      const hostname = new URL(this.baseUrl).hostname.toLowerCase();
      return hostname === 'integrate.api.nvidia.com' || hostname.endsWith('.integrate.api.nvidia.com');
    } catch {
      return false;
    }
  }

  private isProductionRuntime(): boolean {
    // Vercel Preview builds also run with NODE_ENV=production. VERCEL_ENV
    // distinguishes Preview from the actual Production deployment.
    if (process.env.VERCEL_ENV === 'production') return true;
    return !process.env.VERCEL_ENV && process.env.NODE_ENV === 'production';
  }

  private isApprovedPrototypeEvaluation(): boolean {
    return (
      this.isPrototypeEndpoint() &&
      !this.isProductionRuntime() &&
      process.env.NVIDIA_ALLOW_PROTOTYPE_ENDPOINT === 'true'
    );
  }

  public getPricing(model?: string): { inputPricePerM: number; outputPricePerM: number } {
    const targetModel = model || this.defaultModel;
    if (targetModel !== this.defaultModel) {
      throw new AiPricingError(
        `Only the configured NVIDIA model "${this.defaultModel}" is enabled; pricing for "${targetModel}" is not accepted.`,
        this.id
      );
    }

    const inputRaw =
      this.optionsInputPrice ??
      process.env.NVIDIA_PRICE_INPUT_PER_MILLION?.trim() ??
      process.env.AI_MODEL_INPUT_PRICE_PER_MILLION?.trim();
    const outputRaw =
      this.optionsOutputPrice ??
      process.env.NVIDIA_PRICE_OUTPUT_PER_MILLION?.trim() ??
      process.env.AI_MODEL_OUTPUT_PRICE_PER_MILLION?.trim();

    const zeroCostPrototypeAllowed =
      this.isApprovedPrototypeEvaluation() && process.env.NVIDIA_PROTOTYPE_ZERO_COST === 'true';

    if (inputRaw === undefined || inputRaw === '' || outputRaw === undefined || outputRaw === '') {
      if (zeroCostPrototypeAllowed && (inputRaw === undefined || inputRaw === '') && (outputRaw === undefined || outputRaw === '')) {
        return { inputPricePerM: 0, outputPricePerM: 0 };
      }
      throw new AiPricingError(
        `Pricing configuration missing for provider "${this.id}" model "${targetModel}". Configure both input and output prices per million tokens.`,
        this.id
      );
    }

    const inputPrice = typeof inputRaw === 'number' ? inputRaw : parseFloat(inputRaw);
    const outputPrice = typeof outputRaw === 'number' ? outputRaw : parseFloat(outputRaw);

    const zeroValuesAllowed = zeroCostPrototypeAllowed;
    const invalidPrice =
      !Number.isFinite(inputPrice) ||
      !Number.isFinite(outputPrice) ||
      inputPrice < 0 ||
      outputPrice < 0 ||
      (!zeroValuesAllowed && (inputPrice === 0 || outputPrice === 0));

    if (invalidPrice) {
      throw new AiPricingError(
        `Invalid pricing configuration for provider "${this.id}" model "${targetModel}". Prices must be positive finite numbers; zero is permitted only for an explicitly enabled non-production NVIDIA prototype evaluation.`,
        this.id
      );
    }

    return { inputPricePerM: inputPrice, outputPricePerM: outputPrice };
  }

  public calculateCost(promptTokens: number, completionTokens: number, model?: string): number {
    const { inputPricePerM, outputPricePerM } = this.getPricing(model);
    return (promptTokens * inputPricePerM + completionTokens * outputPricePerM) / 1_000_000;
  }

  public async executeChat(request: AiChatRequest, externalSignal?: AbortSignal): Promise<AiChatResponse> {
    // 1. Fail-closed AI enablement check at provider boundary
    if (!isAiEnabled()) {
      throw new AiKillSwitchError('AI provider execution rejected: AI is disabled by policy.');
    }

    // 2. NVIDIA Trial Endpoint restriction for production customer traffic
    // Normalize and validate hostname: trial endpoint (integrate.api.nvidia.com) is permanently and unconditionally
    // blocked in production. No environment variable, feature flag, or configuration can override this restriction.
    let isTrialEndpoint = false;
    try {
      const parsedUrl = new URL(this.baseUrl.startsWith('http') ? this.baseUrl : `https://${this.baseUrl}`);
      const hostname = parsedUrl.hostname.toLowerCase().trim();
      if (hostname === 'integrate.api.nvidia.com' || hostname.endsWith('.integrate.api.nvidia.com')) {
        isTrialEndpoint = true;
      }
    } catch {
      if (this.baseUrl.toLowerCase().includes('integrate.api.nvidia.com')) {
        isTrialEndpoint = true;
      }
    }

    if (isTrialEndpoint && !this.isApprovedPrototypeEvaluation()) {
      throw new AiAuthenticationError(
        'NVIDIA API Catalog trial endpoint (integrate.api.nvidia.com) is permanently prohibited in production. It is permitted only for explicitly enabled local or Preview synthetic evaluation. Configure a commercial endpoint for customer traffic.',
        this.id
      );
    }

    // The API Catalog prototype is for synthetic evaluation only. This applies to
    // every task and both configured models: support prompts can also contain personal
    // information, so a document-task allowlist is not a sufficient privacy boundary.
    if (isTrialEndpoint && request.metadata?.dataClassification !== 'synthetic') {
      throw new AiAuthenticationError(
        'The NVIDIA prototype endpoint accepts synthetic content only. Customer text, document content, and personal data require an approved commercial endpoint.',
        this.id
      );
    }

    const configuredModel = process.env.NVIDIA_MODEL?.trim();
    if (configuredModel && configuredModel !== this.defaultModel) {
      throw new AiInvalidInputError(
        `NVIDIA_MODEL must be "${this.defaultModel}" before AI can run; legacy model configuration is rejected.`
      );
    }

    // 3. Credentials check
    if (!this.isConfigured()) {
      throw new AiAuthenticationError(
        'NVIDIA API key is not configured or missing from server environment.',
        this.id
      );
    }

    if (!request.messages || request.messages.length === 0) {
      throw new AiInvalidInputError('Chat messages array cannot be empty.');
    }

    if (request.model && request.model !== this.defaultModel) {
      throw new AiInvalidInputError(
        `Only the configured NVIDIA model "${this.defaultModel}" is enabled for all tasks.`
      );
    }
    const model = this.defaultModel;

    // 4. Validate the single model's pricing before issuing an external request.
    this.getPricing(model);
    const timeoutMs = request.timeoutMs || this.defaultTimeoutMs;
    const attemptId = request.attemptId || `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const startTime = Date.now();

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      externalSignal.addEventListener('abort', onExternalAbort);
    }

    try {
      const payload: Record<string, any> = {
        model,
        messages: request.messages,
        temperature: request.temperature ?? 0.1,
        max_tokens: request.maxTokens ?? 2048,
      };

      const effort = request.metadata?.reasoningEffort;
      // Ultra supports none/medium/high reasoning. Medium is the default;
      // structured parsing callers can opt out of extra reasoning tokens.
      payload.reasoning_effort =
        effort === 'none' || effort === 'medium' || effort === 'high' ? effort : 'medium';

      // Native JSON response formatting is intentionally omitted for Ultra.
      // Callers parse the response and validate it against their own schemas.

      const res = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
          'X-Request-Id': request.requestId,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!res.ok) {
        const status = res.status;
        if (status === 401 || status === 403) {
          throw new AiAuthenticationError(`NVIDIA API authentication failed (HTTP ${status})`, this.id);
        }
        if (status === 429) {
          throw new AiRateLimitError(`NVIDIA API rate limit exceeded (HTTP 429)`, this.id);
        }
        if (status >= 500) {
          throw new AiProviderUnavailableError(`NVIDIA upstream service error (HTTP ${status})`, this.id, status);
        }
        throw new AiInvalidInputError(`NVIDIA API rejected request with HTTP ${status}`);
      }

      const rawText = await res.text();
      let data: any;
      try {
        data = JSON.parse(rawText);
      } catch (err: any) {
        throw new AiProviderUnavailableError('Failed to parse NVIDIA response as valid JSON', this.id, 502);
      }

      const content = data.choices?.[0]?.message?.content ?? '';
      const promptTokens = data.usage?.prompt_tokens ?? Math.ceil(JSON.stringify(request.messages).length / 4);
      const completionTokens = data.usage?.completion_tokens ?? Math.ceil(content.length / 4);
      const totalTokens = data.usage?.total_tokens ?? (promptTokens + completionTokens);

      const usage: AiUsage = {
        promptTokens,
        completionTokens,
        totalTokens,
        estimatedCostUsd: this.calculateCost(promptTokens, completionTokens, model),
      };

      return {
        requestId: request.requestId,
        attemptId,
        providerId: this.id,
        model,
        content,
        usage,
        latencyMs: Date.now() - startTime,
        fallbackOccurred: false,
        rawResponse: data,
      };
    } catch (err: any) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new AiTimeoutError(`NVIDIA request timed out after ${timeoutMs}ms`, this.id);
      }
      if (
        err instanceof AiAuthenticationError ||
        err instanceof AiRateLimitError ||
        err instanceof AiProviderUnavailableError ||
        err instanceof AiInvalidInputError
      ) {
        throw err;
      }
      throw new AiConnectionError(
        `Network connection to NVIDIA API failed: ${err.message || 'Unknown network error'}`,
        this.id
      );
    } finally {
      clearTimeout(timeoutId);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }
}
