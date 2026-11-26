# DocuNexa 2.0 — Phase 8 Groups 2 & 3 Final Recovery Correction Report

**Document Date:** November 24–25, 2026  
**Audit Reference:** `docs/DOCUNEXA_2.0_PHASE_8_GROUPS_2_3_FINAL_POST_CORRECTION_INDEPENDENT_AUDIT_REPORT.md`  
**Git Branch (Before & After):** `feature/shared-support-ticket-system`  
**Git HEAD (Before & After):** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Staging & Production Safeguards:** Zero staging migrations applied; zero database writes or rollbacks; production (`sztdcptdaxsqbazfbvhh`) untouched; no commit, push, merge, or deployment executed; Groups 2 and 3 remain unclosed; Groups 4–6 unstarted.

---

## 1. Executive Summary

This report records the targeted recovery and concurrency corrections addressing the remaining technical gaps identified in `DOCUNEXA_2.0_PHASE_8_GROUPS_2_3_FINAL_POST_CORRECTION_INDEPENDENT_AUDIT_REPORT.md`:

1. **Group 3 — Durable Deletion Cleanup Manifest & Safe Post-Auth Recovery:**
   - `executeAccountDeletion()` now discovers all directly owned `support_tickets`, directly owned `support_conversations`, and ticket-linked `support_conversations` upfront via `discoverUserCleanupManifest()`, persists a minimal zero-PII `cleanup_manifest` (`DeletionCleanupManifest`) in `account_deletion_requests`, verifies persistence before running destructive stages, reuses any already-verified manifest on retries, and re-verifies persisted manifest completeness immediately before calling `admin.auth.admin.deleteUser()`.
   - `executeUserDataCleanupStages()` redacts `support_chat_messages` (`sender_role = 'customer'`) using `manifest.conversationIds`, unlinks `support_conversations` by `manifest.conversationIds` strictly *after* message redaction succeeds, and anonymizes `support_tickets` (`email`, `name`, `status = 'closed'`, `user_id = null`) by `manifest.ticketIds`—succeeding even when PostgreSQL `ON DELETE SET NULL` has already cleared `support_tickets.user_id`.
   - When the Supabase Auth user is already absent (`reconcileIncompleteAccountDeletions()` Case A), recovery validates `req.cleanup_manifest` via `isTrustworthyCleanupManifest()`. If no trustworthy manifest exists, it marks the request `manual_review_required` without guessing ownership by `email`, `name`, or nulled `user_id`. Concurrent recovery invocations are serialized per request ID and guarded by an optimistic CAS claim.
2. **Group 2 — Concurrent Consent Preference Serialization & Transactional Lineage:**
   - `replaceConsentToken()`, `revokeConsentToken()`, `MemoryConsentRevocationStore`, `SupabaseConsentRevocationStore`, `POST /api/consent`, and browser `syncVerifiedConsentWithServer()` now coordinate concurrent preference updates so multiple conflicting analytics tokens cannot stay active simultaneously.
   - `replaceConsentToken()` serializes operations, links replacement lineage (`replacedByHash` / `replaced_by_hash`), revokes all prior/intermediate tokens in the lineage before activating the new token, and rejects stale/out-of-order older updates (`clientSequenceMs < head.preferenceSequenceMs`) with `ConsentPreferenceConflictError` (`HTTP 409`) so older requests never overwrite newer accepted preferences. Store outages continue to fail closed (`HTTP 500` / no active replacement).

---

## 2. Exact Files Created & Modified

