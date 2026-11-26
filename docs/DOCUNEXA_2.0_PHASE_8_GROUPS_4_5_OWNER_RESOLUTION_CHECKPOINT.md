# DocuNexa 2.0 — Phase 8 Groups 4 + 5 Owner Resolution Checkpoint

**Checkpoint Date:** November 25, 2026  
**Project:** `C:\antigravity\PDF Unit Cutter`  
**Branch:** `feature/shared-support-ticket-system`  
**HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Basis:** [`docs/DOCUNEXA_2.0_PHASE_8_GROUPS_4_5_INDEPENDENT_REAUDIT_ROUND_2_REPORT.md`](file:///c:/antigravity/PDF%20Unit%20Cutter/docs/DOCUNEXA_2.0_PHASE_8_GROUPS_4_5_INDEPENDENT_REAUDIT_ROUND_2_REPORT.md)  
**Group Status:** **Group 4 (`PASS WITH LIMITATIONS`, NOT CLOSED)** | **Group 5 (`PASS WITH LIMITATIONS`, NOT CLOSED)** | **Group 6: Unstarted**

---

## 1. Completed Technical Remediation Summary

- **Group 5 Dependency & Typecheck Remediation:**
  - Updated `next` from `15.5.25` to **`15.5.29`** (resolving `sharp@0.35.5` and all prior critical `next` & high `sharp` advisories).
  - Upgraded `nodemailer` (`10.1.0` -> **`10.6.1`**) and `source-map-js` (`1.2.1` -> **`1.2.4`**), eliminating all remaining patchable production advisories.
  - Restored `@electric-sql/pglite@0.6.0` as an explicit `devDependency` in `package.json` / `package-lock.json`, resolving all `npm run typecheck` errors (`0` errors).
  - Reconciled `src/app/subprocessors/page.tsx` and `docs/THIRD_PARTY_NOTICES.md` to accurately disclose NVIDIA API Catalog usage across `/api/ai/support-chat`, Telegram AI, `/api/ai/tool-planner`, and `/api/ai/instruction-parser` (user-entered instructions + minimal structural integers; zero PDF bytes/text/filenames/images).
- **Group 4 Accessibility Remediation:**
  - Added visible-on-focus skip link -> `#main-content` (`src/app/layout.tsx`) and single `<main>` landmarks across all public pages.
  - Replaced `MegaMenu` modal focus trap with a non-trapping navigation disclosure (`MegaMenu.tsx`, `Navbar.tsx`).
  - Added `isSuspended` nested-dialog focus preservation in `useAccessibleDialog.ts` for `SupportChatWidget` -> `SupportHandoffDialog` -> `FloatingSupportButton`.
  - Converted `SearchModal` results to native `<button type="button">` controls and added `aria-invalid`, `aria-describedby`, `aria-live="assertive"`, and `aria-busy` to `DeleteAccountModal`.
- **Automated Verification Verified (`exit 0`):** Group 1 (`9/9`), Group 2 (`34/34`), Group 3 (`25/25`), Group 4 (`6/6` static assertions), Group 5 (`4/4`), Trust & Legal (`77/77`), `npm run typecheck`, and `npm run build` (`next build` `15.5.29`).

---

## 2. Outstanding Owner Decisions (Summary)

1. **Group 4:** Execute (or explicitly defer with documented limitation) live Chrome keyboard/contrast checks on Windows and assistive-technology checks (NVDA on Windows; VoiceOver on macOS/iOS).
2. **Group 5 — Assets:** Approve/provide written trademark/brand permissions or authorize badge replacement (`REPLACE`) for the 6 crypto logo pairs, and confirm first-party ownership for DocuNexa brand assets.
3. **Group 5 — NVIDIA Commercial Terms:** Keep remote NVIDIA disabled in production until a commercial enterprise NIM / production agreement and non-trial endpoint are provisioned, or accept the disabled-by-default fallback posture.
4. **Group 5 — Residual Vulnerabilities:** Record owner decision (`ACCEPT TEMPORARILY` / `REMEDIATE LATER` / `INVESTIGATE FURTHER`) for the 2 remaining non-patchable production dependency advisories (`image-size` via `pptxgenjs@4.0.1`, nested `postcss@8.4.31` under `next@15.5.29`).

---

## 3. Accessibility Test Checklist (No WCAG Certification Claimed)

*Note: Static source assertions and CSS token definitions do not constitute live browser verification or WCAG 2.1 AA certification.*

| Area | Check / Expected Behavior | Verification Status | Platform / Tool Required |
| :--- | :--- | :---: | :--- |
| **Skip Link** | First `Tab` on `/` reveals `Skip to main content`; `Enter` moves focus to `#main-content` (`tabIndex={-1}`). | **Outstanding** (static HTML verified) | **Windows** (Chrome/Edge keyboard) |
| **Main Landmark & IDs** | Exactly 1 `<main>` per route; no duplicate IDs; meaningful `h1 -> h2 -> h3` hierarchy. | **Independently Verified** (code/static); live DOM **Outstanding** | **Windows** (Chrome DevTools) |
| **MegaMenu Disclosure** | Hovering `Tools` opens menu without stealing focus; `Tab`/`Shift+Tab` navigates naturally without focus trap; `Escape` closes and restores focus to `Tools` trigger only when focus was inside menu. | **Outstanding** (code verified) | **Windows** (Chrome keyboard + mouse) |
| **Support Chat -> Handoff** | Open Chat -> open Handoff (focus enters Handoff) -> `Escape`/close returns focus to Chat -> `Escape`/close Chat restores focus to `FloatingSupportButton`. | **Outstanding** (code verified) | **Windows** (Chrome keyboard) |
| **Search Modal** | `Ctrl+K` / Search button opens `role="dialog"`; `Tab` and `ArrowUp`/`ArrowDown` navigate native `<button>` results; `Enter`/`Space` navigates; `Escape` closes & restores trigger focus. | **Outstanding** (code verified) | **Windows** (Chrome keyboard) |
| **Account Deletion Modal** | Invalid submit triggers `role="alert"` (`aria-live="assertive"`), `aria-invalid`, `aria-describedby`, and `aria-busy` during submission. | **Outstanding** (code verified) | **Windows** (Chrome + NVDA) |
| **Focus Visibility** | `:focus-visible` `2px` outline clearly visible on all interactive elements in light and dark themes. | **Outstanding** (CSS rule verified) | **Windows** (Chrome visual) |
| **Color Contrast** | Rendered text (`>= 4.5:1`), large text (`>= 3:1`), and UI borders/icons (`>= 3:1`) pass in light and dark modes. | **Outstanding** (CSS tokens defined; rendered contrast **NOT VERIFIED**) | **Windows** (Chrome DevTools / axe) |
| **Image `alt` Text** | All informative `<img>` elements have meaningful `alt` text (`admin/security`, `BybitPaymentModal`, `SignPdfTool`). | **Independently Verified** (source scan) | **Windows** (Chrome DevTools) |
| **Reduced Motion** | `@media (prefers-reduced-motion: reduce)` disables CSS transitions/animations (`0.01ms`). | **Outstanding** (CSS rule verified) | **Windows** (Chrome DevTools Emulate) |
| **Touch Targets** | Interactive controls on mobile (`320px`–`375px`) meet target sizing without horizontal overflow. | **Outstanding** | **Windows** (DevTools device mode) / **Mobile OS** |
| **Screen Readers** | Landmarks, modals, form errors, and live regions announced accurately. | **NOT PERFORMED** | **Windows** (NVDA / JAWS) & **macOS/iOS** (Apple VoiceOver) |

---

## 4. Asset Owner Verification Checklist (`public/`)

| Asset Path | Asset Identity | Existing License / Permission Evidence | Evidence Sufficient? | Status | Safest Recommended Action |
| :--- | :--- | :--- | :---: | :---: | :--- |
| `public/images/crypto/aptos.png`, `.svg` | Aptos network logo | None on disk | No | `OWNER CONFIRMATION REQUIRED` (or `REPLACE`) | Obtain written Aptos brand permission or replace with clean text badge |
| `public/images/crypto/bybit.png`, `.svg` | Bybit exchange logo | None on disk | No | `OWNER CONFIRMATION REQUIRED` (or `REPLACE`) | Obtain written Bybit brand permission or replace with clean text badge |
| `public/images/crypto/polygon.png`, `.svg` | Polygon network logo | None on disk | No | `OWNER CONFIRMATION REQUIRED` (or `REPLACE`) | Obtain written Polygon brand permission or replace with clean text badge |
| `public/images/crypto/tron.png`, `.svg` | TRON network logo | None on disk | No | `OWNER CONFIRMATION REQUIRED` (or `REPLACE`) | Obtain written TRON brand permission or replace with clean text badge |
| `public/images/crypto/usdc.png`, `.svg` | USD Coin (Circle) logo | None on disk | No | `OWNER CONFIRMATION REQUIRED` (or `REPLACE`) | Obtain written Circle/USDC brand permission or replace with clean text badge |
| `public/images/crypto/usdt.png`, `.svg` | Tether (USDT) logo | None on disk | No | `OWNER CONFIRMATION REQUIRED` (or `REPLACE`) | Obtain written Tether brand permission or replace with clean text badge |
| `public/images/docunexa-brandmark.{png,svg}`, `docunexa-email-logo.{png,svg}`, `docunexa-logo.{png,svg}`, `docunexa-telegram-avatar.{png,svg}`, `docunexa-telegram-welcome.{png,svg}`, `public/icon.svg` | First-party DocuNexa brand marks & icons | First-party project files; no separate authorship/assignment record on disk | No | `OWNER CONFIRMATION REQUIRED` | Owner confirms original authorship/ownership in `THIRD_PARTY_NOTICES.md` |
| `public/standard_fonts/LICENSE_FOXIT`, `LICENSE_LIBERATION` | PDFium Foxit (`BSD-3-Clause`) & Liberation (`SIL OFL 1.1`) fonts | License files present on disk | Yes | `VERIFIED` | Preserve license files in distributions |

---

## 5. NVIDIA Production Agreement Checklist

- **Where Used:** Server-side `NvidiaProviderAdapter` (`src/lib/ai/providers/nvidiaAdapter.ts`) via `/api/ai/support-chat`, Telegram AI (`src/lib/telegram/ai.ts`), `/api/ai/tool-planner`, and `/api/ai/instruction-parser`.
- **Data Transmitted When Enabled:** User-entered support questions, natural-language tool instructions, and minimal structural integers (e.g., `totalPages`, `imageCount`, `detectedUnitCount`). **Never** transmits PDF bytes, extracted document text, filenames, or page images.
- **Enforced Production Restrictions:** `nvidiaAdapter.ts` (L113–131) permanently blocks the trial endpoint (`integrate.api.nvidia.com`) in production. Kill switches (`DOCUNEXA_KILL_SWITCH_AI`, `DOCUNEXA_KILL_SWITCH_TOOL_AI`) and missing `NVIDIA_API_KEY` fail closed; `SecondaryProviderAdapter` is disabled by default (`AI_FALLBACK_ENABLED=false`).
- **Required Before Production Enablement:** Executed NVIDIA commercial enterprise NIM / production agreement + non-trial enterprise NIM endpoint URL + owner sign-off.
- **Impact If NVIDIA Remains Disabled:** All 34 client-side PDF tools remain fully functional; deterministic local instruction parsing (`local_deterministic`) and deterministic support fallback continue operating without external AI calls.

---

## 6. Vulnerability Risk Acceptance Record (`npm audit --omit=dev`: 4 Vulns, 0 Critical)

| Advisory ID | Package & Version | Severity | Exposure in DocuNexa | Current Mitigation | Remaining Risk | Owner Decision (`ACCEPT TEMPORARILY` / `REMEDIATE LATER` / `INVESTIGATE FURTHER`) |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- |
| `GHSA-5p2g-fcmc-qvqq`, `GHSA-w3rx-r6r6-pgpr` | `image-size@1.2.1` (via `pptxgenjs@4.0.1`) | **High** | `pptxgenjs` runs **client-side** (`src/lib/tools/pdfToPowerPoint.ts`) embedding `canvas.toDataURL('image/jpeg', 0.88)` from PDF.js; no server-side execution and no JXL/HEIF/ICNS input. | Client-side JPEG-only canvas output; no untrusted image-format parsing on server. | **Low** (no non-breaking upstream patch; `--force` downgrades to `pptxgenjs@4.0.0`). | *[Owner to mark: `ACCEPT TEMPORARILY` / `REMEDIATE LATER` / `INVESTIGATE FURTHER`]* |
| `GHSA-qx2v-qp2m-jg93`, `GHSA-6g55-p6wh-862q`, `GHSA-fxqj-rqcc-2cmp`, `GHSA-r28c-9q8g-f849` | `postcss@8.4.31` (nested under `next@15.5.29`; propagates Moderate to `next`) | **High** (`postcss`) / **Moderate** (`next`) | `next/node_modules/postcss` executes during **build-time** CSS compilation of first-party styles only; never parses untrusted CSS at runtime. | Build-time first-party CSS only; top-level `postcss` is `8.5.28`. | **Low** (only upstream fix is major upgrade to `next@16.4.6`). | *[Owner to mark: `ACCEPT TEMPORARILY` / `REMEDIATE LATER` / `INVESTIGATE FURTHER`]* |

*(Dev-only advisories excluded from production bundle: `GHSA-g3hv-75wg-m249` in `minimatch` via `@typescript-eslint/*` [Moderate], and `GHSA-rj75-hqrm-r3gf` in `postcss-selector-parser` [Moderate].)*

---

## 7. Recommended Closure Conditions

- **Group 4 Closure Conditions (`PASS WITH LIMITATIONS` or `PASS`):**
  1. Complete the Windows Chrome keyboard/contrast checklist in Section 3 (or explicitly accept live browser/AT verification as a documented limitation if closing `PASS WITH LIMITATIONS`), and either perform NVDA/VoiceOver checks or record them as outstanding manual AT limitations.
- **Group 5 Closure Conditions (`PASS WITH LIMITATIONS` or `PASS`):**
  1. Resolve or replace all 6 crypto logo pairs (`public/images/crypto/*`) and confirm DocuNexa first-party brand asset ownership.
  2. Confirm NVIDIA remains disabled in production until a commercial enterprise agreement is signed (or attach signed agreement).
  3. Record explicit owner decision (`ACCEPT TEMPORARILY` / `REMEDIATE LATER`) on the 2 remaining non-patchable production dependency advisories (`image-size`, nested `postcss`).
