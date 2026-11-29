-- ============================================================================
-- DocuNexa 2.0 — Harden AI Usage Ledger Settlement & Reservation Idempotency
-- Migration: 20261129172854_harden_ai_usage_ledger_settlement_validation.sql
--
-- Target: Staging (geohojaknkovgecxgroa) first.
-- Hardens settle_ai_tokens input validation & idempotency (including cost),
-- and enforces parameter-matching idempotency in reserve_ai_tokens.
-- ============================================================================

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
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_today_start TIMESTAMPTZ := (date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC');
    v_month_start TIMESTAMPTZ := (date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC');
    v_today_consumed INTEGER := 0;
    v_today_reserved INTEGER := 0;
    v_month_spend NUMERIC := 0.0;
    v_existing public.ai_usage_ledger%ROWTYPE;
    v_clean_tier TEXT := COALESCE(NULLIF(btrim(p_tier), ''), 'free');
BEGIN
    IF p_request_id IS NULL OR btrim(p_request_id) = '' THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_REQUEST_ID');
    END IF;
    IF p_estimated_tokens IS NULL OR p_estimated_tokens < 0 OR p_daily_limit IS NULL OR p_daily_limit <= 0 THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_QUOTA_OR_TOKENS');
    END IF;
    IF p_monthly_spend_limit IS NULL OR p_monthly_spend_limit <= 0 OR p_estimated_cost_usd IS NULL OR p_estimated_cost_usd < 0 THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_BUDGET_OR_COST');
    END IF;

    -- Deterministic lock order: 1) global monthly budget, 2) user/anonymous daily quota
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtext('ai_usage_global:' || to_char(v_month_start AT TIME ZONE 'UTC', 'YYYY-MM'))
    );
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtext('ai_usage_daily:' || COALESCE(p_user_id::text, '__anonymous__') || ':' || to_char(v_today_start AT TIME ZONE 'UTC', 'YYYY-MM-DD'))
    );

    SELECT * INTO v_existing
    FROM public.ai_usage_ledger
    WHERE request_id = p_request_id;

    IF FOUND THEN
        IF v_existing.status = 'reserved' THEN
            IF v_existing.user_id IS NOT DISTINCT FROM p_user_id
               AND v_existing.tier = v_clean_tier
               AND v_existing.total_tokens = p_estimated_tokens
               AND v_existing.estimated_cost_usd = p_estimated_cost_usd THEN
                RETURN jsonb_build_object('success', true, 'message', 'Existing reservation active', 'request_id', p_request_id);
            END IF;
            RETURN jsonb_build_object('success', false, 'error', 'REQUEST_ID_PARAMETER_MISMATCH');
        ELSE
            RETURN jsonb_build_object('success', false, 'error', 'REQUEST_ALREADY_FINALIZED', 'status', v_existing.status);
        END IF;
    END IF;

    SELECT
        COALESCE(SUM(CASE WHEN status = 'settled' THEN total_tokens ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN status = 'reserved' THEN total_tokens ELSE 0 END), 0)
    INTO v_today_consumed, v_today_reserved
    FROM public.ai_usage_ledger
    WHERE ((p_user_id IS NULL AND user_id IS NULL) OR user_id = p_user_id)
      AND created_at >= v_today_start;

    IF (v_today_consumed + v_today_reserved + p_estimated_tokens) > p_daily_limit THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'DAILY_QUOTA_EXCEEDED',
            'used', v_today_consumed + v_today_reserved,
            'limit', p_daily_limit
        );
    END IF;

    SELECT COALESCE(SUM(estimated_cost_usd), 0.0)
    INTO v_month_spend
    FROM public.ai_usage_ledger
    WHERE status IN ('reserved', 'settled')
      AND created_at >= v_month_start;

    IF (v_month_spend + p_estimated_cost_usd) > p_monthly_spend_limit THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'MONTHLY_BUDGET_EXCEEDED',
            'spend', v_month_spend,
            'limit', p_monthly_spend_limit
        );
    END IF;

    INSERT INTO public.ai_usage_ledger (
        request_id, user_id, provider, model, total_tokens, estimated_cost_usd, status, tier
    ) VALUES (
        p_request_id, p_user_id, 'pending', 'pending', p_estimated_tokens, p_estimated_cost_usd, 'reserved', v_clean_tier
    );

    RETURN jsonb_build_object('success', true, 'request_id', p_request_id, 'status', 'reserved');
END;
$$;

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
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_row public.ai_usage_ledger%ROWTYPE;
    v_total INTEGER;
    v_month_start TIMESTAMPTZ := (date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC');
BEGIN
    IF p_request_id IS NULL OR btrim(p_request_id) = '' THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_REQUEST_ID');
    END IF;
    IF p_provider IS NULL OR btrim(p_provider) = '' OR p_model IS NULL OR btrim(p_model) = '' THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_PROVIDER_OR_MODEL');
    END IF;
    IF p_prompt_tokens IS NULL OR p_prompt_tokens < 0 OR p_completion_tokens IS NULL OR p_completion_tokens < 0 THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_TOKEN_COUNTS');
    END IF;
    IF p_estimated_cost_usd IS NULL OR p_estimated_cost_usd < 0 THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_SETTLEMENT_COST');
    END IF;

    v_total := p_prompt_tokens + p_completion_tokens;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtext('ai_usage_global:' || to_char(v_month_start AT TIME ZONE 'UTC', 'YYYY-MM'))
    );

    SELECT * INTO v_row
    FROM public.ai_usage_ledger
    WHERE request_id = p_request_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'RESERVATION_NOT_FOUND');
    END IF;

    IF v_row.status = 'settled' THEN
        IF v_row.provider = p_provider
           AND v_row.model = p_model
           AND v_row.prompt_tokens = p_prompt_tokens
           AND v_row.completion_tokens = p_completion_tokens
           AND v_row.estimated_cost_usd = p_estimated_cost_usd THEN
            RETURN jsonb_build_object('success', true, 'message', 'Already settled', 'request_id', p_request_id);
        END IF;
        RETURN jsonb_build_object('success', false, 'error', 'CONFLICTING_SETTLEMENT');
    END IF;

    IF v_row.status <> 'reserved' THEN
        RETURN jsonb_build_object('success', false, 'error', 'RESERVATION_NOT_ACTIVE', 'status', v_row.status);
    END IF;

    UPDATE public.ai_usage_ledger
    SET provider = p_provider,
        model = p_model,
        prompt_tokens = p_prompt_tokens,
        completion_tokens = p_completion_tokens,
        total_tokens = v_total,
        estimated_cost_usd = p_estimated_cost_usd,
        status = 'settled',
        settled_at = now()
    WHERE request_id = p_request_id;

    RETURN jsonb_build_object('success', true, 'request_id', p_request_id, 'status', 'settled');
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_ai_tokens(TEXT, UUID, TEXT, INTEGER, INTEGER, NUMERIC, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_ai_tokens(TEXT, UUID, TEXT, INTEGER, INTEGER, NUMERIC, NUMERIC) TO service_role;

REVOKE ALL ON FUNCTION public.settle_ai_tokens(TEXT, TEXT, TEXT, INTEGER, INTEGER, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_ai_tokens(TEXT, TEXT, TEXT, INTEGER, INTEGER, NUMERIC) TO service_role;
