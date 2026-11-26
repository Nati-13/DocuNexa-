# DocuNexa 2.0 — Independent Technical Audit: Phase 8 Groups 4 + 5

**Audit Date:** November 25, 2026  
**Audit Mode:** Strictly Read-Only Independent Verification  
**Git Branch:** `feature/shared-support-ticket-system`  
**Git Commit (`HEAD`):** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  

---

## Executive Verdicts

| Group | Scope | Independent Verdict | Summary |
| :--- | :--- | :---: | :--- |
| **Group 5** | Dependency Security, Third-Party Privacy, CSP & Asset Licensing | **FAIL** | Reproducible **critical** production vulnerability in `next@15.5.25` (plus 5 high, 1 moderate); **NVIDIA API Catalog disclosure gap** (`subprocessors/page.tsx` and `THIRD_PARTY_NOTICES.md` omit `/api/ai/tool-planner` and `/api/ai/instruction-parser`, which transmit user-entered natural-language instructions); and 6 third-party crypto logos remain `PENDING OWNER VERIFICATION`. |
| **Group 4** | Accessibility Improvements (WCAG 2.1 AA Target) | **FAIL** | Strong landmark/skip-link foundation and `useAccessibleDialog` adoption, **but** independent code inspection identified a **real keyboard-trap / hover focus-steal defect in `MegaMenu.tsx`**, a **nested dialog focus-restoration bug** (`SupportChatWidget` + `SupportHandoffDialog`), non-semantic `<div onClick>` items in `SearchModal.tsx`, missing `aria-invalid`/`aria-describedby` in `DeleteAccountModal.tsx`, string-only unit tests, and **unverified live browser + assistive technology**. |

> **Closeout Status:** Neither Group 4 nor Group 5 is closed. Group 6 has not been started.

---

## PART 1 — GROUP 5: DEPENDENCY SECURITY & THIRD-PARTY PRIVACY

### 1. Independently Reproduced `npm audit --omit=dev` (Production Dependencies)

Reproduced via `npm audit --omit=dev` (exit code `0` with `; exit 0`; **7 production vulnerabilities: 1 critical, 5 high, 1 moderate**; **14 total** including devDependencies). No packages were upgraded, removed, or reinstalled.

