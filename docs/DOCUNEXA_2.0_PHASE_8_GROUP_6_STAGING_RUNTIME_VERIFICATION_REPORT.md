# DocuNexa 2.0 — Group 6: Live Supabase Staging Runtime Verification Report

**Date:** November 25, 2026  
**Project:** `C:\antigravity\PDF Unit Cutter`  
**Branch / HEAD:** `feature/shared-support-ticket-system` / `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Staging Target:** `geohojaknkovgecxgroa` (credentials loaded from `.env.staging.local`, zero secrets printed)  
**Production Project:** `sztdcptdaxsqbazfbvhh` *(Strictly isolated — zero connections, zero migrations, zero changes)*  
**Governance Status:**  
- **Group 4:** `OPEN — NOT READY`  
- **Group 5:** `OPEN — NOT READY`  
- **Group 6:** `STAGING RUNTIME VERIFIED — PRODUCTION DISABLED`

---

## 1. Real Staging PostgreSQL & Supabase API / RLS / Storage Tests (`geohojaknkovgecxgroa`)

All checks below executed directly against the live Supabase staging project `geohojaknkovgecxgroa` (exit code `0`):

| Category | Test Executed | Result |
| :--- | :--- | :---: |
| **Schema & Tables** | Verified `payment_receipts`, `payment_receipt_events`, `receipt_email_outbox`, `receipt_issuance_jobs` exist and are queryable by `service_role`. | **PASS** |
| **Anonymous Denial** | Verified `anon` client cannot read rows from any of the 4 Group 6 tables. | **PASS** |
| **Private Storage** | Verified `payment-receipts` bucket exists with `public = false`; `service_role` upload/download succeeded; `anon` download was denied. | **PASS** |
| **Atomic Confirmation & Duplicate** | `confirm_payment_order` on `ORD-G6-STG-ATOMIC-1795632702251` updated `profiles.plan` and atomically created `receipt_issuance_jobs` (`status = 'pending'`); duplicate call returned `already_confirmed: true` with zero duplicate jobs. | **PASS** |
| **Crash-Gap Reconciliation & Zero-Cash** | Concurrent `Promise.all` calls to `reconcile_missing_receipt_issuance_jobs` recovered `ORD-G6-STG-CRASH-1795632702251` **exactly once** (`totalRec = 1`) and excluded zero-cash `ORD-G6-STG-ZERO-1795632702251`. | **PASS** |
| **Concurrent Batch Leasing** | Concurrent `Promise.all` calls to `lease_receipt_issuance_jobs_batch(10, 30)` claimed `2` and `0` jobs with **zero overlap**. | **PASS** |
| **Receipt Uniqueness & Customer RLS** | `UNIQUE(order_id)` on `payment_receipts` rejected duplicate receipt insertion; authenticated User A (`48abaadf-7f6c-4b0e-9724-8959dd49c6b2`) read own receipt while authenticated User B (`4b2bb938-b7a1-426f-be41-ee2ca09543e2`) received `0` rows. | **PASS** |

---

## 2. Synthetic Fixtures & Cleanup

- **Namespace:** `ts = 1795632702251`
- **Synthetic Users:** `48abaadf-7f6c-4b0e-9724-8959dd49c6b2` (`g6-stg-a-1795632702251@example.invalid`), `4b2bb938-b7a1-426f-be41-ee2ca09543e2` (`g6-stg-b-1795632702251@example.invalid`)
- **Synthetic Orders:** `ORD-G6-STG-ATOMIC-1795632702251`, `ORD-G6-STG-CRASH-1795632702251`, `ORD-G6-STG-ZERO-1795632702251`
- **Synthetic Storage Object:** `receipts/test-stg-1795632702251.pdf`
- **Cleanup:** All disposable synthetic storage objects, `payment_receipts`, `receipt_issuance_jobs`, `payment_orders`, `profiles`, and `auth.users` for `ts = 1795632702251` were deleted cleanly. Zero pre-existing staging records were modified.

---

## 3. Separation of Mocked vs Not-Executed Tests

- **Local / Mocked / PGlite Tests (Verified in Prior Suites):**
  - Explicit `BEGIN ... ROLLBACK` transaction rollback (`test/phase8-group6-atomic-recovery-and-cron.test.ts`).
  - `/api/cron/receipts` `CRON_SECRET` / `ADMIN_SETUP_KEY` authorization (`test/phase8-group6-atomic-recovery-and-cron.test.ts`).
  - Email outbox worker fencing, backoff, and `dead_letter` (`test/phase8-group6-payment-receipts.test.ts`).
- **Tests Not Executed:**
  - Real payment provider webhooks/on-chain transfers, real SMTP email delivery, and live browser UI interaction.

---

## 4. Production Isolation Confirmation

- Zero connections, migrations, or configuration changes were made to production `sztdcptdaxsqbazfbvhh`.
- `DOCUNEXA_RECEIPT_ISSUANCE_ENABLED=false`, `DOCUNEXA_RECEIPT_EMAIL_ENABLED=false`, `DOCUNEXA_RECEIPT_ELIGIBLE_METHODS=""`, and production self-signed certificate rejection remain intact.
- No commits, pushes, merges, or deployments were performed.
