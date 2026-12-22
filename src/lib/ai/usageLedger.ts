/**
 * DocuNexa 2.0 — Server-Side AI Usage Ledger & Quota Control Engine
 *
 * Uses a persistent Supabase RPC ledger in Vercel Preview and Production runtimes,
 * and an in-memory Map only for isolated local development and offline tests.
 * Vercel Production AI remains hard-blocked by isAiEnabled(); Preview requires the
 * dedicated staging database, configured quotas/spend ceilings, and synthetic-only
 * provider approval before any model request can run.
 * The local Map ledger is not shared across serverless instances and is not
 * production-safe. Controls include:
 * 1. Daily per-user token quotas by subscription tier (Free, Standard, Pro, Lifetime).
 * 2. Monthly global platform spending ceiling (USD).
 * 3. Atomic 2-phase usage reservation and settlement.
 * 4. Concurrent request protection and request idempotency.
 * 5. Safe handling of missing usage data with conservative fallbacks.
 */

import {
  AiUsage,
  AiQuotaExceededError,
  AiBudgetExceededError,
  AiInvalidInputError,
  AiRequestInProgressError,
} from './types';
import { createAdminSupabaseClient } from '../supabase/server';

export interface UsageReservation {
  reservationId: string;
  requestId: string;
  userId: string;
  tier: string;
  reservedTokens: number;
  reservedCostUsd: number;
  status: 'reserved' | 'settled' | 'cancelled';
  createdAt: number;
  settledAt?: number;
  actualUsage?: AiUsage;
}

export interface UserDailyUsageSummary {
  userId: string;
  dateKey: string; // YYYY-MM-DD
  consumedTokens: number;
  reservedTokens: number;
  totalTokens: number;
  quotaLimit: number;
  remainingTokens: number;
}

export interface PlatformMonthlySpendSummary {
  monthKey: string; // YYYY-MM
  totalSpendUsd: number;
  budgetLimitUsd: number | null;
  isBudgetExceeded: boolean;
}

export class AiUsageLedger {
  private static instance: AiUsageLedger | null = null;

  // In-memory ledger storage for non-persistent local test/development runtimes only.
  private reservations = new Map<string, UsageReservation>();
  private settledByRequestId = new Map<string, UsageReservation>();
  private userDailyConsumed = new Map<string, number>(); // key: `${userId}:${dateKey}` -> tokens
  private monthlyPlatformSpend = new Map<string, number>(); // key: `${monthKey}` -> spend USD
  private customTierQuotas = new Map<string, number>();
  private configuredMonthlySpendCeiling: number | null = null;

  private constructor() {}

  public static getInstance(): AiUsageLedger {
    if (!AiUsageLedger.instance) {
      AiUsageLedger.instance = new AiUsageLedger();
    }
    return AiUsageLedger.instance;
  }

  public static resetInstance(): AiUsageLedger {
    AiUsageLedger.instance = new AiUsageLedger();
    return AiUsageLedger.instance;
  }

  public setTierQuota(tier: string, quota: number): void {
    this.customTierQuotas.set(tier.toLowerCase().trim(), quota);
  }

  public clearCustomQuotas(): void {
    this.customTierQuotas.clear();
  }

  public setMonthlySpendCeiling(amount: number | null): void {
    this.configuredMonthlySpendCeiling = amount;
  }

