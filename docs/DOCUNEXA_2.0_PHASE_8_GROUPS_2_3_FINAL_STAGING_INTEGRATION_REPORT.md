# DocuNexa 2.0 — Phase 8 Groups 2 & 3 Final Isolated Staging Integration Report

**Report Date:** November 25, 2026  
**Target Staging Project:** `geohojaknkovgecxgroa` (`name: "test"`, org `ftslkwmgjufqeuhpspkj`)  
**Production Boundary:** `sztdcptdaxsqbazfbvhh` (strictly isolated; zero connections, queries, writes, or migrations)  
**Git Branch (Before & After):** `feature/shared-support-ticket-system`  
**Git HEAD (Before & After):** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Governance Status:** Groups 2 and 3 remain **UNCLOSED** pending independent verification; Groups 4–6 unstarted; zero commits, pushes, merges, or deployments executed.

---

## 1. Environment Preflight & Single-Migration Application

1. **Preflight Identity & Safety Verification:**
   - `supabase/.temp/linked-project.json`, `src/lib/supabase/envGuard.ts`, and `scripts/run-staging.mjs` (`.env.staging.local`) confirmed staging ref `geohojaknkovgecxgroa` (`test`) and fail-closed blocking of production `sztdcptdaxsqbazfbvhh`.
   - Pre-migration `npx supabase migration list --remote=geohojaknkovgecxgroa` (`task-25467`) confirmed `31` applied migrations (`20261004000000`–`20261124190000`) and **exactly 1 pending migration**:
     - `20261124213000_phase8_deletion_manifest_and_consent_concurrency.sql` (`remote: ""`).
2. **Migration Inspection & Application:**
   - Inspected `supabase/migrations/20261124213000_phase8_deletion_manifest_and_consent_concurrency.sql`: confirmed `cleanup_manifest JSONB`, `recovery_lock_token`, `recovery_locked_until`, `'manual_review_required'` status constraint, `chk_account_deletion_manifest_object`, `REVOKE ALL ... FROM PUBLIC, anon, authenticated` + `GRANT ALL ... TO service_role`, `consent_tokens` `replaced_by_hash` & `preference_sequence_ms`, `idx_consent_tokens_replaced_by`, and `SECURITY DEFINER SET search_path = public, pg_catalog` RPC `replace_consent_token_atomic(...)` restricted exclusively to `service_role`.
   - Executed supported CLI command:
     ```bash
     npx supabase migration up --remote=geohojaknkovgecxgroa --yes
     ```
     (`task-25472`, exit code `0`): applied **only** `20261124213000_phase8_deletion_manifest_and_consent_concurrency.sql`.
   - Post-migration `npx supabase migration list --remote=geohojaknkovgecxgroa` (`task-25478`, exit code `0`) confirmed `32 / 32` migrations matched `local === remote`.

---

## 2. Schema, RLS, ACL & RPC Verification (`geohojaknkovgecxgroa`)

Verified directly against live staging PostgreSQL in `test/phase8-isolated-database-integration.test.ts` (Section 2):
- `public.account_deletion_requests`: verified columns `cleanup_manifest`, `recovery_lock_token`, `recovery_locked_until`, plus existing audit ledger columns; `anon` client blocked from `SELECT`.
- `public.consent_tokens`: verified columns `replaced_by_hash`, `preference_sequence_ms`, plus existing columns; `anon` client blocked from `SELECT` and `INSERT`.
- `public.replace_consent_token_atomic(...)`: `anon` client RPC execution blocked (`ACL` check).

---

## 3. Group 2 — Real PostgreSQL Concurrent Consent Integration

Executed via `SupabaseConsentRevocationStore` against live staging `public.consent_tokens` and `public.replace_consent_token_atomic(...)`:
1. **Token Issuance:** Issued analytics-enabled signed token, confirmed real `consent_tokens` persistence containing only SHA-256 `token_hash` (zero PII), `status = 'active'`, `categories`, `expires_at`, and `revoked_at = null`.
2. **Real PostgreSQL Concurrent Replacement (`Promise.all` via `replace_consent_token_atomic` RPC):**
   - Fired two simultaneous conflicting `replaceConsentToken()` calls (`analytics: true, advertising: true` vs `analytics: false, advertising: false`) referencing the same active seed token.
   - Verified seed token was marked `status = 'revoked'` (`REVOKED_TOKEN`) and **exactly 1** authoritative replacement token remained active in `consent_tokens`.
3. **Stale / Older Conflict Rejection:**
   - Submitted a stale/older `replaceConsentToken()` call (`clientSequenceMs = now - 60_000`) referencing the seed token; PostgreSQL RPC returned `superseded_by_newer` -> threw `ConsentPreferenceConflictError`, leaving the newer authoritative token intact and active in PostgreSQL.
