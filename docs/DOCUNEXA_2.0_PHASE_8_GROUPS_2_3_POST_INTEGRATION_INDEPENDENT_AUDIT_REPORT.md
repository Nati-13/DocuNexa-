# DocuNexa 2.0 — Post-Integration Independent Security & Database Audit Report
## Phase 8: Group 2 (Cookie Consent & Pre-Consent Tracking Protection) & Group 3 (Account Deletion & Privacy Rights)

**Audit Date:** November 24, 2026  
**Audit Scope:** Fresh, Strictly Read-Only Independent Audit of Completed Isolated Database Integration Run  
**Current Git Commit:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Git Branch:** `feature/shared-support-ticket-system`  
**Primary Source Reports Reviewed:**
- `docs/DOCUNEXA_2.0_PHASE_8_GROUPS_2_3_DATABASE_INTEGRATION_REPORT.md`
- `docs/DOCUNEXA_2.0_PHASE_8_GROUPS_2_3_FINAL_INDEPENDENT_AUDIT_REPORT.md`
- `docs/DOCUNEXA_2.0_PHASE_8_GROUPS_2_3_FINAL_CORRECTION_REPORT.md`
- `docs/DOCUNEXA_2.0_PHASE_8_GROUP_2_FINAL_CORRECTION_REPORT.md`

---

## 1. Executive Summary & Verdicts

An independent, strictly read-only audit was performed following the Phase 8 Groups 2 & 3 staging database integration run. The audit verified target environment isolation, reconstructed pre- and post-integration migration history, inspected live staging database metadata via read-only CLI and API probes, separated genuine PostgreSQL/Supabase Auth evidence from mocked/in-memory assertions, checked staging data cleanup, reviewed source edits introduced during integration debugging, and re-ran all safe non-destructive regression checks.

### Independent Group Verdicts

| Group | Scope | Verdict | Primary Reasons & Key Limitations |
| :--- | :--- | :---: | :--- |
| **Group 2** | Cookie Consent & Pre-Consent Tracking Protection | **PASS WITH LIMITATIONS** | Real PostgreSQL `consent_tokens` issuance, SHA-256 `token_hash` persistence, active verification, immediate revocation (`REVOKED_TOKEN`), replay rejection, and `anon` RLS denial passed against isolated staging (`geohojaknkovgecxgroa`). However: outage fallback used a mocked store in the integration script; advertising-only rejection and HTTP routes (`/api/consent`, `/api/analytics/track`) were tested via mocks/unit tests rather than HTTP-to-Postgres E2E; replacing consent via `action: 'save'` does not revoke the prior cookie token; live browser UI execution remains unverified; production DB & secret provisioning remain pending. |
| **Group 3** | Account Deletion & Privacy Rights | **PASS WITH LIMITATIONS** | Integration uncovered and fixed two real compatibility bugs (`support_tickets` `name`/`email` mapping and `@supabase/auth-js` `signOut` scope), and proved end-to-end staging deletion (customer message redaction, staff/control isolation, payment/legal preservation with `user_id = null`, profile/auth deletion, audit ledger, Case B resume). However: `supabase db push` applied **4** migrations instead of only the 2 intended Phase 8 migrations; **2 orphaned synthetic test users and `profiles` rows** remain in staging from earlier crashed runs; live TOTP MFA/AAL2, Auth outage (`lookup_error`), Case A absent-user finalization, and HTTP endpoints were not exercised against staging; `admin.signOut(userId, 'global')` passes a UUID where GoTrue expects a JWT; Case A recovery lacks pre-unlink message redaction and `support_tickets` PII redaction. |

---

## 2. Environment Isolation Verification

Verified via `.env.staging.local`, `.env.local`, `supabase/.temp/project-ref`, `supabase/.temp/linked-project.json`, `supabase/.temp/pooler-url`, `scripts/run-staging.mjs`, `src/lib/supabase/envGuard.ts`, and `src/lib/supabase/server.ts` (without exposing credentials or connection strings):

