# DocuNexa 2.0 — Phase 8 Group 6: Payment Receipts and Authenticity
## Independent Verification Report — Round 2 (Post-Remediation)

**Date:** November 25, 2026  
**Project:** `C:\antigravity\PDF Unit Cutter`  
**Git Branch:** `feature/shared-support-ticket-system`  
**Commit Baseline HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Audit Mode:** STRICTLY READ-ONLY INDEPENDENT RE-AUDIT (ROUND 2)  
**Overall Verdict:** **`FAIL — SECURITY OR FUNCTIONAL DEFECTS`** *(Critical non-atomic confirmation-to-job gap without reconciliation sweep; production cron schedule absent from `vercel.json`)*  
**Group 6 Status:** **`OPEN — NOT READY FOR CLOSURE OR PRODUCTION ACTIVATION`**  
**Preceding Groups Status:** **`Group 4: OPEN — NOT READY`** | **`Group 5: OPEN — NOT READY`**

---

## 1. Executive Summary & Component Verdicts

An independent, strictly read-only Round 2 audit was conducted following Group 6 Integration Remediation Round 1 (`docs/DOCUNEXA_2.0_PHASE_8_GROUP_6_INTEGRATION_REMEDIATION_REPORT.md`).

| Component / Dimension | Verdict | Evidence & Key Findings |
| :--- | :---: | :--- |
| **1. Payment integration** | **PASS WITH LIMITATIONS** | All 3 authoritative confirmation paths (`bybit/check`, `observation.ts`, `admin/payments/[id]/review`) invoke `triggerReceiptIssuanceForConfirmedOrder` only after RPC `success === true`. Zero-cash `create-order` is excluded. Receipt errors are caught and never interrupt entitlements. |
| **2. Durable issuance recovery** | **FAIL — CRITICAL DEFECT** | Confirmation RPCs commit in PostgreSQL *before* `triggerReceiptIssuanceForConfirmedOrder()` inserts into `receipt_issuance_jobs`. A crash/timeout between confirmation and job insertion leaves the confirmed order with **no receipt and no job**. Neither `lease_receipt_issuance_jobs_batch` nor `reconcile_and_expire_payments` scans `payment_orders` for confirmed eligible orders missing both `payment_receipts` and `receipt_issuance_jobs`. |
| **3. PDF digital signature** | **PASS WITH LIMITATIONS** | Independent inspection of a generated synthetic PDF confirmed a valid detached CMS/PKCS#7 RSA-SHA256 signature over `/ByteRange [0, 4490, 12684, 1494]` (`messageDigest` SHA-256 match = `true`, `crypto.createVerify('RSA-SHA256')` over DER `SET` of `authenticatedAttributes` = `true`). Self-signed test cert lacks X.509 `keyUsage`, is not CA-trusted, and is rejected in `production`. `pdfsig`/`openssl` not installed on host; PAdES B-B/B-T and LTV not claimed. |
| **4. Transaction-record signing** | **PASS** | RFC 8785 deterministic JSON canonicalization + Ed25519 signature + historical `keyId` rotation verified; tampered record data fails verification. |
| **5. Public verification** | **PASS** | `/verify-receipt` and `GET /api/receipts/verify` enforce rate limits (30/min), constant-time SHA-256 token verification, zero-PII responses, and `503` fail-closed behavior when keys are unconfigured. |
| **6. Customer profile history** | **PASS WITH LIMITATIONS** | `AccountView.tsx` integrates `/api/account/receipts`, authenticated `/api/account/receipts/[receiptId]/download`, and `/verify-receipt` with accessible loading/error/empty states and zero public storage URLs. Verified by static inspection and build; **live browser interaction NOT executed**. |
| **7. Email outbox worker** | **PASS WITH LIMITATIONS** | `processReceiptEmailOutboxBatch` + `lease_receipt_email_outbox_batch` + `finalize_receipt_email_outbox` implement atomic leasing, fencing tokens, backoff, `dead_letter`, disabled-by-default email, and `accepted` vs `delivered` separation. However, `vercel.json` contains **no `"crons"` schedule** and `.github/workflows/staging-maintenance-cron.yml` targets only `STAGING_URL` — no production cron schedule is configured in the repository. |
| **8. Database migration and RLS** | **PASS (NOT APPLIED)** | `20261125000000_phase8_payment_receipts.sql` and `20261125010000_phase8_receipt_issuance_and_outbox_worker.sql` are additive, enforce `UNIQUE(order_id)` / RLS / `REVOKE ALL`, and remain unapplied to staging/production. |
| **9. Dependency notices** | **PASS** | `docs/THIRD_PARTY_NOTICES.md` accurately documents `@signpdf/placeholder-pdf-lib@4.0.0` (`MIT`), `@signpdf/signer-p12@4.0.0` (`MIT`), `@signpdf/signpdf@4.0.0` (`MIT`), and `node-forge@1.4.4` (`BSD-3-Clause OR GPL-2.0`, `BSD-3-Clause` elected). `phase8-group5-sdk-licensing.test.ts` passes. |
| **10. Production fail-closed controls** | **PASS** | `DOCUNEXA_RECEIPT_ISSUANCE_ENABLED=false`, `DOCUNEXA_RECEIPT_EMAIL_ENABLED=false`, `DOCUNEXA_RECEIPT_ELIGIBLE_METHODS=""`, `NodemailerReceiptEmailTransport` refuses non-prod/test SMTP, and self-signed certs are rejected in `VERCEL_ENV=production`. |

