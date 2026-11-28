# DocuNexa 2.0 — Phase 8 Groups 4 + 5 Targeted Remediation Round 2 Report

**Date:** November 25, 2026  
**Branch:** `feature/shared-support-ticket-system`  
**HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Status:** **ROUND 2 REMEDIATION COMPLETE — READY FOR INDEPENDENT RE-AUDIT (GROUPS 4 & 5 REMAIN OPEN / NOT CLOSED)**

---

## 1. Exact Dependency & Lockfile Changes

| Package | Before | After | Scope / Reason |
| :--- | :--- | :--- | :--- |
| `@electric-sql/pglite` | Unlisted in `package.json` (pruned during `next@15.5.29` install) | `^0.6.0` (`devDependencies`) | Restored as an explicit `devDependency` because 11 existing test files in `test/` import `{ PGlite } from '@electric-sql/pglite'`, resolving all `npm run typecheck` (`tsc --noEmit`) errors. |
| `nodemailer` | `10.1.0` (pinned) | `^10.6.1` (`dependencies`) | Targeted minor upgrade within `10.x` resolving `GHSA-8c8m-p3m8-cjg8`, `GHSA-m943-m63m-w62w`, and `GHSA-85x2-q946-cp5h` (`addressparser` edge cases). |
| `source-map-js` | `1.2.1` | `1.2.4` (locked in `package-lock.json`) | Targeted patch update resolving `GHSA-68fv-2mgg-jv7q` (event-loop DoS). |
| `next` (Round 1) | `15.5.25` | `^15.5.29` (`dependencies`) | Retained at `15.5.29` (no upgrade to Next.js 16); keeps `sharp@0.35.5` and critical `next` advisories resolved. |

No broad `npm audit fix`, no `--force`, no speculative overrides, and no removal of features occurred.

---

## 2. Vulnerability Triage & Residual Status

### Production Dependencies (`npm audit --omit=dev`: `4` vulnerabilities — `0` critical, `3` high, `1` moderate)
- **Resolved in Rounds 1–2:** `next` (`15.5.29`), `sharp` (`0.35.5`), `nodemailer` (`10.6.1`), `source-map-js` (`1.2.4`).
- **Remaining Unresolved Production Findings (Cannot Be Safely Upgraded Without Breaking / Out-of-Scope Major Changes):**
  1. **`image-size` (`0.6.3 - 2.0.2`, High — `GHSA-5p2g-fcmc-qvqq`, `GHSA-w3rx-r6r6-pgpr`) via `pptxgenjs@4.0.1`:**
     - **Path:** `pptxgenjs@4.0.1 > image-size@1.2.1`.
     - **Why Unresolved:** `npm audit` reports `fix --force` would downgrade `pptxgenjs` to `4.0.0` (breaking change). No non-breaking upstream patch exists.
     - **Reachability & Risk:** `pptxgenjs` executes client-side in `src/lib/tools/pdfToPowerPoint.ts` using rendered PDF canvas PNG/JPEG data rather than parsing untrusted server-side JXL/HEIF/ICNS uploads.
     - **Recommended Future Action:** Upgrade `pptxgenjs` once upstream releases a version depending on a patched `image-size`.
  2. **`postcss` (`<=8.5.22`, High — `GHSA-qx2v-qp2m-jg93`, `GHSA-6g55-p6wh-862q`, `GHSA-fxqj-rqcc-2cmp`, `GHSA-r28c-9q8g-f849`) nested inside `next@15.5.29` (propagates Moderate advisory to `next`):**
     - **Path:** `next@15.5.29 > postcss@8.4.31`.
     - **Why Unresolved:** `next@15.5.29` bundles `postcss@8.4.31` internally; `npm audit` reports the only fix is `next@16.4.6` (major upgrade prohibited in this scope). Top-level `postcss` in `devDependencies` is already `8.5.28`.
     - **Reachability & Risk:** Build-time CSS compilation only; not exposed to untrusted runtime CSS strings in production.
     - **Recommended Future Action:** Resolved when project schedules a planned major upgrade to Next.js 16.x.

### Development-Only Dependencies (`npm audit` adds `7` dev-only moderate findings; `11` total — `0` critical, `3` high, `8` moderate)
- **`minimatch` (`7.0.0 - 11.0.0`, Moderate — `GHSA-g3hv-75wg-m249`)** via `@typescript-eslint/*` (`eslint` tooling) and **`postcss-selector-parser` (`<6.1.5`, Moderate — `GHSA-rj75-hqrm-r3gf`)**: dev/lint tooling only, excluded from production (`--omit=dev`).

