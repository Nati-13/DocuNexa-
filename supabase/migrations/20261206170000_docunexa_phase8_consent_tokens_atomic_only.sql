-- DocuNexa Phase 8: isolated consent-token persistence reconciliation.
-- Safe to apply independently: creates only consent_tokens and its RPC.
-- Does NOT alter payment, legal_acceptance, support, or receipt tables.

BEGIN;

CREATE TABLE IF NOT EXISTS public.consent_tokens (
  token_hash TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'revoked')),
  categories JSONB NOT NULL DEFAULT
    '{"necessary": true, "analytics": false, "advertising": false}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  replaced_by_hash TEXT,
  preference_sequence_ms BIGINT NOT NULL DEFAULT 0
);

ALTER TABLE public.consent_tokens
  ADD COLUMN IF NOT EXISTS replaced_by_hash TEXT,
  ADD COLUMN IF NOT EXISTS preference_sequence_ms BIGINT NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_consent_tokens_status_exp
  ON public.consent_tokens (status, expires_at);

CREATE INDEX IF NOT EXISTS idx_consent_tokens_replaced_by
  ON public.consent_tokens (replaced_by_hash)
  WHERE replaced_by_hash IS NOT NULL;

ALTER TABLE public.consent_tokens ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.consent_tokens FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.consent_tokens TO service_role;

DROP POLICY IF EXISTS "Service role manages consent tokens" ON public.consent_tokens;
CREATE POLICY "Service role manages consent tokens"
  ON public.consent_tokens
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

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
  v_curr_hash TEXT;
  v_head_hash TEXT := NULL;
  v_head_seq BIGINT := -1;
  v_next_hash TEXT;
  v_rec RECORD;
  v_hops INTEGER := 0;
  v_chain TEXT[] := ARRAY[]::TEXT[];
  v_prev_trimmed TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_previous_hash, '')), '');
  v_default_revoked_cats JSONB :=
    '{"necessary": true, "analytics": false, "advertising": false}'::jsonb;
BEGIN
  IF v_prev_trimmed IS NOT NULL THEN
    v_curr_hash := v_prev_trimmed;

    WHILE v_curr_hash IS NOT NULL AND v_hops < 64 LOOP
      EXIT WHEN v_curr_hash = ANY(v_chain);
      v_hops := v_hops + 1;
      v_chain := array_append(v_chain, v_curr_hash);

      SELECT token_hash, replaced_by_hash,
             COALESCE(preference_sequence_ms, 0) AS seq_ms
      INTO v_rec
      FROM public.consent_tokens
      WHERE token_hash = v_curr_hash
      FOR UPDATE;

      IF NOT FOUND THEN
        EXIT;
      END IF;

      v_head_hash := v_rec.token_hash;
      IF v_rec.seq_ms > v_head_seq THEN
        v_head_seq := v_rec.seq_ms;
      END IF;

      v_next_hash := NULLIF(pg_catalog.btrim(COALESCE(v_rec.replaced_by_hash, '')), '');
      IF v_next_hash IS NULL THEN
        EXIT;
      END IF;
      v_curr_hash := v_next_hash;
    END LOOP;

    IF v_head_hash IS NOT NULL AND p_sequence_ms < v_head_seq THEN
      INSERT INTO public.consent_tokens (
        token_hash, status, categories, created_at, expires_at,
        revoked_at, preference_sequence_ms
      )
      VALUES (
        v_prev_trimmed, 'revoked', v_default_revoked_cats, v_now,
        v_now + interval '365 days', v_now, 0
      )
      ON CONFLICT (token_hash) DO UPDATE
        SET status = 'revoked',
            revoked_at = COALESCE(public.consent_tokens.revoked_at, v_now);

      RETURN QUERY SELECT 'superseded_by_newer'::TEXT, TRUE, v_head_hash, v_head_seq;
      RETURN;
    END IF;

    IF array_length(v_chain, 1) IS NOT NULL THEN
      UPDATE public.consent_tokens
      SET status = 'revoked',
          revoked_at = COALESCE(revoked_at, v_now),
          replaced_by_hash = CASE
            WHEN token_hash = COALESCE(v_head_hash, v_prev_trimmed) THEN p_new_hash
            ELSE replaced_by_hash
          END
      WHERE token_hash = ANY(v_chain);

      IF NOT FOUND THEN
        INSERT INTO public.consent_tokens (
          token_hash, status, categories, created_at, expires_at,
          revoked_at, replaced_by_hash, preference_sequence_ms
        )
        VALUES (
          v_prev_trimmed, 'revoked', v_default_revoked_cats, v_now,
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
    SELECT 'replaced'::TEXT, (v_prev_trimmed IS NOT NULL), p_new_hash, p_sequence_ms;
END;
$function$;

REVOKE ALL ON FUNCTION public.replace_consent_token_atomic(
  TEXT, TEXT, JSONB, TIMESTAMPTZ, BIGINT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_consent_token_atomic(
  TEXT, TEXT, JSONB, TIMESTAMPTZ, BIGINT
) TO service_role;

COMMENT ON TABLE public.consent_tokens IS
  'Stores hashed consent token identifiers and lifecycle state. Access is restricted to service_role.';

COMMIT;
