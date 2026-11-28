# DocuNexa 2.0 — Phase 8 Group 2 Final Consent Security Correction Report
## Dedicated Key Management & Immediate Server-Side Revocation

**Report Date:** November 24, 2026  
**Implementation Engineer:** DocuNexa Security & Compliance Engineering Team  
**Audit Reference:** `docs/DOCUNEXA_2.0_PHASE_8_GROUPS_2_3_FINAL_INDEPENDENT_AUDIT_REPORT.md`  
**Current Git Commit:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Git Branch:** `feature/shared-support-ticket-system`  
**Artifact Revision:** `DOCUNEXA_2.0_REV_2.8.11`  

---

## 1. Executive Summary

This report documents the targeted security corrections implemented for **DocuNexa 2.0 Phase 8: Group 2 (Cookie Consent & Pre-Consent Tracking Protection)** in direct response to the limitations identified in the final independent security audit.

The remediation resolved two critical architectural security findings:
1. **Dedicated Signing Key Management:** Replaced the legacy fallback to administrative Supabase database credentials with a strictly enforced, dedicated `CONSENT_SIGNING_SECRET` providing at least 256 bits of cryptographic entropy. All fallbacks to database secrets have been completely removed, preventing key co-location and cross-subsystem blast radiuses.
2. **Immediate Server-Side Token Revocation & Replay Prevention:** Solved the stateless token replay limitation where copied tokens could be replayed after a client cleared its cookies. Every issued consent token now contains a cryptographically random unique identifier (`jti`). The server tracks the active lifecycle of the token via a SHA-256 hash (`token_hash`) in a privacy-preserving store. When consent is withdrawn, the token is immediately revoked server-side. Copied, expired, unknown, or revoked tokens strictly fail closed.

All existing implementations in **Group 3** (account deletion, MFA/AAL2 enforcement, staged recovery, and support message cleanup) and **Group 1** (canonical policies and permanent redirects) were fully preserved without modification.

---

## 2. Dedicated Signing Key Management

### Architecture & Requirements
- **Environment Variable:** `CONSENT_SIGNING_SECRET` (server-only privileged variable).
- **Entropy Standard:** Requires at least 256 bits (32 bytes / 32 characters or 64 hex characters).
- **Strict Default-Deny & Fail-Closed:** If `CONSENT_SIGNING_SECRET` is unset, empty, shorter than 32 characters, or contains insecure placeholder substrings (e.g. `placeholder`, `changeme`, `default_secret`), `getConsentSigningSecret()` throws an exception and halts signing or verification immediately.
- **Complete Elimination of Fallbacks:** The previous fallback to `SUPABASE_SECRET_KEY` or `SUPABASE_SERVICE_ROLE_KEY` has been completely deleted. Supabase credentials cannot be used to sign or verify consent tokens under any circumstance.
- **Confidentiality:** The signing key is read exclusively within server-side execution contexts (`src/lib/consent/serverConsent.ts`). It is never bundled into client-side code, never exposed via API endpoints, and never printed in logs or error messages.

### Provisioning & Operator Guide
Authorized operators provision and manage `CONSENT_SIGNING_SECRET` without exposing its plaintext value using the following procedures:

