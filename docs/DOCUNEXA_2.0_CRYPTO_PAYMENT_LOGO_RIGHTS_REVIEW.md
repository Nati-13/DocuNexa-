# DocuNexa 2.0 — Crypto & Payment Logo Rights Review

**Review Date:** November 25, 2026  
**Project:** `C:\antigravity\PDF Unit Cutter`  
**Branch:** `feature/shared-support-ticket-system`  
**HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Scope:** Read-only brand, provenance, alteration, and trademark rights review of all 12 files in `public/images/crypto/`. No assets were downloaded, replaced, edited, or deleted, and no website code was modified.

---

## Executive Summary

All six SVG files in `public/images/crypto/` (`aptos.svg`, `bybit.svg`, `polygon.svg`, `tron.svg`, `usdc.svg`, `usdt.svg`) are **hand-authored / reconstructed SVG badges** (evidenced by clean integer coordinates, circular wrapper `<circle>` backgrounds, and authoring comments such as `<!-- Peak Triangle -->`, `<!-- First 'B' -->`, `<!-- TRON Faceted Prism Glyph -->`, and `<!-- Left Interlocking Crescent Arc -->`), rather than unmodified downloads from official brand kits, and none have an accompanying license or brand-permission record on disk.

Because every major brand guideline reviewed below **prohibits redrawing, modifying, or altering official marks**—and because **displaying a payment-method logo for nominative identification does NOT grant permission to claim partnership, sponsorship, or endorsement**—**none** of the 6 pairs can be declared verified on visual similarity alone. All 6 require either replacement with verbatim official brand-kit assets (subject to clearspace/minimum-size rules) or written trademark permission.

---

## 1. Inventory of Current Assets (`public/images/crypto/`)

| Brand | SVG File (Bytes / ViewBox / SHA-256 prefix) | PNG File (Bytes / Dimensions / SHA-256 prefix) | Active UI Usage |
| :--- | :--- | :--- | :--- |
| **Aptos** | `aptos.svg` (`657` B, `0 0 1000 1000`, `67294c7e5a31bc66`) | `aptos.png` (`91,956` B, `512x512`, `224a3035321f9675`) | `BybitPaymentModal.tsx`, `cryptoConfig.ts` |
| **Bybit** | `bybit.svg` (`1,420` B, `0 0 512 512`, `5e24d34a58357d74`) | `bybit.png` (`30,255` B, `1024x1024`, `f0d89adb7141d37b`) | `BybitPaymentModal.tsx` (`bybit.svg`), `cryptoConfig.ts` |
| **Polygon** | `polygon.svg` (`769` B, `0 0 1000 1000`, `10aca5127924b1d7`) | `polygon.png` (`93,276` B, `512x512`, `437a4980a0484b3d`) | `BybitPaymentModal.tsx`, `cryptoConfig.ts` |
| **TRON** | `tron.svg` (`587` B, `0 0 1000 1000`, `66e9bf7c1b8738c6`) | `tron.png` (`111,135` B, `512x512`, `520136bdfa281e65`) | `BybitPaymentModal.tsx`, `cryptoConfig.ts` |
| **USDC** | `usdc.svg` (`1,255` B, `0 0 1000 1000`, `4dbf9f336eaad9e9`) | `usdc.png` (`182,722` B, `512x512`, `7d5807dc8e37f6df`) | `BybitPaymentModal.tsx`, `cryptoConfig.ts` |
| **USDT** | `usdt.svg` (`704` B, `0 0 1000 1000`, `c43b2cf16a9dda00`) | `usdt.png` (`56,483` B, `512x512`, `1cdaca979fe07d4a`) | `BybitPaymentModal.tsx`, `cryptoConfig.ts` |

---

## 2. Brand-by-Brand Rights, Alteration & Guideline Review

