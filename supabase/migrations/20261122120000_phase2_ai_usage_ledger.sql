-- ============================================================================
-- DocuNexa 2.0 — Phase 2: AI Usage Ledger & Atomic Token Controls
-- Migration: 20261122120000_phase2_ai_usage_ledger.sql
--
-- DO NOT APPLY TO PRODUCTION WITHOUT OWNER AUTHORIZATION.
-- This migration creates the persistent usage ledger, daily user quota tracking,
-- and atomic stored procedures for token reservation and settlement.
-- ============================================================================

-- 1. Create AI Usage Ledger Table
CREATE TABLE IF NOT EXISTS public.ai_usage_ledger (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    request_id TEXT NOT NULL UNIQUE,
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    prompt_tokens INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    total_tokens INTEGER NOT NULL DEFAULT 0,
    estimated_cost_usd NUMERIC(12, 6) NOT NULL DEFAULT 0.000000,
    status TEXT NOT NULL CHECK (status IN ('reserved', 'settled', 'cancelled')),
    tier TEXT NOT NULL DEFAULT 'free',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    settled_at TIMESTAMPTZ
);

-- Indices for rapid quota lookups and daily/monthly aggregations
CREATE INDEX IF NOT EXISTS idx_ai_usage_user_created ON public.ai_usage_ledger(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ai_usage_request_id ON public.ai_usage_ledger(request_id);
CREATE INDEX IF NOT EXISTS idx_ai_usage_created_at ON public.ai_usage_ledger(created_at);

-- 2. Row Level Security (RLS)
ALTER TABLE public.ai_usage_ledger ENABLE ROW LEVEL SECURITY;

-- Service role has full access
CREATE POLICY "Service role has full access to ai_usage_ledger"
    ON public.ai_usage_ledger
    FOR ALL
    TO service_role
    USING (true)
    WITH CHECK (true);

-- Authenticated users can view their own usage history (read-only)
CREATE POLICY "Users can view own ai usage ledger"
    ON public.ai_usage_ledger
    FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

-- 3. Stored Procedure: Atomic Token Reservation (2-Phase Commit Phase 1)
CREATE OR REPLACE FUNCTION public.reserve_ai_tokens(
    p_request_id TEXT,
    p_user_id UUID,
    p_tier TEXT,
    p_estimated_tokens INTEGER,
    p_daily_limit INTEGER,
    p_monthly_spend_limit NUMERIC,
    p_estimated_cost_usd NUMERIC DEFAULT 0.0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_today_start TIMESTAMPTZ := date_trunc('day', now() AT TIME ZONE 'UTC');
    v_month_start TIMESTAMPTZ := date_trunc('month', now() AT TIME ZONE 'UTC');
    v_today_consumed INTEGER := 0;
    v_today_reserved INTEGER := 0;
    v_month_spend NUMERIC := 0.0;
    v_existing_status TEXT;
BEGIN
    -- Check idempotency
    SELECT status INTO v_existing_status
    FROM public.ai_usage_ledger
    WHERE request_id = p_request_id;

    IF v_existing_status IS NOT NULL THEN
        IF v_existing_status = 'reserved' THEN
            RETURN jsonb_build_object('success', true, 'message', 'Existing reservation active', 'request_id', p_request_id);
        ELSE
            RETURN jsonb_build_object('success', false, 'error', 'REQUEST_ALREADY_SETTLED', 'message', 'Request ID already resolved');
        END IF;
    END IF;

    -- Check Monthly Platform Spend Ceiling (Mandatory Fail-Closed)
    IF p_monthly_spend_limit IS NULL OR p_monthly_spend_limit <= 0 THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'MONTHLY_BUDGET_NOT_CONFIGURED',
            'message', 'Global monthly AI spending ceiling must be explicitly configured'
        );
    END IF;

    -- Calculate total month spend including both settled and active reservations
    SELECT COALESCE(SUM(estimated_cost_usd), 0.0)
    INTO v_month_spend
    FROM public.ai_usage_ledger
    WHERE created_at >= v_month_start
      AND status IN ('settled', 'reserved');

    IF (v_month_spend + COALESCE(p_estimated_cost_usd, 0.0)) > p_monthly_spend_limit THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'MONTHLY_BUDGET_EXCEEDED',
            'message', 'Monthly platform AI budget ceiling reached'
        );
    END IF;

    -- Check Daily User Token Quota (Mandatory Fail-Closed)
    IF p_daily_limit IS NULL OR p_daily_limit <= 0 THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'QUOTA_NOT_CONFIGURED',
            'message', 'Daily token quota for user tier must be explicitly configured'
        );
    END IF;

    IF p_user_id IS NOT NULL THEN
        -- Sum today's settled tokens
        SELECT COALESCE(SUM(total_tokens), 0)
        INTO v_today_consumed
        FROM public.ai_usage_ledger
        WHERE user_id = p_user_id
          AND created_at >= v_today_start
          AND status = 'settled';

        -- Sum today's active pending reservations
        SELECT COALESCE(SUM(total_tokens), 0)
        INTO v_today_reserved
        FROM public.ai_usage_ledger
        WHERE user_id = p_user_id
          AND created_at >= v_today_start
          AND status = 'reserved';

        IF (v_today_consumed + v_today_reserved + p_estimated_tokens) > p_daily_limit THEN
            RETURN jsonb_build_object(
                'success', false,
                'error', 'QUOTA_EXCEEDED',
                'message', 'Daily token quota exceeded for tier',
                'consumed', v_today_consumed,
                'reserved', v_today_reserved,
                'limit', p_daily_limit
            );
        END IF;
    END IF;

    -- Insert atomic reservation
    INSERT INTO public.ai_usage_ledger (
        request_id,
        user_id,
        provider,
        model,
        total_tokens,
        estimated_cost_usd,
        status,
        tier
    ) VALUES (
        p_request_id,
        p_user_id,
        'pending',
        'pending',
        p_estimated_tokens,
        COALESCE(p_estimated_cost_usd, 0.0),
        'reserved',
        COALESCE(p_tier, 'free')
    );

    RETURN jsonb_build_object(
        'success', true,
        'request_id', p_request_id,
        'reserved_tokens', p_estimated_tokens
    );
