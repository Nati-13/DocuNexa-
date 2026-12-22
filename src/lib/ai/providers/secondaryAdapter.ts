/**
 * DocuNexa 2.0 — Secondary AI Provider Adapter (Configurable Fallback)
 *
 * Implements a vendor-neutral fallback adapter driven entirely by server-only
 * environment variables.
 *
 * Default: DISABLED (AI_FALLBACK_ENABLED=false).
 * No commercial agreement or fallback vendor is pre-assumed.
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
import { isAiEnabled, isWebsiteAiSupportEnabled } from '../../security/killSwitches';

export interface SecondaryAdapterOptions {
  enabled?: boolean;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
  inputPricePerMillion?: number | string;
  outputPricePerMillion?: number | string;
  allowZeroPricing?: boolean;
}

export class SecondaryProviderAdapter implements AiProviderAdapter {
  public readonly id: AiProviderId = 'secondary';
  public readonly name = 'Secondary AI Provider';
  public readonly defaultModel: string;

  private readonly isEnabled: boolean;
  private readonly apiKey: string | undefined;
  private readonly baseUrl: string;
  private readonly defaultTimeoutMs: number;
  private readonly optionsInputPrice?: number | string;
  private readonly optionsOutputPrice?: number | string;
  private readonly allowZeroPricing: boolean;

  constructor(options?: SecondaryAdapterOptions) {
    this.isEnabled = options?.enabled ?? (process.env.AI_FALLBACK_ENABLED === 'true');
    this.apiKey = options?.apiKey ?? process.env.AI_FALLBACK_API_KEY?.trim();
    const envBase = options?.baseUrl ?? process.env.AI_FALLBACK_BASE_URL?.trim() ?? 'https://api.openai.com/v1';
    this.baseUrl = envBase.replace(/\/+$/, '');
    this.defaultModel = options?.model ?? process.env.AI_FALLBACK_MODEL?.trim() ?? 'fallback-default';
    this.defaultTimeoutMs = options?.timeoutMs ?? 15000;
    this.optionsInputPrice = options?.inputPricePerMillion;
    this.optionsOutputPrice = options?.outputPricePerMillion;
    this.allowZeroPricing = options?.allowZeroPricing === true;
  }

  public isConfigured(): boolean {
    return Boolean(this.isEnabled && this.apiKey && this.apiKey.length >= 8 && this.baseUrl);
  }

  public getHealth(): AiProviderHealth {
    if (!this.isEnabled) return 'UNHEALTHY';
    if (!this.isConfigured()) return 'UNHEALTHY';
    return 'HEALTHY';
  }

  public getPricing(model?: string): { inputPricePerM: number; outputPricePerM: number } {
    const targetModel = model || this.defaultModel;
    const inputRaw =
      this.optionsInputPrice ??
      process.env.AI_FALLBACK_PRICE_INPUT_PER_MILLION?.trim() ??
      process.env.AI_FALLBACK_INPUT_PRICE_PER_MILLION?.trim();
    const outputRaw =
      this.optionsOutputPrice ??
      process.env.AI_FALLBACK_PRICE_OUTPUT_PER_MILLION?.trim() ??
      process.env.AI_FALLBACK_OUTPUT_PRICE_PER_MILLION?.trim();

    if (inputRaw === undefined || inputRaw === '' || outputRaw === undefined || outputRaw === '') {
      throw new AiPricingError(
        `Pricing configuration missing for fallback provider "${this.id}" model "${targetModel}". Both AI_FALLBACK_PRICE_INPUT_PER_MILLION and AI_FALLBACK_PRICE_OUTPUT_PER_MILLION must be explicitly configured.`,
        this.id
      );
    }

    const inputPrice = typeof inputRaw === 'number' ? inputRaw : parseFloat(inputRaw);
    const outputPrice = typeof outputRaw === 'number' ? outputRaw : parseFloat(outputRaw);

    const minimumPrice = this.allowZeroPricing ? 0 : Number.MIN_VALUE;
    if (!Number.isFinite(inputPrice) || inputPrice < minimumPrice || !Number.isFinite(outputPrice) || outputPrice < minimumPrice) {
      throw new AiPricingError(
        `Invalid pricing configuration for fallback provider "${this.id}" model "${targetModel}". Input (${inputRaw}) and output (${outputRaw}) prices per million tokens must be ${this.allowZeroPricing ? 'non-negative' : 'positive'} finite numbers.`,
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
    // Website support has a dedicated server API switch. The global emergency
    // kill switch is still honored by isWebsiteAiSupportEnabled().
    if (request.metadata?.task === 'website_support') {
      if (!isWebsiteAiSupportEnabled()) {
        throw new AiKillSwitchError('Website support API execution rejected by its dedicated kill switch.');
      }
    } else if (!isAiEnabled()) {
      throw new AiKillSwitchError('Fallback AI provider execution rejected: AI is disabled by policy.');
    }

    if (!this.isEnabled) {
      throw new AiProviderUnavailableError('Secondary fallback provider is disabled by policy (AI_FALLBACK_ENABLED=false)', this.id, 503);
    }

    if (!this.isConfigured()) {
      throw new AiAuthenticationError('Secondary fallback provider is not fully configured.', this.id);
    }

    if (!request.messages || request.messages.length === 0) {
      throw new AiInvalidInputError('Chat messages array cannot be empty.');
    }

    const model = request.model || this.defaultModel;

    // 2. Validate model pricing before issuing external request
    this.getPricing(model);
    const timeoutMs = request.timeoutMs || this.defaultTimeoutMs;
    const attemptId = request.attemptId || `att_fb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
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
          throw new AiAuthenticationError(`Fallback API authentication failed (HTTP ${status})`, this.id);
        }
        if (status === 429) {
          throw new AiRateLimitError(`Fallback API rate limit exceeded (HTTP 429)`, this.id);
        }
        if (status >= 500) {
          throw new AiProviderUnavailableError(`Fallback upstream service error (HTTP ${status})`, this.id, status);
        }
        throw new AiInvalidInputError(`Fallback API rejected request with HTTP ${status}`);
      }

      const rawText = await res.text();
      let data: any;
      try {
        data = JSON.parse(rawText);
      } catch (err: any) {
        throw new AiProviderUnavailableError('Failed to parse fallback response as valid JSON', this.id, 502);
      }

      const content = data.choices?.[0]?.message?.content ?? '';
      const promptTokens = data.usage?.prompt_tokens ?? Math.ceil(JSON.stringify(request.messages).length / 4);
      const completionTokens = data.usage?.completion_tokens ?? Math.ceil(content.length / 4);
      const totalTokens = data.usage?.total_tokens ?? (promptTokens + completionTokens);

      const usage: AiUsage = {
        promptTokens,
        completionTokens,
        totalTokens,
        estimatedCostUsd: this.calculateCost(promptTokens, completionTokens),
      };

      return {
        requestId: request.requestId,
        attemptId,
        providerId: this.id,
        model,
        content,
        usage,
        latencyMs: Date.now() - startTime,
        fallbackOccurred: true,
        rawResponse: data,
      };
    } catch (err: any) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new AiTimeoutError(`Fallback provider timed out after ${timeoutMs}ms`, this.id);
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
        `Network connection to fallback API failed: ${err.message || 'Unknown network error'}`,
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
