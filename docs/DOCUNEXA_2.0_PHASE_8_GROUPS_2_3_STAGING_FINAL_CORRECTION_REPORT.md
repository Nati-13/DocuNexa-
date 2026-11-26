# DocuNexa 2.0 — Phase 8 Groups 2 & 3 Staging Final Correction Report

**Document Date:** November 24, 2026  
**Audit Reference:** `docs/DOCUNEXA_2.0_PHASE_8_GROUPS_2_3_POST_INTEGRATION_INDEPENDENT_AUDIT_REPORT.md`  
**Git Branch (Before & After):** `feature/shared-support-ticket-system`  
**Git HEAD (Before & After):** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Verified Staging Target:** `geohojaknkovgecxgroa` (`name: "test"`, org `ftslkwmgjufqeuhpspkj`)  
**Production Boundary:** `sztdcptdaxsqbazfbvhh` strictly isolated (zero connections, queries, writes, or migrations)  

---

## 1. Executive Summary

This report records the targeted remediation of all outstanding findings identified in the post-integration independent audit (`DOCUNEXA_2.0_PHASE_8_GROUPS_2_3_POST_INTEGRATION_INDEPENDENT_AUDIT_REPORT.md`) across Phase 8 Groups 2 and 3:

1. **Consent Token Replacement Revocation (Group 2):** `replaceConsentToken()` and `POST /api/consent` now extract the prior token from the existing `docunexa_verified_consent` HttpOnly cookie, revoke its server-side record *before* creating/persisting a replacement with a distinct `jti`, and fail closed with HTTP 500 if revocation fails.
2. **Absent Auth User Reconciliation Completeness (Group 3):** `reconcileIncompleteAccountDeletions()` Case A (`isConfirmedMissing && !authUserExists`) now shares `executeUserDataCleanupStages()` so an already-absent Auth user never causes support message redaction, Telegram cleanup, conversation unlinking, ticket anonymization (`email`, `name`, `status='closed'`), payment/legal/AI unlinking, or profile deletion to be skipped, and every cleanup error aborts safely before ledger finalization.
3. **Verified `@supabase/auth-js` Session Revocation (Group 3):** Corrected Stage 8 and recovery to match installed `GoTrueAdminApi.signOut(jwt: string, scope?: SignOutScope)` contract. Stage 8 passes only a genuine user JWT returned by `verifyRecentCredentials()` (`admin.signOut(validJwt, 'global')`) and never passes a user UUID; admin-only Case B recovery relies on `admin.deleteUser()` (hard delete cascading `auth.sessions` and refresh-token revocation), while `POST /api/account/delete` executes local cookie cleanup (`supabase.auth.signOut({ scope: 'local' })`) after Stage 10 user deletion.
4. **Exact Staging Fixture Cleanup:** Verified and purged the 2 exact orphaned synthetic test accounts (`8eeefc0a-1d1c-496e-845a-f4e7df07ea6a` and `a9be167d-a53e-496e-8582-7d59aca2aa33`) on staging `geohojaknkovgecxgroa`, repaired integration test `profiles.upsert` (`plan`) and `finally` crash cleanup, and re-verified staging baseline counts (`profiles = 6`, `auth.users = 6`, `0` test residues).
5. **Migration Scope Reconciliation:** Documented the exact staging migration history (31/31 matched, zero `supabase db push` run) and inter-migration dependencies across all 4 applied migrations (`20261122000000`, `20261122120000`, `20261124160000`, `20261124190000`).

---

## 2. Safeguards & Identity Verification

| Check | Pre-Correction Value | Post-Correction Value | Status |
| :--- | :--- | :--- | :---: |
| **Git Branch** | `feature/shared-support-ticket-system` | `feature/shared-support-ticket-system` | **PRESERVED** |
| **Git HEAD** | `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92` | `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92` | **PRESERVED (No Commit/Push)** |
| **Staging Project Ref** | `geohojaknkovgecxgroa` | `geohojaknkovgecxgroa` | **VERIFIED** |
| **Production Project Ref** | `sztdcptdaxsqbazfbvhh` | `sztdcptdaxsqbazfbvhh` | **UNTOUCHED (Blocked by `envGuard.ts`)** |
| **Migration Command Executed** | Read-only check | None (never invoked `supabase db push`) | **SAFE** |
| **Phase Governance** | Groups 2 & 3 open; 4–6 unstarted | Groups 2 & 3 open; 4–6 unstarted | **ENFORCED** |

