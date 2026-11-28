# DocuNexa 2.0 — Phase 8 Groups 4 & 5 Readiness and Implementation Plan
## Group 4 (WCAG 2.1 AA Accessibility) + Group 5 (Third-Party SDK, Dependency Privacy & Asset Licensing Audit)

**Document Date:** November 25, 2026  
**Prerequisite Status:** Phase 8 Groups 1, 2, and 3 formally closed (`Groups 2 & 3` with documented limitations).  
**Git Branch:** `feature/shared-support-ticket-system`  
**Git Commit (`HEAD`):** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Execution Status:** **PLANNING ONLY** — Zero Group 4/5 code changes, zero dependency upgrades/removals, zero Group 6 work.

---

## 1. Executive Summary & Prioritized High-Risk Findings

Combining **Group 4** and **Group 5** creates one coherent frontend + trust-supply-chain remediation batch:

- **Group 4 (Accessibility & WCAG 2.1 AA):** Establishes keyboard-only operability, skip-link & semantic `<main>` landmarks, consistent dialog focus traps & focus restoration across all 10+ modals/widgets, meaningful `alt` text, accessible form errors, contrast compliance (light/dark tokens), `prefers-reduced-motion`, and an accurate [accessibility/page.tsx](file:///c:/antigravity/PDF%20Unit%20Cutter/src/app/accessibility/page.tsx) statement (explicitly distinguishing automated checks from manual assistive-technology verification, with zero certification claims).
- **Group 5 (Third-Party SDK, Dependency Privacy & Asset Licensing):** Audits every npm dependency (`package.json`), external runtime endpoint (`quge5.com`, `telegram.org`, `cdn.jsdelivr.net`, Google Fonts `Fraunces`/`Public_Sans`, NVIDIA NIM, Aptos/Bybit/Resend/Supabase/Vercel), and every bundled font/SVG/PNG/icon asset—identifying unverified third-party crypto trademark logos (`public/images/crypto/*`) and `subprocessors/page.tsx` drift before any public launch.

### Highest-Priority Risks to Address First
1. **Unverified Third-Party Crypto Brand/Trademark Logos (`public/images/crypto/*.png` & `*.svg`):** `aptos`, `bybit`, `polygon`, `tron`, `usdc`, `usdt` currently reside in `public/images/crypto/` without documented license, brand-guideline authorization, or attribution files. *Do not assume an asset is licensed merely because it exists in the repository.*
2. **Subprocessor & CSP Accuracy Drift (`src/app/subprocessors/page.tsx` vs Runtime Code):** `subprocessors/page.tsx` currently states `"Inter / JetBrains Mono"` for Google Fonts while `src/app/layout.tsx` actually loads `Fraunces` and `Public_Sans` via `next/font/google`, and omits runtime integrations present in code (`NVIDIA NIM`, `Telegram Bot API` / `telegram.org/js/telegram-web-app.js`, and Monetag `quge5.com`).
3. **Missing Global Skip-to-Content Link & Semantic `<main>` Landmark (`src/app/layout.tsx`):** `RootLayout` currently wraps `{children}` in `<div className="flex-1">` rather than a `<main id="main-content">` landmark with a keyboard-focusable skip link.
4. **Inconsistent Modal Focus Management & Focus Restoration:** 10+ interactive dialog/drawer components (`DeleteAccountModal`, `CookieConsentBanner`, `BybitPaymentModal`, `SupportChatWidget`, `SupportHandoffDialog`, `SearchModal`, `CompletionModal`, `CutConfirmationModal`, `PdfPreviewModal`, `ProgressModal`, `MobileDrawer`, `MegaMenu`) require unified focus trapping, `Escape` handling, and trigger focus restoration on close.

---

## 2. Group 4 — Accessibility Improvements & WCAG 2.1 AA Audit Plan

### 2.1 Surface Inventory & Existing Patterns to Reuse
- **Existing Assets to Reuse:** `src/app/globals.css` (`:focus-visible` rules at L113 and `@media (prefers-reduced-motion)` at L119), `src/components/ui/BackToTop.tsx` & `Reveal.tsx` (`prefersReducedMotion` checks), `role="dialog"` / `aria-modal="true"` already present on `DeleteAccountModal.tsx`, `CookieConsentBanner.tsx`, `BybitPaymentModal.tsx`, `SupportChatWidget.tsx`, and `SupportHandoffDialog.tsx`, and existing [src/app/accessibility/page.tsx](file:///c:/antigravity/PDF%20Unit%20Cutter/src/app/accessibility/page.tsx).
- **Target Audit Surfaces & Likely Files:**
  1. **Main Navigation & Footer:** `src/app/layout.tsx`, `src/components/layout/Navbar.tsx`, `NavbarAuthControls.tsx`, `MegaMenu.tsx`, `MobileDrawer.tsx`, `Footer.tsx`, `src/components/common/SearchModal.tsx`, `ThemeToggle.tsx`.
  2. **Auth & Account Flows:** `src/app/login/LoginForm.tsx`, `src/app/signup/` (`SignupForm`), `src/app/account/AccountView.tsx`, `src/components/account/DeleteAccountModal.tsx`.
  3. **Consent & Privacy UI:** `src/components/legal/CookieConsentBanner.tsx`, `CookiePreferencesButton.tsx`, `LegalPageLayout.tsx`.
  4. **Payments & Plan Selection:** `src/app/choose-plan/` (`PlanSelector`), `src/components/payments/BybitPaymentModal.tsx`, `QrCode.tsx`.
  5. **PDF Tools & Document Preview:** `src/components/common/PdfDropzone.tsx`, `PdfThumbnailGrid.tsx`, `ProcessingProgress.tsx`, `ResultPanel.tsx`, `src/components/pdf/` (`PdfWorkspace`, `PdfWorkspaceToolbar`, `PdfPageViewer`, `PdfThumbnailRail`, `PdfOverlayLayer`), `src/components/CompletionModal.tsx`, `CutConfirmationModal.tsx`, `PdfPreviewModal.tsx`, `ProgressModal.tsx`, `InstructionBar.tsx`, `src/components/tools/ToolLayout.tsx`, `ToolInstructionBar.tsx`.
  6. **Admin & Support Interfaces:** `src/components/admin/AdminNav.tsx`, `LockedAccountsConsole.tsx`, `src/app/admin/**`, `src/components/support/` (`SupportChatWidget`, `SupportChatInput`, `SupportHandoffDialog`, `FloatingSupportButton`).

### 2.2 Planned Group 4 Engineering Controls
- **Semantic Landmarks & Headings:** Add skip-to-content link (`<a href="#main-content" className="sr-only focus:not-sr-only ...">Skip to main content</a>`), `<main id="main-content">` landmark, single `<h1>` per page with strict heading hierarchy (`h1` -> `h2` -> `h3` without skipped levels).
- **Unified Accessible Dialog Hook/Helper:** Extract a shared focus-management helper (trap `Tab`/`Shift+Tab` inside open dialogs, close on `Escape`, set initial focus, restore focus to trigger element on close) reused across all modals, drawers, and `MegaMenu`.
- **Forms, Labels, Errors & Live Announcements:** Ensure explicit `<label htmlFor>` associations, `aria-describedby` error linking, `aria-invalid="true"` on invalid fields, and `aria-live="polite"` / `role="status"` announcements for upload progress, payment polling, AI plan parsing, and consent updates.
- **Images, Icons & Contrast:** Meaningful `alt` on informative `<img>` elements (QR codes, MFA enrollment QR in `admin/security/page.tsx`, Telegram images) and `aria-hidden="true"` on decorative Lucide icons; verify WCAG 2.1 AA contrast (`>= 4.5:1` normal text, `>= 3:1` large text & UI borders/focus indicators) in both light and dark themes (`globals.css`).
- **Reduced Motion & Responsive Touch Targets:** Respect `prefers-reduced-motion: reduce` globally for scroll progress, reveal animations, and modal transitions; ensure interactive controls meet `>= 44x44px` (`24x24px` minimum with spacing) target guidance on mobile without horizontal overflow at `320px`–`375px`.

### 2.3 Critical User Journeys & Measurable Acceptance Criteria (WCAG 2.1 AA)
| Critical User Journey | Measurable Acceptance Criteria |
| :--- | :--- |
| **1. Homepage -> Tool Discovery -> PDF Processing & Download** | Skip link reaches `#main-content` in 1 `Tab`; `Navbar`/`MegaMenu`/`SearchModal`/`MobileDrawer` open, navigate, and close via keyboard (`Tab`, `Enter`, `Escape`) with focus restoration; `PdfDropzone` operable via keyboard; progress/completion modals announce status via `aria-live` and trap focus cleanly. |
| **2. Cookie Consent Banner & Preferences Customization** | Keyboard user tabs into `CookieConsentBanner`, toggles analytics/advertising switches (`aria-checked` / labeled checkboxes), saves or rejects, and focus returns predictably without trap leakage. |
| **3. Login / Signup / Account / MFA / Account Deletion** | Every input has programmatic `<label>`, error states bind `aria-describedby` + `aria-invalid`, and `DeleteAccountModal` traps focus, announces validation/MFA errors, and restores focus on cancel. |
| **4. Plan Selection & Payment Modal** | Plan cards, network tabs, copy-address buttons, QR `alt` text, and TXID submission work via keyboard; copy feedback and polling states announce via `aria-live="polite"`. |
| **5. Support Chat & Legal Hub** | `SupportChatWidget` & `SupportHandoffDialog` trap focus when open, announce new replies politely, and restore focus to `FloatingSupportButton` on close. |

*Verification Distinction:* Automated static/axe/DOM checks validate structure, ARIA attributes, contrast ratios, and focus-trap unit logic, **but do not constitute full WCAG 2.1 AA certification**. Final Group 4 acceptance requires manual keyboard-only walkthrough + screen-reader testing (NVDA/VoiceOver) and explicit documentation of any remaining canvas/OCR limitations in [src/app/accessibility/page.tsx](file:///c:/antigravity/PDF%20Unit%20Cutter/src/app/accessibility/page.tsx).

---

## 3. Group 5 — Third-Party SDK, Dependency Privacy & Asset Licensing Audit Plan

### 3.1 Third-Party Data-Flow & Consent Audit Scope
Inspect all client-side and server-side network destinations, SDK initializations, and telemetry paths:
- **Advertising (`MonetagZone`, `MonetagMainZone` -> `quge5.com/88/tag.min.js`, `MonetagServiceWorkerCleanup`):** Verify strict pre-consent blocking (`advertising === false` default-deny and ad-free plan suppression); audit what browser metadata (`User-Agent`, cookies, zone ID) Monetag receives when consented.
- **Analytics (`AnalyticsTracker` -> `/api/analytics/track`):** First-party only; verify `POST /api/analytics/track` rejects without server-verified active `analytics: true` consent token; confirm daily salted visitor hashing (`ANALYTICS_SALT`) with zero raw IP persistence.
- **Fonts (`next/font/google` in `src/app/layout.tsx`):** Loads `Fraunces` and `Public_Sans` (Next.js self-hosts at build time vs external `fonts.googleapis.com` CSP check — reconcile `src/lib/security/csp.ts` and `subprocessors/page.tsx` to match actual runtime!).
- **OCR (`tesseract.js` -> `cdn.jsdelivr.net`):** Verify downloads only language `traineddata` weights on user-triggered OCR tools (never on homepage/default load, zero document bytes sent).
- **Telegram Mini App (`src/app/telegram-app/TelegramAppClient.tsx` -> `https://telegram.org/js/telegram-web-app.js`):** Confirm loaded *only* on `/telegram-app` route (isolated from main web PDF workspace).
- **Server-Side Subprocessors (AI, Email, Payments, Auth/DB):** NVIDIA NIM (`integrate.api.nvidia.com` — zero PDF document content invariant), Telegram Bot API (`api.telegram.org`), Bybit API, Aptos Mainnet RPC/GraphQL, Resend/SMTP (`nodemailer`), Supabase, Vercel. Reconcile `src/app/subprocessors/page.tsx` and `src/app/privacy-policy/page.tsx` so every active runtime destination is accurately disclosed.
- **Dependency Maintenance & Security Check:** Run read-only `npm audit --omit=dev` (and full `npm audit`) during Group 5 execution to document CVEs and maintenance risks before deciding any targeted patch (without modifying dependencies during this planning phase).

### 3.2 Initial Asset & Dependency License Inventory (Observed in Repository)

| Asset / Dependency | Source | License | Evidence Location | Attribution Requirements | Verification Status | Required Action |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| **`next`, `react`, `react-dom`** | npm (`package.json`) | MIT | `node_modules/*/LICENSE` | Standard MIT copyright/notice retention in distributions | **UNVERIFIED IN LOCKFILE** (runtime standard MIT) | Verify exact `package-lock.json` versions & `npm audit` during Group 5 execution |
| **`@supabase/ssr`, `@supabase/supabase-js`** | npm (`package.json`) | MIT | `node_modules/@supabase/*/LICENSE` | Standard MIT notice | **UNVERIFIED** | Verify license file & audit CVEs in Group 5 |
| **`lucide-react`** | npm (`package.json`) | ISC | `node_modules/lucide-react/LICENSE` | ISC notice in source/bundle | **UNVERIFIED** | Confirm ISC license file & icon provenance |
| **`pdf-lib`, `@pdfsmaller/pdf-decrypt`, `@pdfsmaller/pdf-encrypt`** | npm (`package.json`) | MIT (verify `@pdfsmaller/*`) | `node_modules/*/LICENSE` | Standard notice per package | **UNVERIFIED** | Inspect `@pdfsmaller/*` `LICENSE` files explicitly |
| **`pdfjs-dist` (`public/pdf.worker.min.mjs`, `public/cmaps/*.bcmap`)** | npm (`pdfjs-dist` copied via `scripts/copy-pdf-assets.js`) | Apache-2.0 | `node_modules/pdfjs-dist/LICENSE` | Retain Apache-2.0 notice & `NOTICE` if applicable | **PARTIALLY VERIFIED** | Confirm `LICENSE` / `NOTICE` preservation for redistributed worker & cmaps |
| **`Foxit*.pfb` (`public/standard_fonts/`)** | Bundled via `pdfjs-dist` | BSD-3-Clause (PDFium Authors) | `public/standard_fonts/LICENSE_FOXIT` | Retain copyright notice & disclaimer in redistribution | **VERIFIED ON DISK** | Ensure `LICENSE_FOXIT` notice is preserved/disclosed |
| **`LiberationSans-*.ttf` (`public/standard_fonts/`)** | Bundled via `pdfjs-dist` | SIL Open Font License 1.1 | `public/standard_fonts/LICENSE_LIBERATION` | Retain OFL license & reserved font name rules | **VERIFIED ON DISK** | Ensure `LICENSE_LIBERATION` is preserved/disclosed |
| **`xlsx` (`0.20.3` from `cdn.sheetjs.com`)** | SheetJS CDN tarball (`package.json`) | Apache-2.0 | `node_modules/xlsx/LICENSE` | Apache-2.0 notice retention | **VERIFIED ON DISK** | Verify tarball integrity (`package-lock.json` SHA) & CVE status |
| **`tesseract.js`, `docx`, `jszip`, `mammoth`, `pptxgenjs`, `qrcode`, `nodemailer`** | npm (`package.json`) | MIT / Apache-2.0 / BSD (verify each) | `node_modules/*/LICENSE` | Retain copyright/license notices | **UNVERIFIED** | Inspect each `LICENSE` file & `tesseract.js` CDN worker/traineddata license |
| **`Fraunces`, `Public_Sans` (`next/font/google`)** | Google Fonts (`layout.tsx`) | SIL OFL 1.1 (verify) | `src/app/layout.tsx` L3, L18–28 | OFL 1.1 notice; verify `subprocessors/page.tsx` accuracy | **MISALIGNED IN DOCS** | Update `subprocessors/page.tsx` (`Fraunces`/`Public_Sans`, not `Inter`/`JetBrains Mono`) & verify self-hosted `next/font` behavior |
| **`public/images/docunexa-*`, `public/icon.svg`, `apple-icon.png`, `favicon*`** | Project repository (`public/`) | First-party / Unknown provenance | `public/images/docunexa-*` | First-party copyright or generator terms | **UNVERIFIED** | Document first-party authorship / tool provenance in `THIRD_PARTY_NOTICES.md` |
| **`public/images/crypto/{aptos,bybit,polygon,tron,usdc,usdt}.{png,svg}`** | Third-party brand marks (`public/images/crypto/`) | **Proprietary Trademarks / Unverified** | `public/images/crypto/*` | Brand usage guidelines & trademark permissions | **HIGH RISK — UNVERIFIED** | Verify brand guidelines/permissions or replace with clean text badges / verified-permitted icons |

---

## 4. Combined Groups 4 & 5 Execution Strategy

### 4.1 Recommended Implementation Sequence
1. **Stage A — High-Risk Asset & Subprocessor Reconciliation (Group 5 First-Pass):**
   - Inspect all `node_modules/*/LICENSE` files, `package-lock.json`, and `npm audit` output.
   - Resolve `public/images/crypto/*` trademark/licensing status (verify official brand permissions or replace with compliant text/SVG treatment).
   - Reconcile `src/app/subprocessors/page.tsx`, `src/lib/security/csp.ts`, `src/app/copyright-policy/page.tsx`, and create `THIRD_PARTY_NOTICES.md` (with zero invented corporate data).
2. **Stage B — Global Landmarks, Focus & Modal Infrastructure (Group 4 Foundation):**
   - Add skip-to-content link & `<main id="main-content">` in `src/app/layout.tsx`.
   - Build shared accessible dialog focus-trap/Escape/restore hook and apply to all 10+ modals, drawers, and `MegaMenu`.
3. **Stage C — Forms, Contrast, Alt Text & Tool Workspace Polish (Group 4 Surface Pass):**
   - Audit and fix labels, `aria-describedby`, `aria-invalid`, `aria-live`, `alt` text, light/dark contrast tokens (`globals.css`), touch targets, and `prefers-reduced-motion`.
   - Update `src/app/accessibility/page.tsx` truthfully (distinguishing automated vs manual AT verification; zero certification claim).
4. **Stage D — Automated Regression, Static Privacy/License Checks & Live Browser + Assistive Tech Verification:**
   - Run automated accessibility/license/trust/typecheck test suites (`npx tsx test/phase8-group4-accessibility.test.ts`, `test/phase8-group5-sdk-licensing.test.ts`, `test/phase8-group1...`, `test/trust-legal-audit.test.ts`, `npm run typecheck`).
   - Run live browser walkthrough (including keyboard-only navigation, reduced-motion, pre-consent zero-network check for Monetag/Analytics, and screen-reader smoke check), then submit for **Independent Security & Compliance Audit** before closing Groups 4 & 5.

### 4.2 Known Limitations & Owner Decisions Required Before/During Implementation
1. **Crypto Brand Logos (`public/images/crypto/*`):** Owner decision required if any logo lacks clear trademark/brand-kit permission: keep with documented compliance vs replace with clean accessible text/network badges.
2. **npm Vulnerability Remediation Policy:** If `npm audit` surfaces moderate/high transitive vulnerabilities in `xlsx` / `pdfjs-dist` / `nodemailer` / `next`, owner approval is required before upgrading or replacing packages.
3. **Manual Assistive-Technology Sign-Off:** Decide whether internal NVDA/VoiceOver + keyboard sign-off suffices for `PASS WITH LIMITATIONS` or if external accessibility QA is required before production launch.
4. **Deferred Gate:** Group 6 (Official Payment Receipts & Authenticity) remains unstarted until Groups 4 & 5 close.
