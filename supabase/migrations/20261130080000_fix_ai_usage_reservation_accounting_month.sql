-- ============================================================================
-- DocuNexa 2.0 — Keep settlement and fallback adjustments in the reservation's
-- original UTC accounting month, including requests that cross month-end.
--
-- This migration is intentionally additive and has NOT been applied to any
-- Supabase environment as part of this PR update.
-- ============================================================================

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
    v_reservation_created_at TIMESTAMPTZ;
    v_month_start TIMESTAMPTZ;
    v_total INTEGER;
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

    -- Determine the original accounting month before taking locks. created_at is
    -- immutable; acquire month advisory lock before the reservation row lock.
    SELECT created_at
    INTO v_reservation_created_at
    FROM public.ai_usage_ledger
    WHERE request_id = p_request_id;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'RESERVATION_NOT_FOUND');
    END IF;

    v_month_start := (
        date_trunc('month', v_reservation_created_at AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
    );

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtext('ai_usage_global:' || to_char(v_month_start AT TIME ZONE 'UTC', 'YYYY-MM'))
    );

    SELECT *
    INTO v_row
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
    v_reservation_created_at TIMESTAMPTZ;
    v_month_start TIMESTAMPTZ;
    v_month_end TIMESTAMPTZ;
    v_month_spend NUMERIC := 0.0;
BEGIN
    IF p_request_id IS NULL OR btrim(p_request_id) = ''
       OR p_additional_cost_usd IS NULL OR p_additional_cost_usd <= 0
       OR p_monthly_spend_limit IS NULL OR p_monthly_spend_limit <= 0 THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_INCREASE_ARGS');
    END IF;

    -- Attribute fallback cost to the UTC month of the original reservation.
    SELECT created_at
    INTO v_reservation_created_at
    FROM public.ai_usage_ledger
    WHERE request_id = p_request_id;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'RESERVATION_NOT_FOUND');
    END IF;

    v_month_start := (
        date_trunc('month', v_reservation_created_at AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
    );
    v_month_end := (
        ((v_month_start AT TIME ZONE 'UTC') + INTERVAL '1 month') AT TIME ZONE 'UTC'
    );

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtext('ai_usage_global:' || to_char(v_month_start AT TIME ZONE 'UTC', 'YYYY-MM'))
    );

    SELECT *
    INTO v_row
    FROM public.ai_usage_ledger
    WHERE request_id = p_request_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'RESERVATION_NOT_FOUND');
    END IF;

    IF v_row.status <> 'reserved' THEN
        RETURN jsonb_build_object('success', false, 'error', 'RESERVATION_NOT_ACTIVE', 'status', v_row.status);
    END IF;

    -- Bound both ends so current-month rows are excluded after rollover.
    SELECT COALESCE(SUM(estimated_cost_usd), 0.0)
    INTO v_month_spend
    FROM public.ai_usage_ledger
    WHERE status IN ('reserved', 'settled')
      AND created_at >= v_month_start
      AND created_at < v_month_end;

    IF (v_month_spend + p_additional_cost_usd) > p_monthly_spend_limit THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'MONTHLY_BUDGET_EXCEEDED',
            'spend', v_month_spend,
            'limit', p_monthly_spend_limit
        );
    END IF;

    UPDATE public.ai_usage_ledger
    SET estimated_cost_usd = estimated_cost_usd + p_additional_cost_usd
    WHERE request_id = p_request_id
      AND status = 'reserved';

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'RESERVATION_NOT_ACTIVE');
    END IF;

    RETURN jsonb_build_object('success', true, 'request_id', p_request_id, 'additional_cost', p_additional_cost_usd);
END;
$$;

REVOKE ALL ON FUNCTION public.settle_ai_tokens(TEXT, TEXT, TEXT, INTEGER, INTEGER, NUMERIC)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_ai_tokens(TEXT, TEXT, TEXT, INTEGER, INTEGER, NUMERIC)
    TO service_role;

REVOKE ALL ON FUNCTION public.increase_ai_reservation(TEXT, NUMERIC, NUMERIC)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increase_ai_reservation(TEXT, NUMERIC, NUMERIC)
    TO service_role;

NOTIFY pgrst, 'reload schema';
