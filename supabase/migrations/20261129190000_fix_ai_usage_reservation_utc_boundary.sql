-- ============================================================================
-- DocuNexa 2.0 — Make fallback reservation month boundaries timezone-independent.
--
-- The monthly budget ledger is keyed to the UTC month in which a reservation
-- was created. A TIMESTAMP WITHOUT TIME ZONE implicitly cast to TIMESTAMPTZ
-- uses the PostgreSQL session timezone; that can shift the boundary and cause
-- increase_ai_reservation to take a different advisory lock from reserve and
-- to omit spend near the beginning of the UTC month.
-- ============================================================================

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
    v_month_start TIMESTAMPTZ := (
        date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
    );
    v_month_spend NUMERIC := 0.0;
BEGIN
    IF p_request_id IS NULL OR btrim(p_request_id) = ''
       OR p_additional_cost_usd IS NULL OR p_additional_cost_usd <= 0
       OR p_monthly_spend_limit IS NULL OR p_monthly_spend_limit <= 0 THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_INCREASE_ARGS');
    END IF;

    -- Use the same canonical UTC-month key as reserve_ai_tokens and settle_ai_tokens.
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtext(
            'ai_usage_global:' || to_char(v_month_start AT TIME ZONE 'UTC', 'YYYY-MM')
        )
    );

    SELECT * INTO v_row
    FROM public.ai_usage_ledger
    WHERE request_id = p_request_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'RESERVATION_NOT_FOUND');
    END IF;

    IF v_row.status <> 'reserved' THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'RESERVATION_NOT_ACTIVE',
            'status', v_row.status
        );
    END IF;

    SELECT COALESCE(SUM(estimated_cost_usd), 0.0)
    INTO v_month_spend
    FROM public.ai_usage_ledger
    WHERE status IN ('reserved', 'settled')
      AND created_at >= v_month_start;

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

    RETURN jsonb_build_object(
        'success', true,
        'request_id', p_request_id,
        'additional_cost', p_additional_cost_usd
    );
END;
$$;

REVOKE ALL ON FUNCTION public.increase_ai_reservation(TEXT, NUMERIC, NUMERIC)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increase_ai_reservation(TEXT, NUMERIC, NUMERIC)
    TO service_role;

NOTIFY pgrst, 'reload schema';