1. **Approved Staging Integration Target Confirmed:**
   - `.env.staging.local` `NEXT_PUBLIC_SUPABASE_URL` extracts to project ref `geohojaknkovgecxgroa`.
   - `supabase/.temp/linked-project.json` identifies the linked CLI target as `{"ref":"geohojaknkovgecxgroa","name":"test","organization_id":"ftslkwmgjufqeuhpspkj","organization_slug":"ftslkwmgjufqeuhpspkj"}`.
   - `supabase/.temp/pooler-url` targets `geohojaknkovgecxgroa`.
   - `src/lib/supabase/envGuard.ts` explicitly defines `STAGING_SUPABASE_PROJECT_REF = 'geohojaknkovgecxgroa'`.
   - Note on CLI output phrasing: `supabase migration list --remote` and `supabase db push --remote --yes` print `"target":{"kind":"linked","project_ref":"geohojaknkovgecxgroa","project_name":"test","environment":"production"}`. Within Supabase CLI output, `"environment":"production"` denotes the main branch of the disposable `test` (`geohojaknkovgecxgroa`) Supabase project, not DocuNexa's production project.

2. **Production Isolation Confirmed (`sztdcptdaxsqbazfbvhh`):**
   - `.env.local` targets `sztdcptdaxsqbazfbvhh`, matching `PRODUCTION_SUPABASE_PROJECT_REF = 'sztdcptdaxsqbazfbvhh'` in `src/lib/supabase/envGuard.ts`.
   - Both `createServerSupabaseClient()` and `createAdminSupabaseClient()` invoke `assertDatabaseAccessSafety()`, which throws fail-closed (`CRITICAL_ENVIRONMENT_GUARD_VIOLATION`) if `sztdcptdaxsqbazfbvhh` is targeted outside verified serverless production deployment markers (and explicitly rejects when local Windows environment variables such as `USERPROFILE`, `WINDIR`, `LOCALAPPDATA`, `APPDATA` are present).
   - `scripts/run-staging.mjs` actively blocks `.env`, `.env.local`, `.env.production`, `.env.production.local`, and loads only `.env.staging.local` into a sanitized environment.
   - Task logs (`task-24794.log`, `task-24829.log`, `task-24838.log`, `task-25051.log`) confirm every CLI and test database operation targeted exclusively `geohojaknkovgecxgroa`. No production database connection, query, or migration occurred.

---

## 3. Migration Scope Audit (Critical Finding)

### 3.1 Comparison of Remote Migration History (Before vs. After)

Inspection of pre-push task log `task-24794.log` (recorded prior to `db push`), execution log `task-24829.log` (`npx supabase db push --remote --yes`), and fresh read-only `npx supabase migration list --remote` output (`task-25072`) shows:

- **Before integration run (`task-24794.log`):**
  - 27 migrations (`20261004000000` through `20261121000000`) were already applied remotely on `geohojaknkovgecxgroa`.
  - **4** local migrations were pending (`remote: ""`):
    1. `20261122000000_unified_support_ticket_system.sql`
    2. `20261122120000_phase2_ai_usage_ledger.sql`
    3. `20261124160000_phase8_account_deletion.sql`
    4. `20261124190000_phase8_consent_token_revocation.sql`
- **During integration run (`task-24829.log`):**
  - Because `npx supabase db push --remote --yes` pushes all pending local migrations chronologically rather than selective files, **all 4 pending migrations were applied to staging `geohojaknkovgecxgroa`**, not solely the two intended Phase 8 migrations (`20261124160000` and `20261124190000`).
- **After integration run (`task-25072`):**
  - All 31 migrations (`20261004000000` through `20261124190000`) match identically between local `supabase/migrations/` and remote `geohojaknkovgecxgroa`.

### 3.2 Additional Migrations Applied Beyond Phase 8 Scope