| Package (Installed) | Direct / Transitive | Severity & Advisory | Dependency Path | Reachability & Production Runtime Impact | Patched / Fix Path & Risk | Recommended Remediation |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `next@15.5.25` | Direct (`package.json`) | **Critical** (+ High/Moderate advisories: `GHSA-4jqv-mc3x-m676`, `GHSA-mcj8-r9mp-w47p`, `GHSA-2464-fhr4-w9xw`, `GHSA-p3m5-59mp-jv5r`, `GHSA-7qx7-33qx-rqx2`, `GHSA-f3mh-rxg3-f5g2`, `GHSA-pc58-hwjq-p385`) | `node_modules/next` | `next/image`, Server Actions (`'use server'`), and Edge Runtime (`runtime = 'edge'`) were **not found** in `src/`. On Vercel, managed edge/ISR differs from self-hosted SSG/ISR, **however** `/_next/image` is not disabled via `images: { unoptimized: true }` in `next.config.ts`. Critical direct runtime framework CVE remains a **closeout blocker**. | `npm audit fix` (non-breaking update within `next` / `16.x` check) | Upgrade `next` to patched release and re-run full build + regression suite (or obtain explicit owner risk acceptance if `/_next/image` is disabled and advisories verified non-applicable). |
| `postcss@8.4.31` | Transitive (nested under `next`) | **High** (`GHSA-qx2v-qp2m-jg93`, `GHSA-6g55-p6wh-862q`, `GHSA-fxqj-rqcc-2cmp`, `GHSA-r28c-9q8g-f849`) | `next > postcss` | **Build-time CSS compilation only.** Not exposed to untrusted CSS strings in production runtime. | `npm audit fix` (via `next` update) | Resolved alongside `next` upgrade. |
| `sharp@0.35.4` | Transitive / Optional (`next` image opt) | **High** (`GHSA-wq5f-xc86-pv6w`, `CVE-2026-96889` in `librsvg`) | `node_modules/sharp` | `next/image` is unused in `src/`, though `/_next/image` is not explicitly disabled in `next.config.ts`. | `npm audit fix` (`>=0.35.5`) | Upgrade `sharp` to `>=0.35.5` and/or set `images: { unoptimized: true }` if unused. |
| `image-size@1.2.1` | Transitive | **High** (`GHSA-5p2g-fcmc-qvqq`, `GHSA-w3rx-r6r6-pgpr` JXL/HEIF/ICNS DoS) | `pptxgenjs@4.0.1 > image-size` | `pptxgenjs` runs **client-side** in `src/lib/tools/pdfToPowerPoint.ts` generating slides from rendered PDF canvases (PNG/JPEG), not parsing untrusted server-side JXL/HEIF/ICNS uploads. | `npm audit fix --force` downgrades to `pptxgenjs@4.0.0` (breaking change risk) | Document risk acceptance or evaluate `pptxgenjs` upgrade when upstream patches `image-size`. |
| `nodemailer@10.1.0` | Direct (`package.json`) | **Moderate** (`GHSA-8c8m-p3m8-cjg8`, `GHSA-m943-m63m-w62w`, `GHSA-85x2-q946-cp5h` `addressparser` edge cases) | `node_modules/nodemailer` | **Active in production server runtime** (`src/lib/auth/email.ts`) for password reset & welcome emails. Mitigated partially because `to` receives single validated user email addresses, not untrusted raw header lists. | `npm audit fix --force` installs `nodemailer@10.6.1` (outside stated semver range) | Bump `nodemailer` range to `>=10.1.4` (`10.6.1`) in dedicated maintenance window. |
| `source-map-js@1.2.1` | Transitive | **High** (`GHSA-68fv-2mgg-jv7q` event-loop DoS) | `node_modules/source-map-js` | **Build-time CSS/tooling only.** Not exposed to untrusted source maps in production runtime. | `npm audit fix` | Upgrade during dependency maintenance window. |

### 2. Third-Party Data-Flow Audit

| Provider | Installed vs Activated | Build vs Runtime | Client vs Server | Actual Data Transmitted | Personal Info / User Instructions? | Consent Required? | Subprocessor Page Accuracy |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Monetag** (`al5sm.com`, `quge5.com`) | Activated only in `VERCEL_ENV === 'production'` | Runtime | Client (`MonetagZone.tsx`) | Ad tag script requests, browser UA, page URL, zone ID | Standard browser telemetry (no PDFs) | **Yes** (`hasConsentFor('advertising')` + Free plan + public route) | **Accurate** |
| **Telegram** (`api.telegram.org`, `telegram.org/js/telegram-web-app.js`) | Activated via env (`bot.ts`) & `/telegram-app` (`TelegramAppClient.tsx`) | Runtime | Server (Bot API) + Client (`/telegram-app` only) | Support ticket refs/messages; Mini App `initData` on `/telegram-app` | Yes (support inquiry text) | Functional / route-scoped | **Accurate** |
| **jsDelivr** (`cdn.jsdelivr.net`) | Activated on OCR tool use (`tesseract.js`) | Runtime | Client | HTTP GET for public `.traineddata.gz` weights | **No** (zero document bytes/text) | No (user-initiated OCR) | **Accurate** |
| **Google Fonts** (`Fraunces`, `Public_Sans`) | Activated (`next/font/google` in `layout.tsx`) | Build-time (self-hosted by `next/font`) / fallback CDN | Build / Client | Font CSS/woff2 | **No** | No | **Accurate** (corrected from `Inter / JetBrains Mono`) |
| **Gmail SMTP (`nodemailer`)** | Activated in `VERCEL_ENV === 'production'` (`src/lib/auth/email.ts`) | Runtime | Server | Recipient email, recovery code, welcome template | Yes (email address) | Functional / account action | **Accurate** |
| **Resend** | **Not installed & not active** | N/A | N/A | None | None | N/A | **Accurate** (explicitly marked inactive) |
| **NVIDIA API Catalog** (`integrate.api.nvidia.com/v1`) | Activated when `NVIDIA_API_KEY` set (`nvidiaAdapter.ts`) | Runtime | Server | Support chat prompts (`/api/ai/support-chat`, Telegram AI) **AND user-entered tool instructions** (`/api/ai/tool-planner`, `/api/ai/instruction-parser`) + page/unit counts | **YES — user-entered instructions & chat text reach NVIDIA** (PDF bytes, document text, filenames, and page images remain excluded) | Functional / user-initiated AI action | **INACCURATE / INCOMPLETE** — `subprocessors/page.tsx` & `THIRD_PARTY_NOTICES.md` state NVIDIA is used *only* for support chat and omit `/api/ai/tool-planner` and `/api/ai/instruction-parser`. Also `nvidiaAdapter.ts` notes trial-only terms requiring commercial agreement for production. |
| **Bybit / Aptos / TRON Grid / Polygon RPCs** | Activated on checkout/reconciliation | Runtime | Server | TXIDs, deposit queries, wallet/chain lookup | Payment TX metadata (no PDFs) | Functional / checkout | **Accurate** |
| **Supabase & Vercel** | Activated | Runtime | Client + Server | Auth/session, orders, consent proofs, support tickets, HTTP routing | Yes (account & billing metadata; zero PDFs) | Necessary / consent proofs | **Accurate** |
| **PDF.js & SheetJS (`xlsx`)** | Installed & active in browser tools | Runtime (Client bundle) | Client-only | **Zero external transmission** (local browser memory) | None transmitted externally | No | **Accurate** |

