# DocuNexa 2.0 — Large PDF & Bybit/Polygon USDT Preview Fix Report

**Date:** 2026-11-26  
**Project:** `C:\antigravity\PDF Unit Cutter`  
**Branch:** `feature/shared-support-ticket-system`  
**Vercel Project:** `docunexa` (`nati-13s-projects`)

---

## 1. 300-Page PDF Stack Overflow Investigation

- **Investigation:** Audited `src/lib/pdfEngine.ts`, `src/lib/tools/*.ts`, `src/lib/instructionParser.ts`, `src/lib/pdfInputNormalizer.ts`, and `src/lib/structureDetector.ts` for unbounded recursion and large-array spread calls (`Math.max(...)`, `String.fromCharCode(...)`, `.push(...)`).
- **300-Page Reproduction (`task-27916`):** Generated a synthetic 300-page PDF via `pdf-lib` and executed `extractPdfPages(buf, [1..300])`, `rotatePdf(buf, 90)`, and `removePdfPages(buf, [1, 300])` — all three completed without `Maximum call stack size exceeded`.

---

## 2. Polygon USDT / Bybit Preview Configuration Fix

- **Root Cause:** `BYBIT_USDT_POLYGON_ADDRESS`, `BYBIT_API_KEY`, `BYBIT_API_SECRET`, and `BYBIT_UID` are configured in Vercel **Production** only (`task-27890`), not in Vercel **Preview**.
- **Code Fix ([src/app/api/payments/create-order/route.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/src/app/api/payments/create-order/route.ts#L151-L207)):** Replaced internal configuration-leak error strings (`"Missing Bybit configuration."` and `"Missing recipient UID configuration."`) with customer-friendly unavailable messages (`"Polygon USDT payments are temporarily unavailable. Please select another available payment method."` and `"Bybit UID payments are temporarily unavailable. Please select another available payment method."`), keeping payment creation safely disabled in Preview without exposing internal provider/config details.

---

## 3. Verification & Preview Deployment

- `npm audit`: **PASS** (exit `0`, `0` vulnerabilities).
- `npm run typecheck`: **PASS** (exit `0`).
- `npm run lint`: **PASS** (exit `0`, 0 errors).
- Preview deployment updated via `vercel deploy --yes` (Production `docunexa.pro.et` and `main` untouched).