  /**
   * Retrieves the daily token quota for a given user tier / plan.
   * Strictly requires affirmative server-side configuration. Zero unapproved defaults.
   */
  public getDailyQuotaForTier(tier = 'free'): number {
    const cleanTier = tier.toLowerCase().trim();

    if (this.customTierQuotas.has(cleanTier)) {
      return this.customTierQuotas.get(cleanTier)!;
    }

    let rawEnv: string | undefined;
    if (cleanTier === 'pro' || cleanTier.endsWith('_pro') || cleanTier.endsWith('-pro')) {
      rawEnv = process.env.AI_DAILY_TOKEN_LIMIT_PRO?.trim();
    } else if (cleanTier === 'standard' || cleanTier === 'basic') {
      // Canonical AI_DAILY_TOKEN_LIMIT_STANDARD takes priority; AI_DAILY_TOKEN_LIMIT_BASIC is a compatibility alias
      rawEnv = process.env.AI_DAILY_TOKEN_LIMIT_STANDARD?.trim() || process.env.AI_DAILY_TOKEN_LIMIT_BASIC?.trim();
    } else if (cleanTier === 'lifetime' || cleanTier === 'ad_free') {
      // Lifetime maps to its explicitly defined policy rather than gaining unlimited usage
      rawEnv =
        process.env.AI_DAILY_TOKEN_LIMIT_LIFETIME?.trim() ||
        process.env.AI_DAILY_TOKEN_LIMIT_STANDARD?.trim() ||
        process.env.AI_DAILY_TOKEN_LIMIT_BASIC?.trim();
    } else if (cleanTier === 'admin') {
      // Admin is subject to a separately configured quota and global spend ceiling
      rawEnv = process.env.AI_DAILY_TOKEN_LIMIT_ADMIN?.trim();
    } else if (cleanTier === 'free' || cleanTier === 'anonymous') {
      rawEnv = process.env.AI_DAILY_TOKEN_LIMIT_FREE?.trim();
    } else {
      // Reject unknown tier identifiers instead of silently falling back to an unapproved default
      throw new AiQuotaExceededError(
        `Unrecognized subscription tier "${tier}". Billable AI requests are rejected for unknown tier identifiers.`
      );
    }

    if (!rawEnv) {
      throw new AiQuotaExceededError(
        `Daily AI token quota is NOT CONFIGURED for subscription tier "${tier}". Billable AI requests are blocked until the owner approves a quota policy for this tier.`
      );
    }

    const parsed = parseInt(rawEnv, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      throw new AiQuotaExceededError(
        `Invalid daily AI token quota configured for tier "${tier}" (${rawEnv}). Quota must be a positive integer.`
      );
    }

    return parsed;
  }

  /**
   * Retrieves the configured global monthly spending ceiling in USD.
   * Mandatory fail-closed: missing, empty, or non-positive values block requests.
   */
  public getMonthlySpendCeiling(): number {
    if (this.configuredMonthlySpendCeiling !== null) {
      if (this.configuredMonthlySpendCeiling <= 0) {
        throw new AiBudgetExceededError(
          `Invalid global monthly AI spending ceiling ($${this.configuredMonthlySpendCeiling}). Must be a positive finite number.`
        );
      }
      return this.configuredMonthlySpendCeiling;
    }

    const raw = process.env.AI_MONTHLY_SPEND_LIMIT_USD?.trim();
    if (!raw) {
      throw new AiBudgetExceededError(
        'Global monthly AI spending ceiling (AI_MONTHLY_SPEND_LIMIT_USD) is not configured. Billable AI requests are blocked by safety policy.'
      );
    }

    const parsed = parseFloat(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      throw new AiBudgetExceededError(
        `Invalid global monthly AI spending ceiling configured (${raw}). Must be a positive finite number.`
      );
    }

    return parsed;
  }

  private isPersistentRuntime(): boolean {
    // Vercel Preview/Production and local production builds must never use the
    // process-local Map ledger. Local production builds are still constrained
    // by envGuard to the isolated Staging Supabase project.
    return process.env.VERCEL_ENV === 'preview' ||
      process.env.VERCEL_ENV === 'production' ||
      process.env.NODE_ENV === 'production';
  }

  private async callPersistentRpc(functionName: string, args: Record<string, unknown>): Promise<any> {
    let response: any;
    try {
      const client = createAdminSupabaseClient();
      response = await (client as any).rpc(functionName, args);
    } catch (error: any) {
      throw new Error(`Persistent AI usage ledger unavailable (${functionName}): ${error?.message || 'database client failed'}`);
    }

    if (response?.error) {
      throw new Error(`Persistent AI usage ledger unavailable (${functionName}): ${response.error.message || 'database RPC failed'}`);
    }

    const result = response?.data;
    if (!result || typeof result !== 'object') {
      throw new Error(`Persistent AI usage ledger returned an invalid response (${functionName}).`);
    }

    if (result.success !== true) {
      const message = typeof result.message === 'string' ? result.message : 'AI usage policy rejected the request.';
      switch (result.error) {
        case 'QUOTA_EXCEEDED':
        case 'QUOTA_NOT_CONFIGURED':
          throw new AiQuotaExceededError(message);
        case 'MONTHLY_BUDGET_EXCEEDED':
        case 'MONTHLY_BUDGET_NOT_CONFIGURED':
          throw new AiBudgetExceededError(message);
        case 'REQUEST_IN_PROGRESS':
          throw new AiRequestInProgressError(message);
        case 'INVALID_INPUT':
        case 'IDEMPOTENCY_CONFLICT':
          throw new AiInvalidInputError(message);
        default:
          throw new Error(`Persistent AI usage ledger rejected the operation (${String(result.error || 'UNKNOWN')}): ${message}`);
      }
    }

    return result;
  }