### 3. CSP Review (`src/lib/security/csp.ts` & `next.config.ts`)
- Applied globally via `next.config.ts` `headers()`.
- `https://telegram.org` was added explicitly to `script-src` (no wildcard `*.telegram.org`), which is **required** for `TelegramAppClient.tsx` (`https://telegram.org/js/telegram-web-app.js`).
- No unrestricted wildcards (`*`) or new `unsafe-eval` were introduced (`'unsafe-eval'` was already present for Next.js/WASM compatibility).
- `connect-src` restricts Supabase to validated HTTPS/WSS origins (`resolveSupabaseConnectOrigins`) plus explicit `quge5.com`, `al5sm.com`, and `cdn.jsdelivr.net`.

### 4. Asset Licensing Verification
- Verified on disk: `public/standard_fonts/LICENSE_FOXIT` (`BSD-3-Clause`, PDFium Authors 2014) and `public/standard_fonts/LICENSE_LIBERATION` (`SIL OFL 1.1`, Google Corp 2010 / Red Hat 2012).
- Verified `jszip@3.10.2` (`node_modules/jszip/LICENSE.markdown`): dual-licensed `MIT OR GPL-3.0-or-later`; `THIRD_PARTY_NOTICES.md` properly documents MIT election.
- Verified `xlsx@0.20.3` (`node_modules/xlsx/LICENSE`: `Apache-2.0`) and `pdfjs-dist@4.10.38` (`Apache-2.0`).
- **Unresolved Ownership / Trademark Rights:**
  - All 6 crypto/payment logo pairs in `public/images/crypto/` (`aptos`, `bybit`, `polygon`, `tron`, `usdc`, `usdt` `.png` & `.svg`) remain **`PENDING OWNER VERIFICATION`** with zero brand/trademark permission files on disk.
  - First-party brand assets (`public/images/docunexa-*.png`, `public/icon.svg`) likewise remain **`PENDING OWNER VERIFICATION`**.

---

## PART 2 — GROUP 4: ACCESSIBILITY AUDIT (WCAG 2.1 AA TARGET)

### 5. Global Document Structure
- `src/app/layout.tsx`: Includes visible-on-focus `Skip to main content` link (`href="#main-content"`) targeting `<div id="main-content" tabIndex={-1}>` without rendering a duplicate `<main>`.
- All 8 newly updated public pages (`page.tsx`, `about`, `contact`, `how-it-works`, `legal`, `security`, `support`, `tools`) + `LegalPageLayout` (`<main>` L134) + `ToolLayout` (`<main>` L55) render **one `<main>` landmark**.
- `Navbar.tsx` declares `<nav aria-label="Main navigation">`; `ToolLayout.tsx` declares `<nav aria-label="Breadcrumb">`.
- Minor heading note: `LegalPageLayout.tsx` L141 uses `<h3>` for the bottom contact card regardless of whether a legal page's last section ended on `<h2>`.