---

## 3. Code & Test Changes Implemented

| File | Summary of Changes |
| :--- | :--- |
| [src/lib/consent/serverConsent.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/src/lib/consent/serverConsent.ts) | 1. Updated `createSignedConsentToken()` to accept optional `excludeJti` and guarantee replacement tokens receive distinct `jti` identifiers.<br>2. Updated `SupabaseConsentRevocationStore.revokeToken()` to upsert a `'revoked'` tombstone if no active row exists (aligning with `MemoryConsentRevocationStore` while throwing on real DB errors).<br>3. Added `replaceConsentToken()` which validates signing secret upfront, revokes `previousToken` via `revokeConsentToken()` *before* creating/persisting replacement, and fails closed if revocation fails or returns `false`. |
| [src/app/api/consent/route.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/src/app/api/consent/route.ts) | 1. On `action === 'save'`, reads existing `VERIFIED_CONSENT_COOKIE` (`docunexa_verified_consent`) HttpOnly cookie and delegates to `replaceConsentToken({ categories, previousToken })`. Fails closed HTTP 500 without setting `success: true` or replacement cookie on error.<br>2. On `action === 'withdraw'`, requires `revokeConsentToken()` to succeed when a `jti` token is present or returns HTTP 500 without clearing cookie. |
| [src/lib/account/accountDeletion.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/src/lib/account/accountDeletion.ts) | 1. Extracted shared ordered cleanup helper `executeUserDataCleanupStages()` covering Stages 2–7 & 9 (`support_chat_messages` customer redaction + `telegram_support_tickets` -> `support_conversations` unlink -> `support_tickets` anonymization with `email`, `name`, `status='closed'` -> `payment_orders` -> `legal_acceptances` -> `ai_usage_ledger` -> Stage 8 session revocation -> `profiles` deletion), checking every Supabase `{ error }` response.<br>2. Updated `reconcileIncompleteAccountDeletions()` Case A (`absent` Auth user) to execute `executeUserDataCleanupStages()`, persist `status = 'failed'` & `current_stage` if any error occurs without finalizing, and allow safe idempotent retries.<br>3. Fixed session revocation: `verifyRecentCredentials()` captures real user JWT `accessToken` (including post-MFA AAL2 token), Stage 8 invokes `admin.signOut(validJwt, 'global')` only with a genuine JWT (never a UUID), and Case B admin-only recovery omits `admin.signOut` and relies on `admin.deleteUser()` cascade. |
| [src/app/api/account/delete/route.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/src/app/api/account/delete/route.ts) | Updated Step 6 route cleanup to `await supabase.auth.signOut({ scope: 'local' })` cleanly clearing local request cookies after Stage 10 deletion of `auth.users` without triggering remote missing-user errors. |
| [test/phase8-group2-cookie-consent.test.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/test/phase8-group2-cookie-consent.test.ts) | Added Tests 29–30 exercising `POST /api/consent` and `POST /api/analytics/track` handlers with `NextRequest`: old analytics token replay after preference change (`REVOKED_TOKEN` / HTTP 403), distinct JTI enforcement, and HTTP 500 fail-closed behavior on revocation failure (both `throw` and `false` return). |
| [test/phase8-group3-account-deletion.test.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/test/phase8-group3-account-deletion.test.ts) | Updated mock server client to return realistic session JWTs, tightened Test 4 to assert JWT `'mock.user.jwt.usr_123:global'` and reject UUID usage, and added Tests 16–19: absent Auth user full ordered cleanup, Case A failure + retry idempotency, `@supabase/auth-js` SDK JWT/`deleteUser` contract checks, and staging fixture cleanup boundary enforcement. |
| [test/phase8-isolated-database-integration.test.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/test/phase8-isolated-database-integration.test.ts) | Fixed `profiles.upsert` columns to valid `plan` field with explicit error check, added crash-safe `finally` cleanup for `userAId`/`userCId`/`userDId`, asserted `ticket.name === 'Deleted User'`, added live DB Check 3.11 (`replaceConsentToken` + old-token replay rejection), and added live DB Check 4.13 (Case A absent Auth user support cleanup + live `ON DELETE SET NULL` runtime cascade check). |

