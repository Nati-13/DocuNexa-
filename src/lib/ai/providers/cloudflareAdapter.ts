/**
 * DocuNexa 2.0 — Cloudflare Workers AI Provider
 *
 * Website support-chat inference using the Cloudflare-hosted, MIT-licensed
 * GLM-4.7-Flash model. The model is fixed in code to prevent accidental
 * routing to a model that requires paid credits.
 *
 * Security:
 * - Server-only Account ID and Workers AI Read token.
 * - Fixed Cloudflare API hostname and fixed model ID (no user-controlled URL).
 * - store:false; no provider response body is written to application logs.
 * - Existing DocuNexa kill switches, request limits, knowledge grounding,
 *   output validation, and usage ledger remain in force.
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

export interface CloudflareAdapterOptions {
  accountId?: string;
  apiToken?: string;
  timeoutMs?: number;
}

const CLOUDFLARE_MODEL = '@cf/zai-org/glm-4.7-flash';
const INPUT_PRICE_PER_MILLION = 0.0605;
const OUTPUT_PRICE_PER_MILLION = 0.4;
const MAX_COMPLETION_TOKENS = 400;
const CLOUDFLARE_API_ORIGIN = 'https://api.cloudflare.com/client/v4';

export class CloudflareProviderAdapter implements AiProviderAdapter {
  public readonly id: AiProviderId = 'cloudflare';
  public readonly name = 'Cloudflare Workers AI — GLM-4.7-Flash';
  public readonly defaultModel = CLOUDFLARE_MODEL;

  private readonly accountId: string | undefined;
  private readonly apiToken: string | undefined;
  private readonly defaultTimeoutMs: number;

  constructor(options?: CloudflareAdapterOptions) {
    this.accountId = options?.accountId ?? process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
    this.apiToken = options?.apiToken ?? process.env.CLOUDFLARE_AI_TOKEN?.trim();
    this.defaultTimeoutMs = options?.timeoutMs ?? 15000;
  }

  public isConfigured(): boolean {
    return Boolean(
      this.accountId &&
      /^[a-f0-9]{32}$/i.test(this.accountId) &&
      this.apiToken &&
      this.apiToken.length >= 20
    );
  }

  public getHealth(): AiProviderHealth {
    return this.isConfigured() ? 'HEALTHY' : 'UNHEALTHY';
  }

  public getPricing(model?: string): { inputPricePerM: number; outputPricePerM: number } {
    const targetModel = model || this.defaultModel;
    if (targetModel !== CLOUDFLARE_MODEL) {
      throw new AiPricingError(
        `Cloudflare provider model "${targetModel}" is not approved. Only ${CLOUDFLARE_MODEL} is enabled.`,
        this.id
      );
    }
    return {
      inputPricePerM: INPUT_PRICE_PER_MILLION,
      outputPricePerM: OUTPUT_PRICE_PER_MILLION,
    };
  }

  public calculateCost(promptTokens: number, completionTokens: number, model?: string): number {
    const { inputPricePerM, outputPricePerM } = this.getPricing(model);
    if (
      !Number.isFinite(promptTokens) ||
      !Number.isFinite(completionTokens) ||
      promptTokens < 0 ||
      completionTokens < 0
    ) {
      throw new AiPricingError('Cloudflare token counts must be finite non-negative numbers.', this.id);
    }
    return (promptTokens * inputPricePerM + completionTokens * outputPricePerM) / 1_000_000;
  }

  public async executeChat(request: AiChatRequest, externalSignal?: AbortSignal): Promise<AiChatResponse> {
    if (!isAiEnabled()) {
      throw new AiKillSwitchError('Cloudflare AI execution rejected: AI is disabled by policy.');
    }

    if (!this.isConfigured()) {
      throw new AiAuthenticationError(
        'Cloudflare Workers AI is not configured. A valid Account ID and server-side Workers AI Read token are required.',
        this.id
      );
    }

    if (!request.messages || request.messages.length === 0) {
      throw new AiInvalidInputError('Chat messages array cannot be empty.');
    }

    if (request.model && request.model !== this.defaultModel) {
      throw new AiInvalidInputError('The requested AI model is not enabled for DocuNexa support chat.');
    }

    const model = this.defaultModel;
    const timeoutMs = request.timeoutMs || this.defaultTimeoutMs;
    const maxCompletionTokens = Math.max(
      1,
      Math.min(request.maxTokens ?? MAX_COMPLETION_TOKENS, MAX_COMPLETION_TOKENS)
    );
    const temperature = Math.max(0, Math.min(request.temperature ?? 0.1, 2));
    const attemptId = request.attemptId || `att_cf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const startTime = Date.now();

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();

    if (externalSignal?.aborted) {
      controller.abort();
    } else if (externalSignal) {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }

    try {
      const response = await fetch(
        `${CLOUDFLARE_API_ORIGIN}/accounts/${this.accountId}/ai/v1/chat/completions`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiToken}`,
            'X-Request-Id': request.requestId,
          },
          body: JSON.stringify({
            model,
            messages: request.messages,
            temperature,
            max_completion_tokens: maxCompletionTokens,
            store: false,
            ...(request.responseFormat?.type === 'json_object'
              ? { response_format: { type: 'json_object' } }
              : {}),
          }),
          signal: controller.signal,
        }
      );

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw new AiAuthenticationError(
            `Cloudflare Workers AI authentication or model access failed (HTTP ${response.status}).`,
            this.id
          );
        }
        if (response.status === 429) {
          throw new AiRateLimitError(
            'Cloudflare Workers AI rate or free-allocation limit reached. Support chat is temporarily unavailable.',
            this.id
          );
        }
        if (response.status === 408) {
          throw new AiTimeoutError('Cloudflare Workers AI request timed out.', this.id);
        }
        if (response.status >= 500) {
          throw new AiProviderUnavailableError(
            `Cloudflare Workers AI upstream service error (HTTP ${response.status}).`,
            this.id,
            response.status
          );
        }
        throw new AiInvalidInputError(
          `Cloudflare Workers AI rejected the request (HTTP ${response.status}).`
        );
      }

      let data: any;
      try {
        data = await response.json();
      } catch {
        throw new AiProviderUnavailableError('Cloudflare Workers AI returned invalid JSON.', this.id, 502);
      }

      const content = data?.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || content.trim().length === 0) {
        throw new AiProviderUnavailableError('Cloudflare Workers AI returned an empty response.', this.id, 502);
      }

      const fallbackPromptTokens = Math.ceil(JSON.stringify(request.messages).length / 4);
      const fallbackCompletionTokens = Math.ceil(content.length / 4);
      const promptTokens = this.safeTokenCount(data?.usage?.prompt_tokens, fallbackPromptTokens);
      const completionTokens = this.safeTokenCount(data?.usage?.completion_tokens, fallbackCompletionTokens);
      const totalTokens = this.safeTokenCount(
        data?.usage?.total_tokens,
        promptTokens + completionTokens
      );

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
      };
    } catch (error: any) {
      if (
        error instanceof AiAuthenticationError ||
        error instanceof AiRateLimitError ||
        error instanceof AiProviderUnavailableError ||
        error instanceof AiTimeoutError ||
        error instanceof AiInvalidInputError ||
        error instanceof AiKillSwitchError
      ) {
        throw error;
      }
      if (error instanceof Error && error.name === 'AbortError') {
        throw new AiTimeoutError(
          `Cloudflare Workers AI request timed out after ${timeoutMs}ms.`,
          this.id
        );
      }
      throw new AiConnectionError('Could not connect to Cloudflare Workers AI.', this.id);
    } finally {
      clearTimeout(timeoutId);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  private safeTokenCount(value: unknown, fallback: number): number {
    const parsed = typeof value === 'number' ? value : Number(value);
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : fallback;
  }
}
