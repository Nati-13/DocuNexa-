-- ============================================================================
-- DocuNexa 2.0 — Phase 8 Groups 2 + 3 Final Recovery & Concurrency Migration
-- ============================================================================
-- Migration: 20261124213000_phase8_deletion_manifest_and_consent_concurrency.sql
-- Status:    DRAFT & UNAPPLIED — Requires operator/DBA review before applying
--            to staging (geohojaknkovgecxgroa) or production (sztdcptdaxsqbazfbvhh).
--
-- Scope (Strictly Additive):
-- 1. Group 3 (Account Deletion):
--    - Adds durable, minimal, service-role-only `cleanup_manifest` JSONB column
--      to `public.account_deletion_requests` storing only record IDs needed for
--      post-Auth-deletion cleanup after `ON DELETE SET NULL`.
--    - Expands `status` CHECK constraint to permit `'manual_review_required'`.
--    - Adds optional recovery lease columns (`recovery_lock_token`,
--      `recovery_locked_until`) and revokes non-service-role table privileges.
-- 2. Group 2 (Consent Concurrency):
--    - Adds `replaced_by_hash` (token hash lineage) and `preference_sequence_ms`
--      monotonic ordering columns to `public.consent_tokens`.
--    - Adds transactional `public.replace_consent_token_atomic(...)` RPC
--      enforcing single-authoritative-token replacement under PostgreSQL row locks.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- PART A: Account Deletion Durable Cleanup Manifest & Recovery Locking
-- ----------------------------------------------------------------------------

ALTER TABLE IF EXISTS public.account_deletion_requests
  ADD COLUMN IF NOT EXISTS cleanup_manifest JSONB DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS recovery_lock_token TEXT,
  ADD COLUMN IF NOT EXISTS recovery_locked_until TIMESTAMPTZ;

-- Replace status CHECK constraint safely to include 'manual_review_required'
DO $$
DECLARE
  v_conname TEXT;
BEGIN
  FOR v_conname IN
    SELECT con.conname
    FROM pg_catalog.pg_constraint con
    JOIN pg_catalog.pg_class rel ON rel.oid = con.conrelid
    JOIN pg_catalog.pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'account_deletion_requests'
      AND con.contype = 'c'
      AND pg_catalog.pg_get_constraintdef(con.oid) LIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.account_deletion_requests DROP CONSTRAINT IF EXISTS %I', v_conname);
  END LOOP;

  ALTER TABLE public.account_deletion_requests
    ADD CONSTRAINT chk_account_deletion_requests_status
    CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'manual_review_required'));
END $$;

-- Ensure cleanup_manifest, when present, is a valid JSON object (contains IDs only, zero PII)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint con
    JOIN pg_catalog.pg_class rel ON rel.oid = con.conrelid
    JOIN pg_catalog.pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'account_deletion_requests'
      AND con.conname = 'chk_account_deletion_manifest_object'
  ) THEN
    ALTER TABLE public.account_deletion_requests
      ADD CONSTRAINT chk_account_deletion_manifest_object
      CHECK (cleanup_manifest IS NULL OR jsonb_typeof(cleanup_manifest) = 'object');
  END IF;
END $$;

-- Defense-in-depth privilege restriction: ordinary authenticated/anon users cannot read or modify manifests
REVOKE ALL ON TABLE public.account_deletion_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.account_deletion_requests TO service_role;

-- ----------------------------------------------------------------------------
-- PART B: Consent Token Transactional Concurrency Coordination
-- ----------------------------------------------------------------------------

ALTER TABLE IF EXISTS public.consent_tokens
  ADD COLUMN IF NOT EXISTS replaced_by_hash TEXT,
  ADD COLUMN IF NOT EXISTS preference_sequence_ms BIGINT NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_consent_tokens_replaced_by
  ON public.consent_tokens (replaced_by_hash)
  WHERE replaced_by_hash IS NOT NULL;

REVOKE ALL ON TABLE public.consent_tokens FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.consent_tokens TO service_role;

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
AS $$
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
  v_default_revoked_cats JSONB := '{"necessary": true, "analytics": false, "advertising": false}'::jsonb;
BEGIN
  IF v_prev_trimmed IS NOT NULL THEN
    v_curr_hash := v_prev_trimmed;

    -- Walk lineage from prior token forward to latest accepted head while holding FOR UPDATE row locks
    WHILE v_curr_hash IS NOT NULL AND v_hops < 64 LOOP
      EXIT WHEN v_curr_hash = ANY(v_chain);
      v_hops := v_hops + 1;
      v_chain := array_append(v_chain, v_curr_hash);

      SELECT token_hash, replaced_by_hash, COALESCE(preference_sequence_ms, 0) AS seq_ms
      INTO v_rec
      FROM public.consent_tokens
      WHERE token_hash = v_curr_hash
      FOR UPDATE;

      IF NOT FOUND THEN
        -- Record missing node cleanly without falsely marking superseded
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

    -- Reject stale / older concurrent operation without overwriting newer accepted preference
    IF v_head_hash IS NOT NULL AND p_sequence_ms < v_head_seq THEN
      -- Ensure prior token remains revoked
      INSERT INTO public.consent_tokens (
        token_hash, status, categories, created_at, expires_at, revoked_at, preference_sequence_ms
      )
      VALUES (
        v_prev_trimmed, 'revoked', v_default_revoked_cats, v_now, v_now + interval '365 days', v_now, 0
      )
      ON CONFLICT (token_hash) DO UPDATE
        SET status = 'revoked',
            revoked_at = COALESCE(public.consent_tokens.revoked_at, v_now);

      RETURN QUERY SELECT 'superseded_by_newer'::TEXT, TRUE, v_head_hash, v_head_seq;
      RETURN;
    END IF;

    -- Revoke all prior tokens in this lineage and link head -> p_new_hash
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
          token_hash, status, categories, created_at, expires_at, revoked_at, replaced_by_hash, preference_sequence_ms
        )
        VALUES (
          v_prev_trimmed, 'revoked', v_default_revoked_cats, v_now, v_now + interval '365 days', v_now, p_new_hash, 0
        )
        ON CONFLICT (token_hash) DO UPDATE
          SET status = 'revoked',
              revoked_at = COALESCE(public.consent_tokens.revoked_at, v_now),
              replaced_by_hash = p_new_hash;
      END IF;
    END IF;
  END IF;

  INSERT INTO public.consent_tokens (
    token_hash, status, categories, created_at, expires_at, revoked_at, replaced_by_hash, preference_sequence_ms
  )
  VALUES (
    p_new_hash,
    'active',
    p_new_categories,
    v_now,
    p_new_expires_at,
    NULL,
    NULL,
    p_sequence_ms
  );

  RETURN QUERY SELECT 'replaced'::TEXT, (v_prev_trimmed IS NOT NULL), p_new_hash, p_sequence_ms;
END;
$$;

REVOKE ALL ON FUNCTION public.replace_consent_token_atomic(TEXT, TEXT, JSONB, TIMESTAMPTZ, BIGINT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_consent_token_atomic(TEXT, TEXT, JSONB, TIMESTAMPTZ, BIGINT)
  TO service_role;