4. **Replay, Withdrawal & Failure:**
   - `revokeConsentToken()` updated PostgreSQL row to `status = 'revoked'` + non-null `revoked_at`; replaying copied/replaced tokens immediately returned `valid = false` (`REVOKED_TOKEN`).
   - Advertising-only replacement (`analytics: false, advertising: true`) verified active in PostgreSQL with `payload.cat.analytics === false` (cannot authorize analytics).
   - Revocation-store outage check (`Check 3.10`) verified fail-closed (`valid = false`) via controlled `setConsentRevocationStore()` throwing stub *(mocked fault injection, classified separately from real PostgreSQL checks)*.

---

## 4. Group 3 — Durable Cleanup Manifest, Support, Telegram, AI & Retention Integration

Executed against live staging (`geohojaknkovgecxgroa`) with synthetic **User A** (deleted), **Control User B** (untouched), and full relational fixtures:
- **Manifest Discovery & Persistence Gate:** `executeAccountDeletion()` discovered `ticketAId`, `convAId` (direct), and `convTicketOnlyAId` (ticket-linked with `user_id = null`), persisted zero-PII `cleanup_manifest` in `account_deletion_requests` before Stage 10 `deleteUser()`, and confirmed persisted manifest completeness.
- **Ordered Support & Message Handling:** Customer messages in both direct (`convAId`) and ticket-linked (`convTicketOnlyAId`) conversations were redacted (`'[Message redacted upon user account deletion]'`) before `support_conversations.user_id` unlinking (`null`), while `'agent'`, `'system'`, and `'ai'` messages remained intact. `support_tickets` anonymized (`user_id = null`, `email = 'deleted-user@anonymized.docunexa.local'`, `name = 'Deleted User'`, `status = 'closed'`).
- **Telegram & AI Usage Cleanup:** `telegram_support_tickets` (`tgAId`) redacted (`customer_name = 'Deleted User'`, `customer_username = 'anonymized'`, `message_text = '[Message redacted upon user account deletion]'`); `ai_usage_ledger` (`aiUsageAId`) preserved `total_tokens = 165` with `user_id = null`.
- **Financial & Legal Retention + Control Isolation:** `payment_orders` (`orderAId` with `tx_id`) and `legal_acceptances` (`legalAId`) preserved with `user_id = null`; User A deleted from `auth.users` and `public.profiles`. Control User B remained active in `auth.users` and `profiles` with `payment_orders`, `legal_acceptances`, `support_tickets`, `support_chat_messages`, `telegram_support_tickets`, and `ai_usage_ledger` 100% untouched.

---

## 5. Real Supabase Auth TOTP MFA / AAL2 Integration

Executed against live staging Supabase Auth (`geohojaknkovgecxgroa`, zero secrets/tokens/passwords printed):
1. Created dedicated synthetic MFA user and signed in via `signInWithPassword`.
2. Enrolled real TOTP factor (`mfa.enroll({ factorType: 'totp' })`), generated RFC 6238 TOTP locally in-memory, verified via `mfa.challenge` + `mfa.verify`, and confirmed `aal2` via `mfa.getAuthenticatorAssuranceLevel()`.
3. Verified `executeAccountDeletion()` **rejects** deletion without `totpCode` (`mfaRequired: true`) and **rejects** deletion with invalid `totpCode: '000000'` (`mfaRequired: true`).
4. Advanced cleanly to the next 30s TOTP window and verified `executeAccountDeletion()` with valid `totpCode` succeeded (`lastStageCompleted === 'completed'`), permanently deleting the MFA user from `auth.users`.

---

## 6. Recovery Scenarios & `@supabase/auth-js` Session Revocation

- **Case A (`ON DELETE SET NULL` before Stage 4):** Deleted User D from `auth.users` out-of-band; confirmed PostgreSQL nulled `support_tickets.user_id` while `email`/`status` stayed unredacted; `reconcileIncompleteAccountDeletions()` used persisted `cleanup_manifest` to redact customer messages, preserve agent message, unlink `convD`, and anonymize `ticketD` by manifest ID (`email`, `name`, `status = 'closed'`), finalizing `status = 'completed'`.
- **Case B (Interrupted mid-cleanup, Auth present):** Resumed User C and deleted from `auth.users` (`resumed_and_completed`).
- **Missing Manifest -> `manual_review_required`:** Absent-Auth request with `cleanup_manifest: null` persisted `status = 'manual_review_required'` in staging PostgreSQL (`manualReviewCount === 1`, `finalizedCount === 0`).
- **Post-Auth Ledger Failure & Repeated Reconciliation:** Simulated `stage_10_auth_deleted` / `'failed'` -> finalized without user session (`finalizedCount === 1`); repeated call returned `skippedCount === 1`.
- **Concurrent Reconciliation (`Promise.all`):** Two concurrent `reconcileIncompleteAccountDeletions()` calls against staging executed once (`resumedCount = 1`, `skippedCount = 1`).
- **Controlled Auth Outage & Unauthorized HTTP Route:** Mocked `503` `getUserById` failed closed (`authStatus: 'lookup_error'`, `finalizedCount: 0`); unauthenticated `POST /api/admin/account-deletion/reconcile` returned `HTTP 401`.
- **SDK Session Revocation:** Stage 8 calls `admin.signOut(validJwt, 'global')` with verified user JWT (`validJwt !== userId`); recovery skips `admin.signOut` and relies on `admin.deleteUser()` cascade; `POST /api/account/delete` clears local cookies via `supabase.auth.signOut({ scope: 'local' })`.