### A. Aptos (`aptos.svg`, `aptos.png`)
- **Official Source URL & Guidelines:** Aptos Network / Aptos Foundation Media Kit & Trademark Guidelines ([https://aptosnetwork.com/](https://aptosnetwork.com/), [https://aptosfoundation.org/](https://aptosfoundation.org/)).
- **Inspection & Alteration Check:** `aptos.svg` is a hand-authored geometric triangle (`<!-- Peak Triangle -->`, `Tier 2`, `Tier 3`, `Tier 4 Base Line`) in `#FFFFFF` inside a `#111827` circle (`aptos.png` is `512x512`). Aptos's refreshed official visual identity uses a streamlined wave/`A` symbol and official palette (`#0F0E0B`, `#D5FAD3`, `#FFFFFF`), and even the legacy Aptos stacked-bar mark used circular-cutout geometry rather than this reconstructed polygon triangle. **Altered / redrawn non-official vector.**
- **Published Usage Restrictions:** Aptos Foundation Trademark Guidelines govern spacing, sizing, color rules, and prohibit unauthorized alteration or implied endorsement.
- **Written Permission / Partnership Distinction:** Nominative reference to Aptos Mainnet as a supported payment network does not authorize claiming Aptos partnership or endorsement. Keeping a custom-redrawn mark requires written permission; otherwise it must be replaced.
- **Recommendation:** **`REPLACE WITH OFFICIAL ASSET`** (download verbatim from `aptosnetwork.com` / `aptosfoundation.org` and follow brand spacing/color rules, or use a text badge).

### B. Bybit (`bybit.svg`, `bybit.png`)
- **Official Source URL & Guidelines:** Bybit Press Room & Brand Assets ([https://www.bybit.com](https://www.bybit.com)); press/brand permissions contact `media@bybit.com`.
- **Inspection & Alteration Check:** `bybit.svg` is a hand-authored wordmark (`<!-- First 'B' -->`, `'Y'`, `'B'`, `'T'`, orange `#F7A600` bar for `'I'`) inside a `#121622` circle (`512x512` viewBox; `bybit.png` is `1024x1024`). Because it is a custom path reconstruction inside an added dark circle rather than an unmodified Bybit Press Room SVG, it is an **altered / non-official vector**.
- **Published Usage Restrictions:** `Bybit` and its logos are registered trademarks; unauthorized commercial use, modification, or misleading implication of endorsement is prohibited.
- **Written Permission / Partnership Distinction:** Displaying Bybit to identify "Bybit UID Internal Transfer" as a checkout method is distinct from claiming official Bybit partnership. Because Bybit is a centralized commercial exchange with strict trademark controls and the current file is custom-drawn, written permission is required if keeping a custom/modified asset or displaying Bybit branding beyond plain nominative text.
- **Recommendation:** **`REPLACE WITH OFFICIAL ASSET` + `REQUEST WRITTEN PERMISSION`** (obtain verbatim Press Room asset and written confirmation via `media@bybit.com`, or replace with a plain text badge).

### C. Polygon (`polygon.svg`, `polygon.png`)
- **Official Source URL & Guidelines:** Polygon Technology Brand Guidelines ([https://polygon.technology/](https://polygon.technology/)).
- **Inspection & Alteration Check:** `polygon.svg` renders an interlocking twin-hexagon infinity mark in `#FFFFFF` inside an added `#8247E5` circle (`1000x1000` viewBox; `polygon.png` is `512x512`). While `#8247E5` and the interlocking geometry resemble the classic Polygon/MATIC mark, there is **no provenance record** verifying an unmodified official download, and the circular wrapper is a custom container.
- **Published Usage Restrictions:** Polygon Brand Guidelines specify official vector downloads, clearspace, and color constraints.
- **Written Permission / Partnership Distinction:** Identifying Polygon PoS as a supported settlement network does not authorize claiming Polygon Labs partnership or endorsement.
- **Recommendation:** **`REPLACE WITH OFFICIAL ASSET`** (download verbatim SVG/PNG from `https://polygon.technology/` and preserve exact clearspace/geometry).

### D. TRON (`tron.svg`, `tron.png`)
- **Official Source URL & Guidelines:** TRON Network Resources / Media Kits & Visual Identity Guide ([https://tron.network](https://tron.network), [https://trondao.org](https://trondao.org)).
- **Inspection & Alteration Check:** `tron.svg` uses 3 `<polygon>` facets (`<!-- TRON Faceted Prism Glyph -->`) with `opacity="0.88"` / `opacity="0.95"` and a `stroke="#EB0029" stroke-width="6"` inside a `#EB0029` circle (`tron.png` is `512x512`). Official TRON brand guidelines specify a crisp geometric prism/wireframe mark and **explicitly prohibit redrawing, distorting, modifying, or using unapproved fills/treatments**. **Altered / redrawn non-official vector.**
- **Published Usage Restrictions:** Never distort, redraw, or modify the mark; use only official Media Kit color variations (red/black on white, or white on red/black/grey).
- **Written Permission / Partnership Distinction:** Supporting TRON TRC-20 USDT payments does not imply TRON DAO endorsement; modifying the TRON glyph is prohibited without written permission.
- **Recommendation:** **`REPLACE WITH OFFICIAL ASSET`** (download verbatim from TRON Media Kits on `tron.network` / `trondao.org`).

### E. USD Coin / USDC (`usdc.svg`, `usdc.png`)
- **Official Source URL & Guidelines:** Circle Brand Center & Brand Use Policy ([https://brand.circle.com](https://brand.circle.com), [https://www.circle.com](https://www.circle.com), [https://www.usdc.com](https://www.usdc.com)).
- **Inspection & Alteration Check:** `usdc.svg` is a hand-authored reconstruction (`<!-- Left Interlocking Crescent Arc -->`, `<!-- Right Interlocking Crescent Arc -->`, `<!-- Center S Currency Symbol with Stems -->`) in `#FFFFFF` on a `#2775CA` circle (`usdc.png` is `512x512`). Additionally, in `BybitPaymentModal.tsx` (line 312), the token icon is rendered at `w-3.5 h-3.5` (`14px`), which is **below Circle's published `32px` minimum digital size** for the USDC token logo.
- **Published Usage Restrictions:** Circle's Brand Use Policy requires using approved assets **as provided** (no altering, stretching, skewing, or recoloring), enforcing mandatory clearspace, enforcing a **`32px` minimum digital size** for USDC, and **prohibits** incorporating Circle/USDC marks into product names, app icons, favicons, or logos.
- **Written Permission / Partnership Distinction:** Displaying USDC to indicate accepted stablecoin currency is distinct from claiming Circle partnership/endorsement. Custom-redrawn vectors and sub-32px rendering violate Circle's published guidelines unless replaced and resized (or replaced with text labels for small badges).
- **Recommendation:** **`REPLACE WITH OFFICIAL ASSET`** (download verbatim from `https://brand.circle.com`, enforce `>= 32px` sizing where the mark is shown, and use text badges for `14px` inline chips).

### F. Tether / USDT (`usdt.svg`, `usdt.png`)
- **Official Source URL & Guidelines:** Tether Legal & Media Assets ([https://tether.to](https://tether.to)).
- **Inspection & Alteration Check:** `usdt.svg` places a single-path Tether `₮` emblem (`#FFFFFF`) inside a `#26A17B` circle (`usdt.png` is `512x512`). Tether's official emblem uses a hexagonal shield rather than a circular badge.
- **Published Usage Restrictions:** Tether's guidelines state that Tether is the sole owner of all Tether/USD₮ marks, that **altering, distorting, or modifying Tether's logos without explicit permission is prohibited**, and that **logo assets must be downloaded directly from official Tether media resources**. Usage must not imply sponsorship or endorsement.
- **Written Permission / Partnership Distinction:** Supporting USD₮ payments does not grant rights to modify the hexagonal emblem into a circular badge or imply Tether endorsement.
- **Recommendation:** **`REPLACE WITH OFFICIAL ASSET`** (download verbatim from `https://tether.to` Media Assets, or **`REQUEST WRITTEN PERMISSION`** if retaining a circular adaptation).

---

## 3. Consolidated Decision Matrix

| Brand | Current Files | Altered / Non-Official? | Written Permission Required? | Final Recommendation |
| :--- | :--- | :---: | :---: | :--- |
| **Aptos** | `aptos.svg`, `aptos.png` | Yes (custom triangle reconstruction) | Yes if keeping custom asset | **`REPLACE WITH OFFICIAL ASSET`** |
| **Bybit** | `bybit.svg`, `bybit.png` | Yes (custom wordmark + circle) | **Yes** (`media@bybit.com`) | **`REPLACE WITH OFFICIAL ASSET` + `REQUEST WRITTEN PERMISSION`** |
| **Polygon** | `polygon.svg`, `polygon.png` | Unverified provenance + circle wrapper | Yes if non-verbatim | **`REPLACE WITH OFFICIAL ASSET`** |
| **TRON** | `tron.svg`, `tron.png` | Yes (translucent polygons + red stroke) | Yes (prohibited by guidelines) | **`REPLACE WITH OFFICIAL ASSET`** |
| **USDC** | `usdc.svg`, `usdc.png` | Yes (custom paths + `14px` UI render < `32px` min) | Yes if non-compliant | **`REPLACE WITH OFFICIAL ASSET`** (+ enforce `>= 32px` or text chip) |
| **USDT** | `usdt.svg`, `usdt.png` | Yes (circle instead of official hexagon) | Yes (prohibited by guidelines) | **`REPLACE WITH OFFICIAL ASSET`** |

*Note: All 12 files in `public/images/crypto/` remain untouched in the repository until the owner executes replacement or obtains written permissions.*