1. **Secret Generation:**
   Generate a 256-bit cryptographically secure pseudorandom secret via standard command-line utilities:
   ```bash
   # Option A: OpenSSL
   openssl rand -hex 32

   # Option B: Node.js Crypto CLI
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
2. **Environment Injection:**
   Configure the resulting 64-character hex string as `CONSENT_SIGNING_SECRET` in the target hosting provider (e.g. Vercel Project Settings > Environment Variables, Docker Compose secrets, or Kubernetes Secret objects). Never prefix with `NEXT_PUBLIC_`.
3. **Template Documentation:**
   Documented in `.env.example`:
   ```bash
   # ==============================================================================
   # Server-Side Cookie Consent & Telemetry Signing Secret (Phase 8 Group 2)
   # (SERVER-ONLY PRIVILEGED: NEVER prefix with NEXT_PUBLIC_ / NEVER commit real secrets)
   # Must be a cryptographically strong secret with at least 256 bits of entropy
   # (minimum 32 characters or 64 hex characters).
   # Generate e.g.: openssl rand -hex 32
   # If unset, malformed, or weak, server consent signing strictly fails closed.
   # Rotating this secret immediately invalidates previously issued consent tokens.
   # ==============================================================================
   CONSENT_SIGNING_SECRET=
   ```

### Key Rotation & Invalidation Behavior
- **Immediate Invalidation:** When an operator rotates `CONSENT_SIGNING_SECRET` from Key $A$ to Key $B$, any existing token signed with Key $A$ immediately fails HMAC signature verification (`crypto.timingSafeEqual`) under Key $B$, returning `{ valid: false, reason: 'INVALID_SIGNATURE' }`.
- **Zero Ghost Window:** Because there are no fallback or dual-key lookup tables, old tokens cannot be used to submit telemetry after key rotation.
- **Client Synchronization:** Legitimate users visiting the site retain their preferences in client-side storage (`localStorage`); the application transparently synchronizes with `POST /api/consent` on their next visit, issuing a fresh token signed with Key $B$.

---

## 3. Immediate Server-Side Token Revocation & Replay Prevention

### Cryptographic Token Format
Every token payload issued by `createSignedConsentToken()` contains:
```typescript
export interface SignedConsentPayload {
  jti: string; // 128-bit cryptographically random token identifier (16 bytes hex)
  v: string;   // Consent format version ('2.0.0')
  pv: string;  // Legal policy revision ('2026.11')
  cat: {
    necessary: true;
    analytics: boolean;
    advertising: boolean;
  };
  iat: number; // Unix timestamp issued-at (seconds)
  exp: number; // Unix timestamp expires-at (1 year from issuance)
}
```
The token is serialized as:
$$\text{Token} = \text{Base64URL}(\text{Payload}) \mathbin{\Vert} \text{'.'} \mathbin{\Vert} \text{Base64URL}(\text{HMAC-SHA256}_{K}(\text{Base64URL}(\text{Payload})))$$

### Privacy-Preserving Token Hashing
To prevent storing raw token identifiers in persistence layers, the server stores a SHA-256 hash of the `jti`:
$$\text{token\_hash} = \text{SHA-256}(\text{jti})$$
Even in the event of an unauthorized database read, an attacker cannot construct or counterfeit valid tokens because:
1. The plaintext `jti` cannot be reversed from the SHA-256 `token_hash`.
2. The HMAC signature requires knowledge of `CONSENT_SIGNING_SECRET`.

### Revocation Store Architecture
The store is defined via a clean, modular TypeScript interface:
```typescript
export interface ConsentRevocationStore {
  recordActiveToken(tokenHash: string, data: { categories: CookiePreferences; expiresAtSec: number }): Promise<void>;
  revokeToken(tokenHash: string): Promise<boolean>;
  getTokenStatus(tokenHash: string): Promise<ConsentTokenRecord>;
}
```
Two implementations are provided:
1. **`SupabaseConsentRevocationStore` (Production):** Interacts with the `consent_tokens` database table via `createAdminSupabaseClient()`.
2. **`MemoryConsentRevocationStore` (Test / Isolated):** Fast, in-memory Map implementation for isolated automated test suites and mock injection.

### State Transitions & Lifecycle
A token identifier progresses through a strict, deterministic state machine:
```
[Unissued / Unknown]
       │
       ▼ (recordConsentTokenIssuance on POST /api/consent save)
   [Active] ─────────────► [Revoked] (revokeConsentToken on POST /api/consent withdraw)
       │
       ▼ (time > expires_at)
   [Expired]
