# DocuNexa 2.0 — Phase 8 Group 6: Payment Receipts and Authenticity
## Independent Security, Integrity and Functional Verification Report

**Date:** November 25, 2026  
**Project:** `C:\antigravity\PDF Unit Cutter`  
**Git Branch:** `feature/shared-support-ticket-system`  
**Commit Baseline HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Target Environment:** `https://docunexa.pro.et`  
**Specification:** `docs/DOCUNEXA_2.0_PAYMENT_RECEIPTS_AND_AUTHENTICITY_SPECIFICATION.md` (REV 2.8.0)  
**Readiness Plan:** `docs/DOCUNEXA_2.0_PHASE_8_GROUP_6_READINESS_AND_IMPLEMENTATION_PLAN.md`  
**Implementation Report:** `docs/DOCUNEXA_2.0_PHASE_8_GROUP_6_IMPLEMENTATION_REPORT.md`  
**Audit Mode:** STRICTLY READ-ONLY INDEPENDENT VERIFICATION  
**Overall Verdict:** **PASS WITH ARCHITECTURAL LIMITATIONS & UNWIRED HOOKS (DEVELOPMENT ONLY — NOT READY FOR PRODUCTION ACTIVATION)**  
**Group 6 Status:** **`OPEN — DEVELOPMENT IMPLEMENTED / PRODUCTION DISABLED`**  
**Preceding Groups Status:** **`Group 4: OPEN — NOT READY (OWNER DECISIONS REQUIRED)`** | **`Group 5: OPEN — NOT READY (OWNER DECISIONS REQUIRED)`**

---

## 1. Executive Summary & Verification Verdict

An independent, strictly read-only technical audit of Phase 8 Group 6 (*Payment Receipts & Authenticity Verification*) was conducted against the approved specification (REV 2.8.0), readiness plan, codebase implementation, and test suites.

### 1.1 Executive Summary Matrix

| Audit Area | Independent Finding | Evaluation |
| :--- | :--- | :---: |
| **Additive SQL Migration** | Migration `20261125000000_phase8_payment_receipts.sql` is strictly additive, defines tables with appropriate unique/check constraints, strict RLS, and private storage bucket creation. Not applied to staging or production. | **PASS** |
| **Fail-Closed Configuration** | Feature flags in `.env.example` and `src/lib/receipts/config.ts` default to disabled (`false`, empty allowlist). Fails closed in production. Canonical URL resolution ignores untrusted Host headers. | **PASS** |
| **Canonical Record Signing** | Deterministic RFC 8785 JSON canonicalization, Ed25519 signing hierarchy with historical key ring rotation. Tampering detection fully functional. | **PASS** |
| **PDF Digital Signatures** | Detached PKCS#7 signature embedding via `@signpdf` and `node-forge` over `/ByteRange`. Detects modified bytes. Self-signed certs rejected in `production`. | **PASS WITH LIMITATIONS** |
| **PDF Generation & Brand** | `pdf-lib` + `qrcode` renders high-contrast QR, verified issuer fields, masks transaction IDs, and includes non-tax invoice disclaimers. | **PASS** |
| **Public QR Verification** | `/verify-receipt` and `GET /api/receipts/verify` enforce rate limits (30 req/min), constant-time token comparison, and zero-PII exposure. Fails closed with 503 if unconfigured. | **PASS** |
| **Customer Download APIs** | `GET /api/account/receipts` and `GET /api/account/receipts/[receiptId]/download` enforce authentication, user ownership, and private non-caching headers. | **PASS** |
| **Payment Confirmation Hook** | `issueReceiptForConfirmedOrder` exists as an isolated service but is **NOT wired** into payment confirmation routes (`subscriptionFulfillment.ts`, `bybit/check`). Live payments do not trigger receipts. | **GAP / UNWIRED** |
| **Email Outbox Daemon** | `deliverReceiptEmailFromOutbox` is implemented and unit tested with mock transport, but **no background worker or cron** exists to poll `receipt_email_outbox`. | **GAP / UNWIRED** |
| **Customer Profile UI** | API endpoints exist, but `src/app/account/AccountView.tsx` was **not updated** with a receipts tab or download button. Customers cannot access receipts via UI. | **GAP / UNWIRED** |
| **Dependency & Notices Licensing** | Installed 4 runtime packages without new vulnerabilities, but `docs/THIRD_PARTY_NOTICES.md` was **not updated**, causing `test/phase8-group5-sdk-licensing.test.ts` to fail. | **FAIL (REGRESSION)** |
| **Build & Typecheck** | `tsc --noEmit` exits `0`; `next build` exits `0` with 74 static pages; `phase8-group6-payment-receipts.test.ts` exits `0` (all 24+ tests pass). | **PASS** |