### 6. Dialog & Modal Accessibility (`src/lib/a11y/useAccessibleDialog.ts`)
- **Verified Strengths:** Captures `previousFocusRef` on open, focuses `initialFocusRef` or first visible enabled focusable control via `requestAnimationFrame`, traps `Tab` / `Shift+Tab`, excludes `[disabled]` / `[aria-hidden="true"]` / `display:none` / `visibility:hidden`, closes on `Escape` (unless `disableEscapeClose`), locks body scroll when `lockScroll=true`, and restores focus on cleanup.
- **Defects Found:**
  1. **Keyboard Trap & Hover Focus Steal in `MegaMenu.tsx` (WCAG 2.1.2 / 3.2.1):** `Navbar.tsx` L52 opens `MegaMenu` via `onMouseEnter={() => setIsMegaMenuOpen(true)}`. Because `MegaMenu.tsx` calls `useAccessibleDialog({ isOpen, onClose, lockScroll: false })`, hovering "Tools" moves keyboard focus into `MegaMenu` and **traps `Tab` inside `MegaMenu`**, preventing keyboard users from tabbing onward across the navbar without pressing `Escape`.
  2. **Nested Dialog Focus Restoration Conflict (`SupportChatWidget.tsx` + `SupportHandoffDialog.tsx`):** `SupportChatWidget` passes `isOpen: isOpen && !isHandoffOpen`. Opening `SupportHandoffDialog` toggles `SupportChatWidget`'s `isOpen` to `false` (triggering cleanup focus restoration to `FloatingSupportButton` while handoff mounts); closing `SupportHandoffDialog` toggles `SupportChatWidget`'s `isOpen` back to `true`, overwriting `SupportChatWidget`'s `previousFocusRef` with an internal button instead of `FloatingSupportButton`, breaking final focus restoration when the widget closes.
  3. **Non-Semantic Result Items in `SearchModal.tsx`:** Tool result rows (`SearchModal.tsx` L132) are `<div onClick={...}>` elements without `button`/`option` semantics or `tabIndex`, so they are not reachable via `Tab` or exposed as interactive controls to screen readers (only `ArrowUp`/`ArrowDown` + `Enter` from the search input).

### 7. Forms & User Journeys
- `LoginForm.tsx` & `SignupForm.tsx`: Explicit `<label htmlFor>`, `role="alert"` error banners, `aria-invalid`, `aria-describedby`, and `aria-busy={loading}` on submit buttons.
- `CookieConsentBanner.tsx`: Uses `useAccessibleDialog` for the Customize Preferences modal (`role="dialog"`, `aria-modal="true"`), labeled checkboxes, and `role="region"` for the floating banner.
- **Gap in `DeleteAccountModal.tsx`:** Uses `<label htmlFor>` and `role="alert"` (`L206`), **but** `#reauth-password`, `#reauth-totp`, and `#delete-confirm-text` lack `aria-invalid` and `aria-describedby` linking to the error banner, and the submit button lacks `aria-busy={loading}`.

### 8. Contrast, Imagery, Motion & Touch
- **CSS Token Check (`src/app/globals.css`):** Light and dark Ink-and-Paper tokens document high contrast (`--ink` 16.7:1 light / 14.1:1 dark on `--paper`; `--muted` 5.2:1 light / 6.9:1 dark; `--brand` 8.5:1 light / 7.7:1 dark; `--accent` 4.6:1 light / 5.5:1 dark), `:focus-visible` `2px solid rgb(var(--brand))`, and `@media (prefers-reduced-motion: reduce)`.
- **Visual Contrast Measurements:** **NOT VERIFIED** (no live browser rendering available to measure computed colors across all Tailwind utility classes and states).
- **`<img>` Audit:** All `<img>` tags in `src/` include `alt` attributes; `accessibility/page.tsx` was updated truthfully (`November 25, 2026`, explicitly disclaiming formal third-party screen-reader certification).