```

### Complete Verification Pipeline (`verifyServerConsent`)
When an analytics request arrives at `POST /api/analytics/track`:
1. **Cryptographic Check:** Validates HMAC-SHA256 signature using `crypto.timingSafeEqual`.
2. **Structure & Expiry:** Asserts `jti` is present, versions match (`v === '2.0.0'`, `pv === '2026.11'`), and `exp > now`.
3. **Store Status:** Queries `store.getTokenStatus(hashTokenIdentifier(jti))`:
   - If store throws or is unreachable: Returns `{ valid: false, reason: 'REVOCATION_STORE_UNAVAILABLE' }` (**Fails Closed**).
   - If `status === 'not_found'`: Returns `{ valid: false, reason: 'UNKNOWN_TOKEN_IDENTIFIER' }`.
   - If `status === 'revoked'`: Returns `{ valid: false, reason: 'REVOKED_TOKEN' }`.
   - If `status !== 'active'`: Returns `{ valid: false, reason: 'INACTIVE_TOKEN' }`.
   - If `status === 'active'`: Asserts `cat.analytics === true`.
4. **Replay Protection:** If an attacker copies a token $T$ from a user's browser, and the user subsequently clicks "Withdraw Consent" or "Reject Non-Essential", `POST /api/consent` marks `token_hash` as `revoked`. When the attacker replays $T$, step 3 immediately rejects the request with `REVOKED_TOKEN` and HTTP 403 `ANALYTICS_CONSENT_REQUIRED`.

---

## 4. Analytics Endpoint & Route Guards

### Endpoint: `POST /api/analytics/track`
- **Verification Call:**
  ```typescript
  let hasAnalyticsConsent = false;
  if (candidateToken) {
    const verification = await verifyServerConsent(candidateToken);
    if (verification.valid && verification.payload?.cat?.analytics === true) {
      hasAnalyticsConsent = true;
    }
  }

  if (!hasAnalyticsConsent) {
    return NextResponse.json(
      { success: false, ignored: true, reason: 'ANALYTICS_CONSENT_REQUIRED' },
      { status: 403 }
    );
  }
  ```
- **Advertising-Only Rejection:** If a token was issued with advertising consent enabled but analytics disabled (`cat: { analytics: false, advertising: true }`), `hasAnalyticsConsent` evaluates to `false` and the request is rejected with HTTP 403.
- **Fail-Closed Guarantee:** If the revocation store suffers a database timeout or network drop, `verifyServerConsent` returns `valid: false` (`REVOCATION_STORE_UNAVAILABLE`), preventing any telemetry ingestion during infrastructure outages.

---

## 5. Persistence & Database Migration Decisions

### Migration File: `supabase/migrations/20261124190000_phase8_consent_token_revocation.sql`
- **Status:** **DRAFT & UNAPPLIED**. Created in accordance with strict audit constraints; no database operations were performed against live or production instances.
- **Schema Design:**
  ```sql
  CREATE TABLE IF NOT EXISTS public.consent_tokens (
    token_hash TEXT PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
    categories JSONB NOT NULL DEFAULT '{"necessary": true, "analytics": false, "advertising": false}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ
  );

  CREATE INDEX IF NOT EXISTS idx_consent_tokens_status_exp 
    ON public.consent_tokens (status, expires_at);

  ALTER TABLE public.consent_tokens ENABLE ROW LEVEL SECURITY;

  DROP POLICY IF EXISTS "Service role manages consent tokens" ON public.consent_tokens;
  CREATE POLICY "Service role manages consent tokens"
    ON public.consent_tokens
    FOR ALL
    TO service_role
    USING (true)
    WITH CHECK (true);
  ```
- **Zero PII Principle:** Contains strictly zero references to user IDs, email addresses, IP addresses, user agents, or hardware fingerprints.
- **Access Control:** Row-Level Security (RLS) restricts table access exclusively to `service_role`. Direct access by anonymous or authenticated client connections is completely blocked.

---

## 6. Full Preservation of Group 3

All components of **Phase 8 Group 3: Account Deletion & Privacy Rights** remain completely untouched and verified:
- Password re-authentication bound to user email.
- Multi-Factor Authentication (TOTP / AAL2) strict server challenge verification.
- Staged deletion pipeline with support deletion ordering:
  - Conversation IDs retrieved prior to unlinking foreign keys.
  - Chat message redaction scoped strictly to `sender_role = 'customer'`.
  - Conversations unlinked (`user_id = null`) only after message redaction succeeds.
- Privileged deletion reconciliation route (`POST /api/admin/account-deletion/reconcile`) with `CRON_SECRET` and `requireAdmin()` guards and fail-closed outage protection.
- Statutory 10-year financial retention disclosure (`Schedule: UNCONFIRMED`) and public blockchain immutability notices.
- Additive unapplied migration `20261124160000_phase8_account_deletion.sql`.

---

## 7. Comprehensive Test Execution Results

All five test suites were executed sequentially. Exact command lines, test outputs, and exit codes are recorded below:

### 1. Phase 8 Group 2: Cookie Consent & Revocation Suite
**Command:** `cmd.exe /c "npx tsx test/phase8-group2-cookie-consent.test.ts"`  
**Exit Code:** `0`  
**Result:** 28 / 28 Tests Passed (100%)
```text
--- RUNNING PHASE 8 GROUP 2: COOKIE CONSENT & PRE-CONSENT PROTECTION TESTS ---
Test 1: Default-Deny behavior for non-essential tracking
✓ Test 1 Passed: Default-Deny verified for non-essential tracking.
Test 2: Accept All Cookies grants all categories
✓ Test 2 Passed: Accept All functionality verified.
Test 3: Reject Non-Essential Cookies disables tracking
✓ Test 3 Passed: Reject Non-Essential verified.
Test 4: Granular customization
✓ Test 4 Passed: Granular preference customization verified.
Test 5: Consent withdrawal
✓ Test 5 Passed: Consent withdrawal verified.
Test 6: Consent change event dispatching
✓ Test 6 Passed: Consent event broadcasting verified.
Test 7: MonetagZone gates script execution behind advertising consent
✓ Test 7 Passed: MonetagZone strict pre-consent blocking verified.
Test 8: MonetagController triggers cleanup when ad consent is false
✓ Test 8 Passed: MonetagController cleanup verified.
Test 9: AnalyticsTracker gates telemetry behind analytics consent
✓ Test 9 Passed: AnalyticsTracker pre-consent blocking verified.
Test 10: CookieConsentBanner in layout and CookiePreferencesButton in footer
✓ Test 10 Passed: Layout and Footer integration verified.
Test 11: Monetag versus Application Service Worker Identification
✓ Test 11 Passed: Monetag vs application service worker isolation verified.
Test 12: Cross-tab consent synchronization via StorageEvent
✓ Test 12 Passed: Cross-tab consent synchronization verified.
Test 13: Server-side analytics endpoint verifies consent
✓ Test 13 Passed: Server-side analytics consent enforcement verified.
Test 14: Valid signed analytics consent token creation and verification
✓ Test 14 Passed: Valid signed analytics consent token verified.
Test 15: Advertising-only consent rejected for analytics
✓ Test 15 Passed: Advertising-only consent strictly rejected for analytics.
Test 16: Missing or forged token rejected
✓ Test 16 Passed: Missing or forged token strictly rejected.
Test 17: Expired token rejected
✓ Test 17 Passed: Expired consent token strictly rejected.
Test 18: Invalid signatures rejected via constant-time verification
✓ Test 18 Passed: Tampered signatures strictly rejected.
Test 19: Missing signing secret fails closed
✓ Test 19 Passed: Missing signing secret safely fails closed.
Test 20: Weak or malformed signing secret strictly rejected
✓ Test 20 Passed: Weak or malformed signing secret strictly rejected.
Test 21: No fallback to Supabase service credentials
✓ Test 21 Passed: Zero fallback to Supabase service credentials verified.
Test 22: Unknown token identifier rejected by server store
✓ Test 22 Passed: Unknown token identifier rejected by server store.
Test 23: Previously copied token replay after withdrawal strictly rejected
✓ Test 23 Passed: Previously copied token replay after withdrawal strictly rejected.
Test 24: Immediate rejection upon revocation
✓ Test 24 Passed: Immediate revocation verification succeeded.
Test 25: Revocation-store outage fails closed
✓ Test 25 Passed: Revocation-store outage safely fails closed.
Test 26: Key rotation immediately invalidates previously issued tokens
✓ Test 26 Passed: Key rotation immediately invalidates previously issued tokens.
Test 27: Same-Origin validation prevents cross-site consent changes
✓ Test 27 Passed: Cross-origin consent attacks strictly forbidden.
Test 28: Analytics consent accepted only while server record is active
✓ Test 28 Passed: Full consent lifecycle state-machine verified.

