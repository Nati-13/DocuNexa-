-- DocuNexa: make consent withdrawal revoke the complete persisted token lineage.
-- A serverless process-local map is not authoritative: it disappears between
-- invocations and cannot reliably discover successors created by the atomic RPC.
-- This migration keeps replacement and withdrawal concurrency coordinated by row locks.

BEGIN;

CREATE OR REPLACE FUNCTION public.revoke_consent_token_atomic(
  p_token_hash TEXT
)
RETURNS TABLE (
  revoked_count INTEGER,
  tombstone_recorded BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $function$
DECLARE
  v_now TIMESTAMPTZ := pg_catalog.clock_timestamp();
  v_withdraw_seq_ms BIGINT := floor(extract(epoch FROM pg_catalog.clock_timestamp()) * 1000)::BIGINT;
  v_current_hash TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_token_hash, '')), '');
  v_next_hash TEXT;
  v_record RECORD;
  v_chain TEXT[] := ARRAY[]::TEXT[];
  v_hops INTEGER := 0;
  v_revoked_count INTEGER := 0;
  v_tombstone_recorded BOOLEAN := FALSE;
  v_default_categories JSONB :=
    '{"necessary": true, "analytics": false, "advertising": false}'::jsonb;
BEGIN
  IF v_current_hash IS NULL OR v_current_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid consent token hash.'
      USING ERRCODE = '22023';
  END IF;

  -- Walk the durable DB lineage, not process-local memory. Lock each row so a
  -- concurrent replacement cannot slip a new active successor past withdrawal.
  WHILE v_current_hash IS NOT NULL LOOP
    EXIT WHEN v_current_hash = ANY(v_chain);

    IF v_hops >= 64 THEN
      RAISE EXCEPTION 'Consent token lineage exceeds the safe traversal limit.'
        USING ERRCODE = '54000';
    END IF;

    v_hops := v_hops + 1;
    v_chain := array_append(v_chain, v_current_hash);

    SELECT token_hash, replaced_by_hash
      INTO v_record
      FROM public.consent_tokens
      WHERE token_hash = v_current_hash
      FOR UPDATE;

    IF NOT FOUND THEN
      -- Unknown identifiers become revoked tombstones so they cannot be
      -- registered later by a delayed or replayed operation.
      INSERT INTO public.consent_tokens (
        token_hash,
        status,
        categories,
        created_at,
        expires_at,
        revoked_at,
        preference_sequence_ms
      )
      VALUES (
        v_current_hash,
        'revoked',
        v_default_categories,
        v_now,
        v_now + interval '365 days',
        v_now,
        v_withdraw_seq_ms
      )
      ON CONFLICT (token_hash) DO UPDATE
        SET status = 'revoked',
            revoked_at = COALESCE(public.consent_tokens.revoked_at, v_now),
            preference_sequence_ms = GREATEST(
              COALESCE(public.consent_tokens.preference_sequence_ms, 0),
              v_withdraw_seq_ms
            );

      v_tombstone_recorded := TRUE;
      EXIT;
    END IF;

    v_next_hash := NULLIF(
      pg_catalog.btrim(COALESCE(v_record.replaced_by_hash, '')),
      ''
    );
    v_current_hash := v_next_hash;
  END LOOP;

  UPDATE public.consent_tokens
    SET status = 'revoked',
        revoked_at = COALESCE(revoked_at, v_now),
        preference_sequence_ms = GREATEST(
          COALESCE(preference_sequence_ms, 0),
          v_withdraw_seq_ms
        )
    WHERE token_hash = ANY(v_chain);

  GET DIAGNOSTICS v_revoked_count = ROW_COUNT;

  RETURN QUERY SELECT v_revoked_count, v_tombstone_recorded;
END;
$function$;

REVOKE ALL ON FUNCTION public.revoke_consent_token_atomic(TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_consent_token_atomic(TEXT)
  TO service_role;

-- A withdrawn terminal token has no replacement successor. Reject delayed saves
-- that still carry that token, even if a client-supplied timestamp is newer.
CREATE OR REPLACE FUNCTION public.replace_consent_token_atomic(
  p_previous_hash TEXT,
  p_new_hash TEXT,
  p_new_categories JSONB,
  p_new_expires_at TIMESTAMPTZ,
  p_sequence_ms BIGINT
)
RETURNS TABLE (
  outcome TEXT,
  previous_revoked BOOLEAN,
  authoritative_hash TEXT,
  authoritative_seq BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $function$
DECLARE
  v_now TIMESTAMPTZ := pg_catalog.now();
  v_current_hash TEXT;
  v_head_hash TEXT := NULL;
  v_head_seq BIGINT := -1;
  v_head_status TEXT := NULL;
  v_head_replaced_by TEXT := NULL;
  v_next_hash TEXT;
  v_record RECORD;
  v_hops INTEGER := 0;
  v_chain TEXT[] := ARRAY[]::TEXT[];
  v_previous_hash TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_previous_hash, '')), '');
  v_default_categories JSONB :=
    '{"necessary": true, "analytics": false, "advertising": false}'::jsonb;