| Migration | Intended Scope? | Objects Created / Altered | Impact & Risk Assessment |
| :--- | :---: | :--- | :--- |
| `20261122000000_unified_support_ticket_system.sql` | **No** (Phase 3 Support) | Adds `priority`, `assigned_to` (`REFERENCES auth.users(id) ON DELETE SET NULL`), `assigned_at`, `first_human_response_at`, `chk_support_tickets_priority`, updates `chk_support_tickets_status` (`waiting_customer`), recreates `fn_set_support_ticket_ref()` / `trg_set_support_ticket_ref`, ensures `support_conversations` & `support_chat_messages` exist (`IF NOT EXISTS`), adds 6 indexes, enables RLS & adds customer `SELECT` policies and `service_role` grants. | `support_conversations` and `support_chat_messages` (including `chk_conversation_channel_integrity`) already existed on staging from `20261115000000`. Applying this migration added ticket columns/indexes/customer RLS needed for `support_tickets` & `support_conversations` integration tests to match the Phase 3 schema. Additive and non-destructive on staging, though out of strict Phase 8-only migration scope. |
| `20261122120000_phase2_ai_usage_ledger.sql` | **No** (Phase 2 AI Ledger) | Creates `public.ai_usage_ledger` (`user_id REFERENCES auth.users(id) ON DELETE SET NULL`), 3 indexes, RLS enabled + `service_role` ALL policy + authenticated self-`SELECT` policy (`auth.uid() = user_id`), and 4 `SECURITY DEFINER` RPCs (`reserve_ai_tokens`, `settle_ai_tokens`, `cancel_ai_tokens`, `increase_ai_reservation` with `SET search_path = public, pg_temp`). | Additive Phase 2 AI quota/billing subsystem not authorized in the two-migration Phase 8 scope. Because `src/lib/account/accountDeletion.ts` Stage 7 & reconciliation query `ai_usage_ledger`, its presence avoided missing-table errors during deletion, though it also introduced 4 `SECURITY DEFINER` AI quota functions onto staging that were not audited or exercised in this Phase 8 run. |

### 3.3 Live Staging Schema, RLS, Indexes & Constraints Verification

Using read-only `npx supabase inspect db table-stats --remote`, `npx supabase inspect db index-stats --remote`, PostgREST OpenAPI schema inspection (`GET /rest/v1/` under `anon` and `service_role` keys), and read-only `anon` client queries (no direct wire `psql`/Docker access available in host environment):

1. **`public.account_deletion_requests`** (from `20261124160000`):
   - **Columns verified in live Service-Role OpenAPI (`task-25099`):** `id` (uuid PK, default `gen_random_uuid()`), `user_id` (uuid nullable), `user_email_hash` (text NOT NULL), `status` (text NOT NULL; SQL CHECK `IN ('pending','processing','completed','failed')`), `current_stage` (text NOT NULL, default `stage_1_initiated`), `retention_exceptions` (jsonb NOT NULL; SQL default `'[]'::jsonb`), `error_message` (text nullable), `ip_address_hash` (text nullable), `requested_at` (timestamptz NOT NULL, default `timezone('utc'::text, now())`), `completed_at` (timestamptz nullable), `created_at` (timestamptz NOT NULL), `updated_at` (timestamptz NOT NULL).
   - **Indexes verified live (`task-25087`):** `account_deletion_requests_pkey(id)` (50 index scans), `idx_deletion_requests_email_hash(user_email_hash)` (10 index scans), `idx_deletion_requests_user_id(user_id)`, `idx_deletion_requests_status(status)`.
   - **RLS & access restriction:** Table is completely absent from Anonymous OpenAPI schema; `anon` `SELECT` returns `0` rows (`task-25099`); `service_role` full access verified during integration.
2. **`public.consent_tokens`** (from `20261124190000`):
   - **Columns verified in live Service-Role OpenAPI (`task-25099`):** `token_hash` (text PK), `status` (text NOT NULL, default `'active'`; SQL CHECK `IN ('active','revoked')`), `categories` (jsonb NOT NULL), `created_at` (timestamptz NOT NULL, default `now()`), `expires_at` (timestamptz NOT NULL), `revoked_at` (timestamptz nullable). Confirmed zero PII columns (`user_id`, email, IP, etc.).
   - **Indexes verified live (`task-25087`):** `consent_tokens_pkey(token_hash)` (54 index scans), `idx_consent_tokens_status_exp(status, expires_at)`.
   - **RLS & access restriction:** Table is absent from Anonymous OpenAPI schema; `anon` `SELECT` returns `0` rows; `anon` `INSERT` failed in integration test Check 2.5; `service_role` full CRUD verified.
