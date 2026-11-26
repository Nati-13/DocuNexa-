# DocuNexa 2.0 — Phase 8, Group 6: Critical Recovery & Production Scheduling Remediation Report (Round 2)

**Date:** November 25, 2026  
**Project:** `C:\antigravity\PDF Unit Cutter`  
**Branch:** `feature/shared-support-ticket-system`  
**Baseline HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Audit Reference:** `docs/DOCUNEXA_2.0_PHASE_8_GROUP_6_INDEPENDENT_REAUDIT_ROUND_2_REPORT.md`  
**Governance Status:**  
- **Group 4:** `OPEN — NOT READY`  
- **Group 5:** `OPEN — NOT READY`  
- **Group 6:** `DEVELOPMENT IMPLEMENTED — PENDING INDEPENDENT RE-AUDIT`  
- **Production Receipt Issuance:** `DISABLED`  
- **Production Email Delivery:** `DISABLED`  

---

## 1. Critical Defects Remediated

### 1.1 Transactional Outbox in Authoritative Payment Confirmation RPCs
- **Migration Created (Not Applied):** `supabase/migrations/20261125020000_phase8_atomic_receipt_outbox_and_reconciliation.sql`
- **Mechanism:**
  - Added `public.enqueue_receipt_issuance_job_tx(p_order_id TEXT)` (`SECURITY DEFINER`, `SET search_path = pg_catalog, public, pg_temp`, `service_role` only).
  - Updated `public.confirm_payment_order(...)` (also used inside the same transaction by `public.confirm_polygon_usdt_payment_atomic(...)`) and `public.admin_approve_payment_atomic(...)` to call `PERFORM public.enqueue_receipt_issuance_job_tx(v_order.order_id)` before committing.
  - Confirmation, profile entitlement updates, and `receipt_issuance_jobs` insertion now **commit or roll back together atomically**.
  - Zero-cash (`payment_amount_usdt <= 0`) and unconfirmed orders are strictly excluded; `UNIQUE(order_id)` + `ON CONFLICT (order_id) DO NOTHING` guarantees idempotency.

### 1.2 Bounded, Concurrency-Safe Independent Reconciliation Sweep
- **Database RPC:** `public.reconcile_missing_receipt_issuance_jobs(p_lookback_hours INTEGER DEFAULT 168, p_batch_size INTEGER DEFAULT 50)` in `20261125020000_phase8_atomic_receipt_outbox_and_reconciliation.sql`.
- **Application Wrapper:** `reconcileMissingReceiptIssuanceJobs()` integrated into `processReceiptIssuanceRecoveryBatch()` in `src/lib/receipts/serverIntegration.ts`.
- **Safeguards:** Scans only confirmed, non-zero orders within a bounded lookback window (`1..8760` hours) and bounded batch (`1..100` rows) using `FOR UPDATE OF po SKIP LOCKED`, excluding orders that already have a `payment_receipts` row or `receipt_issuance_jobs` row. The worker rechecks server-side eligibility (`isReceiptIssuanceEnabled()`, `isPaymentMethodEligibleForReceipt()`) before issuing.

### 1.3 Isolated Production Scheduling Configuration
- **New Route:** `src/app/api/cron/receipts/route.ts` — isolated from `/api/cron/maintenance` so receipt recovery and email outbox processing never trigger unrelated maintenance tasks. Requires `CRON_SECRET` (`500` if unset, `401` if invalid/missing; `ADMIN_SETUP_KEY` rejected).
- **`vercel.json`:** Added Vercel Hobby-compatible daily schedule:
  ```json
  "crons": [{ "path": "/api/cron/receipts", "schedule": "0 3 * * *" }]
  ```
- **Owner Infrastructure Decision Required:** DocuNexa's Vercel Hobby tier limits Vercel Cron to **once daily**. Sub-daily receipt recovery or email delivery (< 24 hours) requires an explicit owner decision to either: (a) configure an external cron runner calling `POST /api/cron/receipts` with `CRON_SECRET`, (b) use Supabase `pg_cron`, or (c) upgrade to Vercel Pro. No schedule has been deployed or activated.