BEGIN
  IF v_previous_hash IS NOT NULL THEN
    v_current_hash := v_previous_hash;

    WHILE v_current_hash IS NOT NULL AND v_hops < 64 LOOP
      EXIT WHEN v_current_hash = ANY(v_chain);
      v_hops := v_hops + 1;
      v_chain := array_append(v_chain, v_current_hash);

      SELECT token_hash, replaced_by_hash, status,
             COALESCE(preference_sequence_ms, 0) AS sequence_ms
        INTO v_record
        FROM public.consent_tokens
        WHERE token_hash = v_current_hash
        FOR UPDATE;

      IF NOT FOUND THEN
        EXIT;
      END IF;

      v_head_hash := v_record.token_hash;
      v_head_status := v_record.status;
      v_head_replaced_by := v_record.replaced_by_hash;
      IF v_record.sequence_ms > v_head_seq THEN
        v_head_seq := v_record.sequence_ms;
      END IF;

      v_next_hash := NULLIF(
        pg_catalog.btrim(COALESCE(v_record.replaced_by_hash, '')),
        ''
      );
      IF v_next_hash IS NULL THEN
        EXIT;
      END IF;
      v_current_hash := v_next_hash;
    END LOOP;

    IF v_hops >= 64 AND v_current_hash IS NOT NULL
       AND NOT (v_current_hash = ANY(v_chain)) THEN
      RAISE EXCEPTION 'Consent token lineage exceeds the safe traversal limit.'
        USING ERRCODE = '54000';
    END IF;

    IF v_head_hash IS NOT NULL
       AND v_head_status = 'revoked'
       AND NULLIF(pg_catalog.btrim(COALESCE(v_head_replaced_by, '')), '') IS NULL THEN
      RETURN QUERY
        SELECT 'superseded_by_withdrawal'::TEXT, TRUE, v_head_hash, v_head_seq;
      RETURN;
    END IF;

    IF v_head_hash IS NOT NULL AND p_sequence_ms <= v_head_seq THEN
      INSERT INTO public.consent_tokens (
        token_hash, status, categories, created_at, expires_at,
        revoked_at, preference_sequence_ms
      )
      VALUES (
        v_previous_hash, 'revoked', v_default_categories, v_now,
        v_now + interval '365 days', v_now, v_head_seq
      )
      ON CONFLICT (token_hash) DO UPDATE
        SET status = 'revoked',
            revoked_at = COALESCE(public.consent_tokens.revoked_at, v_now);

      RETURN QUERY
        SELECT 'superseded_by_newer'::TEXT, TRUE, v_head_hash, v_head_seq;
      RETURN;
    END IF;

    IF array_length(v_chain, 1) IS NOT NULL THEN
      UPDATE public.consent_tokens
        SET status = 'revoked',
            revoked_at = COALESCE(revoked_at, v_now),
            replaced_by_hash = CASE
              WHEN token_hash = COALESCE(v_head_hash, v_previous_hash) THEN p_new_hash
              ELSE replaced_by_hash
            END
        WHERE token_hash = ANY(v_chain);

      IF NOT FOUND THEN
        INSERT INTO public.consent_tokens (
          token_hash, status, categories, created_at, expires_at,
          revoked_at, replaced_by_hash, preference_sequence_ms
        )
        VALUES (
          v_previous_hash, 'revoked', v_default_categories, v_now,
          v_now + interval '365 days', v_now, p_new_hash, 0
        )
        ON CONFLICT (token_hash) DO UPDATE
          SET status = 'revoked',
              revoked_at = COALESCE(public.consent_tokens.revoked_at, v_now),
              replaced_by_hash = p_new_hash;
      END IF;
    END IF;
  END IF;

  INSERT INTO public.consent_tokens (
    token_hash, status, categories, created_at, expires_at,
    revoked_at, replaced_by_hash, preference_sequence_ms
  )
  VALUES (
    p_new_hash, 'active', p_new_categories, v_now,
    p_new_expires_at, NULL, NULL, p_sequence_ms
  );

  RETURN QUERY
    SELECT 'replaced'::TEXT, (v_previous_hash IS NOT NULL), p_new_hash, p_sequence_ms;
END;
$function$;

REVOKE ALL ON FUNCTION public.replace_consent_token_atomic(
  TEXT, TEXT, JSONB, TIMESTAMPTZ, BIGINT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_consent_token_atomic(
  TEXT, TEXT, JSONB, TIMESTAMPTZ, BIGINT
) TO service_role;

COMMENT ON FUNCTION public.revoke_consent_token_atomic(TEXT) IS
  'Atomically revokes a consent token and every persisted replacement successor. Service-role only.';

COMMIT;
