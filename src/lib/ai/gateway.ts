/**
 * DocuNexa 2.0 — Unified Server-Side AI Gateway
 *
 * Orchestrates multi-provider routing, dynamic fallback, per-provider
 * circuit breaking, atomic usage reservation/settlement, and privacy guards.
 *
 * INVARIANTS:
 * 1. ZERO customer document contents or PDF bytes are transmitted.
 * 2. Failover occurs ONLY for transient provider errors (timeouts, rate limits, 5xx).
 * 3. Never retries or fails over on invalid input (400), auth errors (401), or prompt injection.
 * 4. Production AI is guarded by DOCUNEXA_KILL_SWITCH_AI=true fail-closed default.
 * 5. Primary trial catalog is restricted to internal evaluation.
 */

import {
  AiProviderAdapter,
  AiChatRequest,
  AiChatResponse,
  AiGatewayError,
  AiKillSwitchError,
  AiCircuitBreakerOpenError,
  AiProviderUnavailableError,
  AiInvalidInputError,
  AiUsageSettlementError,
} from './types';
import { CircuitBreaker } from './circuitBreaker';
import { NvidiaProviderAdapter } from './providers/nvidiaAdapter';
import { SecondaryProviderAdapter } from './providers/secondaryAdapter';
import { AiUsageLedger } from './usageLedger';
import { isAiEnabled } from '../security/killSwitches';

export interface GatewayEvent {
  type:
    | 'REQUEST_START'
    | 'PRIMARY_SUCCESS'
    | 'PRIMARY_FAILURE'
    | 'FALLBACK_TRIGGERED'
    | 'FALLBACK_SUCCESS'
    | 'FALLBACK_FAILURE'
    | 'CIRCUIT_OPEN'
    | 'USAGE_SETTLEMENT_FAILURE';
  requestId: string;
  providerId?: string;
  model?: string;
  error?: string;
  latencyMs?: number;
  timestamp: number;
}

export interface AiGatewayOptions {
  primaryProvider?: AiProviderAdapter;
  secondaryProvider?: AiProviderAdapter;
  usageLedger?: AiUsageLedger;
  primaryBreaker?: CircuitBreaker;
  secondaryBreaker?: CircuitBreaker;
}

export class AiGateway {
  private static instance: AiGateway | null = null;

  public readonly primaryProvider: AiProviderAdapter;
  public readonly secondaryProvider: AiProviderAdapter;
  public readonly primaryBreaker: CircuitBreaker;
  public readonly secondaryBreaker: CircuitBreaker;
  public readonly usageLedger: AiUsageLedger;

  private eventListeners: Array<(event: GatewayEvent) => void> = [];

  constructor(options?: AiGatewayOptions) {
    this.primaryProvider = options?.primaryProvider ?? new NvidiaProviderAdapter();
    this.secondaryProvider = options?.secondaryProvider ?? new SecondaryProviderAdapter();
    this.primaryBreaker = options?.primaryBreaker ?? new CircuitBreaker({ failureThreshold: 3, resetTimeoutMs: 30000 });
    this.secondaryBreaker = options?.secondaryBreaker ?? new CircuitBreaker({ failureThreshold: 3, resetTimeoutMs: 30000 });
    this.usageLedger = options?.usageLedger ?? AiUsageLedger.getInstance();
  }

  public static getInstance(): AiGateway {
    if (!AiGateway.instance) {
      AiGateway.instance = new AiGateway();
    }
    return AiGateway.instance;
  }

  public static resetInstance(): void {
    AiGateway.instance = new AiGateway();
  }

  public onEvent(listener: (event: GatewayEvent) => void): () => void {
    this.eventListeners.push(listener);
    return () => {
      this.eventListeners = this.eventListeners.filter((l) => l !== listener);
    };
  }

  private emitEvent(event: GatewayEvent): void {
    for (const listener of this.eventListeners) {
      try {
        listener(event);
      } catch {
        // Safe sink: listener errors never disrupt core gateway execution
      }
    }
  }