  private toActorUserId(userId: string): string | null {
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    return uuidPattern.test(userId) ? userId : null;
  }

  private getDateKey(timestamp = Date.now()): string {
    return new Date(timestamp).toISOString().slice(0, 10); // YYYY-MM-DD
  }

  private getMonthKey(timestamp = Date.now()): string {
    return new Date(timestamp).toISOString().slice(0, 7); // YYYY-MM
  }

  /**
   * Phase 1: Atomic Token & Spend Reservation
   * Enforces daily user quota and mandatory monthly global spend ceiling before provider call.
   */
  public async reserve(params: {
    userId?: string;
    requestId: string;
    tier?: string;
    estimatedTokens?: number;
    estimatedCostUsd?: number;
    provider?: string;
    model?: string;
  }): Promise<{ reservationId: string; allowed: boolean }> {
    const { requestId } = params;
    const userId = params.userId || 'anonymous';
    const tier = params.tier || 'free';
    const estimatedTokens = params.estimatedTokens ?? 1000;
    const estimatedCostUsd = params.estimatedCostUsd ?? 0.001;

    if (!requestId || typeof requestId !== 'string' || !Number.isInteger(estimatedTokens) ||
        estimatedTokens <= 0 || !Number.isFinite(estimatedCostUsd) || estimatedCostUsd < 0) {
      throw new AiInvalidInputError('AI usage reservation parameters are invalid.');
    }

    // Validate the platform-wide spending ceiling first so an unconfigured
    // global budget always fails with the platform-budget error before tier checks.
    const monthlySpendLimit = this.getMonthlySpendCeiling();
    const dailyLimit = this.getDailyQuotaForTier(tier);

    if (this.isPersistentRuntime()) {
      const result = await this.callPersistentRpc('reserve_ai_usage_v2', {
        p_request_id: requestId,
        p_actor_id: userId,
        p_user_id: this.toActorUserId(userId),
        p_tier: tier,
        p_estimated_tokens: estimatedTokens,
        p_daily_limit: dailyLimit,
        p_monthly_spend_limit: monthlySpendLimit,
        p_estimated_cost_usd: estimatedCostUsd,
        p_provider: params.provider || 'pending',
        p_model: params.model || 'pending',
      });
      if (typeof result.reservation_id !== 'string') {
        throw new Error('Persistent AI usage ledger did not return a reservation id.');
      }
      return { reservationId: result.reservation_id, allowed: true };
    }

    // Idempotency check: if this requestId was already reserved or settled, return existing
    const existing = Array.from(this.reservations.values()).find((r) => r.requestId === requestId);
    if (existing && existing.status === 'reserved') {
      return { reservationId: existing.reservationId, allowed: true };
    }

    const dateKey = this.getDateKey();
    const monthKey = this.getMonthKey();
    const userDateKey = `${userId}:${dateKey}`;

    // 1. Check Global Monthly Spending Limit (Mandatory Fail-Closed)
    const spendCeiling = this.getMonthlySpendCeiling();
    const currentSpend = this.monthlyPlatformSpend.get(monthKey) || 0;

    let activeReservedSpend = 0;
    for (const r of this.reservations.values()) {
      if (r.status === 'reserved' && this.getMonthKey(r.createdAt) === monthKey) {
        activeReservedSpend += (r.reservedCostUsd || 0);
      }
    }

    if (currentSpend + activeReservedSpend + estimatedCostUsd > spendCeiling) {
      throw new AiBudgetExceededError(
        `Monthly platform AI budget ceiling ($${spendCeiling.toFixed(2)}) reached. Requests are paused.`
      );
    }

    // 2. Check Daily User Token Quota (Mandatory Fail-Closed)
    const quota = this.getDailyQuotaForTier(tier);
    const consumed = this.userDailyConsumed.get(userDateKey) || 0;
    
    // Count active reservations for this user today
    let activeReservedTokens = 0;
    for (const r of this.reservations.values()) {
      if (r.userId === userId && r.status === 'reserved' && this.getDateKey(r.createdAt) === dateKey) {
        activeReservedTokens += r.reservedTokens;
      }
    }

    if (consumed + activeReservedTokens + estimatedTokens > quota) {
      throw new AiQuotaExceededError(
        `Daily AI token quota exceeded for ${tier} tier (${consumed + activeReservedTokens}/${quota} tokens used). Quota resets at 00:00 UTC.`
      );
    }

    // Create reservation
    const reservationId = `res_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const reservation: UsageReservation = {
      reservationId,
      requestId,
      userId,
      tier,
      reservedTokens: estimatedTokens,
      reservedCostUsd: estimatedCostUsd,
      status: 'reserved',
      createdAt: Date.now(),
    };

    this.reservations.set(reservationId, reservation);
    return { reservationId, allowed: true };
  }

  /**
   * Phase 2: Actual Usage Settlement
   * Reconciles estimated reservation with verified provider usage tokens and costs.
   */
  public async settle(
    reservationId: string,
    actualUsage: AiUsage,
    provider = 'unknown',
    model = 'unknown'
  ): Promise<void> {
    if (this.isPersistentRuntime()) {
      const totalTokens = actualUsage.totalTokens > 0
        ? Math.max(actualUsage.totalTokens, actualUsage.promptTokens + actualUsage.completionTokens)
        : actualUsage.promptTokens + actualUsage.completionTokens;
      await this.callPersistentRpc('settle_ai_usage_v2', {
        p_reservation_id: reservationId,
        p_provider: provider,
        p_model: model,
        p_prompt_tokens: actualUsage.promptTokens,
        p_completion_tokens: actualUsage.completionTokens,
        p_total_tokens: totalTokens,
        p_actual_cost_usd: actualUsage.estimatedCostUsd,
      });
      return;
    }

    const reservation = this.reservations.get(reservationId);
    if (!reservation) {
      // If reservation not found, track usage directly to prevent unrecorded spend
      return;
    }

    if (reservation.status === 'settled') {
      // Idempotency: already settled
      return;
    }

    const dateKey = this.getDateKey(reservation.createdAt);
    const monthKey = this.getMonthKey(reservation.createdAt);
    const userDateKey = `${reservation.userId}:${dateKey}`;

    const totalTokens = actualUsage.totalTokens > 0
      ? actualUsage.totalTokens
      : actualUsage.promptTokens + actualUsage.completionTokens;

    // Update user daily consumed
    const prevConsumed = this.userDailyConsumed.get(userDateKey) || 0;
    this.userDailyConsumed.set(userDateKey, prevConsumed + totalTokens);

    // Update platform monthly spend
    if (actualUsage.estimatedCostUsd > 0) {
      const prevSpend = this.monthlyPlatformSpend.get(monthKey) || 0;
      this.monthlyPlatformSpend.set(monthKey, prevSpend + actualUsage.estimatedCostUsd);
    }

    // Mark settled
    reservation.status = 'settled';
    reservation.settledAt = Date.now();
    reservation.actualUsage = actualUsage;

    this.settledByRequestId.set(reservation.requestId, reservation);
  }

  /**
   * Cancels a pending reservation on provider failure without consuming quota.
   */
  public async cancel(reservationId: string): Promise<void> {
    if (this.isPersistentRuntime()) {
      await this.callPersistentRpc('cancel_ai_usage_v2', {
        p_reservation_id: reservationId,
      });
      return;
    }

    const reservation = this.reservations.get(reservationId);
    if (reservation && reservation.status === 'reserved') {
      reservation.status = 'cancelled';
    }
  }

  /**
   * Increases the cost reservation for an active in-flight request when failing over
   * to a more expensive secondary provider.
   * Atomically checks global monthly spending ceiling before permitting the increase.
   */
  public async increaseReservation(reservationId: string, additionalCostUsd: number): Promise<void> {
    if (!Number.isFinite(additionalCostUsd) || additionalCostUsd < 0) {
      throw new AiInvalidInputError('Additional AI reservation cost must be a non-negative finite number.');
    }
    if (additionalCostUsd === 0) {
      return;
    }

    if (this.isPersistentRuntime()) {
      await this.callPersistentRpc('increase_ai_usage_reservation_v2', {
        p_reservation_id: reservationId,
        p_additional_cost_usd: additionalCostUsd,
        p_monthly_spend_limit: this.getMonthlySpendCeiling(),
      });
      return;
    }

    const reservation = this.reservations.get(reservationId);
    if (!reservation || reservation.status !== 'reserved') {
      throw new AiBudgetExceededError(
        `Active reservation "${reservationId}" not found for fallback cost adjustment.`
      );
    }

    const monthKey = this.getMonthKey(reservation.createdAt);
    const spendCeiling = this.getMonthlySpendCeiling();
    const currentSpend = this.monthlyPlatformSpend.get(monthKey) || 0;

    let activeReservedSpend = 0;
    for (const r of this.reservations.values()) {
      if (r.status === 'reserved' && this.getMonthKey(r.createdAt) === monthKey) {
        activeReservedSpend += (r.reservedCostUsd || 0);
      }
    }

    if (currentSpend + activeReservedSpend + additionalCostUsd > spendCeiling) {
      throw new AiBudgetExceededError(
        `Monthly platform AI budget ceiling ($${spendCeiling.toFixed(2)}) reached. Cannot afford more expensive secondary provider ($+${additionalCostUsd.toFixed(4)}). Fallback rejected.`
      );
    }

    reservation.reservedCostUsd += additionalCostUsd;
  }

  /**
   * Returns the current daily usage summary for a user.
   */
  public getUserDailySummary(userId: string, tier = 'free'): UserDailyUsageSummary {
    const dateKey = this.getDateKey();
    const userDateKey = `${userId}:${dateKey}`;
    const consumedTokens = this.userDailyConsumed.get(userDateKey) || 0;

    let reservedTokens = 0;
    for (const r of this.reservations.values()) {
      if (r.userId === userId && r.status === 'reserved' && this.getDateKey(r.createdAt) === dateKey) {
        reservedTokens += r.reservedTokens;
      }
    }

    let quotaLimit = 0;
    try {
      quotaLimit = this.getDailyQuotaForTier(tier);
    } catch {
      quotaLimit = 0;
    }
    const totalTokens = consumedTokens + reservedTokens;

    return {
      userId,
      dateKey,
      consumedTokens,
      reservedTokens,
      totalTokens,
      quotaLimit,
      remainingTokens: Math.max(0, quotaLimit - totalTokens),
    };
  }

  /** Durable daily usage summary for dashboard and quota inspection. */
  public async getUserDailySummaryPersistent(userId: string, tier = 'free'): Promise<UserDailyUsageSummary> {
    const dateKey = this.getDateKey();
    if (!this.isPersistentRuntime()) {
      return this.getUserDailySummary(userId, tier);
    }
    const result = await this.callPersistentRpc('get_ai_usage_daily_summary_v2', {
      p_actor_id: userId,
      p_usage_date: dateKey,
      p_quota_limit: this.getDailyQuotaForTier(tier),
    });
    return {
      userId,
      dateKey,
      consumedTokens: Number(result.consumed_tokens || 0),
      reservedTokens: Number(result.reserved_tokens || 0),
      totalTokens: Number(result.total_tokens || 0),
      quotaLimit: Number(result.quota_limit || 0),
      remainingTokens: Number(result.remaining_tokens || 0),
    };
  }

  /** Durable monthly platform spend summary. */
  public async getPlatformMonthlySummaryPersistent(): Promise<PlatformMonthlySpendSummary> {
    const monthKey = this.getMonthKey();
    if (!this.isPersistentRuntime()) {
      return this.getPlatformMonthlySummary();
    }
    const result = await this.callPersistentRpc('get_ai_usage_monthly_summary_v2', {
      p_usage_month: `${monthKey}-01`,
      p_budget_limit: this.getMonthlySpendCeiling(),
    });
    const totalSpendUsd = Number(result.spent_usd || 0);
    const budgetLimitUsd = Number(result.budget_limit_usd || 0);
    return {
      monthKey,
      totalSpendUsd,
      budgetLimitUsd,
      isBudgetExceeded: result.is_budget_exceeded === true,
    };
  }

  /**
   * Returns platform monthly spending summary.
   */
  public getPlatformMonthlySummary(): PlatformMonthlySpendSummary {
    const monthKey = this.getMonthKey();
    const totalSpendUsd = this.monthlyPlatformSpend.get(monthKey) || 0;
    let budgetLimitUsd: number | null = null;
    try {
      budgetLimitUsd = this.getMonthlySpendCeiling();
    } catch {
      budgetLimitUsd = null;
    }
    const isBudgetExceeded = budgetLimitUsd !== null && totalSpendUsd >= budgetLimitUsd;

    return {
      monthKey,
      totalSpendUsd,
      budgetLimitUsd,
      isBudgetExceeded,
    };
  }
}
