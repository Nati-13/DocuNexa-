-- DocuNexa 2.0 — Serialize persistent AI quota and monthly spend ledger operations.
-- Applied and verified on staging project geohojaknkovgecxgroa.
-- All usage mutations share a transaction-scoped lock across Vercel instances.
-- Settlement stores actual usage even if it exceeds the estimate; later reservations
-- see the actual cost and fail closed at the configured monthly ceiling.

CREATE OR REPLACE FUNCTION public.cancel_ai_tokens(p_request_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_row_count INTEGER;
BEGIN
    PERFORM pg_advisory_xact_lock(741209, 1);

    IF p_request_id IS NULL OR length(trim(p_request_id)) = 0 THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_REQUEST_ID');
    END IF;

    UPDATE public.ai_usage_ledger
    SET status = 'cancelled',
        settled_at = now()
    WHERE request_id = p_request_id
      AND status = 'reserved';

    GET DIAGNOSTICS v_row_count = ROW_COUNT;
    RETURN jsonb_build_object('success', true, 'cancelled_count', v_row_count);
END;
$function$

CREATE OR REPLACE FUNCTION public.increase_ai_reservation(p_request_id text, p_additional_cost_usd numeric, p_monthly_spend_limit numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_month_start TIMESTAMPTZ := date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
    v_month_spend NUMERIC := 0.0;
BEGIN
    PERFORM pg_advisory_xact_lock(741209, 1);

    IF p_request_id IS NULL OR length(trim(p_request_id)) = 0
       OR p_additional_cost_usd IS NULL OR p_additional_cost_usd <= 0 THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_DELTA');
    END IF;
    IF p_monthly_spend_limit IS NULL OR p_monthly_spend_limit <= 0 THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'MONTHLY_BUDGET_NOT_CONFIGURED',
            'message', 'Global monthly AI spending ceiling must be explicitly configured'
        );
    END IF;

    -- Lock the target request row and verify it remains an active reservation.
    PERFORM 1
    FROM public.ai_usage_ledger
    WHERE request_id = p_request_id
      AND status = 'reserved'
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'RESERVATION_NOT_FOUND',
            'message', 'Active reservation not found for cost increase'
        );
    END IF;

    SELECT COALESCE(SUM(estimated_cost_usd), 0.0)
    INTO v_month_spend
    FROM public.ai_usage_ledger
    WHERE created_at >= v_month_start
      AND status IN ('settled', 'reserved');

    IF (v_month_spend + p_additional_cost_usd) > p_monthly_spend_limit THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'MONTHLY_BUDGET_EXCEEDED',
            'message', 'Monthly platform AI spending ceiling exceeded by fallback cost'
        );
    END IF;

    UPDATE public.ai_usage_ledger
    SET estimated_cost_usd = estimated_cost_usd + p_additional_cost_usd
    WHERE request_id = p_request_id
      AND status = 'reserved';

    RETURN jsonb_build_object(
        'success', true,
        'request_id', p_request_id,
        'additional_cost', p_additional_cost_usd
    );
END;
$function$