  /**
   * A provider response is billable even when its usage write fails.
   * Convert settlement failures to a distinct error so callers retain the
   * reservation and never retry through another provider.
   */
  private async settleProviderUsage(
    reservationId: string,
    response: AiChatResponse,
    providerId: AiChatResponse['providerId']
  ): Promise<void> {
    try {
      await this.usageLedger.settle(reservationId, response.usage, response.providerId, response.model);
    } catch {
      this.emitEvent({
        type: 'USAGE_SETTLEMENT_FAILURE',
        requestId: response.requestId,
        providerId,
        model: response.model,
        error: 'Persistent usage settlement failed; reservation retained for reconciliation',
        timestamp: Date.now(),
      });
      throw new AiUsageSettlementError(providerId);
    }
  }

  /**
   * Executes a chat completion request with circuit breaking, atomic quota
   * reservation, and policy-guarded dynamic failover.
   */
  public async executeChat(request: AiChatRequest, signal?: AbortSignal): Promise<AiChatResponse> {
    const startTime = Date.now();
    this.emitEvent({
      type: 'REQUEST_START',
      requestId: request.requestId,
      model: request.model || this.primaryProvider.defaultModel,
      timestamp: startTime,
    });

    // 1. Operational Kill Switch Check (Fail-closed)
    if (!isAiEnabled()) {
      throw new AiKillSwitchError();
    }

    // 2. Input Validation Check (Fail-fast non-retryable 400)
    if (!request.requestId || typeof request.requestId !== 'string') {
      throw new AiInvalidInputError('Missing or invalid requestId');
    }
    if (!request.messages || !Array.isArray(request.messages) || request.messages.length === 0) {
      throw new AiInvalidInputError('AI chat request must contain at least one message');
    }

    // 3. Provider Pricing Pre-Flight Check
    const estimatedTokens = request.maxTokens ? Math.min(request.maxTokens, 2048) : 1000;
    // Calculate conservative estimated cost using primary provider's pricing (fails fast on unpriced/invalid model)
    const estimatedCostUsd = this.primaryProvider.calculateCost(estimatedTokens, estimatedTokens, request.model);

    // 4. Token Quota & Spending Ceiling Reservation
    const { reservationId } = await this.usageLedger.reserve({
      userId: request.userId,
      requestId: request.requestId,
      tier: request.planId,
      estimatedTokens,
      estimatedCostUsd,
    });

    try {
      // 3. Attempt Primary Provider
      const response = await this.executeWithPrimary(request, reservationId, signal);
      return response;
    } catch (primaryErr: any) {
      // A provider response was already produced. Never release its reservation
      // or retry it through another provider when durable settlement fails.
      if (primaryErr instanceof AiUsageSettlementError) {
        throw primaryErr;
      }

      // Determine if error is eligible for fallback failover
      const isEligibleForFailover =
        primaryErr instanceof AiGatewayError ? primaryErr.isFailoverEligible : false;

      // If NOT eligible for failover (e.g. 400 invalid input, 401 auth, prompt injection, quota exceeded), cancel and throw
      if (!isEligibleForFailover) {
        await this.usageLedger.cancel(reservationId);
        throw primaryErr;
      }

      // Check if Secondary Provider is configured and circuit breaker allows execution
      const isSecondaryReady =
        this.secondaryProvider.isConfigured() && this.secondaryBreaker.canExecute();

      if (!isSecondaryReady) {
        await this.usageLedger.cancel(reservationId);
        throw primaryErr;
      }

      // 4. Validate Secondary Pricing and reserve difference before dispatch
      let secondaryEstimatedCost: number;
      try {
        secondaryEstimatedCost = this.secondaryProvider.calculateCost(
          estimatedTokens,
          estimatedTokens,
          request.model
        );
      } catch (pricingErr: any) {
        // Missing or invalid secondary pricing -> reject failover safely
        await this.usageLedger.cancel(reservationId);
        throw new AiProviderUnavailableError(
          `Primary provider failed (${primaryErr.message}) and secondary fallback rejected due to invalid pricing: ${pricingErr.message}`,
          this.secondaryProvider.id,
          502
        );
      }

      // If secondary is more expensive than initial reservation, atomically reserve difference
      if (secondaryEstimatedCost > estimatedCostUsd) {
        const deltaCost = secondaryEstimatedCost - estimatedCostUsd;
        try {
          await this.usageLedger.increaseReservation(reservationId, deltaCost);
        } catch (budgetErr: any) {
          // Cannot afford more expensive secondary provider -> cancel and reject fallback
          await this.usageLedger.cancel(reservationId);
          throw budgetErr;
        }
      }

      // 5. Attempt Secondary Provider (Dynamic Fallback)
      this.emitEvent({
        type: 'FALLBACK_TRIGGERED',
        requestId: request.requestId,
        providerId: this.secondaryProvider.id,
        error: primaryErr.message,
        timestamp: Date.now(),
      });

      try {
        const fallbackResponse = await this.executeWithSecondary(request, reservationId, signal);
        return fallbackResponse;
      } catch (secondaryErr: any) {
        // The secondary provider already returned a billable response. Retain
        // its reservation if durable settlement failed; do not cancel it.
        if (secondaryErr instanceof AiUsageSettlementError) {
          throw secondaryErr;
        }
        await this.usageLedger.cancel(reservationId);
        this.emitEvent({
          type: 'FALLBACK_FAILURE',
          requestId: request.requestId,
          providerId: this.secondaryProvider.id,
          error: secondaryErr.message,
          timestamp: Date.now(),
        });

        // Throw descriptive error detailing both failures
        throw new AiProviderUnavailableError(
          `Primary provider failed (${primaryErr.message}) and secondary fallback failed (${secondaryErr.message}).`,
          this.secondaryProvider.id,
          502
        );
      }
    }
  }