---

## 7. Actual Test Results & Evidence Classification

| Suite / Command | Exit Code | Result | Evidence Classification |
| :--- | :---: | :---: | :--- |
| `node scripts/run-staging.mjs exec tsx test/phase8-isolated-database-integration.test.ts` | `0` | **97 / 97 Passed (0 Failed)** | **Live Staging Integration (`geohojaknkovgecxgroa`):** Real PostgreSQL schema/RLS/ACL/RPC, concurrent `replace_consent_token_atomic`, durable manifest, support/Telegram/AI/payment/legal cleanup, Case A `ON DELETE SET NULL` manifest recovery, `manual_review_required`, post-Auth finalization, concurrent recovery (`92` live DB/Auth assertions); plus `2` controlled fault-injected outage checks (Check 3.10 store stub + `503` Auth lookup stub), `1` unauthorized `NextRequest` route check (`401`), and `2` config/env ref checks (`3` env checks total -> `97`). |
| `npx tsx test/phase8-group2-cookie-consent.test.ts` | `0` | **34 / 34 Passed** | Unit + `MemoryConsentRevocationStore` + `NextRequest` route handlers (`/api/consent`, `/api/analytics/track`) + mocked browser/storage + static checks. |
| `npx tsx test/phase8-group3-account-deletion.test.ts` | `0` | **25 / 25 Passed** | Unit + mocked Supabase clients + real deletion/manifest/recovery logic + `@supabase/auth-js` `.d.ts` + static migration/UI/route checks. |
| `npx tsx test/phase8-group1-legal-canonical-harmony.test.ts` | `0` | **9 / 9 Passed** | Static/canonical route, redirect, sitemap, and policy checks. |
| `npx tsx test/trust-legal-audit.test.ts` | `0` | **77 / 77 Passed** | Metadata, H1s, footer links, truthful claims, AdSense readiness. |
| `npm run typecheck` (`tsc --noEmit`) | `0` | **0 Errors** | Full TypeScript compilation check. |

---

## 8. Synthetic Fixture Cleanup Verification

Read-only post-integration verification on `geohojaknkovgecxgroa` confirmed complete return to baseline:
- `auth.users`: **6** (`0` `@docunexa-test.internal` accounts)
- `public.profiles`: **6**
- `payment_orders`: **4** (pre-existing baseline)
- `legal_acceptances`: **2** (pre-existing baseline)
- `support_tickets`: **0**, `support_conversations`: **0**, `support_chat_messages`: **0**, `telegram_support_tickets`: **0**, `account_deletion_requests`: **0**, `consent_tokens`: **0**, `ai_usage_ledger`: **0**
- `analytics_events`: **49** (pre-existing baseline)

---

## 9. Remaining Limitations & Production Prerequisites

1. **Live Browser & Staging HTTP E2E:** Real browser rendering (`CookieConsentBanner`, `MonetagZone`, `MonetagController`, `AnalyticsTracker`, `StorageEvent`, `DeleteAccountModal`) and live HTTP requests against a running staging Next.js server (`/api/consent`, `/api/analytics/track`, `/api/account/delete`, `/api/admin/account-deletion/reconcile`) remain to be executed in live browser QA.
2. **Real PostgreSQL Network Outage:** Check 3.10 outage handling was verified via injected throwing store stub (`setConsentRevocationStore`).
3. **Production Prerequisites (`sztdcptdaxsqbazfbvhh`):** Production database remains unmigrated across all 5 post-`20261121000000` migrations (`20261122000000`, `20261122120000`, `20261124160000`, `20261124190000`, `20261124213000`); DBA change review is required before production migration rollout, alongside `CONSENT_SIGNING_SECRET` provisioning, short Supabase JWT expiry configuration, and formal legal/tax confirmation of the `UNCONFIRMED` `payment_orders` retention schedule.