---

## 4. Exact Staging Fixture Cleanup & Verification (`geohojaknkovgecxgroa`)

### 4.1 Pre-Deletion Verification
Reconfirmed project ref `geohojaknkovgecxgroa` via `envGuard.ts`. Inspected the two target UUIDs across `auth.users`, `public.profiles`, and 13 user-owned tables (`payment_orders`, `legal_acceptances`, `support_tickets`, `support_conversations`, `telegram_support_tickets`, `account_deletion_requests`, `ai_usage_ledger`, `analytics_events`, `coupon_redemptions`, `password_resets`, `admin_users`, `admin_audit_logs`, `coupons`):
- `8eeefc0a-1d1c-496e-845a-f4e7df07ea6a` -> `test_phase8_del_a_1795539847333@docunexa-test.internal` (created `2026-11-24T17:04:07Z`), matching `profiles` row (`plan: 'free'`), `0` dependent rows elsewhere.
- `a9be167d-a53e-496e-8582-7d59aca2aa33` -> `test_phase8_del_a_1795540314211@docunexa-test.internal` (created `2026-11-24T17:11:53Z`), matching `profiles` row (`plan: 'free'`), `0` dependent rows elsewhere.

### 4.2 Scoped Deletion & Post-Verification State
Deleted strictly by verified `(id, email)` match on `public.profiles` followed by `admin.auth.admin.deleteUser(id)` for each target UUID. After re-running the hardened integration test suite (`task-25223`), read-only verification confirmed staging returned cleanly to baseline:

| Table / Store | Pre-Cleanup Count | Post-Cleanup & Post-Test Count | Synthetic Test Rows Remaining |
| :--- | :---: | :---: | :---: |
| `auth.users` | 8 | **6** | **0** (`docunexa-test.internal`) |
| `public.profiles` | 8 | **6** | **0** (`docunexa-test.internal`) |
| `public.payment_orders` | 4 | **4** | **0** |
| `public.legal_acceptances` | 2 | **2** | **0** |
| `public.support_tickets` | 0 | **0** | **0** |
| `public.support_conversations` | 0 | **0** | **0** |
| `public.support_chat_messages` | 0 | **0** | **0** |
| `public.account_deletion_requests` | 0 | **0** | **0** |
| `public.consent_tokens` | 0 | **0** | **0** |
| `public.ai_usage_ledger` | 0 | **0** | **0** |
| `public.analytics_events` | 49 | **49** | **0** |

---

## 5. Migration Scope Reconciliation (`geohojaknkovgecxgroa`)

Read-only `npx supabase migration list --remote` (`task-25204`) confirms all 31 local migrations (`20261004000000`–`20261124190000`) match remote staging identically; no migration push or rollback was executed during this correction task.

| Applied Migration | Scope Classification | Staging State & Dependencies |
| :--- | :--- | :--- |
| `20261122000000_unified_support_ticket_system.sql` | Additional (Phase 3 Support) | Applied. `support_tickets` columns (`priority`, `assigned_to`, `assigned_at`, `first_human_response_at`), `trg_set_support_ticket_ref`, indexes, and RLS active. (`support_conversations` & `support_chat_messages` pre-existed from `20261115000000`). Required for Group 3 Phase 3 support cleanup tests against `support_tickets.priority` / `channel`. |
| `20261122120000_phase2_ai_usage_ledger.sql` | Additional (Phase 2 AI Ledger) | Applied. Created `public.ai_usage_ledger` (0 rows), RLS (`service_role` + self-`SELECT`), and verified live RPC endpoints `/rpc/reserve_ai_tokens`, `/rpc/settle_ai_tokens`, `/rpc/cancel_ai_tokens`, `/rpc/increase_ai_reservation`. Referenced by `accountDeletion.ts` Stage 7 (`ai_usage_ledger.user_id = null`). |
| `20261124160000_phase8_account_deletion.sql` | Intended (Phase 8 Group 3) | Applied. `public.account_deletion_requests` active with `service_role`-only RLS, 4 indexes; nullable `user_id` + `ON DELETE SET NULL` verified live on `legal_acceptances` during Case A integration (`task-25223`). |
| `20261124190000_phase8_consent_token_revocation.sql` | Intended (Phase 8 Group 2) | Applied. `public.consent_tokens` active with `service_role`-only RLS, `token_hash` PK, `idx_consent_tokens_status_exp`, zero PII columns. |