---

## 2. Detailed Verification Findings

### 2.1 Payment Confirmation & Recovery Gap (Critical Finding)
- **Inspected:** `src/app/api/payments/bybit/check/route.ts`, `src/lib/payments/observation.ts`, `src/app/api/admin/payments/[id]/review/route.ts`, `src/lib/receipts/serverIntegration.ts`, `supabase/migrations/20261125010000_phase8_receipt_issuance_and_outbox_worker.sql`.
- **Verified Positives:**
  - All three confirmation paths invoke `triggerReceiptIssuanceForConfirmedOrder` strictly after the authoritative RPC (`confirm_payment_order`, `confirm_polygon_usdt_payment_atomic`, `admin_approve_payment_atomic`) returns `success: true`.
  - `triggerReceiptIssuanceForConfirmedOrder` catches all exceptions and never revokes or interrupts subscription entitlements.
  - `UNIQUE(order_id)` on `payment_receipts` and `receipt_issuance_jobs` prevents duplicate receipts/jobs.
- **Critical Defect Identified:**
  - Payment confirmation and `receipt_issuance_jobs` insertion are **not atomic** (confirmation commits inside Postgres RPC, while `receipt_issuance_jobs` is upserted afterwards in Node.js).
  - If the serverless handler crashes or times out between RPC commit and `receipt_issuance_jobs` upsert, **no job row exists**.
  - `lease_receipt_issuance_jobs_batch` queries only `public.receipt_issuance_jobs` and does **not** scan `public.payment_orders` for confirmed eligible orders lacking both `payment_receipts` and `receipt_issuance_jobs`. This leaves an unrecoverable gap without manual intervention.

### 2.2 Independent CMS / PDF Digital Signature Inspection
- **Tools:** `pdfsig` and `openssl` are not installed on this Windows host (documented limitation). Verification was performed by inspecting an actual generated synthetic PDF in memory using `node-forge` and Node.js native `node:crypto` (`X509Certificate`, `createHash`, `createVerify`).
- **Observed CMS SignedData Measurements:**
  - **PDF ByteRange:** `[0, 4490, 12684, 1494]` (`Total PDF bytes: 14178`, `12684 + 1494 = 14178`).
  - **Digest Algorithm:** SHA-256 (`2.16.840.1.101.3.4.2.1`).
  - **SignerInfo Signature Algorithm:** RSA (`1.2.840.113549.1.1.1`), 256-byte signature (2048-bit RSA).
  - **Signed Content Digest vs CMS `messageDigest` Attribute:** Both equal `7a262e1197ee8634c5552499e657a81318bcd171ba2a80caa16fa6bda6049c1a` (`Digest match: true`).
  - **Cryptographic Signature Validity:** `crypto.createVerify('RSA-SHA256')` over the DER `SET` (`0x31`) of `authenticatedAttributes` returned `true`.
  - **Embedded Certificate:** `Subject === Issuer === CN=DocuNexa Test Receipt Signer (UNTRUSTED SELF-SIGNED)`, `ValidFrom: Nov 25 17:00:13 2026 GMT`, `ValidTo: Nov 26 17:01:13 2026 GMT`, `KeyUsage: undefined`, `CA: false`.
  - **Trust & Compliance Distinction:** ByteRange integrity and RSA-SHA256 CMS signature validity are verified; **certificate-chain trust and PAdES B-B/B-T / LTV compliance are NOT present** (ephemeral self-signed test cert only, blocked in `VERCEL_ENV=production`).

