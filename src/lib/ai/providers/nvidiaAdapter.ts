/**
 * DocuNexa 2.0 — Primary AI Provider Adapter (NVIDIA API Catalog)
 *
 * Implements the OpenAI-compatible chat completion specification for NVIDIA-hosted
 * models. The selected model is controlled by the server-only NVIDIA_MODEL setting.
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

export interface NvidiaAdapterOptions {
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  inputPricePerMillion?: number | string;
  outputPricePerMillion?: number | string;
  model?: string;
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
    const envBase = process.env.NVIDIA_API_BASE_URL?.trim();
    this.baseUrl = (options?.baseUrl ?? envBase ?? 'https://integrate.api.nvidia.com/v1').replace(/\/+$/, '');
    this.defaultModel =
      options?.model?.trim() ||
      process.env.NVIDIA_MODEL?.trim() ||
      'nvidia/nemotron-3.5-lightning-30b-a3b';
    this.defaultTimeoutMs = options?.timeoutMs ?? 15000;
    this.optionsInputPrice = options?.inputPricePerMillion;
    this.optionsOutputPrice = options?.outputPricePerMillion;
  }

  private isValidModelId(model: string): boolean {
    return (
      typeof model === 'string' &&
      model.length >= 3 &&
      model.length <= 128 &&
      /^[a-z0-9][a-z0-9._/-]*$/i.test(model) &&
      !model.includes('..') &&
      !model.startsWith('/') &&
      !model.endsWith('/')
    );
  }

  public isConfigured(): boolean {
    return Boolean(this.apiKey && this.apiKey.length >= 10 && this.isValidModelId(this.defaultModel));
  }

  public getHealth(): AiProviderHealth {
    if (!this.isConfigured()) {
      return 'UNHEALTHY';
    }
    return 'HEALTHY';
  }

  public getPricing(model?: string): { inputPricePerM: number; outputPricePerM: number } {
    const targetModel = model || this.defaultModel;
    if (!this.isValidModelId(targetModel)) {
      throw new AiPricingError('NVIDIA model identifier is invalid or not configured.', this.id);
    }
    const inputRaw =
      this.optionsInputPrice ??
      process.env.NVIDIA_PRICE_INPUT_PER_MILLION?.trim() ??
      process.env.AI_MODEL_INPUT_PRICE_PER_MILLION?.trim();
    const outputRaw =
      this.optionsOutputPrice ??
      process.env.NVIDIA_PRICE_OUTPUT_PER_MILLION?.trim() ??
      process.env.AI_MODEL_OUTPUT_PRICE_PER_MILLION?.trim();

    if (inputRaw === undefined || inputRaw === '' || outputRaw === undefined || outputRaw === '') {
      throw new AiPricingError(
        `Pricing configuration missing for provider "${this.id}" model "${targetModel}". Token pricing must be explicitly configured.`,
        this.id
      );
    }

    const inputPrice = typeof inputRaw === 'number' ? inputRaw : parseFloat(inputRaw);
    const outputPrice = typeof outputRaw === 'number' ? outputRaw : parseFloat(outputRaw);

    if (!Number.isFinite(inputPrice) || inputPrice <= 0 || !Number.isFinite(outputPrice) || outputPrice <= 0) {
      throw new AiPricingError(
        `Invalid pricing configuration for provider "${this.id}" model "${targetModel}". Input ($${inputRaw}) and output ($${outputRaw}) prices per million tokens must be positive finite numbers.`,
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

    if (isTrialEndpoint && process.env.NODE_ENV === 'production') {
      throw new AiAuthenticationError(
        'NVIDIA API Catalog trial endpoint (integrate.api.nvidia.com) is permanently prohibited in production. A commercial enterprise NIM or production agreement endpoint is required.',
        this.id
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

    const model = request.model || this.defaultModel;
    if (!this.isValidModelId(model)) {
      throw new AiInvalidInputError('NVIDIA model identifier is invalid.');
    }

    // 4. Validate model pricing before issuing external request (fail closed if unknown/unpriced)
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

      if (request.responseFormat?.type === 'json_object') {
        payload.response_format = { type: 'json_object' };
      }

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
