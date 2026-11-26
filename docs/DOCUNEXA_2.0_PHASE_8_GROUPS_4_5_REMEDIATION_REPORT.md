# DocuNexa 2.0 — Phase 8 Groups 4 + 5 Targeted Remediation Report

**Remediation Date:** November 25, 2026  
**Branch:** `feature/shared-support-ticket-system`  
**Base Commit (`HEAD`):** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Audit Reference:** [`docs/DOCUNEXA_2.0_PHASE_8_GROUPS_4_5_INDEPENDENT_VERIFICATION_REPORT.md`](file:///c:/antigravity/PDF%20Unit%20Cutter/docs/DOCUNEXA_2.0_PHASE_8_GROUPS_4_5_INDEPENDENT_VERIFICATION_REPORT.md)  
**Status:** **REMEDIATION COMPLETE — PENDING INDEPENDENT RE-AUDIT (GROUPS 4 & 5 REMAIN OPEN / NOT CLOSED)**

---

## 1. Exact Files Changed

### Dependency & Lockfile
- [`package.json`](file:///c:/antigravity/PDF%20Unit%20Cutter/package.json) — updated direct `"next"` dependency from `"^15.1.7"` (resolved `15.5.25`) to `"^15.5.29"` (resolved `15.5.29`).
- [`package-lock.json`](file:///c:/antigravity/PDF%20Unit%20Cutter/package-lock.json) — locked `next@15.5.29` and resolved `sharp@0.35.5` (also pruned 1 untracked/unlisted package, `@electric-sql/pglite`, which was not listed in `package.json`).

### Group 5 Disclosures & Notices
- [`src/app/subprocessors/page.tsx`](file:///c:/antigravity/PDF%20Unit%20Cutter/src/app/subprocessors/page.tsx) — updated NVIDIA API Catalog disclosure to document `/api/ai/tool-planner` and `/api/ai/instruction-parser` (user-entered natural-language instructions + minimal structural metadata such as page/unit counts) alongside `/api/ai/support-chat` and Telegram AI, while preserving zero PDF/document text/filename/image transmission and noting the commercial agreement requirement.
- [`docs/THIRD_PARTY_NOTICES.md`](file:///c:/antigravity/PDF%20Unit%20Cutter/docs/THIRD_PARTY_NOTICES.md) — updated `next@15.5.29`, Section 3 Owner Verification Checklist (all 6 crypto logo pairs + first-party brand assets retained as `PENDING OWNER VERIFICATION`), Section 4 NVIDIA data-flow & kill-switch/disabled-by-default distinction, and Section 5 post-remediation `npm audit` snapshot.

### Group 4 Accessibility Fixes
- [`src/lib/a11y/useAccessibleDialog.ts`](file:///c:/antigravity/PDF%20Unit%20Cutter/src/lib/a11y/useAccessibleDialog.ts) — added `isSuspended?: boolean` so a parent modal (`SupportChatWidget`) suspends key handling without unmounting/losing its `previousFocusRef` or yanking focus when a nested child dialog (`SupportHandoffDialog`) opens.
- [`src/components/layout/MegaMenu.tsx`](file:///c:/antigravity/PDF%20Unit%20Cutter/src/components/layout/MegaMenu.tsx) — removed `useAccessibleDialog` modal focus trap and `role="dialog"` / `role="menu"`; implemented a non-trapping navigation disclosure (`id="tools-mega-menu"`, `Escape` closes and restores focus to `triggerRef` **only** when focus was inside the menu, `onBlur` closes when focus leaves both trigger and menu, pointer hover does not move keyboard focus).
- [`src/components/layout/Navbar.tsx`](file:///c:/antigravity/PDF%20Unit%20Cutter/src/components/layout/Navbar.tsx) — wired `toolsTriggerRef`, `aria-controls="tools-mega-menu"`, `aria-expanded={isMegaMenuOpen}`, removed `aria-haspopup="true"`, and moved `onMouseLeave` to `<header>` so hovering between trigger and panel stays open without trapping focus.
- [`src/components/support/SupportChatWidget.tsx`](file:///c:/antigravity/PDF%20Unit%20Cutter/src/components/support/SupportChatWidget.tsx) — changed `useAccessibleDialog` call from `isOpen: isOpen && !isHandoffOpen` to `isOpen` + `isSuspended: isHandoffOpen`.
- [`src/components/common/SearchModal.tsx`](file:///c:/antigravity/PDF%20Unit%20Cutter/src/components/common/SearchModal.tsx) — replaced clickable `<div onClick>` search result rows with native `<button type="button">` controls for full keyboard focusability, accessible names, and `Enter`/`Space` activation (without partial `listbox`/`option` roles).
- [`src/components/account/DeleteAccountModal.tsx`](file:///c:/antigravity/PDF%20Unit%20Cutter/src/components/account/DeleteAccountModal.tsx) — added `id="delete-account-error"` + `aria-live="assertive"` on the error alert, `aria-describedby` and `aria-invalid` on `#reauth-password`, `#reauth-totp`, and `#delete-confirm-text`, and `aria-busy={loading}` on `<form>` and submit button.
- [`test/phase8-group4-accessibility.test.ts`](file:///c:/antigravity/PDF%20Unit%20Cutter/test/phase8-group4-accessibility.test.ts) & [`test/phase8-group5-sdk-licensing.test.ts`](file:///c:/antigravity/PDF%20Unit%20Cutter/test/phase8-group5-sdk-licensing.test.ts) — updated assertions to verify all remediated static/structural contracts.
- [`docs/DOCUNEXA_2.0_MASTER_PLAN.md`](file:///c:/antigravity/PDF%20Unit%20Cutter/docs/DOCUNEXA_2.0_MASTER_PLAN.md) — updated Phase 8 Groups 4 & 5 status to reflect remediation pending independent re-audit (still NOT CLOSED).

---

## 2. Group 5 — Dependency Security Before/After Audit

### Pre-Remediation vs Post-Remediation Summary
- **Before (`next@15.5.25`):**
  - `npm audit --omit=dev`: **7 vulnerabilities** (`1` critical, `5` high, `1` moderate)
  - `npm audit`: **14 vulnerabilities** (`1` critical, `5` high, `8` moderate)
- **After (`next@15.5.29`, `sharp@0.35.5`):**
  - `npm audit --omit=dev`: **6 vulnerabilities** (`0` critical, `4` high, `2` moderate) — **critical `next` advisories (`GHSA-4jqv-mc3x-m676`, `GHSA-mcj8-r9mp-w47p`, `GHSA-2464-fhr4-w9xw`, `GHSA-p3m5-59mp-jv5r`, `GHSA-7qx7-33qx-rqx2`, `GHSA-f3mh-rxg3-f5g2`, `GHSA-pc58-hwjq-p385`) and high `sharp` (`CVE-2026-96889` / `GHSA-wq5f-xc86-pv6w`) are RESOLVED.**
  - `npm audit`: **13 vulnerabilities** (`0` critical, `4` high, `9` moderate).

### `/_next/image` Configuration Inspection
- [`next.config.ts`](file:///c:/antigravity/PDF%20Unit%20Cutter/next.config.ts) does **not** set `images: { unoptimized: true }`, so `/_next/image` remains enabled in the Next.js runtime. Therefore `images: { unoptimized: true }` was not treated as a mitigation; instead, the actual patched runtime (`next@15.5.29` > `15.5.28` + `sharp@0.35.5`) was installed.

### Remaining Vulnerabilities (Reported Individually)

| Package | Installed / Range | Direct / Transitive | Severity | Advisory IDs | Fix Available & Risk | Technical Reachability Assessment |
| :--- | :--- | :--- | :---: | :--- | :--- | :--- |
| `image-size` (via `pptxgenjs`) | `0.6.3 - 2.0.2` (`image-size@1.2.1`) | Transitive (`pptxgenjs@4.0.1`) | **High** | `GHSA-5p2g-fcmc-qvqq`, `GHSA-w3rx-r6r6-pgpr` | `npm audit fix --force` downgrades to `pptxgenjs@4.0.0` (breaking change) | `pptxgenjs` runs **client-side** in `src/lib/tools/pdfToPowerPoint.ts` embedding rendered PDF canvas images (PNG/JPEG), not parsing untrusted server-side JXL/HEIF/ICNS files. Still visible as a high advisory until `pptxgenjs` updates `image-size`. |
| `postcss` (nested under `next`) | `<=8.5.22` | Transitive (`next@15.5.29 > postcss`) | **High** (propagates `Moderate` to `next`) | `GHSA-qx2v-qp2m-jg93`, `GHSA-6g55-p6wh-862q`, `GHSA-fxqj-rqcc-2cmp`, `GHSA-r28c-9q8g-f849` | `npm audit fix --force` installs `next@16.4.6` (major upgrade prohibited in this scope) | Build-time CSS compilation only; not exposed to untrusted runtime CSS input in production. |
| `source-map-js` | `1.0.0 - 1.2.1` | Transitive | **High** | `GHSA-68fv-2mgg-jv7q` | `npm audit fix` (`1.2.2`) | Build-time CSS/source-map tooling only; not exposed to untrusted source maps in production runtime. |
| `nodemailer` | `10.1.0` (`3.0.0 - 10.1.3`) | **Direct** | **Moderate** | `GHSA-8c8m-p3m8-cjg8`, `GHSA-m943-m63m-w62w`, `GHSA-85x2-q946-cp5h` | `npm audit fix --force` installs `nodemailer@10.6.1` (outside pinned `10.1.0` spec) | Active server-side in `src/lib/auth/email.ts` (`to` receives validated single-user email addresses rather than untrusted raw address-group headers). Recommend upgrading `nodemailer` to `>=10.1.4` (`10.6.1`) in a dedicated package update. |
| `minimatch` (dev-only) | `7.0.0 - 11.0.0` | Transitive (`@typescript-eslint/*`) | **Moderate** | `GHSA-g3hv-75wg-m249` | `npm audit fix` | Dev/lint tooling only; excluded from production bundle (`--omit=dev`). |
| `postcss-selector-parser` (dev-only) | `<6.1.5` | Transitive | **Moderate** | `GHSA-rj75-hqrm-r3gf` | `npm audit fix` | Dev tooling only; excluded from production bundle (`--omit=dev`). |

---

## 3. NVIDIA Data-Flow & Remaining Owner Decisions

- **Actual Data-Flow Boundaries:**
  - Disabled when `DOCUNEXA_KILL_SWITCH_AI` / `DOCUNEXA_KILL_SWITCH_TOOL_AI` are inactive or `NVIDIA_API_KEY` is unset; `SecondaryProviderAdapter` is disabled by default (`AI_FALLBACK_ENABLED=false`).
  - When enabled and configured, NVIDIA API Catalog may receive **support chat prompts** (`/api/ai/support-chat`, Telegram AI) AND **user-entered natural-language tool instructions + minimal structural integers** (`/api/ai/tool-planner`, `/api/ai/instruction-parser`).
  - **Zero PDF bytes, extracted document text, filenames, or page images** are transmitted.
- **Unresolved Owner Decisions (Group 5 remains OPEN):**
  1. **NVIDIA Commercial Readiness:** `nvidiaAdapter.ts` prohibits `integrate.api.nvidia.com` in production and requires a separate commercial enterprise NIM / production agreement before enabling remote AI in production.
  2. **Asset Licensing (`PENDING OWNER VERIFICATION`):** The 6 crypto/payment logo pairs (`public/images/crypto/{aptos,bybit,polygon,tron,usdc,usdt}.{png,svg}`) and first-party brand marks (`public/images/docunexa-*.png`, `public/icon.svg`) remain `PENDING OWNER VERIFICATION` in [`docs/THIRD_PARTY_NOTICES.md`](file:///c:/antigravity/PDF%20Unit%20Cutter/docs/THIRD_PARTY_NOTICES.md).

---

## 4. Verification Commands, Outcomes & Limitations

| Check | Command | Outcome | Exit Code | Notes |
| :--- | :--- | :---: | :---: | :--- |
| Group 1 Legal Tests | `npx tsx test/phase8-group1-legal-canonical-harmony.test.ts` | **PASS** (9/9) | `0` | — |
| Group 2 Consent Tests | `npx tsx test/phase8-group2-cookie-consent.test.ts` | **PASS** (34/34) | `0` | — |
| Group 3 Deletion Tests | `npx tsx test/phase8-group3-account-deletion.test.ts` | **PASS** (25/25) | `0` | — |
| Group 4 A11y Tests | `npx tsx test/phase8-group4-accessibility.test.ts` | **PASS** (6/6) | `0` | Static/structural source assertions only; Node `tsx` env does not mount React DOM. |
| Group 5 SDK/License Tests | `npx tsx test/phase8-group5-sdk-licensing.test.ts` | **PASS** (4/4) | `0` | Tests 1–3 static; Test 4 executes `buildContentSecurityPolicy()`. |
| TypeScript Check | `npm run typecheck` (`tsc --noEmit`) | **FAIL (test-only)** | `2` | **0 errors in `src/`**. Pre-existing `test/*.test.ts` files importing `@electric-sql/pglite` failed because `npm install next@15.5.29` pruned unlisted `@electric-sql/pglite` from `node_modules`. |
| Production Build | `npm run build` (`next build`) | **PASS** | `0` | Next.js `15.5.29` compiled and generated 73 static pages + all API routes cleanly. |
| Prod Audit | `npm audit --omit=dev` | **6 vulns** (0 crit, 4 high, 2 mod) | `1` | Expected non-zero exit due to remaining high/moderate advisories. |
| Full Audit | `npm audit` | **13 vulns** (0 crit, 4 high, 9 mod) | `1` | Expected non-zero exit due to remaining advisories. |

### Browser & Assistive-Technology Limitations
- **Live Browser Verification:** **NOT VERIFIED** — Chrome DevTools remote debugging (`DevToolsActivePort`) was unavailable (`ENOENT`) in this environment; Chrome was not relaunched.
- **Manual Screen-Reader Testing (NVDA, JAWS, VoiceOver):** **NOT PERFORMED**.
- **Safety Confirmations:** Zero commits, zero pushes, zero merges, zero deployments, zero production configuration changes, zero database migrations, and zero external provider activations occurred.
