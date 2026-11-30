-- ============================================================================
-- Prevent replaying active, billable AI requests after reservation/settlement
-- failures. Keep the original reservation intact for reconciliation.
--
-- This migration is additive and has NOT been applied to any Supabase project
-- as part of this PR update.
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
            -- A durable reservation already exists for this request ID. Returning
            -- success here would let a client retry invoke a billable provider
            -- again after a settlement RPC failure. Retain the original reservation
            -- and require reconciliation rather than re-executing the request.
            RETURN jsonb_build_object(
                'success', false,
                'error', 'REQUEST_ALREADY_IN_PROGRESS',
                'message', 'This request already has an active usage reservation and cannot be executed again'
            );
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

REVOKE ALL ON FUNCTION public.reserve_ai_tokens(TEXT, UUID, TEXT, INTEGER, INTEGER, NUMERIC, NUMERIC)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_ai_tokens(TEXT, UUID, TEXT, INTEGER, INTEGER, NUMERIC, NUMERIC)
    TO service_role;

NOTIFY pgrst, 'reload schema';
