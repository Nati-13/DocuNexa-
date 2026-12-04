-- ============================================================================
-- DocuNexa 2.0 — Serialize AI Usage Budget Ledger & Harden RPC Security
-- Migration: 20261129170117_serialize_ai_usage_budget_ledger.sql
--
-- Target: Staging (geohojaknkovgecxgroa) first.
-- Adds deterministic pg_advisory_xact_lock serialization, anonymous daily quota
-- enforcement, hardened pg_catalog-first search_path, and service_role-only
-- EXECUTE grants on all four AI usage ledger RPCs.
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
    v_today_start TIMESTAMPTZ := date_trunc('day', now() AT TIME ZONE 'UTC');
    v_month_start TIMESTAMPTZ := date_trunc('month', now() AT TIME ZONE 'UTC');
    v_today_consumed INTEGER := 0;
    v_today_reserved INTEGER := 0;
    v_month_spend NUMERIC := 0.0;
    v_existing_status TEXT;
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
        pg_catalog.hashtext('ai_usage_global:' || to_char(v_month_start, 'YYYY-MM'))
    );
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtext('ai_usage_daily:' || COALESCE(p_user_id::text, '__anonymous__') || ':' || to_char(v_today_start, 'YYYY-MM-DD'))
    );

    SELECT status INTO v_existing_status
    FROM public.ai_usage_ledger
    WHERE request_id = p_request_id;

    IF v_existing_status IS NOT NULL THEN
        IF v_existing_status = 'reserved' THEN
            RETURN jsonb_build_object('success', true, 'message', 'Existing reservation active', 'request_id', p_request_id);
        ELSE
            RETURN jsonb_build_object('success', false, 'error', 'REQUEST_ALREADY_FINALIZED', 'status', v_existing_status);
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
        p_request_id, p_user_id, 'pending', 'pending', p_estimated_tokens, p_estimated_cost_usd, 'reserved', COALESCE(NULLIF(btrim(p_tier), ''), 'free')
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
    v_total INTEGER := GREATEST(0, COALESCE(p_prompt_tokens, 0)) + GREATEST(0, COALESCE(p_completion_tokens, 0));
    v_month_start TIMESTAMPTZ := date_trunc('month', now() AT TIME ZONE 'UTC');
BEGIN
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtext('ai_usage_global:' || to_char(v_month_start, 'YYYY-MM'))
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
           AND v_row.completion_tokens = p_completion_tokens THEN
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

CREATE OR REPLACE FUNCTION public.cancel_ai_tokens(
    p_request_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_row public.ai_usage_ledger%ROWTYPE;
BEGIN
    SELECT * INTO v_row
    FROM public.ai_usage_ledger
    WHERE request_id = p_request_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'RESERVATION_NOT_FOUND');
    END IF;

    IF v_row.status = 'cancelled' THEN
        RETURN jsonb_build_object('success', true, 'message', 'Already cancelled', 'request_id', p_request_id);
    END IF;

    IF v_row.status <> 'reserved' THEN
        RETURN jsonb_build_object('success', false, 'error', 'CANNOT_CANCEL_FINALIZED', 'status', v_row.status);
    END IF;

    UPDATE public.ai_usage_ledger
    SET status = 'cancelled',
        settled_at = now()
    WHERE request_id = p_request_id;

    RETURN jsonb_build_object('success', true, 'request_id', p_request_id, 'status', 'cancelled');
END;
$$;

CREATE OR REPLACE FUNCTION public.increase_ai_reservation(
    p_request_id TEXT,
    p_additional_cost_usd NUMERIC,
    p_monthly_spend_limit NUMERIC
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_row public.ai_usage_ledger%ROWTYPE;
    v_month_start TIMESTAMPTZ := date_trunc('month', now() AT TIME ZONE 'UTC');
    v_month_spend NUMERIC := 0.0;
BEGIN
    IF p_additional_cost_usd IS NULL OR p_additional_cost_usd < 0 OR p_monthly_spend_limit IS NULL OR p_monthly_spend_limit <= 0 THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_INCREASE_ARGS');
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtext('ai_usage_global:' || to_char(v_month_start, 'YYYY-MM'))
    );

    SELECT * INTO v_row
    FROM public.ai_usage_ledger
    WHERE request_id = p_request_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'RESERVATION_NOT_FOUND');
    END IF;

    IF v_row.status <> 'reserved' THEN
        RETURN jsonb_build_object('success', false, 'error', 'RESERVATION_NOT_ACTIVE', 'status', v_row.status);
    END IF;

    SELECT COALESCE(SUM(estimated_cost_usd), 0.0)
    INTO v_month_spend
    FROM public.ai_usage_ledger
    WHERE status IN ('reserved', 'settled')
      AND created_at >= v_month_start;

    IF (v_month_spend + p_additional_cost_usd) > p_monthly_spend_limit THEN
        RETURN jsonb_build_object('success', false, 'error', 'MONTHLY_BUDGET_EXCEEDED', 'spend', v_month_spend, 'limit', p_monthly_spend_limit);
    END IF;

    UPDATE public.ai_usage_ledger
    SET estimated_cost_usd = estimated_cost_usd + p_additional_cost_usd
    WHERE request_id = p_request_id;

    RETURN jsonb_build_object('success', true, 'request_id', p_request_id);
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_ai_tokens(TEXT, UUID, TEXT, INTEGER, INTEGER, NUMERIC, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_ai_tokens(TEXT, UUID, TEXT, INTEGER, INTEGER, NUMERIC, NUMERIC) TO service_role;

REVOKE ALL ON FUNCTION public.settle_ai_tokens(TEXT, TEXT, TEXT, INTEGER, INTEGER, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_ai_tokens(TEXT, TEXT, TEXT, INTEGER, INTEGER, NUMERIC) TO service_role;

REVOKE ALL ON FUNCTION public.cancel_ai_tokens(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_ai_tokens(TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.increase_ai_reservation(TEXT, NUMERIC, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increase_ai_reservation(TEXT, NUMERIC, NUMERIC) TO service_role;
