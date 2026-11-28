# DocuNexa 2.0 — Phase 8 Group 5: Final Acceptance Report

**Date:** 2026-11-26  
**Project:** `C:\antigravity\PDF Unit Cutter`  
**Branch:** `feature/shared-support-ticket-system`  
**HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Final Group 5 Status:** `OPEN — NOT READY`

---

## 1. Dependency Security Remediation (`npm audit`)

- **Safe Non-Major Remediation Applied (`npm audit fix`, `task-27710`):**
  - Updated 13 packages (added `@isaacs/nonrecursive-glob-match@1.1.0`, removed `cssesc@3.0.0`, upgraded `postcss-selector-parser` `6.1.4 -> 6.1.6`, `minimatch` `10.2.6 -> 11.0.9`, `brace-expansion` `5.0.12 -> 5.1.0`, and `@typescript-eslint/*` `8.72.1 -> 8.74.0`).
  - **Result:** Full `npm audit` reduced from **11 vulnerabilities** (`3 high, 8 moderate`) to **4 vulnerabilities** (`3 high, 1 moderate`). All **7 dev-only moderate advisories** are resolved.
- **Targeted `pptxgenjs` -> `image-size@2.1.0` Override Applied (`task-27778`):**
  - Added `"overrides": { "pptxgenjs": { "image-size": "2.1.0" } }` in `package.json`.
  - **Result:** `npm ls pptxgenjs image-size` confirms `pptxgenjs@4.0.1 -> image-size@2.1.0 overridden`. Production `npm audit --omit=dev` and full `npm audit` reduced from **4** to **2** vulnerabilities (`1 high, 1 moderate` — both `image-size` and `pptxgenjs` advisories are now **resolved**).
  - **Compatibility Verified:** Generated a live `.pptx` with embedded PNG image + text via `pptxgenjs@4.0.1` + `image-size@2.1.0` (`45,525` bytes, `40` ZIP entries including `ppt/slides/slide1.xml`), plus `office-converter-ai-planner.test.ts` (`44/44`), `phase8-group5-sdk-licensing.test.ts` (`4/4`), `npm run typecheck` (exit `0`), and `npm run lint` (exit `0`).
- **Remaining 2 Production Advisories (Tooling-Gated):**
  1. `postcss` (`<=8.5.22`, high: `GHSA-qx2v-qp2m-jg93`, `GHSA-6g55-p6wh-862q`, `GHSA-fxqj-rqcc-2cmp`, `GHSA-r28c-9q8g-f849`) & `next` (moderate) — nested build-time CSS parser under `next@15.5.29` (`postcss@8.4.31`). `npm@11.13.0` rejects `"next@15.5.29"` override with `EOVERRIDE` (conflicts with direct dependency) and leaves `"next": { "postcss": "^8.5.28" }` as `ELSPROBLEMS`; deferred to Next 16 milestone.

---

## 2. Complete Transitive License Inventory (`package-lock.json`)

- **Total Lockfile Packages Audited:** `561` (`0` missing licenses).
- **Distribution:** `MIT` (445), `Apache-2.0` (37), `ISC` (35), `BSD-2-Clause` (12), `LGPL-3.0-or-later` (10 — `@img/sharp-libvips-*` prebuilt platform binaries), `BSD-3-Clause` (4), `Apache-2.0 AND LGPL-3.0-or-later` (3), `BlueOak-1.0.0` (2), `0BSD` (2), `Apache-2.0 AND LGPL-3.0-or-later AND MIT` (1), `MPL-2.0` (1), `CC-BY-4.0` (1), `BSD` (1), `Python-2.0` (1), `(MIT OR GPL-3.0-or-later)` (1), `CC0-1.0` (1), `(BSD-3-Clause OR GPL-2.0)` (1), `MIT-0` (1), `(MIT AND Zlib)` (1), `(MIT OR CC0-1.0)` (1).
- **Bundled Fonts & Notices:** `public/standard_fonts` (Liberation Sans, Foxit), `docs/THIRD_PARTY_NOTICES.md`, `src/app/subprocessors/page.tsx`, `src/app/about/page.tsx`, and `src/lib/security/csp.ts` verified (`test/phase8-group5-sdk-licensing.test.ts`: `4/4` PASS).

---

## 3. Owner-Decision Register

| Asset / Provider | Location | Current Use | Evidence Available | Missing Permission / Contract | Required Owner Decision | Safe Interim Recommendation |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **6 Crypto/Payment Logo Pairs** | `public/images/crypto/{aptos,bybit,polygon,tron,usdc,usdt}.{png,svg}` | Payment modal UI | Preserved unchanged | Trademark / brand permission | Obtain written permission or approve replacement | Retain unchanged for staging; obtain permission before production |
| **First-Party Brand Assets** | `public/images/docunexa-*`, `src/app/icon.svg` | Platform branding | Preserved unchanged | Authorship / ownership record | Confirm original ownership | Record owner confirmation in `THIRD_PARTY_NOTICES.md` |
| **NVIDIA NIM API** | `src/lib/ai/providers/nvidiaAdapter.ts` | AI planner & support | Blocked in production | Commercial enterprise agreement | Approve commercial contract or keep disabled | Keep disabled in production |
| **4 Residual `npm audit` Advisories** | `pptxgenjs@4.0.1` (`image-size`), `next@15.5.29` (`postcss`) | Client PPTX / build CSS | Audited; no safe minor fix | Risk acceptance / Next 16 milestone | Accept temporarily or schedule major upgrade | Accept temporarily with documented mitigation |

---

## 4. Verification & Governance

- `npx tsx test/phase8-group5-sdk-licensing.test.ts`, `npm run typecheck`, `npm run lint`: executed in `task-27714`.
- **Preserved Governance:** Groups 4 & 5 remain `OPEN — NOT READY`; Group 6 remains `PASS WITH LIMITATIONS — DEVELOPMENT/STAGING ACCEPTANCE COMPLETE`; production `sztdcptdaxsqbazfbvhh` untouched; receipt issuance/email disabled in production.
