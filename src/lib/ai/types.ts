/**
 * DocuNexa 2.0 — AI Gateway Type Definitions & Error Hierarchy
 *
 * Enforces strict typing for provider contracts, model requests,
 * token accounting, health states, and error classification.
 */

export type AiProviderId = 'nvidia' | 'secondary' | 'mock';

export type AiProviderHealth = 'HEALTHY' | 'DEGRADED' | 'UNHEALTHY' | 'CIRCUIT_OPEN';

export interface AiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiChatRequest {
  requestId: string;
  attemptId?: string;
  userId?: string;
  planId?: string;
  messages: AiMessage[];
  model?: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  responseFormat?: { type: 'json_object' };
  metadata?: Record<string, string | number | boolean>;
}

export interface AiUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

export interface AiChatResponse {
  requestId: string;
  attemptId: string;
  providerId: AiProviderId;
  model: string;
  content: string;
  usage: AiUsage;
  latencyMs: number;
  fallbackOccurred: boolean;
  rawResponse?: any;
}

// ----------------------------------------------------------------------------
// ERROR HIERARCHY
// ----------------------------------------------------------------------------

export type AiErrorCode =
  | 'RATE_LIMIT_EXCEEDED'
  | 'TIMEOUT'
  | 'PROVIDER_UNAVAILABLE'
  | 'CONNECTION_ERROR'
  | 'CIRCUIT_BREAKER_OPEN'
  | 'INVALID_INPUT'
  | 'AUTHENTICATION_ERROR'
  | 'SECURITY_REJECTION'
  | 'SCHEMA_VALIDATION_ERROR'
  | 'QUOTA_EXCEEDED'
  | 'MONTHLY_BUDGET_EXCEEDED'
  | 'INVALID_PRICING'
  | 'KILL_SWITCH_ACTIVE'
  | 'GATEWAY_ERROR';

export class AiGatewayError extends Error {
  public readonly code: AiErrorCode;
  public readonly isRetryable: boolean;
  public readonly isFailoverEligible: boolean;
  public readonly providerId?: AiProviderId;
  public readonly statusCode: number;

  constructor(
    message: string,
    options: {
      code: AiErrorCode;
      isRetryable: boolean;
      isFailoverEligible: boolean;
      providerId?: AiProviderId;
      statusCode?: number;
      cause?: Error;
    }
  ) {
    super(message);
    this.name = 'AiGatewayError';
    this.code = options.code;
    this.isRetryable = options.isRetryable;
    this.isFailoverEligible = options.isFailoverEligible;
    this.providerId = options.providerId;
    this.statusCode = options.statusCode || 500;
    if (options.cause) {
      this.cause = options.cause;
    }
  }
}

// Retryable / Failover-Eligible Transient Errors
export class AiRateLimitError extends AiGatewayError {
  constructor(message = 'Upstream AI provider rate limit exceeded', providerId?: AiProviderId) {
    super(message, {
      code: 'RATE_LIMIT_EXCEEDED',
      isRetryable: true,
      isFailoverEligible: true,
      providerId,
      statusCode: 429,
    });
    this.name = 'AiRateLimitError';
  }
}

export class AiTimeoutError extends AiGatewayError {
  constructor(message = 'Upstream AI provider request timed out', providerId?: AiProviderId) {
    super(message, {
      code: 'TIMEOUT',
      isRetryable: true,
      isFailoverEligible: true,
      providerId,
      statusCode: 504,
    });
    this.name = 'AiTimeoutError';
  }
}

export class AiProviderUnavailableError extends AiGatewayError {
  constructor(message = 'Upstream AI provider unavailable (5xx response)', providerId?: AiProviderId, statusCode = 502) {
    super(message, {
      code: 'PROVIDER_UNAVAILABLE',
      isRetryable: true,
      isFailoverEligible: true,
      providerId,
      statusCode,
    });
    this.name = 'AiProviderUnavailableError';
  }
}

export class AiConnectionError extends AiGatewayError {
  constructor(message = 'Failed to connect to upstream AI provider', providerId?: AiProviderId) {
    super(message, {
      code: 'CONNECTION_ERROR',
      isRetryable: true,
      isFailoverEligible: true,
      providerId,
      statusCode: 503,
    });
    this.name = 'AiConnectionError';
  }
}

export class AiCircuitBreakerOpenError extends AiGatewayError {
  constructor(providerId: AiProviderId) {
    super(`Circuit breaker is OPEN for provider "${providerId}". Fast-failing requests.`, {
      code: 'CIRCUIT_BREAKER_OPEN',
      isRetryable: false,
      isFailoverEligible: true,
      providerId,
      statusCode: 503,
    });
    this.name = 'AiCircuitBreakerOpenError';
  }
}

