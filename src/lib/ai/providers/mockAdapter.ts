/**
 * DocuNexa 2.0 — Mock AI Provider Adapter for Strict Offline Testing
 *
 * Simulates configurable AI provider behaviors (success, timeouts,
 * rate limits, server errors) without network access or external credentials.
 */

import {
  AiProviderAdapter,
  AiProviderId,
  AiProviderHealth,
  AiChatRequest,
  AiChatResponse,
  AiUsage,
  AiRateLimitError,
  AiTimeoutError,
  AiProviderUnavailableError,
  AiAuthenticationError,
  AiInvalidInputError,
} from '../types';

export interface MockBehavior {
  mode: 'success' | 'rate_limit' | 'timeout' | 'server_error' | 'auth_error' | 'invalid_json';
  customContent?: string;
  delayMs?: number;
  promptTokens?: number;
  completionTokens?: number;
}

export class MockProviderAdapter implements AiProviderAdapter {
  public readonly id: AiProviderId = 'mock';
  public readonly name: string;
  public readonly defaultModel = 'mock-test-model';

  public behavior: MockBehavior;
  public callCount = 0;
  public requestsReceived: AiChatRequest[] = [];
  public inputPricePerMillion = 1.0;
  public outputPricePerMillion = 3.0;

  constructor(
    name = 'Mock AI Provider',
    initialBehavior: MockBehavior = { mode: 'success' },
    pricing?: { inputPricePerM?: number; outputPricePerM?: number }
  ) {
    this.name = name;
    this.behavior = initialBehavior;
    if (pricing?.inputPricePerM !== undefined) this.inputPricePerMillion = pricing.inputPricePerM;
    if (pricing?.outputPricePerM !== undefined) this.outputPricePerMillion = pricing.outputPricePerM;
  }

  public isConfigured(): boolean {
    return true;
  }

  public getHealth(): AiProviderHealth {
    if (this.behavior.mode === 'server_error' || this.behavior.mode === 'auth_error') {
      return 'UNHEALTHY';
    }
    return 'HEALTHY';
  }

  public calculateCost(promptTokens: number, completionTokens: number): number {
    return (promptTokens * this.inputPricePerMillion + completionTokens * this.outputPricePerMillion) / 1_000_000;
  }

  public async executeChat(request: AiChatRequest, signal?: AbortSignal): Promise<AiChatResponse> {
    this.callCount++;
    this.requestsReceived.push(request);

    if (this.behavior.delayMs && this.behavior.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.behavior.delayMs));
    }

    if (signal?.aborted) {
      throw new AiTimeoutError('Mock request aborted by caller signal', this.id);
    }

    switch (this.behavior.mode) {
      case 'rate_limit':
        throw new AiRateLimitError('Mock upstream 429 rate limit exceeded', this.id);

      case 'timeout':
        throw new AiTimeoutError('Mock upstream 504 gateway timeout', this.id);

      case 'server_error':
        throw new AiProviderUnavailableError('Mock upstream 500 internal server error', this.id, 500);

      case 'auth_error':
        throw new AiAuthenticationError('Mock upstream 401 invalid API key', this.id);

      case 'invalid_json':
        return {
          requestId: request.requestId,
          attemptId: `mock_att_${this.callCount}`,
          providerId: this.id,
          model: this.defaultModel,
          content: 'This is not JSON {{{',
          usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15, estimatedCostUsd: 0.00002 },
          latencyMs: 10,
          fallbackOccurred: false,
        };

      case 'success':
      default: {
        const promptTokens = this.behavior.promptTokens ?? 50;
        const completionTokens = this.behavior.completionTokens ?? 30;
        const defaultJsonContent = JSON.stringify({
          success: true,
          mode: 'units',
          confidence: 95,
          targets: [{ type: 'unit', unitNumber: 1, label: 'Unit 1' }],
          skipFrontMatter: false,
          chunkSize: null,
          explanation: 'Mocked successful extraction plan.',
        });

        const content = this.behavior.customContent ?? defaultJsonContent;

        return {
          requestId: request.requestId,
          attemptId: `mock_att_${this.callCount}`,
          providerId: this.id,
          model: request.model || this.defaultModel,
          content,
          usage: {
            promptTokens,
            completionTokens,
            totalTokens: promptTokens + completionTokens,
            estimatedCostUsd: this.calculateCost(promptTokens, completionTokens),
          },
          latencyMs: 15,
          fallbackOccurred: false,
        };
      }
    }
  }
}
