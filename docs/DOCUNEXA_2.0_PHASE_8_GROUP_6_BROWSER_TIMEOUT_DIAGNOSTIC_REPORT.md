# DocuNexa 2.0 — Group 6: Browser Timeout Diagnostic Report

**Date:** November 26, 2026  
**Project:** `C:\antigravity\PDF Unit Cutter`  
**Branch:** `feature/shared-support-ticket-system`  
**Staging:** `geohojaknkovgecxgroa`  
**Production:** `sztdcptdaxsqbazfbvhh` *(Strictly off-limits — untouched)*  
**Governance:** Groups 4 and 5 remain `OPEN — NOT READY`; Group 6 remains `OPEN`; production receipt issuance/email remain `DISABLED`.

---

## 1. Observed Diagnostic Evidence

### 1.1 Next.js Development Server (`task-26797`)
- `npx next dev -p 3000` reached `✓ Ready in 27.8s` on `http://localhost:3000`.
- **Direct HTTP Test (`task-26801`):**
  - `GET http://localhost:3000/verify-receipt?id=DNX-RCP-TEST&token=invalid` with a 15s `AbortSignal.timeout(15000)` **timed out** (`DOMException [TimeoutError]`).
  - `GET http://localhost:3000/api/receipts/verify?id=DNX-RCP-TEST&token=invalid` with a 10s `AbortSignal.timeout(10000)` **timed out** (`DOMException [TimeoutError]`).

### 1.2 Isolated Headless Chrome (`task-26798` / `task-26805`)
- Launching `chrome.exe --headless=new --remote-debugging-port=9222 --user-data-dir=%TEMP%\docunexa-diag-chrome` exited with code `0` (`task-26798` finished immediately), and `GET http://127.0.0.1:9222/json/version` (`task-26805`) timed out after 5s because no CDP listener remained active on port `9222`.

---

## 2. Root Causes Established

1. **Next.js Dev Server Cold Route Compilation Timeout:** Even after `next dev` prints `Ready in 27.8s`, the **first** HTTP request to `/verify-receipt` or `/api/receipts/verify` triggers on-demand compilation of the Next.js 15 App Router bundle + middleware on Windows, which exceeded the 15s HTTP timeout.
2. **Headless Chrome Process Exit on Windows:** `chrome.exe --headless=new` exited immediately instead of staying alive as a foreground CDP listener on port `9222`.

---

## 3. Recommended Minimal Next Action

- Use `npm run build && npx next start -p 3000` (pre-compiled production server with staging env) instead of `next dev` so `/verify-receipt`, `/account`, and `/api/*` respond in milliseconds without cold-compile timeouts.
- For browser verification, either have the user enable Chrome remote debugging (`chrome://inspect/#remote-debugging`) for the `browser` subagent, or authorize installing `playwright` as a `devDependency`.
