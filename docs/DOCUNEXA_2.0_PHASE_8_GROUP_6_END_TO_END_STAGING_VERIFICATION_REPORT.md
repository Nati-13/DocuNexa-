# DocuNexa 2.0 — Group 6: Controlled End-to-End Receipt Verification Report

**Date:** November 25, 2026  
**Project:** `C:\antigravity\PDF Unit Cutter`  
**Branch / HEAD:** `feature/shared-support-ticket-system` / `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Staging Target:** `geohojaknkovgecxgroa` (credentials loaded from `.env.staging.local`, zero secrets printed)  
**Production Project:** `sztdcptdaxsqbazfbvhh` *(Strictly isolated — zero connections, zero migrations, zero changes)*  
**Governance Status:**  
- **Group 4:** `OPEN — NOT READY`  
- **Group 5:** `OPEN — NOT READY`  
- **Group 6:** `E2E STAGING VERIFIED — PRODUCTION DISABLED`

---

## 1. Synthetic Identifiers & Test Configuration

- **Synthetic User A:** `7be99255-7146-4efc-9847-5242432e18c9` (`g6-e2e-a-1795633122546@example.invalid`)
- **Synthetic User B:** `727f3bed-06b3-4624-8b63-bd350de6b56f` (`g6-e2e-b-1795633122546@example.invalid`)
- **Synthetic Order:** `ORD-G6-E2E-1795633122546` (`polygon_usdt` / `Polygon` / `USDT`, `3.0042`)
- **Issued Receipt:** `DNX-RCP-20261125-6FCB93FE` (`id = aa89e024-5c13-4b2e-84e0-8c03a304a805`)
- **Signed PDF SHA-256:** `53a17532e8c9646d0d7bb0d3c9e019f1c1e6d45af72a9798b1b92327e887d409`
- **In-Process Flags:** `DOCUNEXA_RECEIPT_ISSUANCE_ENABLED=true`, `DOCUNEXA_RECEIPT_ELIGIBLE_METHODS=polygon_usdt`, `DOCUNEXA_RECEIPT_EMAIL_ENABLED=false` (`.env.example`, `.env.local`, `.env.staging.local` untouched).

---

## 2. End-to-End Execution & Verification Results

| Stage | Verification Executed | Result |
| :--- | :--- | :---: |
| **Order Confirmation** | `confirm_payment_order` RPC confirmed `ORD-G6-E2E-1795633122546` and atomically enqueued `receipt_issuance_jobs`. | **PASS** |
| **Actual Worker Issuance** | `processReceiptIssuanceRecoveryBatch` claimed job, rechecked server-side eligibility, signed canonical record (`Ed25519`), generated & signed PDF (`PKCS7-SHA256`), uploaded to private `payment-receipts` bucket, and recorded `issued` + `pdf_signed` events. | **PASS** |
| **Worker Retry Idempotency** | Second `processReceiptIssuanceRecoveryBatch` call returned `leased: 0, completed: 0` (zero duplicate receipts). | **PASS** |
| **Cryptographic Authenticity** | Downloaded exact PDF from staging storage; SHA-256 matched `53a17532...887d409`; `verifyReceiptPdfSignature` returned `valid: true, isSelfSigned: true` (UNTRUSTED); tampered PDF bytes & tampered `canonical_snapshot` both failed verification. | **PASS** |
| **Public Verification** | `verifyPublicReceipt` rejected invalid token (`invalid_not_found`, zero PII exposed). | **PASS** |
| **Customer & Anon Access** | User A read own receipt (`1` row); User B received `0` rows; `anon` storage download denied. | **PASS** |
| **Email Disabled** | `receipt_email_outbox` had `0` rows; zero SMTP calls or emails sent. | **PASS** |
| **Cleanup** | All disposable synthetic storage objects, `payment_receipt_events`, `payment_receipts`, `receipt_issuance_jobs`, `payment_orders`, `profiles`, and `auth.users` for `ts=1795633122546` were deleted cleanly. | **PASS** |

---

## 3. Unverified / Excluded Scope & Production Isolation

- **Not Executed:** Live browser UI rendering of `AccountView.tsx` / `/verify-receipt`, real payment provider webhooks, real SMTP email delivery, and production AATL/CA certificate trust (dev used ephemeral self-signed cert, blocked in `VERCEL_ENV=production`).
- **Production Isolation:** Zero connections, migrations, or flag changes to `sztdcptdaxsqbazfbvhh`. Groups 4 and 5 remain `OPEN — NOT READY`. Group 6 remains disabled in production.