### 1.4 `test/account-monetization.test.ts` Stale Legal-Route Assertions
- Verified that `src/app/terms/page.tsx` and `src/app/privacy/page.tsx` are intentional `permanentRedirect` routes to `/terms-of-service` and `/privacy-policy` (established in Phase 8 Group 1), and that all Ad-Free terms, coupon disclosures, and all 5 refund policy scenarios exist in `src/app/terms-of-service/page.tsx` and `src/app/refund-policy/page.tsx`.
- Updated `test/account-monetization.test.ts` to verify the permanent redirects and canonical legal pages without altering or weakening any application code or legal redirects.

---

## 2. Files Created & Modified

- **New Migration (Unapplied):** `supabase/migrations/20261125020000_phase8_atomic_receipt_outbox_and_reconciliation.sql`
- **New Isolated Cron Route:** `src/app/api/cron/receipts/route.ts`
- **New PGlite Integration & Cron Test Suite:** `test/phase8-group6-atomic-recovery-and-cron.test.ts`
- **Modified Source/Config/Test/Docs:**
  - `src/lib/receipts/serverIntegration.ts` (`reconcileMissingReceiptIssuanceJobs`)
  - `vercel.json` (Hobby-compatible daily `/api/cron/receipts` cron)
  - `test/account-monetization.test.ts` (updated canonical legal-route assertions)
  - `docs/DOCUNEXA_2.0_PHASE_8_GROUP_6_IMPLEMENTATION_REPORT.md` & `docs/DOCUNEXA_2.0_MASTER_PLAN.md`

---

## 3. Verification & Test Evidence Separation

- **Disposable PGlite (PostgreSQL 16 WASM) + Route Handler Tests (`test/phase8-group6-atomic-recovery-and-cron.test.ts`):** **PASS** — executes real PostgreSQL transactions, rollbacks, `FOR UPDATE SKIP LOCKED` concurrency, crash-gap reconciliation, zero-cash exclusion, and `/api/cron/receipts` auth. *(Note: PGlite WASM is an in-process PostgreSQL engine; live Supabase staging/production databases were NOT touched.)*
- **Synthetic / Mocked Group 6 Suite (`test/phase8-group6-payment-receipts.test.ts`):** **PASS** (30 scenarios).
- **Phase 8 Groups 1–5 Suites:** **ALL PASS** (`group1`–`group5`).
- **Payment & Maintenance Regression Suites:**
  - `test/aptos-payments.test.ts`: **PASS**
  - `test/crypto-all-methods.test.ts`: **PASS** (36/36)
  - `test/crypto-four-decimal-amounts.test.ts`: **PASS**
  - `test/account-monetization.test.ts`: **PASS** (63/63)
  - `test/telegram-outbox-maintenance.test.ts`: **PASS** (34/34)
- **Compiler, Build & Audit:**
  - `npm run typecheck` (`tsc --noEmit`): **PASS** (`0`)
  - `npm run build` (`next build`): **PASS** (`0`, 74 static pages)
  - `npm audit --omit=dev` / `npm audit`: `4` production advisories (`image-size`, `postcss`), `11` total; `0` from Group 6 packages.

---

## 4. Remaining Unresolved Limitations & Owner Decisions

1. **CMS/PDF Signature Limitations:** Development uses an ephemeral self-signed test certificate (`KeyUsage: undefined`, `CA: false`). No publicly trusted AATL/CA certificate chain, PAdES B-T timestamping, or LTV is provisioned yet; production signing remains disabled.
2. **Production Scheduling Cadence:** Vercel Hobby supports only daily crons (`0 3 * * *` in `vercel.json`). Sub-daily execution requires external cron / `pg_cron` / Vercel Pro decision.
3. **Database Migrations Unapplied:** `20261125000000`, `20261125010000`, and `20261125020000` remain unapplied to staging/production.
4. **Preceding Gates:** Groups 4 and 5 remain `OPEN — NOT READY`.
5. **Next Step:** Independent read-only Round 3 re-audit of Group 6.