3. **Modified Tables (`payment_orders`, `legal_acceptances`, `support_tickets`):**
   - **Nullable `user_id` confirmed live (`task-25099`):** `user_id` is omitted from `required[]` in Service-Role OpenAPI for `payment_orders` (`<fk table='profiles' column='id'/>`), `legal_acceptances`, and `support_tickets`, and setting `user_id = null` succeeded in PostgreSQL during User A deletion.
   - **Limitation on `ON DELETE SET NULL` proof:** Because `psql`/Docker was unavailable to query `pg_catalog.pg_constraint.confdeltype` directly AND `executeAccountDeletion()` explicitly sets `user_id = null` in Stages 4–6 before deleting `profiles`/`auth.users` in Stages 9–10, the `ON DELETE SET NULL` FK action (`confdeltype = 'n'`) was not triggered at runtime on staging and rests on static DDL verification in `20261124160000_phase8_account_deletion.sql`.

---

## 4. Group 2 Real Database-Backed Consent Revocation Audit

Inspecting `src/lib/consent/serverConsent.ts`, `src/lib/consent/cookieConsent.ts`, `src/app/api/consent/route.ts`, `src/app/api/analytics/track/route.ts`, `test/phase8-isolated-database-integration.test.ts` (Section 3, lines 155–263), and `test/phase8-group2-cookie-consent.test.ts`:

### 4.1 Real Staging PostgreSQL vs. Mocked / Unit Evidence

| Requirement | Verified Against Live Staging `consent_tokens`? | Evidence & Audit Notes |
| :--- | :---: | :--- |
| Consent issuance creates a real `consent_tokens` record | **Partial** (Library -> DB yes; HTTP route no) | `recordConsentTokenIssuance(testToken)` wrote via `SupabaseConsentRevocationStore` to `public.consent_tokens` on staging (`status='active'`, `categories`, `expires_at`, `revoked_at=null`). `POST /api/consent` over HTTP was not executed in the integration script. |
| Only a hash of the token identifier (`jti`) is stored | **Yes (Real DB + Code)** | `hashTokenIdentifier(jti)` computes `SHA-256(jti)` and writes only `token_hash` as PK. Verified by direct `SELECT` on `consent_tokens` in Check 3.2 and live table columns. Zero PII stored. |
| Withdrawal marks corresponding record revoked | **Partial** (Library -> DB yes; HTTP route no) | `revokeConsentToken(testToken)` updated PostgreSQL row to `status='revoked'` and non-null `revoked_at` (Check 3.4–3.5). `POST /api/consent` `{ action: 'withdraw' }` HTTP handler was verified by code inspection only. |
| Copied token rejected after withdrawal | **Yes (Real DB)** | `verifyServerConsent(testToken)` rejected immediately after revocation with `reason: 'REVOKED_TOKEN'`, and a subsequent replay check of the copied token string also returned `valid: false` (Checks 3.6–3.7). Unregistered token failed closed (`UNKNOWN_TOKEN_IDENTIFIER`, Check 3.8). |
| Revocation-store outages fail closed | **No (Mocked in Integration & Unit Tests)** | Integration Check 3.10 injected a throwing stub via `setConsentRevocationStore({...})` rather than inducing a real DB/RLS failure. Fails closed cleanly (`REVOCATION_STORE_UNAVAILABLE`), but under mock injection. |
| Key rotation invalidates old tokens | **Partial (Crypto Check)** | Integration Check 3.9 signed a token with `altSecret` and called `verifyServerConsent()`, returning `valid: false` (`INVALID_SIGNATURE` returned synchronously before DB query). Not stored as a prior active row under key $A$ then rotated in env. |
| Advertising-only consent rejected for analytics | **No in Integration (Mocked Unit Only)** | Integration test only stored `{ necessary: true, analytics: true, advertising: false }`. Advertising-only rejection (`analytics: false, advertising: true` -> `hasServerVerifiedAnalyticsConsent() === false` & HTTP 403 `ANALYTICS_CONSENT_REQUIRED`) is verified in `test/phase8-group2-cookie-consent.test.ts` Test 15 using `MemoryConsentRevocationStore` + code review of `/api/analytics/track`. |

