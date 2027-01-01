# DocuNexa — Third-Party Notices & Asset License Inventory

**Document Version:** 1.1  
**Last Updated:** December 24, 2026  
**Scope:** Runtime npm dependencies (`package.json`), bundled fonts, third-party SDKs/CDNs, and static media/brand assets in `public/`.

---

## 1. Direct Runtime Dependencies (`package.json`)

License identifiers and versions below reflect the runtime dependencies declared in `package.json` and resolved in `package-lock.json`, with bundled license files checked where available. Update this inventory whenever a runtime dependency, bundled font, SDK, CDN, or static asset changes.

| Package | Version | SPDX License | License File Status | Role in DocuNexa |
| :--- | :--- | :--- | :--- | :--- |
| `@pdfsmaller/pdf-decrypt` | `1.0.1` | `MIT` | Verified (`LICENSE` present) | Client-side PDF decryption |
| `@pdfsmaller/pdf-encrypt` | `1.2.0` | `MIT` | Verified (`LICENSE` present) | Client-side PDF encryption |
| `@signpdf/placeholder-pdf-lib` | `4.0.0` | `MIT` | Verified (`package.json`; no separate `LICENSE` file bundled) | Server-side PDF signature placeholder embedding |
| `@signpdf/signer-p12` | `4.0.0` | `MIT` | Verified (`package.json`; no separate `LICENSE` file bundled) | Server-side PKCS#12 PDF signer |
| `@signpdf/signpdf` | `4.0.0` | `MIT` | Verified (`package.json`; no separate `LICENSE` file bundled) | Server-side PDF PKCS#7 signature embedding |
| `@supabase/ssr` | `0.12.7` | `MIT` | Verified (`LICENSE` present) | Server/SSR Supabase auth & cookies |
| `@supabase/supabase-js` | `2.117.2` | `MIT` | Verified (`LICENSE` present) | Supabase auth & database client |
| `@types/qrcode` | `1.5.6` | `MIT` | Verified (`LICENSE` present) | TypeScript definitions for `qrcode` |
| `three` | `0.187.0` | `MIT` | Verified (`package-lock.json`; package metadata declares MIT) | 3D globe and visual analytics rendering |
| `d3-geo` | `3.1.2` | `ISC` | Verified (`package-lock.json`; package metadata declares ISC) | Spherical-coordinate and geographic projection calculations |
| `docx` | `9.7.1` | `MIT` | Verified (`LICENSE` present) | Client-side DOCX generation |
| `jszip` | `3.10.2` | `(MIT OR GPL-3.0-or-later)` | Verified (`LICENSE.markdown` present; MIT elected) | Client-side ZIP archive bundling |
| `lucide-react` | `0.475.0` | `ISC` | Verified (`LICENSE` present) | UI icon components |
| `mammoth` | `1.12.3` | `BSD-2-Clause` | Verified (`LICENSE` present) | Client-side DOCX-to-HTML/text conversion |
| `next` | `15.5.29` | `MIT` | Verified (`LICENSE` present) | Web application framework |
| `node-forge` | `1.4.4` | `(BSD-3-Clause OR GPL-2.0)` | Verified (`LICENSE` present; `BSD-3-Clause` elected) | Server-side PKCS#7 / X.509 certificate verification & test fixture generation |
| `nodemailer` | `10.6.1` | `MIT-0` | Verified (`LICENSE` present) | Server-side SMTP transactional email |
| `pdf-lib` | `1.17.1` | `MIT` | Verified (`LICENSE` present) | Client-side PDF creation & manipulation |
| `@pdf-lib/fontkit` | `1.1.1` | `MIT` | Verified (`package-lock.json`; package metadata declares MIT) | Custom font embedding for Ethiopic-capable searchable PDF text layers |
| `pdfjs-dist` | `4.10.38` | `Apache-2.0` | Verified (`LICENSE` present) | Client-side PDF parsing & canvas rendering |
| `pptxgenjs` | `4.0.1` | `MIT` | Verified (`LICENSE` present) | Client-side PPTX generation |
| `qrcode` | `1.5.4` | `MIT` | Verified (`LICENSE` present) | Payment & share QR code generation |
| `react` | `19.3.0` | `MIT` | Verified (`LICENSE` present) | UI rendering library |
| `react-dom` | `19.3.0` | `MIT` | Verified (`LICENSE` present) | React DOM bindings |
| `tesseract.js` | `7.0.0` | `Apache-2.0` | Verified (`LICENSE` present) | Client-side OCR engine |
| `xlsx` | `0.20.3` | `Apache-2.0` | Verified (`node_modules/xlsx/LICENSE` present) | Client-side spreadsheet conversion |