END;
$$;

-- 4. Stored Procedure: Atomic Usage Settlement (2-Phase Commit Phase 2)
CREATE OR REPLACE FUNCTION public.settle_ai_tokens(
    p_request_id TEXT,
    p_provider TEXT,
    p_model TEXT,
    p_prompt_tokens INTEGER,
    p_completion_tokens INTEGER,
    p_estimated_cost_usd NUMERIC
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_total INTEGER := p_prompt_tokens + p_completion_tokens;
    v_row_count INTEGER;
BEGIN
    UPDATE public.ai_usage_ledger
    SET provider = p_provider,
        model = p_model,
        prompt_tokens = p_prompt_tokens,
        completion_tokens = p_completion_tokens,
        total_tokens = v_total,
        estimated_cost_usd = COALESCE(p_estimated_cost_usd, 0.0),
        status = 'settled',
        settled_at = now()
    WHERE request_id = p_request_id
      AND status = 'reserved';

    GET DIAGNOSTICS v_row_count = ROW_COUNT;

    IF v_row_count = 0 THEN
        -- Check if already settled (idempotent success)
        IF EXISTS (SELECT 1 FROM public.ai_usage_ledger WHERE request_id = p_request_id AND status = 'settled') THEN
            RETURN jsonb_build_object('success', true, 'message', 'Already settled (idempotent)');
        END IF;
        RETURN jsonb_build_object('success', false, 'error', 'RESERVATION_NOT_FOUND', 'message', 'No active reservation found to settle');
    END IF;

    RETURN jsonb_build_object('success', true, 'request_id', p_request_id, 'total_tokens', v_total);
END;
$$;

-- 5. Stored Procedure: Cancel Reservation
CREATE OR REPLACE FUNCTION public.cancel_ai_tokens(
    p_request_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_row_count INTEGER;
BEGIN
    UPDATE public.ai_usage_ledger
    SET status = 'cancelled',
        settled_at = now()
    WHERE request_id = p_request_id
      AND status = 'reserved';

    GET DIAGNOSTICS v_row_count = ROW_COUNT;

    RETURN jsonb_build_object('success', true, 'cancelled_count', v_row_count);
END;
$$;

-- 6. Stored Procedure: Atomic Additional Reservation for Fallback Provider Difference
CREATE OR REPLACE FUNCTION public.increase_ai_reservation(
    p_request_id TEXT,
    p_additional_cost_usd NUMERIC,
    p_monthly_spend_limit NUMERIC
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_month_start TIMESTAMPTZ := date_trunc('month', now() AT TIME ZONE 'UTC');
    v_month_spend NUMERIC := 0.0;
    v_row_count INTEGER;
BEGIN
    IF p_monthly_spend_limit IS NULL OR p_monthly_spend_limit <= 0 THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'MONTHLY_BUDGET_NOT_CONFIGURED',
            'message', 'Global monthly AI spending ceiling must be explicitly configured'
        );
    END IF;

    IF p_additional_cost_usd IS NULL OR p_additional_cost_usd < 0 THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'INVALID_DELTA',
            'message', 'Additional cost must be non-negative'
        );
    END IF;

    -- Check monthly budget including existing settled, reserved, and the delta
    SELECT COALESCE(SUM(estimated_cost_usd), 0.0)
    INTO v_month_spend
    FROM public.ai_usage_ledger
    WHERE created_at >= v_month_start
      AND status IN ('settled', 'reserved');

    IF (v_month_spend + p_additional_cost_usd) > p_monthly_spend_limit THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'MONTHLY_BUDGET_EXCEEDED',
            'message', 'Monthly platform AI budget ceiling exceeded by fallback cost'
        );
    END IF;

    UPDATE public.ai_usage_ledger
    SET estimated_cost_usd = estimated_cost_usd + p_additional_cost_usd
    WHERE request_id = p_request_id
      AND status = 'reserved';

    GET DIAGNOSTICS v_row_count = ROW_COUNT;

    IF v_row_count = 0 THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'RESERVATION_NOT_FOUND',
            'message', 'Active reservation not found for cost increase'
        );
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'request_id', p_request_id,
        'additional_cost', p_additional_cost_usd
    );
END;
$$;