### 4.2 Additional Code Finding in Consent Overwrite Flow
- In `src/lib/consent/cookieConsent.ts`, clicking "Reject Non-Essential" (`rejectNonEssentialCookies()`) or updating custom preferences (`saveConsent()`) sends `action: 'save'` to `POST /api/consent`.
- In `src/app/api/consent/route.ts` (lines 63–90), `action === 'save'` mints a new token $T_2$ and overwrites the `docunexa_verified_consent` HttpOnly cookie, **without revoking any pre-existing token $T_1$ previously held in the incoming cookie**. Explicit `action === 'withdraw'` (lines 34–49) revokes the incoming token. Consequently, if a client previously granted `analytics: true` ($T_1$), later switches preferences to reject analytics via `saveConsent`, and an attacker already copied $T_1$, $T_1$ remains `'active'` in `consent_tokens` until `withdraw` is called or `T_1` expires.

---

## 5. Group 3 Account Deletion & Privacy Integration Audit

Inspecting `src/lib/account/accountDeletion.ts`, `src/app/api/account/delete/route.ts`, `src/app/api/admin/account-deletion/reconcile/route.ts`, `node_modules/@supabase/auth-js`, and `test/phase8-isolated-database-integration.test.ts` (Section 4, lines 265–701):

### 5.1 Real Staging PostgreSQL/Auth vs. Mocked / Code-Only Evidence

| Requirement | Verified Against Staging DB/Auth? | Evidence & Audit Notes |
| :--- | :---: | :--- |
| Password re-authentication | **Yes (Real Staging Auth)** | Synthetic User A re-authenticated via real `supabase.auth.signInWithPassword` in `verifyRecentCredentials()` during Check 4.6. |
| MFA / TOTP challenge & AAL2 elevation | **No (Mocked Unit Only)** | Synthetic User A had **0 enrolled TOTP factors** (`mfa.listFactors()` returned empty). Live TOTP enrollment, challenge, verify, and AAL2 session check were **not** exercised against staging Auth (verified only via mocks in `phase8-group3-account-deletion.test.ts` Test 3). Also, `POST /api/account/delete` route was not called over HTTP. |
| Support-message redaction before conversation unlinking | **Yes (Execution Ordering Verified)** | Code in `accountDeletion.ts` Stages 2–3 queries both direct (`support_conversations.user_id`) and ticket-linked (`support_tickets.user_id` -> `support_conversations.ticket_id`) IDs, redacts `sender_role='customer'` in `support_chat_messages`, throws on error before unlinking, and then sets `support_conversations.user_id = null`. Confirmed customer message redacted and conversation unlinked in staging Checks 4.10. Failure-before-unlink abort is verified via mock in unit Test 10a; `telegram_support_tickets` had 0 staging rows. |
| Correct `support_tickets` column mapping (`name`, `email`) | **Yes (Fixed & Verified in Staging)** | Integration caught that `accountDeletion.ts` previously sent non-existent `contact_email` and `customer_name`. Fixed to `email` and `name` (Stage 4 lines 338–339 and Case B lines 707–708). Verified staging ticket updated to `user_id=null`, `email='deleted-user@anonymized.docunexa.local'`, `status='closed'` (`name` set to `'Deleted User'` in code; not explicitly asserted by the test). |
| Staff messages preserved & control user untouched | **Yes (Real Staging DB/Auth)** | User A's `'agent'` chat message stayed intact; Control User B remained active in `auth.users` & `profiles` with payment order, legal acceptance, ticket, conversation, and customer message 100% untouched. |
| Payment & legal acceptance retention | **Yes (Real Staging DB)** | User A `payment_orders` row retained `tx_id` & `base_amount_usd` with `user_id=null`; `legal_acceptances` retained `terms_version` with `user_id=null`; `account_deletion_requests` audit record stored `user_email_hash`, `status='completed'`, `completed_at`, and `retention_exceptions` (including `UNCONFIRMED` schedule exception). |
| Auth user and profile removal | **Yes (Real Staging DB/Auth)** | User A confirmed deleted from `public.profiles` and absent via `admin.auth.admin.getUserById(userAId)`. |
| Privileged reconciliation (`reconcileIncompleteAccountDeletions`) | **Partial (Case B Auth-Only Verified)** | Check 4.12 tested Case B on synthetic User C (`status='failed'`, `stage_3_conversations_unlinked`), resuming and deleting User C from `auth.users` (`actionTaken='resumed_and_completed'`). However: (a) User C had **no** attached tickets, conversations, chat messages, payments, legal, or AI rows; (b) **Case A** (auth user already absent -> `finalized`), **Auth outage (`lookup_error`)**, and **`POST /api/admin/account-deletion/reconcile` HTTP auth** were **not** exercised against staging (verified via mocked unit Tests 11, 13, 14, 15). |

