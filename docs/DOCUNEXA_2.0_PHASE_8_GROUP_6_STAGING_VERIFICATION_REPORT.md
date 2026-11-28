# DocuNexa 2.0 — Phase 8, Group 6: Controlled Supabase Staging Migration & Verification Report

**Date:** November 25, 2026  
**Project:** `C:\antigravity\PDF Unit Cutter`  
**Branch:** `feature/shared-support-ticket-system`  
**HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Staging Project ID:** `geohojaknkovgecxgroa` (`test`)  
**Production Project ID:** `sztdcptdaxsqbazfbvhh` *(Strictly isolated — zero connections, zero migrations, zero changes)*  
**Governance Status:**  
- **Group 4:** `OPEN — NOT READY`  
- **Group 5:** `OPEN — NOT READY`  
- **Group 6:** `STAGING MIGRATIONS APPLIED — PRODUCTION DISABLED`

---

## 1. Strict Target Isolation & Pre-Migration Inspection

1. **Linked Project Verification:** `supabase/.temp/project-ref` confirmed `geohojaknkovgecxgroa`.
2. **Pre-Migration Sync Check:** `npx supabase migration list --linked` confirmed all 32 prior migrations (`20261004000000` through `20261124213000`) were in sync (`local === remote`) and **only** the three Group 6 migrations were pending:
   - `20261125000000_phase8_payment_receipts.sql`
   - `20261125010000_phase8_receipt_issuance_and_outbox_worker.sql`
   - `20261125020000_phase8_atomic_receipt_outbox_and_reconciliation.sql`
3. **Dry-Run Verification:** `npx supabase db push --remote --dry-run` exited `0`, confirming only those 3 Group 6 migrations would be pushed to `geohojaknkovgecxgroa`.

---

## 2. Exact Migration Application Results

Executed `npx supabase db push --remote --yes` against `geohojaknkovgecxgroa`:
- `20261125000000_phase8_payment_receipts.sql` — **APPLIED**
- `20261125010000_phase8_receipt_issuance_and_outbox_worker.sql` — **APPLIED**
- `20261125020000_phase8_atomic_receipt_outbox_and_reconciliation.sql` — **APPLIED**
- **Exit Code:** `0` (`Finished supabase db push.`)
- **Post-Push Sync Check:** `npx supabase migration list --remote` confirmed all 35 migrations (`20261004000000` through `20261125020000`) recorded on `geohojaknkovgecxgroa`.

---

## 3. Staging Synthetic Verification & Limitation

- **Env-Guard Protection:** When attempting to run the synthetic `@supabase/supabase-js` verification script using `.env.local`, the explicit target guard (`url.includes('geohojaknkovgecxgroa')`) **aborted immediately** because `.env.local` does not point to `geohojaknkovgecxgroa`. Zero unintended connections were made.
- **Limitation Recorded:** Live `@supabase/supabase-js` synthetic RPC/RLS/storage-bucket queries against `geohojaknkovgecxgroa` were **not executed** in this session because staging Supabase API credentials (`NEXT_PUBLIC_SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` for `geohojaknkovgecxgroa`) are not configured in `.env.local`. All schema, transaction, rollback, concurrency, and RLS semantics were verified in disposable PGlite (`test/phase8-group6-atomic-recovery-and-cron.test.ts`), and all 3 migrations applied cleanly to `geohojaknkovgecxgroa` via Supabase CLI (`exit 0`).

---

## 4. Production Isolation Confirmation

- **Production Database (`sztdcptdaxsqbazfbvhh`):** Zero connections, zero migrations, zero schema or data changes.
- **Production Feature Flags:** `DOCUNEXA_RECEIPT_ISSUANCE_ENABLED=false`, `DOCUNEXA_RECEIPT_EMAIL_ENABLED=false`, `DOCUNEXA_RECEIPT_ELIGIBLE_METHODS=""` (empty allowlist), self-signed certificates blocked in `VERCEL_ENV=production`.
- **Git & Deployment:** No commits, pushes, merges, or deployments performed; Groups 4 and 5 remain `OPEN — NOT READY`.