// Non-Retryable Errors (Never Failover)
export class AiInvalidInputError extends AiGatewayError {
  constructor(message = 'Invalid request input provided to AI Gateway') {
    super(message, {
      code: 'INVALID_INPUT',
      isRetryable: false,
      isFailoverEligible: false,
      statusCode: 400,
    });
    this.name = 'AiInvalidInputError';
  }
}

export class AiAuthenticationError extends AiGatewayError {
  constructor(message = 'Provider authentication failed or API key rejected', providerId?: AiProviderId) {
    super(message, {
      code: 'AUTHENTICATION_ERROR',
      isRetryable: false,
      isFailoverEligible: false,
      providerId,
      statusCode: 401,
    });
    this.name = 'AiAuthenticationError';
  }
}

export class AiSecurityRejectionError extends AiGatewayError {
  constructor(message = 'Request rejected by AI security policy (prompt injection / privacy violation)') {
    super(message, {
      code: 'SECURITY_REJECTION',
      isRetryable: false,
      isFailoverEligible: false,
      statusCode: 400,
    });
    this.name = 'AiSecurityRejectionError';
  }
}

export class AiSchemaValidationError extends AiGatewayError {
  constructor(message = 'Model output violated required application schema', providerId?: AiProviderId) {
    super(message, {
      code: 'SCHEMA_VALIDATION_ERROR',
      isRetryable: false,
      isFailoverEligible: false,
      providerId,
      statusCode: 422,
    });
    this.name = 'AiSchemaValidationError';
  }
}

export class AiQuotaExceededError extends AiGatewayError {
  constructor(message = 'Daily AI token quota exceeded for user') {
    super(message, {
      code: 'QUOTA_EXCEEDED',
      isRetryable: false,
      isFailoverEligible: false,
      statusCode: 429,
    });
    this.name = 'AiQuotaExceededError';
  }
}

export class AiBudgetExceededError extends AiGatewayError {
  constructor(message = 'Monthly platform AI spending ceiling has been reached') {
    super(message, {
      code: 'MONTHLY_BUDGET_EXCEEDED',
      isRetryable: false,
      isFailoverEligible: false,
      statusCode: 503,
    });
    this.name = 'AiBudgetExceededError';
  }
}

/**
 * Provider execution succeeded, but durable usage settlement failed.
 * This error is non-retryable and must never release the reservation.
 */
export class AiUsageSettlementError extends AiGatewayError {
  constructor(providerId: AiProviderId) {
    super(
      'The AI provider returned a response, but usage could not be durably recorded. Its reservation remains active for reconciliation; the gateway will not retry through another provider.',
      {
        code: 'GATEWAY_ERROR',
        isRetryable: false,
        isFailoverEligible: false,
        providerId,
        statusCode: 503,
      }
    );
    this.name = 'AiUsageSettlementError';
  }
}

/**
 * An existing active reservation must not be replayed to a billable provider.
 */
export class AiRequestInProgressError extends AiGatewayError {
  constructor() {
    super(
      'This request already has an active usage reservation. It will not be executed again until the reservation is reconciled.',
      {
        code: 'GATEWAY_ERROR',
        isRetryable: false,
        isFailoverEligible: false,
        statusCode: 409,
      }
    );
    this.name = 'AiRequestInProgressError';
  }
}

export class AiKillSwitchError extends AiGatewayError {
  constructor(message = 'AI assistant is temporarily paused by administrator policy') {
    super(message, {
      code: 'KILL_SWITCH_ACTIVE',
      isRetryable: false,
      isFailoverEligible: false,
      statusCode: 503,
    });
    this.name = 'AiKillSwitchError';
  }
}

export class AiPricingError extends AiGatewayError {
  constructor(message = 'Model pricing is unconfigured or invalid', providerId?: AiProviderId) {
    super(message, {
      code: 'INVALID_PRICING',
      isRetryable: false,
      isFailoverEligible: false,
      providerId,
      statusCode: 500,
    });
    this.name = 'AiPricingError';
  }
}

export class AiBudgetConfigurationError extends AiGatewayError {
  constructor(message = 'Global monthly spending ceiling is unconfigured or invalid') {
    super(message, {
      code: 'MONTHLY_BUDGET_EXCEEDED',
      isRetryable: false,
      isFailoverEligible: false,
      statusCode: 503,
    });
    this.name = 'AiBudgetConfigurationError';
  }
}

// ----------------------------------------------------------------------------
// PROVIDER ADAPTER INTERFACE
// ----------------------------------------------------------------------------

export interface AiProviderAdapter {
  readonly id: AiProviderId;
  readonly name: string;
  readonly defaultModel: string;

  isConfigured(): boolean;
  getHealth(): AiProviderHealth;
  executeChat(request: AiChatRequest, signal?: AbortSignal): Promise<AiChatResponse>;
  calculateCost(promptTokens: number, completionTokens: number, model?: string): number;
}