---

## 3. Group 4 Accessibility Verification (Code Inspection & Static Contracts)

- **MegaMenu (`Navbar.tsx`, `MegaMenu.tsx`):** Verified `MegaMenu` no longer uses `useAccessibleDialog`, `role="dialog"`, or `role="menu"`. Trigger uses `<button aria-expanded aria-controls="tools-mega-menu">`; `onMouseEnter` opens the panel without moving keyboard focus; `Escape` closes and restores focus to `triggerRef` only when focus was inside `menuRef`; `Tab` / `Shift+Tab` traverses naturally without a focus trap.
- **Support Chat -> Handoff Dialog (`SupportChatWidget.tsx`, `SupportHandoffDialog.tsx`, `useAccessibleDialog.ts`):** Verified `SupportChatWidget` passes `isSuspended: isHandoffOpen` so opening `SupportHandoffDialog` suspends parent key handling without triggering parent cleanup or overwriting `previousFocusRef` (`FloatingSupportButton`). Closing handoff restores focus inside `SupportChatWidget`; closing `SupportChatWidget` restores focus to `FloatingSupportButton`.
- **Search Modal (`SearchModal.tsx`):** Verified result items are native `<button type="button">` controls supporting `Tab` focus, `Enter`/`Space` activation, and `ArrowUp`/`ArrowDown` keyboard selection without partial `listbox`/`option` roles.
- **Account Deletion Modal (`DeleteAccountModal.tsx`):** Verified `#delete-account-error` (`role="alert"`, `aria-live="assertive"`), `aria-describedby` + `aria-invalid` on `#reauth-password`, `#reauth-totp`, and `#delete-confirm-text`, and `aria-busy={loading}` on `<form>` and submit button.
- **Main Landmarks & Skip Link:** Verified `layout.tsx` skip link targets `#main-content` without duplicate `<main>`; each public route renders one `<main>` landmark.

---

## 4. Verification Commands & Actual Results

| Check | Command | Outcome | Exit Code |
| :--- | :--- | :---: | :---: |
| Group 1 Legal Tests | `npx tsx test/phase8-group1-legal-canonical-harmony.test.ts` | **PASS** (9/9) | `0` |
| Group 2 Consent Tests | `npx tsx test/phase8-group2-cookie-consent.test.ts` | **PASS** (34/34) | `0` |
| Group 3 Deletion Tests | `npx tsx test/phase8-group3-account-deletion.test.ts` | **PASS** (25/25) | `0` |
| Group 4 A11y Tests | `npx tsx test/phase8-group4-accessibility.test.ts` | **PASS** (6/6; static/structural) | `0` |
| Group 5 SDK/License Tests | `npx tsx test/phase8-group5-sdk-licensing.test.ts` | **PASS** (4/4) | `0` |
| Trust & Legal Audit | `npx tsx test/trust-legal-audit.test.ts` | **PASS** (77/77) | `0` |
| TypeScript Check | `npm run typecheck` (`tsc --noEmit`) | **PASS** (0 errors) | `0` |
| Production Build | `npm run build` (`next build` 15.5.29) | **PASS** (73 static pages + API routes) | `0` |
| Production `npm audit` | `npm audit --omit=dev` | **4 vulns** (0 crit, 3 high, 1 mod) | `1` |
| Full `npm audit` | `npm audit` | **11 vulns** (0 crit, 3 high, 8 mod) | `1` |

### Browser, Assistive-Technology & Owner Limitations
- **Live Browser Verification:** **NOT VERIFIED** (`DevToolsActivePort` unavailable in environment; Chrome was not relaunched).
- **Manual Screen-Reader Testing (NVDA, JAWS, VoiceOver):** **NOT VERIFIED / NOT PERFORMED**.
- **Remaining Owner Decisions (Group 5):**
  1. Written brand/trademark permission or badge replacement for `public/images/crypto/{aptos,bybit,polygon,tron,usdc,usdt}.{png,svg}` and ownership confirmation for `public/images/docunexa-*` / `public/icon.svg`.
  2. NVIDIA commercial enterprise NIM / production agreement before enabling remote AI in production.
- **Readiness for Independent Re-Audit:** **YES** — all technical code/test/build/typecheck regressions from Round 1 are resolved, while owner licensing/commercial decisions and live browser/AT verification remain explicitly documented as open items.
