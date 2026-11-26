# DocuNexa 2.0 — Phase 8 Group 6
## Final Acceptance Report

**Date:** 2026-11-26  
**Project:** `C:\antigravity\PDF Unit Cutter`  
**Branch:** `feature/shared-support-ticket-system`  
**HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Staging Supabase:** `geohojaknkovgecxgroa`  
**Production Supabase:** `sztdcptdaxsqbazfbvhh` (strictly off-limits; untouched)  
**Final Group 6 Status:** `PASS WITH LIMITATIONS — DEVELOPMENT/STAGING ACCEPTANCE COMPLETE`

---

## 1. Root Cause & Final Fixes Applied

1. **Public Verification UI Integration ([src/app/verify-receipt/page.tsx](file:///c:/antigravity/PDF%20Unit%20Cutter/src/app/verify-receipt/page.tsx), [src/app/verify-receipt/VerifyReceiptClient.tsx](file:///c:/antigravity/PDF%20Unit%20Cutter/src/app/verify-receipt/VerifyReceiptClient.tsx)):** Replaced the static placeholder notice with `VerifyReceiptClient` querying `/api/receipts/verify` (`cache: 'no-store'`) and rendering all six states (`authentic_confirmed`, `invalid_or_not_found`, `signature_invalid_or_altered`, `refunded_or_voided`, `temporarily_unverifiable`, and missing/malformed parameters).
2. **Staging Public Key & Ephemeral Key Alignment ([.env.staging.local](file:///c:/antigravity/PDF%20Unit%20Cutter/.env.staging.local), [test/phase8-group6-browser-acceptance.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/test/phase8-group6-browser-acceptance.ts)):** Configured an isolated staging Ed25519 keypair (`staging-ed25519-v1`) and `DOCUNEXA_RECEIPT_PUBLIC_KEYS_JSON` in `.env.staging.local`, and updated `test/phase8-group6-browser-acceptance.ts` to sign the synthetic staging receipt using that matching staging key so `/api/receipts/verify` could cryptographically verify the record.
3. **Browser Test Harness Alignment ([test/phase8-group6-browser-acceptance.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/test/phase8-group6-browser-acceptance.ts)):**
   - Authenticated isolated Playwright contexts via the official Supabase Auth `signInWithPassword` API (`signInContextViaApi`) and waited for `networkidle` on `/accept-terms` before checking `#terms-checkbox` and `#privacy-checkbox`.
   - Aligned `AccountView`'s ID-only `Verify` link assertion (`/verify-receipt?id=...`) to expect `Verification Reference Required` (since the raw verification token is never persisted in plaintext or exposed in `/api/account/receipts` — it is only embedded in the PDF QR URL).
   - Verified the full signed QR URL (`?id=...&token=...`) in the anonymous visitor context (`Authentic and Confirmed`), and resolved the Playwright strict-mode locator on `Invalid or Not Found`.
   - No application code in `src/app/account/AccountView.tsx` or `src/app/api/account/receipts/route.ts` required modification; `user_id` ownership (`ownerMatch=true`) and API serialization were verified intact.

---

## 2. Live Browser & Staging Acceptance Results (`task-27422`, Exit `0`)

- **Synthetic Fixture:** Receipt `DNX-RCP-20261126-87A5C127` (`id=f53fcba4-770b-426f-a4cc-95dcd22503fc`, `ownerMatch=true` between `userAId` and `issued.receipt.user_id`).
- **Customer A Authenticated API (`/api/account/receipts`):** HTTP `200`, `count=1`, `firstRef=DNX-RCP-20261126-87A5C127`.
- **Customer A Browser Journey:**
  - Accepted updated legal terms via `/accept-terms` (`#terms-checkbox`, `#privacy-checkbox`, `Accept and Continue`) and navigated to `/account`.
  - Confirmed `Official Payment Receipts` heading, `DNX-RCP-20261126-87A5C127`, `3.0042 USDT`, and `ISSUED` status on desktop (`1280x800`) and mobile (`390x844`) viewports.
  - Downloaded receipt PDF via `/api/account/receipts/<id>/download`, confirmed `%PDF-` header, exact SHA-256 match against `issued.receipt.pdf_sha256`, valid PKCS#7 signature (`isSelfSigned: true`).
  - Opened `AccountView` `Verify` link popup (`/verify-receipt?id=...`) and confirmed `Payment Receipt Verification`, `Verification Reference Required`, and zero PII.
- **Customer B Isolation:**
  - Separate authenticated context (`g6-pw-b-...`) observed `/api/account/receipts` HTTP `200`, `count=0`, `firstRef=null`.
  - `/account` displayed `No official payment receipts issued yet.` without Customer A's receipt.
  - Direct download `/api/account/receipts/<id>/download` returned HTTP `404`.
- **Anonymous Visitor & Public Verification:**
  - `/verify-receipt?id=...&token=<valid>` rendered `DNX-RCP-20261126-87A5C127` and `Authentic and Confirmed` with zero customer PII (`emailA` and `userAId` absent).
  - `/verify-receipt?id=...&token=invalid-token-000` rendered `Invalid or Not Found` with zero customer PII.
  - Unauthenticated requests to `/api/account/receipts` and `/api/account/receipts/<id>/download` both returned HTTP `401`.
- **Console / Network:** `Console errors: 0`, `Failed requests: 3` (initial `/` navigations aborted on context cookie bootstrap).
- **Cleanup:** `✓ Cleaned up all disposable Playwright synthetic fixtures (ts=1795695429923)`; local Next.js server (`task-27415`) stopped.

---

## 3. Focused Regression & Static Verification

| Check | Category | Exit Code | Result |
| --- | --- | --- | --- |
| `npx tsx --env-file=.env.staging.local test/phase8-group6-browser-acceptance.ts` | Live Browser + Staging (`task-27422`) | `0` | **PASS** |
| `npx tsx test/phase8-group6-payment-receipts.test.ts` | Unit / Crypto / Mocked API (`task-27427`) | `0` | **PASS** (30/30) |
| `npx tsx test/phase8-group6-atomic-recovery-and-cron.test.ts` | PGlite DB + Cron (`task-27428`) | `0` | **PASS** (13/13) |
| `npm run typecheck` | Static (`tsc --noEmit`, `task-27429`) | `0` | **PASS** |

---

## 4. Production Limitations & Governance Posture

- **Production Certificate:** Production receipt signing requires a trusted CA-issued PDF signing certificate (self-signed certificates are explicitly rejected in production runtime).
- **Group 4:** `OPEN — NOT READY`
- **Group 5:** `OPEN — NOT READY`
- **Group 6:** `PASS WITH LIMITATIONS — DEVELOPMENT/STAGING ACCEPTANCE COMPLETE` (ready to proceed to Phase 8 Group 7; Group 7 not started in this task).
- **Production (`sztdcptdaxsqbazfbvhh`):** Untouched; `DOCUNEXA_RECEIPT_ISSUANCE_ENABLED` and `DOCUNEXA_RECEIPT_EMAIL_ENABLED` remain disabled.