> **Dual-License Election Notice (`jszip`):** `jszip@3.10.2` is dual-licensed under `MIT OR GPL-3.0-or-later` (`node_modules/jszip/LICENSE.markdown`). DocuNexa elects the **MIT** license terms.  
> **Dual-License Election Notice (`node-forge`):** `node-forge@1.4.4` is dual-licensed under `BSD-3-Clause OR GPL-2.0` (`node_modules/node-forge/LICENSE`). DocuNexa elects the **BSD-3-Clause** license terms.

---

## 2. Bundled Fonts & Standard PDF Font Data (`public/standard_fonts/`)

| Asset / Directory | License | Copyright / Notice | Verification Status |
| :--- | :--- | :--- | :--- |
| `public/standard_fonts/Foxit*.pfb`, `Foxit*.afm` | `BSD-3-Clause` | `Copyright 2014 PDFium Authors` (`public/standard_fonts/LICENSE_FOXIT`) | Verified on disk |
| `public/standard_fonts/Liberation*.ttf` | `SIL OFL 1.1` | `Copyright (c) 2010 Google Corporation` (Arimo/Tinos/Cousine) & `Copyright (c) 2012 Red Hat, Inc.` (`public/standard_fonts/LICENSE_LIBERATION`) | Verified on disk |
| `public/fonts/NotoSansEthiopic-Regular.ttf.b64` | `SIL OFL 1.1` | `Copyright 2022 The Noto Project Authors` (`https://github.com/notofonts/ethiopic`, `https://scripts.sil.org/OFL`) | Verified in TTF `name` table |
| `Fraunces` & `Public Sans` (via `next/font/google` in `src/app/layout.tsx`) | `SIL OFL 1.1` (Google Fonts) | Loaded at build/runtime via `next/font/google` (`fonts.googleapis.com` / `fonts.gstatic.com`) | Verified in `src/app/layout.tsx` |

---

## 3. Static Media, Brand & Third-Party Payment Logos (`public/`) — Owner Verification List

| Asset Filename & Location | Organization / Brand Represented | Repository Source / Permission Record | Required Owner Decision / Evidence | Verification Status |
| :--- | :--- | :--- | :--- | :---: |
| `public/images/docunexa-brandmark.png`, `public/images/docunexa-logo.png`, `public/images/docunexa-wordmark.png`, `public/icon.svg` | **DocuNexa** (First-party project identity) | No separate authorship, font-outline, or assignment record on disk | Confirm original project authorship/ownership and license terms for any embedded shapes | **PENDING OWNER VERIFICATION** |
| `public/images/crypto/aptos.png`, `public/images/crypto/aptos.svg` | **Aptos** (Aptos Foundation / Aptos Labs) | None on disk | Verify compliance with official Aptos brand guidelines or obtain written permission, or replace with text badge | **PENDING OWNER VERIFICATION** |
| `public/images/crypto/bybit.png`, `public/images/crypto/bybit.svg` | **Bybit** (Bybit Fintech Ltd) | None on disk | Verify compliance with official Bybit brand guidelines or obtain written permission, or replace with text badge | **PENDING OWNER VERIFICATION** |
| `public/images/crypto/polygon.png`, `public/images/crypto/polygon.svg` | **Polygon** (Polygon Labs) | None on disk | Verify compliance with official Polygon brand guidelines or obtain written permission, or replace with text badge | **PENDING OWNER VERIFICATION** |
| `public/images/crypto/tron.png`, `public/images/crypto/tron.svg` | **TRON** (TRON DAO / TRON Foundation) | None on disk | Verify compliance with official TRON brand guidelines or obtain written permission, or replace with text badge | **PENDING OWNER VERIFICATION** |
| `public/images/crypto/usdc.png`, `public/images/crypto/usdc.svg` | **USD Coin (USDC)** (Circle Internet Financial) | None on disk | Verify compliance with official Circle/USDC brand guidelines or obtain written permission, or replace with text badge | **PENDING OWNER VERIFICATION** |
| `public/images/crypto/usdt.png`, `public/images/crypto/usdt.svg` | **Tether (USDT)** (Tether Holdings) | None on disk | Verify compliance with official Tether brand guidelines or obtain written permission, or replace with text badge | **PENDING OWNER VERIFICATION** |

---

## 4. Third-Party External SDKs, Scripts & Endpoints