======================================================
ALL PHASE 8 GROUP 2 COOKIE CONSENT TESTS PASSED!
======================================================
```

### 2. Phase 8 Group 3: Account Deletion Regression Suite
**Command:** `cmd.exe /c "npx tsx test/phase8-group3-account-deletion.test.ts"`  
**Exit Code:** `0`  
**Result:** 15 / 15 Tests Passed (100%)
```text
--- RUNNING PHASE 8 GROUP 3: ACCOUNT DELETION & PRIVACY RIGHTS TESTS ---
Test 1: Explicit confirmationText === "DELETE" enforcement
✓ Test 1 Passed: Strict "DELETE" confirmation requirement enforced.
Test 2: Re-authentication enforcement with invalid password
✓ Test 2 Passed: Re-authentication password verification enforced.
Test 3: MFA enforcement for accounts with enrolled TOTP factors
✓ Test 3 Passed: Multi-Factor Authentication (TOTP & AAL2) strictly enforced.
Test 4: Full staged deletion lifecycle and statutory data anonymization
✓ Test 4 Passed: Complete staged deletion lifecycle & support cleanup verified.
Test 5: Idempotent execution when auth user is already absent
✓ Test 5 Passed: Idempotent deletion safety verified.
Test 6: POST /api/account/delete security guard and origin validation inspection
✓ Test 6 Passed: Route security guards and Origin validation verified.
Test 7: Database migration foreign key, audit ledger, and disclosures inspection
✓ Test 7 Passed: Additive database migration verified.
Test 8: DeleteAccountModal accessibility, TOTP input, and disclosures inspection
✓ Test 8 Passed: DeleteAccountModal accessibility, MFA input, and disclosures verified.
Test 9: Privacy Policy UNCONFIRMED retention schedule and blockchain notice
✓ Test 9 Passed: Privacy Policy disclosures verified.
Test 10: Support deletion ordering, multiple conversations & scoping
✓ Test 10 Passed: Support deletion ordering, multiple conversations & scoping verified.
Test 11: Auth deletion recovery when user already deleted from Auth
✓ Test 11 Passed: Absent Auth user safely finalized in audit ledger.
Test 12: Auth deletion recovery when user still exists in Auth (safely resumes)
✓ Test 12 Passed: User still in Auth successfully resumed and verified deleted.
Test 13: Auth deletion recovery during service outage fails closed
✓ Test 13 Passed: Auth service outage fails closed without false finalization.
Test 14: Repeated recovery calls on finalized requests are idempotent
✓ Test 14 Passed: Idempotent recovery verified for already-completed requests.
Test 15: POST /api/admin/account-deletion/reconcile route security guard inspection
✓ Test 15 Passed: Privileged reconciliation route security guards verified.