**Governance Note:** Do not roll back `20261122000000` or `20261122120000` on staging (`accountDeletion.ts` actively queries `ai_usage_ledger` and Phase 3 support fields). Prior to any future production rollout to `sztdcptdaxsqbazfbvhh`, DBA/operator change review must explicitly evaluate all 4 migrations together rather than invoking an unscoped push.

---

## 6. Verification Results

All Group 1–3 tests, trust audit, TypeScript check, and the expanded isolated staging integration suite passed 100% after final edits:

| Suite / Check | Command | Exit Code | Result | Scope Covered |
| :--- | :--- | :---: | :---: | :--- |
| **Group 2 Cookie Consent** | `npx tsx test/phase8-group2-cookie-consent.test.ts` | `0` | **30 / 30 Passed** | Pre-consent blocking, crypto, key entropy/rotation, `POST /api/consent` replacement revocation, old-token replay 403 on `/api/analytics/track`, fail-closed revocation errors. |
| **Group 3 Account Deletion** | `npx tsx test/phase8-group3-account-deletion.test.ts` | `0` | **19 / 19 Passed** | Confirmation, password re-auth, TOTP/AAL2, ordered stages, Case A full ordered cleanup & retry, Case B resume, `@supabase/auth-js` JWT vs `deleteUser` session revocation, staging cleanup boundaries. |
| **Group 1 Canonical Legal** | `npx tsx test/phase8-group1-legal-canonical-harmony.test.ts` | `0` | **9 / 9 Passed** | Canonical routes, redirects, sitemap, policy alignment. |
| **Trust & Legal Audit** | `npx tsx test/trust-legal-audit.test.ts` | `0` | **77 / 77 Passed** | Metadata, H1s, footer trust links, truthful claims, AdSense readiness. |
| **TypeScript Typecheck** | `npm run typecheck` | `0` | **0 Errors** | Full codebase `tsc --noEmit`. |
| **Staging Database Integration** | `node scripts/run-staging.mjs exec tsx test/phase8-isolated-database-integration.test.ts` | `0` | **71 / 71 Passed** | Live staging (`geohojaknkovgecxgroa`) RLS, `consent_tokens` issuance/revocation/replacement-replay (`Check 3.11`), User A full deletion + Control User B isolation + Case B resume + Case A absent Auth user support cleanup & `ON DELETE SET NULL` runtime cascade (`Check 4.13`), zero orphan residues. |

---

## 7. Unresolved Risks & Remaining Limitations

1. **Live TOTP MFA/AAL2 on Staging Auth:** Integration accounts exercised real staging password re-authentication and `mfa.listFactors()`, but live TOTP enrollment, challenge verification, and AAL2 session upgrade remain verified only against unit mocks.
2. **Real PostgreSQL Outage Fault Injection:** Integration Check 3.10 tested revocation store outage fail-closed behavior via injected throwing stub (`setConsentRevocationStore`) rather than real network interruption to PostgreSQL.
3. **Browser E2E & Live Next.js Server HTTP Suite:** Route handlers `/api/consent` and `/api/analytics/track` were verified directly via `NextRequest` invocations against `MemoryConsentRevocationStore`; live browser rendering (`CookieConsentBanner`, Monetag DOM suppression, cross-tab `StorageEvent`) and full HTTP requests against a running Next.js staging server (`/api/account/delete`, `/api/admin/account-deletion/reconcile`) remain deferred to live browser QA.
4. **GoTrue Stateless JWT Access Window:** Hard `admin.deleteUser()` immediately removes `auth.users`, `auth.sessions`, and refresh tokens and causes server-verified `auth.getUser()` calls to fail immediately; any purely stateless JWT verifier remains valid until JWT expiry (operators should enforce short JWT lifetimes in Supabase Auth settings).
5. **Production Rollout Prerequisites:** Production `sztdcptdaxsqbazfbvhh` has not been migrated; `CONSENT_SIGNING_SECRET` (`>= 256` bits entropy) is not provisioned in production or `.env.staging.local`; financial retention `Schedule: UNCONFIRMED` awaits formal tax counsel confirmation.

Groups 2 and 3 remain **UNCLOSED** pending final independent audit and owner review.