| Provider / Endpoint | Trigger / Consent Gate | Data Sent | Operational & Privacy Notes |
| :--- | :--- | :--- | :--- |
| **Vercel** | Always active (hosting) | Standard HTTP request headers, IP (ephemeral routing) | Serves Next.js app & edge/serverless functions. |
| **Supabase** | Account auth, payments, support tickets, consent log | Account email, auth session, order/subscription state, consent proof | Isolated non-prod vs production projects; no PDF documents stored. |
| **Monetag** (`https://al5sm.com/tag.min.js`, `https://quge5.com/88/tag.min.js`) | Strictly gated: `advertising` cookie consent = true AND Free plan AND public non-excluded route AND `VERCEL_ENV === 'production'` | Standard browser ad-tag request headers & page URL | Blocked pre-consent; suppressed on `/admin`, `/auth`, `/login`, `/signup`, `/account`, `/choose-plan`, `/api`, and dev/preview. |
| **jsDelivr CDN** (`https://cdn.jsdelivr.net`) | On-demand when user runs OCR PDF (`tesseract.js`) | HTTP GET for public `.traineddata.gz` model weights | Zero user document bytes or text transmitted. |
| **Google Fonts** (`fonts.googleapis.com`, `fonts.gstatic.com`) | `next/font/google` (`Fraunces`, `Public Sans`) | Standard font asset requests (when not self-hosted by Next.js build) | Typography only. |
| **Telegram** (`https://api.telegram.org`, `https://telegram.org/js/telegram-web-app.js`) | Server bot notifications/support; WebApp SDK loaded only on `/telegram-app` | Support ticket reference/message or Telegram Mini App initData | No PDF documents transmitted. |
| **NVIDIA API Catalog** (`https://integrate.api.nvidia.com/v1`) | Conditional non-production integration for `/api/ai/tool-planner`, `/api/ai/instruction-parser`, and optional Telegram AI. Requires explicit global/task feature switches and server credentials; Telegram AI is disabled by default. Vercel Production hard-disables global AI. | When a separately approved commercial endpoint is enabled: natural-language tool instructions plus bounded structural metadata (e.g., tool IDs, page/image counts, anonymous file indices, merge-file counts, per-file page counts, and per-file byte sizes); Telegram AI may receive user chat text and recent bot conversation context only when separately enabled. | The API Catalog trial endpoint is synthetic-evaluation-only and rejects real customer instructions, Telegram chat text, document content, and personal data. **Never** receives PDF bytes, extracted document text, filenames, or page images. Production customer traffic requires a separately approved commercial endpoint and a separate commercial agreement. |
| **Configurable website support rewrite endpoint** (external OpenAI-compatible provider selected by deployment configuration) | Requires the dedicated website-support feature flag and provider credentials outside Production; no provider request is sent when credentials are absent; Vercel Production is hard-disabled. | A verified knowledge-base answer and a fixed rewrite instruction only; the visitor's original message and conversation history are not forwarded. | The provider hostname and terms depend on deployment configuration and must be reviewed before enabling. Without a configured provider key, the route uses the offline guide and human-support fallback. |
| **Google Gmail SMTP** (`smtp.gmail.com` via `nodemailer`) | Production password recovery / welcome emails (`VERCEL_ENV === 'production'`) | Recipient email address, recovery code / welcome template | Uses `nodemailer`; Resend SDK is not installed or active. |
| **Payment Verification APIs & Public RPCs** (`api.bybit.com`, `api.mainnet.aptoslabs.com`, `api.trongrid.io`, Polygon public RPCs) | Server-side payment verification on checkout/reconciliation | Transaction ID / deposit query parameters | Public read-only blockchain RPCs / Bybit v5 API; no document data. |

---

## 5. `npm audit` Vulnerability Snapshot (December 20, 2026)

The GitHub Actions full and production dependency audits on release-candidate commit `05fb13ffa77a4e094c5c12180fdd2cc52cbf1dc4` completed successfully on December 20, 2026. The audit workflow reported:

- **Full dependency tree (`npm audit`, including development dependencies):** 0 reported vulnerabilities.
- **Production dependency tree (`npm audit --omit=dev`):** 0 reported vulnerabilities.

This is a time-bounded npm advisory result for the dependency lockfile at that commit. It does **not** certify that the application has no code-level, configuration, secret-management, supply-chain, or operational security issues. It does not replace ongoing dependency monitoring, source review, authenticated security testing, or a complete scan of every historical repository commit. Re-run both audits after dependency changes and before each release.

The earlier November 25, 2026 vulnerability counts below have been superseded by this CI result; they are not the current lockfile status.