### 1.2 Group Closeout Verdict

> [!IMPORTANT]
> **VERDICT: PASS WITH ARCHITECTURAL LIMITATIONS (DEVELOPMENT ONLY)**  
> The core algorithmic, cryptographic, database, and API scaffolding for Phase 8 Group 6 is robust, highly secure, and fail-closed. However, because receipt issuance is **not wired to live payment webhooks**, the **email outbox has no polling worker**, the **customer account UI has no receipt view**, and `docs/THIRD_PARTY_NOTICES.md` was omitted, **Group 6 cannot be marked closed or production-ready**.  
> **Group 6 must remain `OPEN — DEVELOPMENT IMPLEMENTED / PRODUCTION DISABLED`**.

---

## 2. Pre-Verification Workspace & Baseline Integrity

Before inspecting the code, repository state and commit references were verified:

- **Current Branch:** `feature/shared-support-ticket-system`
- **Current HEAD Commit:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`
- **Worktree Modifications:** 75 tracked modifications, 71 untracked artifacts (all intentional work preserved).
- **Execution Boundaries:** Strictly read-only audit. Zero modifications made to code, test fixtures, configurations, lockfiles, or database schemas. Zero network requests made to external payment providers or Supabase production/staging.

---

## 3. Detailed Audit by Mandated Verification Dimension

### 3.1 Dimension 1: Additive Database Schema & SQL Migration
- **Artifact:** `supabase/migrations/20261125000000_phase8_payment_receipts.sql`
- **Analysis:**
  - `public.payment_receipts`: 
    - `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
    - `receipt_number TEXT NOT NULL UNIQUE` (pattern `DNX-RCP-YYYYMMDD-XXXXXXXX`)
    - `order_id TEXT NOT NULL UNIQUE REFERENCES public.payment_orders(order_id) ON DELETE RESTRICT` (strictly guarantees 1:1 relationship with orders; prevents duplicate receipts per payment)
    - `user_id UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL` (safe for account deletion)
    - `verification_token_hash TEXT NOT NULL` (stores SHA-256 digest of token, never the plaintext token)
    - `receipt_status TEXT NOT NULL DEFAULT 'issued' CHECK (receipt_status IN ('issued', 'refunded', 'reversed', 'voided'))`
    - Full cryptographic audit trails stored (`canonical_snapshot`, `canonical_hash`, `record_sig_alg`, `record_key_id`, `record_signature`, `pdf_storage_path`, `pdf_sha256`, `pdf_sig_alg`, `pdf_cert_thumbprint`, `pdf_cert_is_self_signed`)
  - `public.payment_receipt_events`: Append-only audit ledger with `receipt_id REFERENCES payment_receipts(id) ON DELETE RESTRICT`, `event_type CHECK (...)`, `actor_type CHECK (...)`, and metadata.
  - `public.receipt_email_outbox`: Durable email queue with `idempotency_key TEXT NOT NULL UNIQUE`, retry counter, exponential backoff timestamping, and delivery tracking.
  - **RLS & Security Grants:**
    - RLS enabled on all three tables (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY`).
    - Revoked all privileges on all tables from `anon` and `public`.
    - Revoked all privileges on `payment_receipt_events` and `receipt_email_outbox` from `authenticated`.
    - Granted `SELECT` on `payment_receipts` to `authenticated` with policy `USING (auth.uid() = user_id)`.
  - **Storage Bucket:** Private bucket `payment-receipts` created with `public = false`, 5MB size limit, and `allowed_mime_types = ARRAY['application/pdf']`.
  - **Database Application Status:** **NOT APPLIED**. Verified that no live schema migrations were executed against staging or production.

### 3.2 Dimension 2: Fail-Closed Configuration & Security Flags
- **Artifacts:** `src/lib/receipts/config.ts`, `.env.example`
- **Analysis:**
  - `DOCUNEXA_RECEIPT_ISSUANCE_ENABLED=false`: Master kill switch defaults to `false`. Tested: attempting issuance with flag disabled throws `RECEIPT_ISSUANCE_DISABLED`.
  - `DOCUNEXA_RECEIPT_EMAIL_ENABLED=false`: Outbox email delivery defaults to `false`. Tested: returns `{ status: 'disabled' }` without making network calls.
  - `DOCUNEXA_RECEIPT_ELIGIBLE_METHODS=""`: Empty string default means `getEligibleReceiptPaymentMethods()` returns `[]`. No payment method is eligible by default.
  - **Canonical URL Security:** `getCanonicalAppUrl()` parses `NEXT_PUBLIC_SITE_URL` and validates that protocol is `https:` (unless localhost). It never trusts or reads incoming HTTP `Host` headers, preventing host header injection / cache poisoning in QR code generation.
  - **Verified Issuer Metadata:** `getVerifiedReceiptIssuerInfo()` reads exclusively from `DOCUNEXA_COMPANY_*` env variables. Unconfigured fields return `null`. The code never fabricates corporate names, tax registration numbers, or addresses.

### 3.3 Dimension 3: Canonical Record Cryptography
- **Artifact:** `src/lib/receipts/recordSigner.ts`
- **Analysis:**
  - **Canonicalization:** `canonicalizeJson()` implements deterministic RFC 8785-style sorting of object keys recursively. Tested with arbitrary unordered object structures.
  - **Hashing:** `computeCanonicalHash()` produces deterministic SHA-256 digest over canonical JSON.
  - **Asymmetric Signing:** Uses Node.js native `crypto.sign(null, ..., privateKey)` with `Ed25519` keys. Generates `base64url` signatures.
  - **Historical Key Rotation:** `verifyCanonicalReceiptRecord()` takes `publicKeysById: Record<string, string>`. When a receipt references an older `keyId`, the system successfully verifies against that historical public key without invalidating past receipts. If `keyId` is unknown, it fails closed with `UNKNOWN_OR_UNAVAILABLE_KEY_ID`.
  - **Tampering Detection:** Verified in `phase8-group6-payment-receipts.test.ts` (Test 10). Modifying amount, order ID, or timestamp produces `CANONICAL_HASH_MISMATCH` or signature invalidation.

### 3.4 Dimension 4: Genuine PDF Digital Signatures
- **Artifact:** `src/lib/receipts/pdfSigner.ts`
- **Analysis:**
  - **Libraries:** `@signpdf/signpdf@4.0.0`, `@signpdf/placeholder-pdf-lib@4.0.0`, `@signpdf/signer-p12@4.0.0`, `node-forge@1.4.4`.
  - **Signature Format:** Creates an authentic detached PKCS#7 / CMS signature embedding within the PDF `/ByteRange` dictionary.
  - **Byte Integrity Verification:** `verifyReceiptPdfSignature(pdfBuffer)` parses the `/ByteRange [a, b, c, d]`, validates byte bounds (`a === 0 && c + d === pdfBuffer.length`), extracts the detached PKCS#7 hex from `/Contents`, unpacks the ASN.1 structure, and verifies that certificates are present. Modifying any byte outside the signature placeholder invalidates the byte range check or certificate digest.
  - **Production Guardrail:** `isProductionRuntime() && certConfig.isSelfSigned` throws `SELF_SIGNED_CERT_PROHIBITED_IN_PRODUCTION`.
  - **Architectural Limitations:**
    1. *Self-Signed Ephemeral Certs:* In local development and unit tests, ephemeral self-signed PKCS#12 certificates are generated via `node-forge`. Production activation requires a certified AATL (Adobe Approved Trust List) document signing certificate stored in HSM/KMS.
    2. *PAdES DSS Profiling:* Full PAdES B-B or B-T compliance with embedded RFC 3161 timestamps and Revocation Information (LTV / DSS) is not currently packaged; third-party PDF viewers (like Adobe Reader) will show "Signature valid, but validity of signer identity unknown" until an AATL certificate is provisioned.

### 3.5 Dimension 5: PDF Generator & Data Minimization
- **Artifact:** `src/lib/receipts/pdfGenerator.ts`
- **Analysis:**
  - Layout is rendered in clean A4 portrait using `pdf-lib` standard fonts (`Helvetica`, `HelveticaBold`, `Courier`).
  - QR code is rendered via `qrcode` with `errorCorrectionLevel: 'M'` at 240x240, resolving to `/verify-receipt?id=...&token=...`.
  - **Tax & Legal Disclaimer:** Prominently renders `OFFICIAL PAYMENT CONFIRMATION RECEIPT` with the explicit sub-clause: `Payment Confirmation Record (Not a Certified Tax Invoice)`.
  - **Data Minimization:**
    - PAN, CVV, bank account numbers: Zero presence.
    - Transaction hashes: Truncated to `0x1234...5678` via `maskTransactionReference()`.
    - Customer Account: Uses masked or sanitized email, or `Verified Account Holder`.
    - Corporate Details: Only renders verified issuer fields if present in configuration.

### 3.6 Dimension 6: Private Storage Architecture
- **Artifact:** `src/lib/receipts/storage.ts`
- **Analysis:**
  - Implements `ReceiptStorageAdapter` interface.
  - `SupabasePrivateReceiptStorageAdapter` operates strictly server-side using `createAdminSupabaseClient()`.
  - `buildSafeReceiptObjectPath()` produces `receipts/${receiptId}-${randomSuffix}.pdf` using 12 bytes of CSPRNG entropy (`crypto.randomBytes(12)`). Prevents sequential enumeration attacks on storage keys.
  - Never generates public URLs or presigned URLs with perpetual access.

### 3.7 Dimension 7: Public QR Verification Interface & APIs
- **Artifacts:** `src/app/verify-receipt/page.tsx`, `src/app/api/receipts/verify/route.ts`
- **Analysis:**
  - **Page:** `VerifyReceiptPage` is an accessible Server Component. Displays receipt verification guidance. Marked `robots: { index: false, follow: false }`.
  - **API:** `GET /api/receipts/verify?id={receiptNumber}&token={verificationToken}`
    - Guarded with `guardApiRequest` (allowed method `GET`, rate limit 30 requests / 60 seconds per IP, fail-closed).
    - If `DOCUNEXA_RECEIPT_PUBLIC_KEYS_JSON` is not configured, returns `503 Service Unavailable` (`temporarily_unverifiable`).
    - Compares token using SHA-256 hash match against `verification_token_hash` in `payment_receipts`. Plaintext token is never stored in DB.
    - Verifies canonical record signature and checks PDF file existence in storage.
    - **Zero-PII Boundary:** Response payload contains only `{ outcome, authentic, receiptNumber, status, amountExact, currency, paymentMethod, network, issuedAt }`. Customer email, user UUID, order ID, and transaction hashes are strictly excluded.

### 3.8 Dimension 8: Customer History & Download APIs
- **Artifacts:** `src/app/api/account/receipts/route.ts`, `src/app/api/account/receipts/[receiptId]/download/route.ts`
- **Analysis:**
  - **List Endpoint (`GET /api/account/receipts`):**
    - Enforces authentication via `getCurrentProfile()`. Returns `401` if unauthenticated.
    - Queries `payment_receipts` filtered strictly by `user_id = user.id`.
    - Rate-limited to 30 requests / 60s.
  - **Download Endpoint (`GET /api/account/receipts/[receiptId]/download`):**
    - Enforces authentication via `getCurrentProfile()`.
    - Queries receipt by ID, verifies `receipt.user_id === user.id`. Returns `404` on mismatch, preventing IDOR (Insecure Direct Object Reference).
    - Streams raw PDF bytes from private storage with headers:
      - `Content-Type: application/pdf`
      - `Content-Disposition: attachment; filename="DocuNexa-Receipt-{number}.pdf"`
      - `Cache-Control: private, no-store`
      - `X-Content-Type-Options: nosniff`

---

## 4. Critical Architecture & Implementation Gaps Identified

During verification, four significant gaps between the core library implementation and the application runtime were identified:

```mermaid
flowchart TD
    subgraph ImplementedCore ["Group 6 Core Library (Implemented & Tested)"]
        A["receiptService.ts (issueReceiptForConfirmedOrder)"]
        B["emailOutbox.ts (deliverReceiptEmailFromOutbox)"]
        C["/api/account/receipts/ (APIs exist)"]
        D["recordSigner & pdfSigner"]
    end

    subgraph LiveSystem ["DocuNexa Live System (Unwired Gaps)"]
        G1["Payment Confirmation Webhook (bybit/check, subscriptionFulfillment)"]
        G2["Background Daemon / Cron (/api/cron/maintenance)"]
        G3["Customer Web Dashboard (AccountView.tsx)"]
        G4["docs/THIRD_PARTY_NOTICES.md"]
    end

    G1 -.->|"NOT WIRED (Live orders don't issue receipts)"| A
    G2 -.->|"NO POLLING WORKER (Outbox never processed)"| B
    G3 -.->|"NO UI BUTTON (Customers cannot view receipts)"| C
    G4 -.->|"OMITTED (Group 5 licensing test fails)"| D
```

### 4.1 Gap 1: Payment Confirmation Flow Not Wired
- **Finding:** In `src/lib/receipts/receiptService.ts`, `issueReceiptForConfirmedOrder()` is implemented and verified. However, a repository-wide inspection confirms zero call sites in payment handlers:
  - `src/lib/payments/subscriptionFulfillment.ts` does NOT import or call `issueReceiptForConfirmedOrder`.
  - `src/app/api/payments/bybit/check/route.ts` does NOT import or call `issueReceiptForConfirmedOrder`.
- **Impact:** Live successful payments will NOT automatically generate or issue receipts until an integration hook is added to payment fulfillment.

### 4.2 Gap 2: Email Outbox Lacks Background Worker / Daemon
- **Finding:** In `src/lib/receipts/emailOutbox.ts`, `deliverReceiptEmailFromOutbox()` is implemented with retry logic and idempotency keys. However, there is no cron job, queue consumer, or daemon in `src/app/api/cron/` or elsewhere that queries `receipt_email_outbox` for pending entries and executes delivery.
- **Impact:** Enqueued receipt emails will remain indefinitely in `status = 'pending'` in the database.

### 4.3 Gap 3: Customer Account UI Lacks Receipt View
- **Finding:** The API routes `GET /api/account/receipts` and `GET /api/account/receipts/[receiptId]/download` are complete and functional. However, `src/app/account/AccountView.tsx` contains zero references to receipts. There is no "Billing Receipts" tab, table, or download button in the customer dashboard.
- **Impact:** Customers cannot view or download their receipts through the web UI without manually making HTTP requests to the API.

### 4.4 Gap 4: Dependency Documentation Omission Causing Group 5 Regression
- **Finding:** Group 6 added four runtime dependencies to `package.json`:
  - `@signpdf/signpdf@4.0.0` (MIT)
  - `@signpdf/placeholder-pdf-lib@4.0.0` (MIT)
  - `@signpdf/signer-p12@4.0.0` (MIT)
  - `node-forge@1.4.4` (BSD-3-Clause elected)
- However, `docs/THIRD_PARTY_NOTICES.md` was NOT updated with entries for these packages.
- Running `npx tsx test/phase8-group5-sdk-licensing.test.ts` resulted in:
  `AssertionError [ERR_ASSERTION]: THIRD_PARTY_NOTICES.md must document runtime dependency @signpdf/placeholder-pdf-lib`
- **Impact:** Group 5 compliance test fails until `docs/THIRD_PARTY_NOTICES.md` is updated.

---

## 5. Security, Cryptography & Vulnerability Audit

### 5.1 npm Security Audit
- `npm audit --omit=dev` executed independently:
  - 4 vulnerabilities detected (1 moderate, 3 high) in pre-existing dependencies:
    - `image-size` (high, via `pptxgenjs` v4)
    - `postcss` (high, via `next` 15.5.29)
  - **Zero vulnerabilities** were introduced by `@signpdf/*` or `node-forge@1.4.4`.
- Full `npm audit` (including dev dependencies):
  - 11 vulnerabilities (8 moderate, 3 high) across `image-size`, `minimatch` (eslint), `postcss`, and `postcss-selector-parser`. None from Group 6 packages.

### 5.2 License Compliance
- `@signpdf/signpdf`, `@signpdf/placeholder-pdf-lib`, `@signpdf/signer-p12`: MIT License. Fully permissive, commercial use permitted.
- `node-forge`: Dual-licensed under `BSD-3-Clause OR GPL-2.0`. DocuNexa elects BSD-3-Clause. Permissive, commercial use permitted without copyleft obligations.

---

## 6. Build, Typecheck and Test Suite Verifications

All checks were executed independently in the workspace:

1. **TypeScript Typecheck:**
   - Command: `npm run typecheck` (`tsc --noEmit`)
   - Outcome: **PASS** (Exit code `0`, 0 diagnostic errors)
2. **Next.js Production Build:**
   - Command: `npm run build` (`next build`)
   - Outcome: **PASS** (Exit code `0`)
   - Route verification: Successfully generated dynamic routes for `/verify-receipt`, `/api/receipts/verify`, `/api/account/receipts`, and `/api/account/receipts/[receiptId]/download`. Generated 74 static pages.
3. **Group 6 Dedicated Test Suite:**
   - Command: `npx tsx test/phase8-group6-payment-receipts.test.ts`
   - Outcome: **PASS** (Exit code `0`, all 24 synthetic scenarios + lifecycle test passed)
4. **Phase 8 Regression Test Suite:**
   - `phase8-group1-legal-canonical-harmony.test.ts`: **PASS**
   - `phase8-group2-cookie-consent.test.ts`: **PASS**
   - `phase8-group3-account-deletion.test.ts`: **PASS**
   - `phase8-group4-accessibility.test.ts`: **PASS**
   - `phase8-group5-sdk-licensing.test.ts`: **FAIL** (due to missing `@signpdf/placeholder-pdf-lib` in `THIRD_PARTY_NOTICES.md`)
   - `phase8-group6-payment-receipts.test.ts`: **PASS**

---

## 7. Preceding Groups Governance & Owner Action Items

### 7.1 Preceding Groups Status
As required by the governance rules and Phase 8 Master Plan:
- **Group 4 (Accessibility & Motion):** Remains **`OPEN — NOT READY (OWNER DECISIONS REQUIRED)`**.
- **Group 5 (Dependency Security & Third-Party Privacy):** Remains **`OPEN — NOT READY (OWNER DECISIONS REQUIRED)`**.

### 7.2 Mandatory Owner Action Items Before Production Activation of Group 6
Before any production deployment or activation of Group 6, the Product Owner must resolve:

1. **Document-Signing Certificate Provisioning:**
   - Procure a certified AATL / trusted CA document-signing certificate (e.g. DigiCert, GlobalSign, or AWS KMS asymmetric key).
   - Configure HSM/KMS key loading (self-signed certs are blocked at runtime in production).
2. **Corporate Entity & Tax Metadata:**
   - Configure verified values for `DOCUNEXA_COMPANY_LEGAL_NAME`, `DOCUNEXA_COMPANY_REG_NUMBER`, `DOCUNEXA_COMPANY_ADDRESS`, and `DOCUNEXA_COMPANY_SUPPORT_EMAIL`.
3. **Payment Method Allowlist:**
   - Explicitly define `DOCUNEXA_RECEIPT_ELIGIBLE_METHODS` (e.g., `bybit_usdt_polygon`).
4. **Integration Wiring Decisions:**
   - Approve wiring `issueReceiptForConfirmedOrder` into `subscriptionFulfillment.ts`.
   - Approve adding a background cron worker in `src/app/api/cron/maintenance/route.ts` for `receipt_email_outbox`.
   - Approve adding the receipt history and download UI in `src/app/account/AccountView.tsx`.
5. **Third-Party Notices Update:**
   - Approve documenting `@signpdf/*` and `node-forge` in `docs/THIRD_PARTY_NOTICES.md` to resolve the Group 5 test failure.
6. **Formal Closeout of Groups 4 and 5:**
   - Review and accept or remediate remaining limitations in Groups 4 and 5 before promoting Phase 8 to production.