### 2.3 Email Outbox Scheduling Gap
- **Inspected:** `src/lib/receipts/emailOutbox.ts`, `src/app/api/cron/maintenance/route.ts`, `vercel.json`, `.github/workflows/staging-maintenance-cron.yml`.
- `/api/cron/maintenance` enforces `CRON_SECRET` and invokes `processReceiptEmailOutboxBatch` (disabled by default; distinguishes `accepted` from `delivered`).
- However, `vercel.json` contains only `{"$schema": "https://openapi.vercel.sh/vercel.json"}` with **no `"crons"` configuration**, and `.github/workflows/staging-maintenance-cron.yml` targets only `STAGING_URL`. No production cron schedule is defined in the repository.

### 2.4 Regression, Build & Audit Execution Results

| Check / Suite | Scope & Nature | Result | Notes |
| :--- | :--- | :---: | :--- |
| `npx tsx test/phase8-group6-payment-receipts.test.ts` | Synthetic/mocked unit & static integration (30 scenarios) | **PASS** (`0`) | Zero real DB/email/payment calls. |
| `npx tsx test/phase8-group5-sdk-licensing.test.ts` | Static notice & CSP verification | **PASS** (`0`) | Regression resolved. |
| `npx tsx` Phase 8 Groups 1–4 suites | Static/mocked Phase 8 suites | **PASS** (`0`) | All 4 passed. |
| `npx tsx test/aptos-payments.test.ts` | Payment unit/matching | **PASS** (`0`) | — |
| `npx tsx test/crypto-all-methods.test.ts` | 4 crypto methods (36/36) | **PASS** (`0`) | — |
| `npx tsx test/crypto-four-decimal-amounts.test.ts` | Exact 4-decimal math | **PASS** (`0`) | — |
| `npx tsx test/telegram-outbox-maintenance.test.ts` | Outbox & cron auth (34/34) | **PASS** (`0`) | — |
| `npx tsx test/account-monetization.test.ts` | Legacy monetization suite | **FAIL** (`1`) | Pre-existing failure at line 701 (`/terms` redirect vs inline text). |
| `npm run typecheck` (`tsc --noEmit`) | Project-wide TypeScript | **PASS** (`0`) | Re-verified cleanly in Round 1. |
| `npm run build` (`next build`) | Production build (74 static pages) | **PASS** (`0`) | Re-verified cleanly in Round 1. |
| `npm audit --omit=dev` / `npm audit` | Dependency advisories | **4 prod / 11 total** | `0` advisories from `@signpdf/*` or `node-forge`. |

*(Note: The full `scripts/run-tests.mjs` 52-suite harness was not re-run in Round 2; only the targeted suites listed above were executed.)*

---

## 3. Final Integrity Verification

- **Branch:** `feature/shared-support-ticket-system` (preserved)
- **HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92` (preserved)
- **Read-Only Compliance:** Zero code, dependency, lockfile, migration, or configuration edits performed. No migrations applied; no production writes, emails, or payments triggered; Groups 4 & 5 remain `OPEN — NOT READY`; Group 6 remains `OPEN`.

---

## 4. Required Remediations Before Group 6 Can Pass Re-Audit

1. **Close Confirmation-to-Job Gap (Critical):** Either enqueue `receipt_issuance_jobs` atomically inside the PostgreSQL confirmation RPCs (`confirm_payment_order`, `confirm_polygon_usdt_payment_atomic`, `admin_approve_payment_atomic`) or add a scheduled reconciliation sweep that discovers confirmed eligible `payment_orders` missing both `payment_receipts` and `receipt_issuance_jobs`.
2. **Configure Production Cron Scheduling:** Add an explicit `"crons"` entry in `vercel.json` (or documented production scheduler) for `/api/cron/maintenance`.