======================================================
ALL PHASE 8 GROUP 3 ACCOUNT DELETION TESTS PASSED!
======================================================
```

### 3. Phase 8 Group 1: Legal & Canonical Harmony Regression Suite
**Command:** `cmd.exe /c "npx tsx test/phase8-group1-legal-canonical-harmony.test.ts"`  
**Exit Code:** `0`  
**Result:** 9 / 9 Tests Passed (100%)
```text
--- RUNNING PHASE 8 GROUP 1 LEGAL & CANONICAL HARMONY TESTS ---
Test 1: next.config.ts permanent redirects for /privacy and /terms
Test 2: Page components invoke permanentRedirect
✓ Test 2 Passed: Page components call permanentRedirect.
Test 3: Sitemap contains canonical routes and excludes aliases
✓ Test 3 Passed: Sitemap correctly configured for canonical indexing.
Test 4: Zero legacy internal links across src/
✓ Test 4 Passed: Zero legacy href="/privacy" or href="/terms" in src/.
Test 5: LegalPageLayout navigation hub
✓ Test 5 Passed: LegalPageLayout links verified.
Test 6: Privacy policy AI tool assistance disclosures
✓ Test 6 Passed: Privacy policy accurately reflects Phase 7 AI architecture & honest business details.
Test 7: Terms of service disclosures
✓ Test 7 Passed: Terms of service disclosures verified.
Test 8: Plan Catalog consistency
✓ Test 8 Passed: Plan catalog structure verified.
Test 9: SignupForm and AcceptTermsForm canonical links
✓ Test 9 Passed: Signup and AcceptTerms forms use canonical policy routes.

======================================================
ALL PHASE 8 GROUP 1 LEGAL & CANONICAL TESTS PASSED!
======================================================
✓ Test 1 Passed: next.config.ts redirects configured permanently.
```

### 4. Trust & Legal Comprehensive Audit Suite
**Command:** `cmd.exe /c "npx tsx test/trust-legal-audit.test.ts"`  
**Exit Code:** `0`  
**Result:** 77 / 77 Tests Passed (100%)
```text
================================================================
TRUST & LEGAL AUDIT SUMMARY: 77 OF 77 TESTS PASSED (100%)
================================================================
```

### 5. TypeScript Project Typecheck
**Command:** `cmd.exe /c "npm run typecheck"`  
**Exit Code:** `0`  
**Result:** 0 Errors
```text
> pdf-unit-cutter@1.0.0 typecheck
> tsc --noEmit
```

---

## 8. Operational Limitations & Next Steps

1. **Production Key Provisioning Required:**  
   Before deploying this release to production, the hosting environment must configure `CONSENT_SIGNING_SECRET` with a freshly generated 256-bit secret (`openssl rand -hex 32`).
2. **Draft Migration Deployment:**  
   `supabase/migrations/20261124190000_phase8_consent_token_revocation.sql` (and `20261124160000_phase8_account_deletion.sql`) must be formally reviewed by DevOps/DBA teams and applied during scheduled deployment maintenance.
3. **Standing Invariants:**  
   - Groups 2 and 3 remain unclosed pending formal owner acceptance.
   - Groups 4, 5, and 6 have not been started.
   - The codebase is ready for an independent, read-only security re-audit.