| File | Summary of Changes |
| :--- | :--- |
| [src/lib/account/accountDeletion.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/src/lib/account/accountDeletion.ts) | 1. Added `DeletionCleanupManifest`, `isTrustworthyCleanupManifest()`, `discoverUserCleanupManifest()`, and `verifyPersistedCleanupManifestBeforeAuthDeletion()`.<br>2. Updated `executeAccountDeletion()` Stage 1 to reuse verified incomplete manifests on retry, persist `cleanup_manifest` with strict error checks, and re-verify persisted manifest completeness before Stage 10 `deleteUser()`.<br>3. Updated `executeUserDataCleanupStages()` to redact `support_chat_messages`, unlink `support_conversations`, and anonymize `support_tickets` by manifest record IDs (`chunkIds` batches).<br>4. Updated `reconcileIncompleteAccountDeletions()` with per-`requestId` async lock serialization + optimistic status/timestamp claim, `manual_review_required` flagging when absent-Auth requests lack a trustworthy manifest (`manualReviewCount` in `ReconciliationSummary`), and Case B manifest discovery/verification before `deleteUser()`. |
| [src/lib/consent/serverConsent.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/src/lib/consent/serverConsent.ts) | 1. Added `ConsentPreferenceConflictError` (`HTTP 409`), `AtomicConsentReplaceParams`, and optional `replaceTokenAtomically()` on `ConsentRevocationStore`.<br>2. Added per-store async serialization (`withStoreSerialization`) and monotonic clamped sequence resolution (`resolvePreferenceSequenceMs`).<br>3. Upgraded `MemoryConsentRevocationStore` (`replaceTokenAtomically()` + lineage chain revocation in `revokeToken()`).<br>4. Upgraded `SupabaseConsentRevocationStore` (`replaceTokenAtomically()` calling `replace_consent_token_atomic` RPC with fail-closed DB error handling and serialized fallback for pre-migration schemas). |
| [src/app/api/consent/route.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/src/app/api/consent/route.ts) | Passed optional `clientUpdatedAt` into `replaceConsentToken()` and mapped `ConsentPreferenceConflictError` to HTTP `409` (`{ conflict: true }`) without setting cookies or returning a token. |
| [src/lib/consent/cookieConsent.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/src/lib/consent/cookieConsent.ts) | Serialized `syncVerifiedConsentWithServer()` requests via promise queue with monotonic `clientUpdatedAt` and superseded-save coalescing. |
| [supabase/migrations/20261124213000_phase8_deletion_manifest_and_consent_concurrency.sql](file:///c:/antigravity/PDF%20Unit%20Cutter/supabase/migrations/20261124213000_phase8_deletion_manifest_and_consent_concurrency.sql) | **DRAFT & UNAPPLIED** additive migration adding `cleanup_manifest`, `recovery_lock_token`, `recovery_locked_until`, `'manual_review_required'` status constraint, explicit `REVOKE ALL ... FROM PUBLIC, anon, authenticated` ACLs on `account_deletion_requests`, plus `replaced_by_hash`, `preference_sequence_ms`, and `public.replace_consent_token_atomic(...)` RPC on `consent_tokens`. |
| [test/phase8-group2-cookie-consent.test.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/test/phase8-group2-cookie-consent.test.ts) | Added Tests 31–34 covering simultaneous conflicting updates, stale/older preference conflict rejection (`409`), concurrent `save` + `withdraw` lineage revocation, concurrent store failure fail-closed behavior, and client-side sync queue serialization. |
| [test/phase8-group3-account-deletion.test.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/test/phase8-group3-account-deletion.test.ts) | Upgraded mock PostgREST filter/table semantics, updated Tests 11/16/17 with persisted manifests, and added Tests 20–25 covering manifest discovery (direct + ticket-linked), persistence gate before Auth deletion, retry manifest reuse, post-FK-nullification ticket anonymization, `manual_review_required` on missing/corrupt/mismatched manifests, concurrent recovery locking + CAS contention, control-user preservation, and draft migration inspection. |

---

## 3. Migration Requirements (Draft & Unapplied)

Per correction safeguards, **no migrations were applied to staging (`geohojaknkovgecxgroa`) or production (`sztdcptdaxsqbazfbvhh`)**. The four existing staging migrations (`20261122000000`, `20261122120000`, `20261124160000`, `20261124190000`) were preserved untouched.

Before running live staging integration tests or deploying these changes to production, an authorized operator/DBA must review and apply:
- `supabase/migrations/20261124213000_phase8_deletion_manifest_and_consent_concurrency.sql`
  - **Group 3 requirements:** Adds `cleanup_manifest JSONB`, `recovery_lock_token TEXT`, `recovery_locked_until TIMESTAMPTZ`, expands `account_deletion_requests` `status` CHECK to include `'manual_review_required'`, enforces `cleanup_manifest` JSON object check, and explicitly revokes `PUBLIC`/`anon`/`authenticated` privileges.
  - **Group 2 requirements:** Adds `replaced_by_hash TEXT` and `preference_sequence_ms BIGINT` on `consent_tokens` and creates `SECURITY DEFINER` RPC `public.replace_consent_token_atomic(...)` (`FOR UPDATE` row locking + lineage traversal + stale-sequence rejection), restricted exclusively to `service_role`.
  - **Note on staging integration script (`test/phase8-isolated-database-integration.test.ts`):** Not modified or executed during this correction. Once `20261124213000` is applied to staging in a future verification window, Check 4.13 should be updated to supply `cleanup_manifest` on its synthetic Case A fixture and assert `support_tickets` (`email`, `name`, `status = 'closed'`) anonymization.

---

## 4. Recovery Behavior Summary

| Scenario | Auth State | Manifest State | Recovery Outcome |
| :--- | :---: | :--- | :--- |
| Normal `executeAccountDeletion()` | Present -> Deleted | Discovered, persisted, & verified before Stage 10 `deleteUser()` | Redacts customer messages -> Telegram -> unlinks conversations -> anonymizes tickets -> unlinks payments/legal/AI -> revokes JWT sessions -> deletes profile -> verifies manifest -> deletes Auth user -> `'completed'`. |
| Retry of `executeAccountDeletion()` | Present | Verified manifest already persisted on incomplete row | Reuses existing request ID and verified manifest without creating duplicate rows or losing pre-unlink IDs. |
| Reconciliation Case A | Absent | Valid `isTrustworthyCleanupManifest()` present | Loads persisted manifest -> redacts messages by `conversationIds` -> unlinks conversations -> anonymizes tickets by `ticketIds` (safe even after `ON DELETE SET NULL`) -> completes remaining stages -> `'completed'`. |
| Reconciliation Case A | Absent | Missing, malformed, incomplete, or mismatched `targetUserId` | Immediately marks `status = 'manual_review_required'`; performs **zero** guesses by `email`/`name` and **zero** updates to support tables. |
| Reconciliation Case B | Present | Reused if valid, else discovered & persisted while Auth user exists | Completes ordered stages -> verifies persisted manifest -> calls `admin.deleteUser()` -> `'completed'`. |
| Concurrent Reconciliation | Present / Absent | Any | Per-request async lock + fresh DB re-read + optimistic CAS claim ensures only one worker runs cleanup/deletion; concurrent callers receive `skipped_in_flight`. |

---

## 5. Verification Results (Freshly Executed)

| Suite | Command | Exit Code | Result |
| :--- | :--- | :---: | :--- |
| **Group 2 Cookie Consent** | `npx tsx test/phase8-group2-cookie-consent.test.ts` | `0` | **34 / 34 Passed** (mocked browser/storage + `MemoryConsentRevocationStore` + `NextRequest` route handlers) |
| **Group 3 Account Deletion** | `npx tsx test/phase8-group3-account-deletion.test.ts` | `0` | **25 / 25 Passed** (mocked Supabase clients + real deletion/recovery logic + static migration/route checks) |
| **Group 1 Canonical Legal** | `npx tsx test/phase8-group1-legal-canonical-harmony.test.ts` | `0` | **9 / 9 Passed** |
| **Trust & Legal Audit** | `npx tsx test/trust-legal-audit.test.ts` | `0` | **77 / 77 Passed** |
| **TypeScript Typecheck** | `npm run typecheck` (`tsc --noEmit`) | `0` | **0 Errors** |

---

## 6. Remaining Limitations

1. **Unapplied Draft Migration (`20261124213000`):** Live PostgreSQL execution of `cleanup_manifest`, `manual_review_required`, and `replace_consent_token_atomic(...)` RPC has not been exercised against staging yet (per strict no-staging-migration rule).
2. **Staging Database Integration & Live Browser / HTTP E2E:** `test/phase8-isolated-database-integration.test.ts` was not re-run; live Next.js HTTP routes (`/api/consent`, `/api/analytics/track`, `/api/account/delete`, `/api/admin/account-deletion/reconcile`), live staging TOTP MFA/AAL2, and browser UI (`CookieConsentBanner`, `DeleteAccountModal`) remain to be verified after staging migration rollout.
3. **Production Rollout Prerequisites:** Production (`sztdcptdaxsqbazfbvhh`) remains unmigrated across all 5 pending post-`20261121000000` migrations (`20261122000000`, `20261122120000`, `20261124160000`, `20261124190000`, `20261124213000`), `CONSENT_SIGNING_SECRET` provisioning is pending in runtime environments, and financial retention `Schedule: UNCONFIRMED` awaits formal legal/tax confirmation.

Groups 2 and 3 remain **UNCLOSED** pending independent verification and owner review.