### 9. Browser & Assistive-Technology Verification
- **Live Chrome DevTools Verification:** **NOT VERIFIED** (previous attempt failed with `DevToolsActivePort` `ENOENT` at `C:\Users\yalew\AppData\Local\Google\Chrome\User Data\DevToolsActivePort`; no new dependencies installed).
- **Assistive Technology (NVDA, JAWS, VoiceOver):** **NOT PERFORMED**.

---

## PART 3 — TESTS & REGRESSION

### Test Quality Assessment
- `test/phase8-group4-accessibility.test.ts` (6 assertions): **Static source-string assertions only** (`fs.readFileSync`). Does **not** mount React components in a DOM or test live focus-trap, `Tab`/`Escape`, or nested dialog behavior.
- `test/phase8-group5-sdk-licensing.test.ts` (4 assertions): Tests 1–3 are **static source-string assertions**; Test 4 invokes `buildContentSecurityPolicy()` directly at runtime.

### Executed Commands & Results

| Command | Outcome | Exit Code |
| :--- | :--- | :---: |
| `npx tsx test/phase8-group4-accessibility.test.ts` | **PASS** (6/6 assertions) | `0` |
| `npx tsx test/phase8-group5-sdk-licensing.test.ts` | **PASS** (4/4 assertions) | `0` |
| `npx tsx test/phase8-group1-legal-canonical-harmony.test.ts` | **PASS** (9/9 assertions) | `0` |
| `npx tsx test/phase8-group2-cookie-consent.test.ts` | **PASS** (34/34 tests) | `0` |
| `npx tsx test/phase8-group3-account-deletion.test.ts` | **PASS** (25/25 tests) | `0` |
| `npm run typecheck` (`tsc --noEmit`) | **PASS** (0 errors) | `0` |

---

## Exact Blockers & Required Corrections

### Group 5 Blockers
1. **Critical Production CVE (`next@15.5.25`):** Patch `next` (and `sharp` / `postcss` / `nodemailer` where feasible) in an authorized dependency-upgrade pass, or disable `/_next/image` (`images: { unoptimized: true }`) and obtain explicit owner risk acceptance for any remaining non-reachable advisories.
2. **NVIDIA Subprocessor & Notice Correction:** Update `src/app/subprocessors/page.tsx` and `docs/THIRD_PARTY_NOTICES.md` to disclose that `/api/ai/tool-planner` and `/api/ai/instruction-parser` also transmit **user-entered natural-language instructions** (and structural page/unit integers) to NVIDIA API Catalog when remote AI assistance is enabled, and resolve the trial-vs-production commercial agreement requirement noted in `nvidiaAdapter.ts`.
3. **Crypto & Brand Asset Licensing:** Obtain written brand/trademark authorization for `public/images/crypto/{aptos,bybit,polygon,tron,usdc,usdt}.{png,svg}` or replace them with non-trademarked text/badges.

### Group 4 Blockers / Required Corrections
1. **Fix `MegaMenu.tsx` Keyboard Trap / Hover Focus Steal:** Replace `useAccessibleDialog` focus-trapping in `MegaMenu` with non-trapping menu/popover keyboard handling (open on click/Enter/Space without stealing focus on hover, close on `Escape` and focus-out).
2. **Fix Nested Dialog Focus Restoration (`SupportChatWidget` + `SupportHandoffDialog`):** Preserve `SupportChatWidget`'s original `FloatingSupportButton` trigger ref when `SupportHandoffDialog` opens/closes.
3. **Fix `SearchModal.tsx` & `DeleteAccountModal.tsx` Semantics:** Make `SearchModal` result items proper `<button>` / `role="option"` interactive elements, and add `aria-invalid`, `aria-describedby`, and `aria-busy` to `DeleteAccountModal`.
4. **Complete Live Browser & Assistive-Technology Verification:** Run live keyboard, contrast, and screen-reader (NVDA/VoiceOver) verification once Chrome DevTools / AT tooling is available.
