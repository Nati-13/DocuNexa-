# DocuNexa 2.0 — Phase 8, Group 6: Payment Receipts & Authenticity
## Readiness Assessment and Implementation Plan

**Document Date:** November 25, 2026  
**Project:** `C:\antigravity\PDF Unit Cutter`  
**Branch:** `feature/shared-support-ticket-system`  
**HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Specification:** [`docs/DOCUNEXA_2.0_PAYMENT_RECEIPTS_AND_AUTHENTICITY_SPECIFICATION.md`](file:///c:/antigravity/PDF%20Unit%20Cutter/docs/DOCUNEXA_2.0_PAYMENT_RECEIPTS_AND_AUTHENTICITY_SPECIFICATION.md) (Rev 2.8.0)  
**Execution Mode:** **READ-ONLY INSPECTION AND PLANNING ONLY**  
**Readiness Classification:** **`NOT READY`** *(Blocked on Group 4 & Group 5 formal closure + explicit Owner Decisions; architecture is ready for staged implementation once gates clear)*

---

## 1. Executive Summary & Readiness Verdict

Phase 8 Group 6 will deliver official, cryptographically verifiable PDF payment receipts for every eligible confirmed DocuNexa payment, accessible via transactional email and authenticated account billing history, and independently verifiable at `/verify-receipt` via QR code.

- **Governance Gate (`NOT READY`):** Per Phase 8 governance, Group 6 implementation **must remain blocked** until **Groups 4 and 5 are formally closed** (or the owner explicitly revises the dependency gate) and the **11 unresolved Owner Decisions** in Section 9 are answered.
- **Technical Readiness:** The repository already has strong foundations (`payment_orders` atomic confirmation RPCs, `fulfillPaymentOrder`, `pdf-lib@1.17.1`, `qrcode@1.5.4`, `nodemailer@10.6.1`, `guardApiRequest` rate limiting, and `telegram_outbox` durable retry patterns). Two new technical capabilities are required: (1) a **dedicated receipt-signing key hierarchy** + **PAdES/PKCS#7 PDF-signature library** (since `pdf-lib` alone cannot embed `/ByteRange` + `/Contents` PDF signatures), and (2) an **additive `payment_receipts` + `payment_receipt_events` + `receipt_email_outbox` schema** with an admin-authorized refund/reversal/void lifecycle.

---

## 2. Actual Repository Baseline (VERIFIED)

- **Git State:** Branch `feature/shared-support-ticket-system`, `HEAD` `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`, `214` entries in `git status --short`.
- **Active Payment Methods (`src/lib/payments/cryptoConfig.ts`):** Polygon USDT, Polygon USDC, Aptos USDT, TRON TRC-20 USDT, Bybit UID Internal Transfer, and 100%-discount coupon redemption. *(No Stripe, Chapa, Telebirr, or card gateways are active.)*
- **Order & Confirmation Flow:**
  - Order creation: `POST /api/payments/create-order` / `POST /api/payments/create` (`atomic_create_or_reuse_payment_order`).
  - Verification & confirmation: `GET /api/payments/bybit/check` verifies on-chain Polygon/Aptos/TRON or Bybit deposits, records `provisional_payment_observations`, calls `confirmPolygonUsdtPaymentAtomic` / `confirm_payment_order_atomic`, and invokes `fulfillPaymentOrder` (`src/lib/payments/subscriptionFulfillment.ts`).
  - Existing `payment_orders` statuses: `pending`, `detected`, `confirmed`, `expired`, `amount_mismatch`, `late_payment`, `cancelled`.
- **Account Billing UI:** `src/app/account/AccountView.tsx` (L335–395) renders user `payment_orders` with plan, coupon/discount, `payment_amount_usdt`, `currency`, `network`, `status`, and block-explorer links.
- **Reusable Infrastructure:**
  - `pdf-lib@1.17.1` (PDF generation), `qrcode@1.5.4` (QR generation), `nodemailer@10.6.1` (`src/lib/auth/email.ts`, Gmail SMTP gated to `VERCEL_ENV === 'production'`), `guardApiRequest` (`src/lib/security/apiGuard.ts`), `node:crypto` (HMAC/Ed25519/SHA-256), and `telegram_outbox` pattern (`20261122000000_unified_support_ticket_system.sql`).
  - Account deletion (`20261124160000_phase8_account_deletion.sql`) retains anonymized `payment_orders` (`user_id` unlinked; statutory retention schedule `UNCONFIRMED`).

---

## 3. Proposed End-to-End Receipt Architecture (PROPOSED)

1. **Authoritative Confirmation Trigger:** Only after `confirm_payment_order_atomic` transitions `payment_orders.status` to `confirmed` (never from frontend redirects, `detected` state, or unverified callbacks) does the server enqueue/execute atomic receipt issuance.
2. **Dual-Layer Cryptographic Authenticity:**
   - **Layer 1 — Canonical Transaction Record Signature (`Ed25519` or `RSA-SHA256`):** Server canonicalizes `{ receipt_number, order_id, amount_usdt, currency, network, tx_id_masked, confirmed_at, status_at_issuance }` and signs with a dedicated **Receipt Signing Key** (`RECEIPT_SIGNING_PRIVATE_KEY` + `key_id`), completely isolated from `CONSENT_SIGNING_SECRET` and Supabase auth keys.
   - **Layer 2 — Genuine PDF-Level Digital Signature (PAdES / PKCS#7):** Embeds a standard PDF `/ByteRange` + `/Contents` signature into the `pdf-lib` generated PDF using a dedicated signing certificate. *Note: Self-signed certificates must NEVER be described as publicly trusted; public trust requires a CA/AATL-issued document-signing certificate (Owner Decision).*
   - **Key Rotation:** Store `key_id` and `public_key_pem` (or certificate thumbprint) in `payment_receipts` / key registry so historical receipts remain verifiable after key rotation.
3. **Official Payment Confirmation PDF:**
   - Contains `DNX-RCP-YYYYMMDD-XXXXXX`, `order_id`, customer email (or masked/registered identifier per policy), payment method & network, masked/truncated `tx_id`, exact decimal amount & currency, discount/coupon (if any), payment & confirmation timestamps, status (`CONFIRMED`), QR code, and verified issuer identity (`DOCUNEXA_COMPANY_*` env vars only; no fabricated entity/tax IDs; explicitly labeled as a payment receipt, not a tax invoice).
4. **Public QR Verification (`/verify-receipt`):**
   - QR resolves to `https://docunexa.pro.et/verify-receipt?id={receipt_number}&token={high_entropy_token}` (`128+` bits CSPRNG token stored as SHA-256 hash).
   - Rate-limited via `guardApiRequest`; returns **minimal public fields only** (receipt number, issuance date, amount/currency, masked TX ref, cryptographic verification status, and live lifecycle state: `Authentic & Confirmed`, `Invalid / Not Found`, `Signature Invalid / Altered`, `Refunded`, `Reversed`, `Voided`, `Temporarily Unverifiable`). Never leaks customer email or `user_id`.
5. **Authenticated Billing History & Durable Email Delivery:**
   - `GET /api/account/receipts` and `GET /api/account/receipts/[receiptId]/download` enforce server-side `user_id === session.user.id` ownership checks (no IDOR).
   - `receipt_email_outbox` tracks `pending` -> `sent` -> `failed` with exponential backoff retries; marks `delivered` only on SMTP transport acceptance (`nodemailer` `accepted` response), never logging PDF bytes or secrets.

---

## 4. Proposed Additive Data Model (PROPOSED)

- **`public.payment_receipts`:**
  - `id` (`UUID PK`), `receipt_number` (`TEXT UNIQUE`, `DNX-RCP-YYYYMMDD-XXXXXX`), `order_id` (`TEXT UNIQUE FK -> payment_orders(order_id)` — strict 1:1 per eligible order), `user_id` (`UUID NULLABLE FK -> auth.users(id) ON DELETE SET NULL` for account-deletion anonymization), `verification_token_hash` (`TEXT NOT NULL`), `canonical_payload` (`JSONB NOT NULL` — immutable snapshot with exact numeric/text decimals, never JS floats), `canonical_signature` (`TEXT NOT NULL`), `pdf_sha256` (`TEXT NOT NULL`), `key_id` (`TEXT NOT NULL`), `lifecycle_status` (`TEXT CHECK IN ('issued','refunded','reversed','voided')`), `storage_path` (`TEXT`), `issued_at` (`TIMESTAMPTZ`).
  - RLS: Service-role write only; authenticated `SELECT` restricted to `auth.uid() = user_id`.
- **`public.payment_receipt_events` (Append-Only):**
  - `id` (`UUID PK`), `receipt_id` (`UUID FK -> payment_receipts(id)`), `event_type` (`issued`, `pdf_signed`, `email_sent`, `refunded`, `reversed`, `voided`), `actor_id` (`UUID`), `reason` (`TEXT`), `created_at` (`TIMESTAMPTZ`).
- **`public.receipt_email_outbox`:**
  - `id` (`UUID PK`), `receipt_id` (`UUID UNIQUE FK`), `recipient_email` (`TEXT`), `status` (`pending`, `sent`, `failed`), `attempts` (`INT`), `last_error` (`TEXT`), `next_retry_at` (`TIMESTAMPTZ`), `sent_at` (`TIMESTAMPTZ`).

---

## 5. Dependency & Infrastructure Assessment

- **Existing Packages:** `pdf-lib@1.17.1` (`MIT`), `qrcode@1.5.4` (`MIT`), `nodemailer@10.6.1` (`MIT-0`) are already installed and compatible.
- **New Package Required for Genuine PDF-Level Signatures:**
  - `pdf-lib` cannot create PKCS#7/CMS `/ByteRange` signatures natively.
  - **Proposed:** `@signpdf/signpdf` + `@signpdf/placeholder-pdf-lib` + `@signpdf/signer-p12` (MIT-licensed, active TypeScript ecosystem, works in Node.js serverless Next.js/Vercel runtime) or a cloud KMS signer. *(Do not install until Group 6 is authorized.)*
- **Infrastructure:** Private Supabase Storage bucket (`payment-receipts`) with signed short-lived download URLs, dedicated `RECEIPT_SIGNING_*` environment variables, and optional CA/AATL document-signing certificate (recurring cost requires owner approval).

---

## 6. Explicit Owner Decisions Required (`OWNER DECISION REQUIRED`)

1. **PDF Certificate Trust:** Self-signed internal certificate (with server-side `/verify-receipt` as trust anchor) vs purchased publicly trusted CA/AATL document-signing certificate?
2. **Certificate & KMS Budget:** Approval for any CA/KMS recurring cost.
3. **Official Issuer Identity:** Exact values for `DOCUNEXA_COMPANY_NAME`, address, and support contact.
4. **Receipt Numbering:** Confirm `DNX-RCP-YYYYMMDD-XXXXXX` format.
5. **Tax Fields:** Confirm whether tax/VAT fields are N/A (omitted) or required.
6. **Eligible Payment Methods:** Confirm all 5 crypto/Bybit methods (and whether 100%-coupon $0 orders receive receipts).
7. **Public `/verify-receipt` Fields:** Confirm exact non-PII fields shown publicly.
8. **Refund / Reversal Authorization:** Define admin-only refund/void approval workflow (since none exists today).
9. **Email Sender Identity:** Confirm Gmail SMTP (`SMTP_USER`) vs dedicated domain sender.
10. **Storage & Retention Policy:** Confirm statutory retention period (currently `UNCONFIRMED`).
11. **Historical Backfill:** Whether prior confirmed `payment_orders` should receive backfilled receipts.

---

## 7. Staged Implementation Sequence & Test Matrix (PROPOSED)

1. **Stage 1–2:** Finalize data model & additive migration (`payment_receipts`, `payment_receipt_events`, `receipt_email_outbox`) + PGlite concurrency tests.
2. **Stage 3–5:** Implement dedicated key hierarchy, canonical signing, `pdf-lib` + `@signpdf` PDF generation/signing, and atomic issuance hook after `confirm_payment_order_atomic`.
3. **Stage 6–8:** Build `/verify-receipt` (rate-limited, zero-PII), `/api/account/receipts` (IDOR-protected), `AccountView.tsx` receipt history, and durable `receipt_email_outbox` worker.
4. **Stage 9–11:** Admin refund/reversal/void lifecycle, 20-case security/concurrency/tamper/anonymization test matrix (unit + PGlite + staging + E2E), independent read-only audit, and owner acceptance.

*(All 20 required acceptance scenarios from Section 8 of the request — single-receipt idempotency, pending/detected rejection, PDF & canonical tamper detection, QR high-entropy enumeration defense, zero-PII public view, IDOR denial, email retry, key rotation, failure recovery, and account-deletion anonymization — will be implemented as automated tests in Stage 10; **none** are claimed passing during this planning phase.)*
