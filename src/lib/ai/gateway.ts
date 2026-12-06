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
import { resolveNvidiaModel } from './modelRouting';

export interface GatewayEvent {
  type:
    | 'REQUEST_START'
    | 'PRIMARY_SUCCESS'
    | 'PRIMARY_FAILURE'
    | 'FALLBACK_TRIGGERED'
    | 'FALLBACK_SUCCESS'
    | 'FALLBACK_FAILURE'
    | 'CIRCUIT_OPEN';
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
   * Executes a chat completion request with circuit breaking, atomic quota
   * reservation, and policy-guarded dynamic failover.
   */
  public async executeChat(request: AiChatRequest, signal?: AbortSignal): Promise<AiChatResponse> {
    // Every NVIDIA task resolves to the one configured Nemotron 3 Ultra model.
    // Per-request model overrides are rejected by resolveNvidiaModel.
    const routedRequest: AiChatRequest = {
      ...request,
      model: resolveNvidiaModel(request.metadata?.task, request.model),
    };
    const startTime = Date.now();
    this.emitEvent({
      type: 'REQUEST_START',
      requestId: routedRequest.requestId,
      model: routedRequest.model,
      timestamp: startTime,
    });

    // 1. Operational Kill Switch Check (Fail-closed)
    if (!isAiEnabled()) {
      throw new AiKillSwitchError();
    }

    // 2. Input Validation Check (Fail-fast non-retryable 400)
    if (!routedRequest.requestId || typeof routedRequest.requestId !== 'string') {
      throw new AiInvalidInputError('Missing or invalid requestId');
    }
    if (!routedRequest.messages || !Array.isArray(routedRequest.messages) || routedRequest.messages.length === 0) {
      throw new AiInvalidInputError('AI chat request must contain at least one message');
    }

    // 3. Provider Pricing Pre-Flight Check, using the exact model selected for this task.
    const estimatedTokens = routedRequest.maxTokens ? Math.min(routedRequest.maxTokens, 2048) : 1000;
    const estimatedCostUsd = this.primaryProvider.calculateCost(estimatedTokens, estimatedTokens, routedRequest.model);

    // 4. Token Quota & Spending Ceiling Reservation
    const { reservationId } = await this.usageLedger.reserve({
      userId: routedRequest.userId,
      requestId: routedRequest.requestId,
      tier: routedRequest.planId,
      estimatedTokens,
      estimatedCostUsd,
      provider: this.primaryProvider.id,
      model: routedRequest.model,
    });

    try {
      const response = await this.executeWithPrimary(routedRequest, reservationId, signal);
      return response;
    } catch (primaryErr: any) {
      const isEligibleForFailover =
        primaryErr instanceof AiGatewayError ? primaryErr.isFailoverEligible : false;

      if (!isEligibleForFailover) {
        // A provider may already have returned a billable response. If durable
        // settlement failed, retain the reservation for reconciliation instead
        // of releasing quota/spend or sending a duplicate fallback request.
        if (!(primaryErr instanceof AiUsageSettlementError)) {
          await this.usageLedger.cancel(reservationId);
        }
        throw primaryErr;
      }

      const isSecondaryReady =
        this.secondaryProvider.isConfigured() && this.secondaryBreaker.canExecute();

      if (!isSecondaryReady) {
        await this.usageLedger.cancel(reservationId);
        throw primaryErr;
      }

      let secondaryEstimatedCost: number;
      try {
        secondaryEstimatedCost = this.secondaryProvider.calculateCost(
          estimatedTokens,
          estimatedTokens,
          this.secondaryProvider.defaultModel
        );
      } catch (pricingErr: any) {
        await this.usageLedger.cancel(reservationId);
        throw new AiProviderUnavailableError(
          `Primary provider failed (${primaryErr.message}) and secondary fallback rejected due to invalid pricing: ${pricingErr.message}`,
          this.secondaryProvider.id,
          502
        );
      }

      if (secondaryEstimatedCost > estimatedCostUsd) {
        const deltaCost = secondaryEstimatedCost - estimatedCostUsd;
        try {
          await this.usageLedger.increaseReservation(reservationId, deltaCost);
        } catch (budgetErr: any) {
          await this.usageLedger.cancel(reservationId);
          throw budgetErr;
        }
      }

      this.emitEvent({
        type: 'FALLBACK_TRIGGERED',
        requestId: routedRequest.requestId,
        providerId: this.secondaryProvider.id,
        error: primaryErr.message,
        timestamp: Date.now(),
      });

      try {
        const fallbackRequest: AiChatRequest = {
          ...routedRequest,
          model: this.secondaryProvider.defaultModel,
        };
        return await this.executeWithSecondary(fallbackRequest, reservationId, signal);
      } catch (secondaryErr: any) {
        if (!(secondaryErr instanceof AiUsageSettlementError)) {
          await this.usageLedger.cancel(reservationId);
        }
        this.emitEvent({
          type: 'FALLBACK_FAILURE',
          requestId: routedRequest.requestId,
          providerId: this.secondaryProvider.id,
          error: secondaryErr.message,
          timestamp: Date.now(),
        });
        if (secondaryErr instanceof AiUsageSettlementError) {
          throw secondaryErr;
        }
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

    try {
      const response = await this.primaryProvider.executeChat(request, signal);
      this.primaryBreaker.recordSuccess();

      // Settle usage atomically. If settlement fails, preserve the reservation:
      // the provider may already have charged us, so never release it or fail over.
      try {
        await this.usageLedger.settle(reservationId, response.usage, this.primaryProvider.id, response.model);
      } catch (settlementError: any) {
        throw new AiUsageSettlementError(
          `Primary provider returned a response, but durable usage settlement failed. Reservation ${reservationId} remains active for reconciliation: ${settlementError?.message || 'unknown database error'}`
        );
      }

      this.emitEvent({
        type: 'PRIMARY_SUCCESS',
        requestId: request.requestId,
        providerId: this.primaryProvider.id,
        model: response.model,
        latencyMs: response.latencyMs,
        timestamp: Date.now(),
      });

      return response;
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
  }

  private async executeWithSecondary(
    request: AiChatRequest,
    reservationId: string,
    signal?: AbortSignal
  ): Promise<AiChatResponse> {
    if (!this.secondaryBreaker.canExecute()) {
      throw new AiCircuitBreakerOpenError(this.secondaryProvider.id);
    }

    try {
      const response = await this.secondaryProvider.executeChat(request, signal);
      this.secondaryBreaker.recordSuccess();

      // Settle usage atomically. Preserve the reservation on failure because the
      // fallback provider may already have charged for this completed response.
      try {
        await this.usageLedger.settle(reservationId, response.usage, this.secondaryProvider.id, response.model);
      } catch (settlementError: any) {
        throw new AiUsageSettlementError(
          `Fallback provider returned a response, but durable usage settlement failed. Reservation ${reservationId} remains active for reconciliation: ${settlementError?.message || 'unknown database error'}`
        );
      }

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
    } catch (err: any) {
      if (err instanceof AiGatewayError && err.isRetryable) {
        this.secondaryBreaker.recordFailure();
      }
      throw err;
    }
  }
}
