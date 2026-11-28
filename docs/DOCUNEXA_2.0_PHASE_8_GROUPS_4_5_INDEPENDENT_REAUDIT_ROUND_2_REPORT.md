# DocuNexa 2.0 — Phase 8 Groups 4 + 5 Independent Re-Audit Report (Round 2)

**Audit Date:** November 25, 2026  
**Audit Mode:** Strictly Read-Only Independent Re-Audit  
**Git Branch:** `feature/shared-support-ticket-system`  
**Git Commit (`HEAD`):** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  

---

## Executive Verdicts

| Group | Scope | Round 2 Verdict | Readiness for Formal Closeout |
| :--- | :--- | :---: | :--- |
| **Group 4** | Accessibility Improvements (WCAG 2.1 AA Target) | **PASS WITH LIMITATIONS** | **Not ready for formal closeout** — all Round 1 code defects (`MegaMenu` focus trap/hover steal, nested `SupportChatWidget`/`SupportHandoffDialog` focus restoration, `SearchModal` native `<button>` items, `DeleteAccountModal` `aria-invalid`/`aria-describedby`/`aria-busy`) are resolved in source, **but** live Chrome DevTools browser verification, rendered color-contrast measurements, and manual assistive-technology testing (NVDA, JAWS, VoiceOver) remain **NOT VERIFIED**. |
| **Group 5** | Dependency Security, Third-Party Privacy & Asset Licensing | **PASS WITH LIMITATIONS** | **Not ready for formal closeout** — all safely patchable production vulnerabilities (`next@15.5.29`, `sharp@0.35.5`, `nodemailer@10.6.1`, `source-map-js@1.2.4`; `0` critical) and NVIDIA data-flow disclosures are resolved, **but** closure is blocked by unresolved owner decisions: (1) 6 third-party crypto logo pairs & first-party brand assets remain `PENDING OWNER VERIFICATION`, and (2) NVIDIA production commercial agreement is unresolved (`integrate.api.nvidia.com` prohibited in production). |

> **Closeout Status:** Neither Group 4 nor Group 5 is closed. Group 6 remains unstarted.

---

## Audit A — Dependency Security (Independently Reproduced)

### 1. Installed & Locked Version Verification (`package-lock.json` & `node_modules`)
Verified directly against `package-lock.json` and `node_modules/<pkg>/package.json`:
- `next`: `lock=15.5.29 | installed=15.5.29` (prior critical advisories `GHSA-4jqv-mc3x-m676`, `GHSA-mcj8-r9mp-w47p`, `GHSA-2464-fhr4-w9xw`, `GHSA-p3m5-59mp-jv5r`, `GHSA-7qx7-33qx-rqx2`, `GHSA-f3mh-rxg3-f5g2`, `GHSA-pc58-hwjq-p385` **resolved**)
- `sharp`: `lock=0.35.5 | installed=0.35.5` (`CVE-2026-96889` / `GHSA-wq5f-xc86-pv6w` **resolved**)
- `nodemailer`: `lock=10.6.1 | installed=10.6.1` (`GHSA-8c8m-p3m8-cjg8`, `GHSA-m943-m63m-w62w`, `GHSA-85x2-q946-cp5h` **resolved**)
- `source-map-js`: `lock=1.2.4 | installed=1.2.4` (`GHSA-68fv-2mgg-jv7q` **resolved**)
- `@electric-sql/pglite`: `lock=0.6.0 | installed=0.6.0` (restored in `devDependencies`; `npm run typecheck` errors resolved)

### 2. Remaining Production Advisories (`npm audit --omit=dev`: `4` total — `0` critical, `3` high, `1` moderate)

