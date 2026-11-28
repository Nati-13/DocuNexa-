# DocuNexa 2.0 — Phase 8, Group 6: Final Staging Acceptance Report

**Date:** November 25, 2026  
**Project:** `C:\antigravity\PDF Unit Cutter`  
**Branch / HEAD:** `feature/shared-support-ticket-system` / `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Staging Supabase:** `geohojaknkovgecxgroa`  
**Production Supabase:** `sztdcptdaxsqbazfbvhh` *(Strictly off-limits — zero connections, zero migrations, zero changes)*  
**Final Status:** **`INCOMPLETE — BROWSER OR REQUIRED VERIFICATION NOT EXECUTED`**  
**Governance Status:**  
- **Group 4:** `OPEN — NOT READY`  
- **Group 5:** `OPEN — NOT READY`  
- **Group 6:** `OPEN — PENDING BROWSER VERIFICATION & OWNER ACCEPTANCE`  
- **Production Receipt Issuance & Email:** `DISABLED`

---

## 1. Completed Live Staging & Cryptographic Checks (`geohojaknkovgecxgroa`)

- **Synthetic Receipt Issued:** `DNX-RCP-20261125-FD6F1923` (`id = aa89e024-5c13-4b2e-84e0-8c03a304a805` / `36a5193e-371a-4792-a3ba-f2820da3c2e5` for order `ORD-G6-ACC-1795634002583`, `3.0042 USDT`)
- **Signed PDF SHA-256:** `ce8d55c2d862572475aa55b545cc4d1913a9903177d3d4e2c3a3e6abec77916f`
- **Valid QR Verification (`verifyPublicReceipt` against live staging):** **PASS** (`outcome: 'authentic_confirmed'`, `authentic: true`, zero PII)
- **Fail-Closed Verification Cases:** Invalid token (`invalid_not_found`), altered token (`invalid_not_found`), unknown receipt reference (`invalid_not_found`), and unavailable signing key (`temporarily_unverifiable`) all **PASS** (failed closed).
- **Email Isolation:** `DOCUNEXA_RECEIPT_EMAIL_ENABLED=false`; zero SMTP calls or emails sent.
- **Cleanup:** All disposable synthetic fixtures (`ts = 1795634002583`: users `44c12346-484d-481e-93c2-5680d087bd18` & `df6026fd-3f99-45bf-9a63-4e900e2186eb`, order `ORD-G6-ACC-1795634002583`, receipt `36a5193e-371a-4792-a3ba-f2820da3c2e5`, and storage PDF) were deleted cleanly.

---

## 2. Unexecuted / Blocked Verification (Browser Experience)

- **Actual Browser Verification (`/login`, `/account`, `/api/account/receipts/[receiptId]/download`, `/verify-receipt`):** **NOT EXECUTED**
- **Exact Blocker:** The `browser` subagent could not connect to Chrome via Chrome DevTools MCP:
  `Could not find DevToolsActivePort for chrome at C:\Users\yalew\AppData\Local\Google\Chrome\User Data\DevToolsActivePort`.
- **Impact:** Live browser rendering of `AccountView.tsx`, interactive PDF download button click, and Customer A/B browser session isolation remain unverified in a real browser.

---

## 3. Production Isolation & Integrity Confirmation

- Branch (`feature/shared-support-ticket-system`) and HEAD (`427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`) unchanged.
- No production database connections, migrations, deployments, commits, or pushes performed.
- Groups 4 and 5 remain `OPEN — NOT READY`; Group 6 remains `OPEN`.