### 5.2 Critical Technical Findings in `accountDeletion.ts`

1. **`adminClient.auth.admin.signOut(userId, 'global')` Parameter Mismatch (`@supabase/auth-js`):**
   - Inspection of `node_modules/@supabase/auth-js/dist/main/GoTrueAdminApi.js` and `.d.ts` confirms `admin.signOut(jwt, scope)` requires a **valid user JWT** as its first argument (`POST /logout?scope=global` with header `jwt`), **not a `userId` UUID**.
   - During integration debugging, changing `'all'` to `'global'` avoided the synchronous client-side check (`Parameter scope must be one of global, local, others`), and wrapping line 718–724 in `try/catch` avoided throwing; however, when passed a UUID (`userId` / `targetUserId`), `admin.signOut` sends an invalid JWT to GoTrue and receives a `{ data: null, error }` return object (which is neither checked nor thrown).
   - Security does **not** fail in practice only because `adminClient.auth.admin.deleteUser(userId)` executes immediately afterward (permanently removing the `auth.users` row and cascading GoTrue session/refresh-token deletion), and `/api/account/delete` calls `await supabase.auth.signOut()` on the active user session. Still, `admin.signOut(userId, 'global')` is functionally a no-op with a mismatched argument type.
2. **Reconciliation Case A Ordering & Missing PII Redaction (`src/lib/account/accountDeletion.ts` lines 610–615):**
   - In Case B (`authUserExists === true`), reconciliation redacts `support_chat_messages` before unlinking `support_conversations` and updates `support_tickets` (`email`, `name`, `status: 'closed'`).
   - In **Case A** (`isConfirmedMissing && !authUserExists`, lines 610–615), if an Auth user is confirmed absent, recovery runs:
     - `support_conversations.update({ user_id: null })` **without first redacting `support_chat_messages`**, and
     - `support_tickets.update({ user_id: null })` **without setting `email`, `name`, or `status: 'closed'`**.
   - Under normal interruption after Stage 10, Stages 2–4 already completed; however, if an Auth user were deleted externally before Stages 2–4 ran, Case A would leave customer messages unredacted and unlink conversations before message discovery.

### 5.3 Staging Cleanup Audit (Contradiction With Integration Report)

Read-only inspection of live staging `geohojaknkovgecxgroa` (`task-25099` and subsequent read-only profile/user audit) established:
- **Clean tables:** `payment_orders` (`4` baseline rows), `legal_acceptances` (`2` baseline rows from Nov 14 & Nov 19), `support_tickets` (`0`), `support_conversations` (`0`), `support_chat_messages` (`0`), `account_deletion_requests` (`0`), `consent_tokens` (`0`), `ai_usage_ledger` (`0`), and `analytics_events` (`49` pre-existing rows, newest `2026-11-22T07:56:44.408Z`) contain **zero** Phase 8 synthetic test records, and all 6 unrelated pre-existing baseline staging users/profiles remain untouched.
- **Residual orphaned fixtures found (`2` Auth users + `2` `profiles` rows):** Contrary to Section 5.2 / cleanup output in the Integration Report (`"without leaving orphaned records in staging"`), staging `profiles` increased from **6** pre-integration to **8** post-integration, and `auth.users` contains **2 orphaned synthetic test users** (`docunexa-test.internal`):
  1. `8eeefc0a-1d1c-496e-845a-f4e7df07ea6a` (`test_phase8_del_a_...`, created `2026-11-24T17:04:07.162531Z` during crashed Run 2 `task-24883`) + matching `public.profiles` row (`plan: 'free'`).
  2. `a9be167d-a53e-496e-8582-7d59aca2aa33` (`test_phase8_del_a_...`, created `2026-11-24T17:11:53.99276Z` during crashed Run 3 `task-24941`) + matching `public.profiles` row (`plan: 'free'`).