| GHSA / Advisory | Package & Installed Version | Dependency Path | Severity & Class | Vulnerable Functionality & Actual Reachability in DocuNexa | Available Patched Version / Safe Update? | Mitigation & Residual Risk |
| :--- | :--- | :--- | :---: | :--- | :--- | :--- |
| `GHSA-5p2g-fcmc-qvqq`, `GHSA-w3rx-r6r6-pgpr` | `image-size@1.2.1` (propagates High to `pptxgenjs@4.0.1`) | `pptxgenjs@4.0.1 > image-size@1.2.1` | **High** (Production bundle) | Infinite-loop DoS in `image-size` **JXL, HEIF, and ICNS** parsers. Inspected `src/lib/tools/pdfToPowerPoint.ts` (L65–80): `pptxgenjs` runs **strictly client-side** (`typeof document !== 'undefined'`), passing `canvas.toDataURL('image/jpeg', 0.88)` from PDF.js renders into `slide.addImage()`. No server-side `pptxgenjs` execution and no JXL/HEIF/ICNS inputs reach `image-size`. | `npm audit fix --force` downgrades to `pptxgenjs@4.0.0` (breaking change). **No safe compatible upgrade exists.** | **Residual Risk: Low** in current `pdfToPowerPoint.ts` flow; monitor `pptxgenjs` for upstream `image-size` bump and avoid passing untrusted raw image formats to `pptxgenjs`. |
| `GHSA-qx2v-qp2m-jg93`, `GHSA-6g55-p6wh-862q`, `GHSA-fxqj-rqcc-2cmp`, `GHSA-r28c-9q8g-f849` | `postcss@8.4.31` (propagates Moderate to `next@15.5.29`) | `next@15.5.29 > postcss@8.4.31` | **High** (`postcss`) / **Moderate** (`next`) (Production dependency tree) | CSS `</style>` stringify XSS and `sourceMappingURL` `.map` file disclosure when parsing untrusted CSS. In Next.js `15.5.29`, `next/node_modules/postcss` is invoked during **build-time** CSS compilation of first-party stylesheets (`globals.css` / Tailwind), not at runtime on user-supplied CSS. Top-level `postcss` is `8.5.28`. | `npm audit fix --force` installs `next@16.4.6` (**major breaking upgrade**). Next.js 16 would require validating `react@19` / `eslint-config-next@15` / `middleware.ts` / webpack+turbopack config compatibility and is out of scope. | **Residual Risk: Low** because untrusted CSS is never compiled by Next's internal `postcss` at runtime; schedule Next.js 16 evaluation as a dedicated future milestone. |

### 3. Remaining Development-Only Advisories (`npm audit`: `11` total — adds `7` dev-only moderate findings)
- `GHSA-g3hv-75wg-m249`: `minimatch` (`7.0.0 - 11.0.0`, Moderate) under `@typescript-eslint/typescript-estree` (`parser`, `type-utils`, `utils`, `eslint-plugin` — 5 rollup entries). Dev-time ESLint glob matching only; excluded from production bundle (`--omit=dev`).
- `GHSA-rj75-hqrm-r3gf`: `postcss-selector-parser` (`<6.1.5`, Moderate). Dev/build CSS selector parsing only; excluded from production bundle (`--omit=dev`).

---

## Audit B — Group 4 Accessibility Verification (Independent Code Inspection)

- **MegaMenu (`src/components/layout/Navbar.tsx`, `src/components/layout/MegaMenu.tsx`):**
  - `MegaMenu` no longer uses `useAccessibleDialog`, `role="dialog"`, or `role="menu"`.
  - Trigger is `<button ref={toolsTriggerRef} type="button" aria-expanded={isMegaMenuOpen} aria-controls="tools-mega-menu">`.
  - Hover (`onMouseEnter` on trigger wrapper, `onMouseLeave` on `<header>`) opens/closes visually without moving keyboard focus or creating a trap.
  - `Escape` closes the panel and restores focus to `toolsTriggerRef.current` **only** if `menuRef.current.contains(document.activeElement)`.
  - *Observed DOM-order nuance (non-blocking):* `<MegaMenu>` is rendered at the end of `<header>` (line 178 of `Navbar.tsx`), after the other navbar links and right-side utility buttons, so keyboard `Tab` after pressing `Enter` on `Tools` traverses the remaining header controls before entering `MegaMenu`.
- **Support Chat / Handoff Nested Dialog (`SupportChatWidget.tsx`, `SupportHandoffDialog.tsx`, `useAccessibleDialog.ts`):**
  - Opening `SupportChatWidget` captures `FloatingSupportButton` in `previousFocusRef`.
  - Opening `SupportHandoffDialog` sets `isSuspended: true` on `SupportChatWidget` without unmounting or triggering `isOpen` cleanup, preserving `previousFocusRef` (`FloatingSupportButton`) while `SupportHandoffDialog` captures the internal chat trigger and traps focus.
  - Closing `SupportHandoffDialog` restores focus inside `SupportChatWidget`; closing `SupportChatWidget` restores focus to `FloatingSupportButton`.
  - *Note:* `SupportChatWidget.tsx` L64–72 retains a legacy `window.addEventListener('keydown', ...)` `Escape` handler alongside `useAccessibleDialog`'s capture-phase `Escape` handler (`stopPropagation()`), which causes no functional conflict.
- **Search Modal (`src/components/common/SearchModal.tsx`):**
  - Result items are native `<button type="button">` elements supporting `Tab`, `Enter`/`Space`, and `ArrowUp`/`ArrowDown` selection without partial `listbox`/`option` roles; modal focus trap and `Escape` restoration are wired via `useAccessibleDialog`.
- **Delete Account Modal (`src/components/account/DeleteAccountModal.tsx`):**
  - `#delete-account-error` declares `role="alert"` and `aria-live="assertive"`; `#reauth-password`, `#reauth-totp`, and `#delete-confirm-text` bind `aria-invalid` and `aria-describedby`; `<form>` and submit button declare `aria-busy={loading}`.