  private async executeWithPrimary(
    request: AiChatRequest,
    reservationId: string,
    signal?: AbortSignal
  ): Promise<AiChatResponse> {
    if (!this.primaryBreaker.canExecute()) {
      this.emitEvent({
        type: 'CIRCUIT_OPEN',
        requestId: request.requestId,
        providerId: this.primaryProvider.id,
        timestamp: Date.now(),
      });
      throw new AiCircuitBreakerOpenError(this.primaryProvider.id);
    }

    let response: AiChatResponse;
    try {
      response = await this.primaryProvider.executeChat(request, signal);
    } catch (err: any) {
      if (err instanceof AiGatewayError && err.isRetryable) {
        this.primaryBreaker.recordFailure();
      }
      this.emitEvent({
        type: 'PRIMARY_FAILURE',
        requestId: request.requestId,
        providerId: this.primaryProvider.id,
        error: err.message,
        timestamp: Date.now(),
      });
      throw err;
    }

    this.primaryBreaker.recordSuccess();

    // Settlement is deliberately outside the provider-error catch. A
    // successful provider response must never be treated as a failed call.
    await this.settleProviderUsage(reservationId, response, this.primaryProvider.id);

    this.emitEvent({
      type: 'PRIMARY_SUCCESS',
      requestId: request.requestId,
      providerId: this.primaryProvider.id,
      model: response.model,
      latencyMs: response.latencyMs,
      timestamp: Date.now(),
    });

    return response;
  }

  private async executeWithSecondary(
    request: AiChatRequest,
    reservationId: string,
    signal?: AbortSignal
  ): Promise<AiChatResponse> {
    if (!this.secondaryBreaker.canExecute()) {
      throw new AiCircuitBreakerOpenError(this.secondaryProvider.id);
    }

    let response: AiChatResponse;
    try {
      response = await this.secondaryProvider.executeChat(request, signal);
    } catch (err: any) {
      if (err instanceof AiGatewayError && err.isRetryable) {
        this.secondaryBreaker.recordFailure();
      }
      throw err;
    }

    this.secondaryBreaker.recordSuccess();

    // Settlement is deliberately outside the provider-error catch. A
    // successful provider response must never be treated as a failed call.
    await this.settleProviderUsage(reservationId, response, this.secondaryProvider.id);

    this.emitEvent({
      type: 'FALLBACK_SUCCESS',
      requestId: request.requestId,
      providerId: this.secondaryProvider.id,
      model: response.model,
      latencyMs: response.latencyMs,
      timestamp: Date.now(),
    });

    return {
      ...response,
      fallbackOccurred: true,
    };
  }
}