- **Root cause:** In `test/phase8-isolated-database-integration.test.ts` (lines 680–696), the `finally` block cleans up `profiles` and `auth.users` for `userBId`, and deletes child tables for `userAId`, **but never calls `profiles.delete().eq('id', userAId)` or `auth.admin.deleteUser(userAId)`** when earlier test failures aborted before `executeAccountDeletion` completed. Per strict read-only audit rules, these 2 leftover staging fixtures were **not** modified or removed during this audit.

---

## 6. Test Quality & Source Changes Audit

### 6.1 Exact Assertion Breakdown of `test/phase8-isolated-database-integration.test.ts` (59 Total)
- **Section 1 — Environment Safety Check (`3` assertions):** Target ref check against `.envGuard` staging/production constants + credential presence in memory (`3` config assertions).
- **Section 2 — Schema & RLS Verification (`5` assertions):** `service_role` column checks on `account_deletion_requests` & `consent_tokens`; `anon` `SELECT` denial (`2` tables) + `anon` `INSERT` denial on `consent_tokens` (`5` real staging DB assertions).
- **Section 3 — Group 2 Cookie Consent (`17` assertions):**
  - Checks 3.1–3.8 (`15` assertions): Real PostgreSQL writes/reads/revocation/replay/unknown-token rejection against staging `consent_tokens`.
  - Check 3.9 (`1` assertion): Synchronous HMAC mismatch (`INVALID_SIGNATURE` before DB hit).
  - Check 3.10 (`1` assertion): Mocked outage store (`setConsentRevocationStore` failing stub).
- **Section 4 — Group 3 Account Deletion (`34` assertions):**
  - Checks 4.1–4.11 (`29` assertions): Real staging Auth + PostgreSQL fixtures, live `executeAccountDeletion`, audit ledger, profile/auth removal, payment/legal/ticket/conversation/message checks, and Control User B isolation. (Defect in test line 311–314: `profiles.upsert` passed non-existent columns `full_name` and `tier` without checking `error`, silently relying on the `handle_new_user()` Auth trigger instead; and `userAId` cleanup omitted `profiles`/`auth.users`).
  - Check 4.12 (`5` assertions): Real staging `reconcileIncompleteAccountDeletions` Case B execution on auth-only User C.

### 6.2 Security Review of Debugging Changes

| File Modified During Integration | Change Summary | Did It Weaken Production Security? |
| :--- | :--- | :--- |
| `src/lib/account/accountDeletion.ts` | Replaced non-existent `contact_email`/`customer_name` with real `support_tickets` columns `email`/`name` (lines 338–339, 707–708). | **No.** Fixed a genuine schema bug that would have caused Stage 4 to throw HTTP 500 in production. |
| `src/lib/account/accountDeletion.ts` | Changed `admin.signOut(..., 'all')` to `'global'` (lines 397, 720) and added `try/catch` around `signOut` in Case B reconciliation (lines 718–724). | **No (with code-quality caveat).** Resolved the SDK exception while `admin.deleteUser()` immediately below performs actual Auth deletion and session cascade; however, passing `userId` instead of a JWT makes `signOut()` itself non-functional. |
| `test/phase8-group3-account-deletion.test.ts` | Updated line 325–326 mock assertions to `email`/`name`; relaxed line 344–347 assertion to accept `:global` or `:all`. | **No** (though allowing legacy `:all` fallback alongside `:global` is slightly loose for the unit mock). |
| `test/phase8-isolated-database-integration.test.ts` | New integration test suite for staging `geohojaknkovgecxgroa`. | **No impact on production code** (non-destructive if cleaned properly; currently contains `userAId` crash cleanup omission and non-existent `profiles` `full_name`/`tier` upsert). |