CREATE OR REPLACE FUNCTION public.reserve_ai_tokens(p_request_id text, p_user_id uuid, p_tier text, p_estimated_tokens integer, p_daily_limit integer, p_monthly_spend_limit numeric, p_estimated_cost_usd numeric DEFAULT 0.0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_today_start TIMESTAMPTZ := date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
    v_month_start TIMESTAMPTZ := date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
    v_today_consumed INTEGER := 0;
    v_today_reserved INTEGER := 0;
    v_month_spend NUMERIC := 0.0;
    v_existing_status TEXT;
BEGIN
    -- Serialize every budget-affecting operation across all application instances.
    PERFORM pg_advisory_xact_lock(741209, 1);

    IF p_request_id IS NULL OR length(trim(p_request_id)) = 0 THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_REQUEST_ID');
    END IF;
    IF p_estimated_tokens IS NULL OR p_estimated_tokens <= 0
       OR p_estimated_cost_usd IS NULL OR p_estimated_cost_usd < 0 THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_RESERVATION');
    END IF;

    -- Idempotency check is protected by the same lock as the subsequent insert.
    SELECT status INTO v_existing_status
    FROM public.ai_usage_ledger
    WHERE request_id = p_request_id;

    IF FOUND THEN
        IF v_existing_status = 'reserved' THEN
            RETURN jsonb_build_object('success', true, 'message', 'Existing reservation active', 'request_id', p_request_id);
        END IF;
        RETURN jsonb_build_object('success', false, 'error', 'REQUEST_ALREADY_SETTLED', 'message', 'Request ID already resolved');
    END IF;

    IF p_monthly_spend_limit IS NULL OR p_monthly_spend_limit <= 0 THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'MONTHLY_BUDGET_NOT_CONFIGURED',
            'message', 'Global monthly AI spending ceiling must be explicitly configured'
        );
    END IF;

    SELECT COALESCE(SUM(estimated_cost_usd), 0.0)
    INTO v_month_spend
    FROM public.ai_usage_ledger
    WHERE created_at >= v_month_start
      AND status IN ('settled', 'reserved');

    IF (v_month_spend + p_estimated_cost_usd) > p_monthly_spend_limit THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'MONTHLY_BUDGET_EXCEEDED',
            'message', 'Monthly platform AI spending ceiling reached'
        );
    END IF;

    IF p_daily_limit IS NULL OR p_daily_limit <= 0 THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'QUOTA_NOT_CONFIGURED',
            'message', 'Daily token quota for user tier must be explicitly configured'
        );
    END IF;

    IF p_user_id IS NOT NULL THEN
        SELECT COALESCE(SUM(total_tokens), 0)
        INTO v_today_consumed
        FROM public.ai_usage_ledger
        WHERE user_id = p_user_id
          AND created_at >= v_today_start
          AND status = 'settled';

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

    INSERT INTO public.ai_usage_ledger (
        request_id, user_id, provider, model, total_tokens,
        estimated_cost_usd, status, tier
    ) VALUES (
        p_request_id, p_user_id, 'pending', 'pending', p_estimated_tokens,
        p_estimated_cost_usd, 'reserved', COALESCE(p_tier, 'free')
    );

    RETURN jsonb_build_object(
        'success', true,
        'request_id', p_request_id,
        'reserved_tokens', p_estimated_tokens
    );
END;
$function$

CREATE OR REPLACE FUNCTION public.settle_ai_tokens(p_request_id text, p_provider text, p_model text, p_prompt_tokens integer, p_completion_tokens integer, p_estimated_cost_usd numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_total INTEGER := COALESCE(p_prompt_tokens, 0) + COALESCE(p_completion_tokens, 0);
    v_row_count INTEGER;
BEGIN
    PERFORM pg_advisory_xact_lock(741209, 1);

    IF p_request_id IS NULL OR length(trim(p_request_id)) = 0
       OR p_prompt_tokens IS NULL OR p_prompt_tokens < 0
       OR p_completion_tokens IS NULL OR p_completion_tokens < 0
       OR p_estimated_cost_usd IS NULL OR p_estimated_cost_usd < 0
       OR p_provider IS NULL OR length(trim(p_provider)) = 0
       OR p_model IS NULL OR length(trim(p_model)) = 0 THEN
        RETURN jsonb_build_object('success', false, 'error', 'INVALID_USAGE_SETTLEMENT');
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
    WHERE request_id = p_request_id
      AND status = 'reserved';

    GET DIAGNOSTICS v_row_count = ROW_COUNT;

    IF v_row_count = 0 THEN
        IF EXISTS (
            SELECT 1 FROM public.ai_usage_ledger
            WHERE request_id = p_request_id AND status = 'settled'
        ) THEN
            RETURN jsonb_build_object('success', true, 'message', 'Already settled (idempotent)');
        END IF;
        RETURN jsonb_build_object('success', false, 'error', 'RESERVATION_NOT_FOUND', 'message', 'No active reservation found to settle');
    END IF;

    -- Record actual usage even when it exceeds the estimate. Future reservations
    -- see this actual cost and are blocked if the monthly ceiling is now reached.
    RETURN jsonb_build_object('success', true, 'request_id', p_request_id, 'total_tokens', v_total);
END;
$function$

NOTIFY pgrst, 'reload schema';