- **Global Accessibility:**
  - `src/app/layout.tsx` provides visible-on-focus skip link (`href="#main-content"`) -> `#main-content` (`tabIndex={-1}`) with no duplicate `<main>`.
  - `src/app/globals.css` defines `:focus-visible` (`2px solid rgb(var(--brand))`), `@media (prefers-reduced-motion: reduce)`, and light/dark Ink-and-Paper tokens.
  - **Unverified Surfaces:** Live browser interaction, responsive touch-target geometry, rendered color contrast measurements, and manual screen-reader testing (NVDA, JAWS, VoiceOver) were **NOT VERIFIED / NOT PERFORMED** (`DevToolsActivePort` unavailable).

---

## Audit C — Third-Party Privacy & Asset Licensing

- **NVIDIA API Catalog:** `src/app/subprocessors/page.tsx` and `docs/THIRD_PARTY_NOTICES.md` now accurately disclose `/api/ai/support-chat`, Telegram AI, `/api/ai/tool-planner`, and `/api/ai/instruction-parser` (transmitting user-entered natural-language instructions and minimal structural integers such as page/unit counts when enabled), while confirming zero PDF bytes, extracted document text, filenames, or page images leave the browser. `nvidiaAdapter.ts` permanently prohibits `integrate.api.nvidia.com` in production pending a commercial enterprise agreement.
- **Other Integrations:** `nodemailer@10.6.1` (Gmail SMTP, production-gated), `Telegram` (`api.telegram.org` + `telegram.org/js/telegram-web-app.js` on `/telegram-app` only, explicit CSP origin), `Monetag` (consent-gated + plan/route/env gated), `/api/analytics/track` (first-party, consent-token gated), `jsDelivr` (OCR `.traineddata.gz` only), `Google Fonts` (`Fraunces` & `Public Sans`), `PDF.js` (`Apache-2.0`), `SheetJS xlsx` (`Apache-2.0`), `jszip` (`MIT` elected from `MIT OR GPL-3.0-or-later`), `Foxit` (`BSD-3-Clause`), and `Liberation` (`SIL OFL 1.1`) are accurately documented.
- **Unresolved Asset Ownership (`PENDING OWNER VERIFICATION`):** All 6 crypto logo pairs in `public/images/crypto/` (`aptos`, `bybit`, `polygon`, `tron`, `usdc`, `usdt`) and first-party brand assets (`docunexa-*`, `icon.svg`) remain `PENDING OWNER VERIFICATION` with no permission files on disk.

---

## Audit D — Independent Verification Results

| Check | Command | Outcome | Exit Code | Verification Type |
| :--- | :--- | :---: | :---: | :--- |
| Group 1 Legal | `npx tsx test/phase8-group1-legal-canonical-harmony.test.ts` | **PASS** (9/9) | `0` | Automated |
| Group 2 Consent | `npx tsx test/phase8-group2-cookie-consent.test.ts` | **PASS** (34/34) | `0` | Automated |
| Group 3 Deletion | `npx tsx test/phase8-group3-account-deletion.test.ts` | **PASS** (25/25) | `0` | Automated |
| Group 4 A11y | `npx tsx test/phase8-group4-accessibility.test.ts` | **PASS** (6/6) | `0` | Automated (static source assertions only) |
| Group 5 SDK/License | `npx tsx test/phase8-group5-sdk-licensing.test.ts` | **PASS** (4/4) | `0` | Automated (3 static + 1 CSP runtime) |
| Trust & Legal | `npx tsx test/trust-legal-audit.test.ts` | **PASS** (77/77) | `0` | Automated |
| TypeScript Check | `npm run typecheck` | **PASS** (0 errors) | `0` | Automated |
| Production Build | `npm run build` (`next build` 15.5.29) | **PASS** (73 static pages + API routes) | `0` | Automated |
| Prod `npm audit` | `npm audit --omit=dev` | **4 vulns** (0 crit, 3 high, 1 mod) | `1` | Automated |
| Full `npm audit` | `npm audit` | **11 vulns** (0 crit, 3 high, 8 mod) | `1` | Automated |
| Live Browser & AT | Chrome DevTools / NVDA / JAWS / VoiceOver | **NOT VERIFIED / NOT PERFORMED** | N/A | Manual / Browser |

---

## Blockers to Formal Closeout
1. **Group 5 Owner Decisions:** Written brand/trademark authorization (or replacement) for `public/images/crypto/*` + ownership confirmation for `docunexa-*` / `icon.svg`; NVIDIA commercial enterprise agreement prior to production AI enablement.
2. **Group 4 Live Verification:** Live browser keyboard/DOM verification (`MegaMenu`, nested Support Chat/Handoff, `SearchModal`, `DeleteAccountModal`, visual contrast) and manual assistive-technology verification (NVDA/VoiceOver).
3. **Final Recommendation:** Technical code/dependency remediations for Round 2 are complete and verified (`PASS WITH LIMITATIONS`), **not ready for formal closeout** until the owner licensing/commercial decisions and live browser/AT checks above are resolved.