---

## 7. Re-Executed Safe Regression Verification Results

Executed fresh on November 24, 2026 during this read-only audit without re-running destructive database tests:

| Suite / Command | Command Line | Exit Code | Result | Evidence Classification |
| :--- | :--- | :---: | :---: | :--- |
| **Group 2 Cookie Consent** | `npx tsx test/phase8-group2-cookie-consent.test.ts` | `0` | **28 / 28 Passed** | Crypto, key entropy/fallback, origin checks, mocked browser/storage, `MemoryConsentRevocationStore`, static AST checks. |
| **Group 3 Account Deletion** | `npx tsx test/phase8-group3-account-deletion.test.ts` | `0` | **15 / 15 Passed** | Mocked Supabase clients, real business logic stages/ordering/MFA/outage recovery logic, static migration/UI/policy checks. |
| **Group 1 Canonical Legal** | `npx tsx test/phase8-group1-legal-canonical-harmony.test.ts` | `0` | **9 / 9 Passed** | Canonical route, redirect, sitemap, and policy consistency checks. |
| **Trust & Legal Audit** | `npx tsx test/trust-legal-audit.test.ts` | `0` | **77 / 77 Passed** | Metadata, H1s, footer trust links, claim truthfulness, AdSense readiness, sitemap/robots checks. |
| **TypeScript Typecheck** | `npm run typecheck` | `0` | **0 Errors** | Full repository `tsc --noEmit`. |

---

## 8. Remaining Limitations & Recommended Follow-Up Actions

1. **Clean up 2 orphaned synthetic Phase 8 users/profiles on staging (`geohojaknkovgecxgroa`)** (`8eeefc0a-1d1c-496e-845a-f4e7df07ea6a` and `a9be167d-a53e-496e-8582-7d59aca2aa33`) and harden `test/phase8-isolated-database-integration.test.ts` `finally` cleanup + `profiles.upsert` column names (`plan` instead of `full_name`/`tier`).
2. **Scope future production DB migrations carefully:** Ensure DBA/change review covers ALL 4 migrations (`20261122000000`, `20261122120000`, `20261124160000`, `20261124190000`) or applies only explicitly approved migrations rather than blanket `supabase db push`. Verify `pg_constraint` `confdeltype = 'n'` (`ON DELETE SET NULL`) directly via privileged SQL inspection before production rollout.
3. **Remediate `signOut` & Reconciliation Case A / Consent Overwrite edge cases:**
   - Replace/remove misplaced `admin.signOut(userId, 'global')` UUID call or clarify reliance on `admin.deleteUser()`.
   - Align `reconcileIncompleteAccountDeletions()` Case A with Case B so `support_chat_messages` redaction and `support_tickets` `name`/`email`/`status` anonymization occur prior to unlinking if ever invoked out-of-band.
   - Consider revoking any existing `docunexa_verified_consent` token in `POST /api/consent` when `action === 'save'` replaces analytics=true with analytics=false.
4. **Live Staging Gaps Remaining Outside This Run:**
   - End-to-end live browser & HTTP route testing (`/api/consent`, `/api/analytics/track`, `/api/account/delete`, `/api/admin/account-deletion/reconcile`).
   - Live TOTP MFA enrollment + AAL2 elevation against staging Auth.
   - Advertising-only consent rejection tested directly against real `consent_tokens` + `/api/analytics/track`.
   - Provisioning `CONSENT_SIGNING_SECRET` (`>= 256` bits entropy) in target deployments and formal tax counsel confirmation for the `UNCONFIRMED` financial retention schedule.

---

## 9. Governance Status

- **Phase 8 Group 2 Verdict:** **PASS WITH LIMITATIONS**
- **Phase 8 Group 3 Verdict:** **PASS WITH LIMITATIONS**
- Both Group 2 and Group 3 remain **UNCLOSED** pending owner review.
- Groups 4, 5, and 6 remain untouched and unstarted.
