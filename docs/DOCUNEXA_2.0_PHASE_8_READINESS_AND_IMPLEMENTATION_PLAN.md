# DocuNexa 2.0 — Phase 8 Readiness Assessment & Implementation Plan
## Security, Privacy, Legal, Transparency, Accessibility & Payment Receipts Audit

**Document ID:** `DOCUNEXA_2.0_REV_2.8.1_PHASE_8_READINESS_AND_IMPLEMENTATION_PLAN`  
**Date:** November 24, 2026  
**Status:** **READINESS ASSESSMENT & ARCHITECTURAL PLAN — GATED / PENDING OWNER APPROVAL**  
**Workspace:** `C:\antigravity\PDF Unit Cutter`  
**Git Branch:** `feature/shared-support-ticket-system`  
**Commit Baseline HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Execution Authority:** Strictly Planning & Readiness Analysis. Zero code changes, migrations, production activations, or deployments authorized.

---

## 1. Executive Readiness Summary

Phase 8 of DocuNexa 2.0 transitions the platform from functional tool capability into institutional enterprise readiness across **Privacy, Legal Compliance, Transparency, Digital Accessibility, and Financial Integrity**.

This readiness assessment was conducted by directly inspecting the live repository files, dependencies, database types, public routes, and UI components in `C:\antigravity\PDF Unit Cutter`.

### Readiness Verdict:
# **PARTIALLY PREPARED — ARCHITECTURAL FOUNDATION STRONG, CRITICAL IMPLEMENTATION GAPS IDENTIFIED**

```
+----------------------------------------------------------------------------------------------------+
|                                    PHASE 8 READINESS AT A GLANCE                                   |
+------------------------------------+----------------------------------+----------------------------+
| Category                           | Ready / Partially Ready          | Missing / Requires Action  |
+------------------------------------+----------------------------------+----------------------------+
| 1. Privacy & Legal Policies        | 4 Existing Policies (v2026.11)   | Legacy Duplicate Cleanup   |
| 2. Consent & Tracking Defense      | Auth Legal Consent Enforced      | Cookie Banner & Monetag Pre-Consent Blocking Missing |
| 3. Data Minimization & Security    | Client-Side PDF Tools Verified   | Automated Deletion Pipeline Missing |
| 4. Business Identity Transparency  | Config Framework Ready           | Official Corporate Details Unconfirmed |
| 5. Accessibility (WCAG 2.1 AA)     | Ink & Paper Palettes & Key ARIA  | Modal Focus Traps & Audits Incomplete |
| 6. Asset & Font Licensing          | Fonts & Icons Bundled w/ Licenses| Formal License Ledger Needed |
| 7. Official Payment Receipts       | pdf-lib & qrcode Installed       | Full Subsystem & Ledger Missing |
+------------------------------------+----------------------------------+----------------------------+
```

### High-Level Summary:
1. **Existing Strengths:** The client-side privacy foundation is exceptionally strong. All 16 modernized PDF tools operate 100% in local memory with zero server-side byte transmission. Dependencies for PDF generation (`pdf-lib`) and QR codes (`qrcode`) are already installed. Auth signups enforce mandatory legal acceptance in `public.legal_acceptances`.
2. **Major Gaps:** 
   - **Cookie Consent & Monetag Pre-Consent Blocking:** Monetag advertising scripts are injected in `src/app/layout.tsx` without checking user cookie consent. In jurisdictions requiring prior opt-in (GDPR/ePrivacy), this is an immediate compliance blocker.
   - **User Data Deletion:** There is no self-service account deletion endpoint or automated database deletion cascade.
   - **Official Payment Receipts:** The entire end-to-end receipt generation, dual cryptographic signing, public verification page (`/verify-receipt`), and lifecycle sync system is unbuilt.
   - **Business Identity:** Corporate legal identity, registered business address, and official support contacts require explicit Owner confirmation.

---

## 2. Complete Owner Requirement Checklist & Current-State Assessment

Every requirement has been classified against actual repository evidence:

| # | Requirement | Classification | Evidence & Repository Findings | Action Required |
| :-: | :--- | :---: | :--- | :--- |
| **1** | **Privacy Policy** | **Partially Implemented** | `src/app/privacy-policy/page.tsx` exists (18 sections), but legacy duplicate `src/app/privacy/page.tsx` exists. Lacks explicit disclosure of Phase 7 zero-retention AI planners and Telegram data lifecycles. | Consolidate to canonical `/privacy-policy`, redirect `/privacy`, update AI & Telegram data flow disclosures. |
| **2** | **Terms of Service** | **Partially Implemented** | `src/app/terms-of-service/page.tsx` exists, but legacy `src/app/terms/page.tsx` exists. Contains mentions of legacy pricing and unconfirmed business identity. | Consolidate to canonical `/terms-of-service`, redirect `/terms`, harmonize subscription terms ($1/wk, $3/mo, $27/yr). |
| **3** | **Refund Policy** | **Partially Implemented** | `src/app/refund-policy/page.tsx` exists, covers EU statutory waiver for digital service delivery; references `docunexa.security@gmail.com`. | Obtain owner sign-off on formal refund timelines, dispute resolution process, and merchant details. |
| **4** | **Cookie Policy** | **Partially Implemented** | `src/app/cookie-policy/page.tsx` exists; details Supabase session tokens, localStorage preferences, and Monetag ads. | Align policy text with new cookie consent banner categories (Essential, Functional, Analytics, Advertising). |
| **5** | **Cookie Consent Banner** | **Missing** | `src/app/layout.tsx` unconditionally renders `<MonetagZone>` and `<MonetagMainZone>` unless the user is on an excluded route or is already Pro. No consent banner exists. | Build accessible Cookie Consent Banner; implement strict pre-consent blocking of Monetag scripts in opt-in regions. |
| **6** | **Form Consents** | **Partially Implemented** | `src/app/signup/SignupForm.tsx` and `src/app/accept-terms/AcceptTermsForm.tsx` record consent in `legal_acceptances`. Support chat, Telegram, and contact forms lack micro-disclosures. | Add explicit data processing micro-disclosures to support ticket submissions, contact forms, and Telegram onboarding. |
| **7** | **No Unnecessary Data Collection** | **Implemented & Verified** | 16 core tools process documents 100% client-side. AI planners receive only `{ toolId, instruction, totalPages }`. Zero document bytes transmitted. | Preserve zero-byte invariants. Audit server error logs and telemetry endpoints to verify zero PII retention. |
| **8** | **Third-Party SDK & Privacy Audit** | **Partially Implemented** | 17 runtime packages in `package.json`. Subprocessor list at `src/app/subprocessors/page.tsx` documents Vercel, Supabase, Bybit, Monetag, Resend. | Conduct line-by-line privacy audit of all 17 npm packages to confirm zero hidden telemetry or phone-home beacons. |
| **9** | **No Dark Patterns** | **Partially Implemented** | Modal cancel buttons and dismiss controls are functional. However, Monetag ad slots must be clearly delimited to prevent misleading clicks. | Ensure ad banners are explicitly framed with high-contrast "Advertisement" labels; cookie banner must provide equal-prominence "Reject All". |
| **10** | **No Hidden Fees** | **Partially Implemented** | Public pricing stated as Free with ads, or Pro ($1 Weekly, $3 Monthly, $27 Yearly). Lifetime purchasers grandfathered. | Audit all public marketing copy to guarantee 100% pricing harmonization and explicitly state zero auto-renew on one-off crypto purchases. |
| **11** | **No Unsupported Claims** | **Partially Implemented** | Phase 7 Group 2 hid Redact PDF and labeled Edit PDF, Repair, OCR, and PDF/A as Beta. | Audit `src/config/seoInventory.ts` and tool landing pages to remove any residual "Certified PDF/A" or "Military-grade Redaction" marketing text. |
| **12** | **Accurate Business Details** | **Requires Owner Info** | Code contains placeholder emails (`docunexa.security@gmail.com`, `natanemyalew10@gmail.com`); no registered legal entity name or physical address. | **BLOCKER:** Owner must supply verified legal entity name, registered office address, and official support email. |
| **13** | **Unsubscribe Functionality** | **Missing** | Transactional email templates exist in `src/lib/email/templates.ts`, but no marketing unsubscribe endpoint or preference center exists. | Clarify email scope: transactional only (no marketing list). If marketing emails are ever sent, provide automated one-click unsubscribe. |
| **14** | **Data Deletion Option** | **Missing** | Privacy policy mentions GDPR deletion via email. No self-service deletion button in `/account`, no backend route `/api/account/delete`. | Build self-service deletion workflow with password re-auth, cascading profile/ticket scrub, and legal retention exceptions. |
| **15** | **Accessibility Statement** | **Implemented (Needs Audit)**| `src/app/accessibility/page.tsx` exists (v2026.11), detailing WCAG 2.1 AA goals and known canvas limitations. | Conduct technical accessibility audit to substantiate claims made in the published statement. |
| **16** | **Licensed Fonts & Images** | **Implemented & Verified** | `public/standard_fonts/` contains Liberation Sans (OFL) and Foxit fonts with license files; Lucide icons (ISC); proprietary SVG brand marks. | Compile formal asset and font licensing ledger in project documentation. |
| **17** | **Accessibility (a11y) Conformance** | **Partially Implemented** | High contrast Ink & Paper theme; ARIA labels on key dropzones and buttons; basic keyboard navigation. | Fix focus traps in modals (`CutConfirmationModal`, `BybitPaymentModal`); add `aria-live` status regions; verify screen reader readability. |
| **18** | **Payment Receipts & Authenticity** | **Missing** | Full specification drafted (`DOCUNEXA_2.0_PAYMENT_RECEIPTS_AND_AUTHENTICITY_SPECIFICATION.md`). Subsystem unbuilt. | Build end-to-end receipt generation, dual cryptographic signing, public verification page, email delivery, and `/account` profile integration. |

---

## 3. Missing Information Requiring Owner Confirmation

The following business, legal, and operational facts **cannot be invented** and require explicit confirmation from the Product Owner prior to finalizing implementation:

```
[ ] OWNER CONFIRMATION 1: Verified Legal Corporate Entity Name
    Current State: Inconsistent placeholders across codebase.
    Required: Official registered company or trade name (e.g., "DocuNexa Technologies PLC" or sole proprietorship).

[ ] OWNER CONFIRMATION 2: Registered Business Physical Address
    Current State: Missing across all legal policies.
    Required: Official mailing / physical jurisdiction address for legal notices.

[ ] OWNER CONFIRMATION 3: Canonical Support & Privacy Contact Details
    Current State: Conflicting emails (natanemyalew10@gmail.com, docunexa.security@gmail.com, support@docunexa.pro.et).
    Required: Designate the authoritative public support email and DPO/privacy inquiry address.

[ ] OWNER CONFIRMATION 4: Tax Identification Number (TIN / VAT)
    Current State: Unconfigured in receipts and invoices.
    Required: Official Tax ID / VAT number for rendering on official payment receipts (or mark as Tax-Exempt / Pending Registration).

[ ] OWNER CONFIRMATION 5: Authoritative Refund Timeline & Discretion Terms
    Current State: Statutory EU/UK cooling-off waiver documented in refund-policy; dispute resolution timelines unconfirmed.
    Required: Confirm standard turnaround for non-statutory refund evaluations (e.g., 5-7 business days).

[ ] OWNER CONFIRMATION 6: Marketing Email Scope
    Current State: Platform sends strictly transactional emails (order confirmation, password reset, security alerts).
    Required: Confirm whether DocuNexa will EVER send promotional or marketing emails to registered users.
```

---

## 4. Security & Privacy Risk Register

| Risk ID | Severity | Description | Mitigation Strategy in Phase 8 |
| :---: | :---: | :--- | :--- |
| **R-801** | **CRITICAL** | **Third-party advertising scripts (Monetag) load prior to user consent** on public routes in jurisdictions requiring prior opt-in (e.g., GDPR Article 6/7, ePrivacy Directive). | Implement accessible Cookie Consent Banner that gates `<MonetagZone>` execution behind explicit user consent. Default to blocked until affirmative opt-in. |
| **R-802** | **HIGH** | **Lack of self-service account and personal data deletion** creates regulatory exposure under GDPR (Article 17 "Right to Erasure") and CCPA/CPRA. | Build `/api/account/delete` with strict session verification, cascading deletion of profile records, while preserving anonymized tax/accounting payment logs. |
| **R-803** | **HIGH** | **Inconsistent legal and privacy URLs** (`/privacy` vs `/privacy-policy`, `/terms` vs `/terms-of-service`) risk user confusion, split SEO authority, and inconsistent legal acceptance. | Implement Next.js 301 permanent redirects from legacy routes to canonical policy pages; harmonize all internal links and footer references. |
| **R-804** | **MEDIUM** | **Conflicting public contact and pricing statements** ($2 past lifetime purchasers vs $1/wk, $3/mo, $27/yr tiers) could trigger false-advertising or consumer protection claims. | Conduct sitewide string audit to ensure all pricing and support contacts strictly reflect approved terms and grandfathered clauses. |
| **R-805** | **MEDIUM** | **Receipt signature forgery or document alteration** if receipt verification relies merely on unverified offline PDF inspection. | Enforce **dual cryptographic signing**: (1) PDF-level document hash signed with server private key, and (2) Authoritative server-side ledger record queried by QR code. |
| **R-806** | **LOW** | **Keyboard focus traps or missing ARIA announcements** in complex PDF canvas workspaces and payment modals prevent assistive technology users from operating tools. | Audit all modals and interactive controls with keyboard navigation, ensure focus trapping on open, focus restoration on close, and accessible escape keys. |

---

## 5. Architectural Specification: Official Payment Receipts & Authenticity Verification

### 5.1 Dual-Signature Integrity Architecture
As mandated by the Owner, integrity must not rely solely on transaction JSON. The system must implement **both**:

```mermaid
flowchart TD
    subgraph Settlement ["Payment Settlement"]
        W1["Provider Webhook"] --> W2["Timing-Safe Signature Verification"]
        W2 --> W3["Idempotency Gate"]
        W3 --> W4["Confirm Order in payment_orders"]
    end

    subgraph Generation ["Receipt Engine & Dual Signing"]
        W4 --> R1["Build Canonical Transaction JSON Snapshot"]
        R1 --> R2["Compute Transaction Hash & Sign with Server Key"]
        R2 --> R3["Render Official PDF Document via pdf-lib"]
        R3 --> R4["Compute PDF Document Byte Hash (excluding signature container)"]
        R4 --> R5["Embed PDF Document Signature in Custom Catalog & Metadata"]
        R5 --> R6["Save Record to public.payment_receipts"]
    end

    subgraph OnlineVerification ["Public Verification Service (/verify-receipt)"]
        QR["Scan QR Code: /verify-receipt?num=...&token=..."] --> V1["Lookup Authoritative Record in payment_receipts"]
        V1 --> V2["Verify Canonical Server Signature"]
        V2 --> V3["Render Sanitized Authenticity Badge (Zero PII Exposed)"]
    end
```

#### Dual Cryptographic Primitives:
1. **Document-Level Signature (PDF Integrity):**
   - The PDF document content stream and structure are hashed using SHA-256.
   - The hash is signed using the DocuNexa Server Signing Key (Ed25519 or RSA-4096).
   - The resulting signature, key ID, and timestamp are embedded in the PDF document metadata dictionary (`/DocuNexaDocSignature`, `/DocuNexaKeyId`, `/DocuNexaTimestamp`) and rendered in a high-contrast visual authenticity block.
   - Modifying any byte of text, date, amount, or recipient in the PDF breaks the cryptographic hash.
2. **Authoritative Record Signature (Server-Side Verification):**
   - A canonical lexicographically sorted JSON payload containing immutable financial fields is signed and stored in `public.payment_receipts`.
   - The QR code links to `https://docunexa.com/verify-receipt?num=DNX-RCP-YYYYMMDD-XXXXXX&token=TOKEN`.
   - When scanned, the server validates the record against the database and confirms the transaction's authentic, untampered status.

### 5.2 Public Verification Page Privacy Guardrails
To prevent data exfiltration, the public verification endpoint (`/verify-receipt`) must display **strictly minimal confirmation data**:

| Field Displayed on `/verify-receipt` | Redaction / Masking Rule |
| :--- | :--- |
| **Receipt Number** | Full display (e.g., `DNX-RCP-20261124-782194`). |
| **Issuance Date & Time** | Full display in UTC and local format. |
| **Payment Status** | Real-time status badge: `PAID (CONFIRMED)`, `REFUNDED`, `REVERSED`, or `VOID`. |
| **Purchased Item** | Plan name only (e.g., `DocuNexa Pro — 1 Month Ad-Free Access`). |
| **Total Amount Paid** | Net amount and currency (e.g., `3.00 USDT` or `$3.00 USD`). |
| **Payment Network / Provider** | Public network identifier (e.g., `Polygon (PoS)` or `Bybit UID`). |
| **Transaction Reference** | Truncated safe hash (e.g., `0x8f2a...c391`) with explorer link. |
| **Customer Name / Email** | **STRICTLY HIDDEN / NEVER EXPOSED.** |
| **User Account UUID / ID** | **STRICTLY HIDDEN / NEVER EXPOSED.** |
| **Card / Banking Details** | **STRICTLY PROHIBITED.** |

### 5.3 Lifecycle Synchronization (Refund & Void State Machine)
- When a payment is marked `refunded`, `reversed`, or `void` in the administrative dashboard or via webhook:
  - The status in `public.payment_receipts` is updated atomically with `status_updated_at` and `void_reason`.
  - The public `/verify-receipt` page immediately displays a prominent amber/red banner:  
    `VOID — This payment was refunded on [Date]. This receipt is no longer valid proof of active entitlement.`
  - This prevents malicious actors from circulating downloaded PDFs as active proof of payment after receiving a refund.

---

## 6. Proposed Implementation Sequence & Phased Execution Groups

To ensure maximum safety and maintain repository stability, Phase 8 is organized into six self-contained, dependency-aware implementation groups:

```mermaid
flowchart TD
    G1["Group 1: Legal Policies & Pricing Harmonization"] --> G2["Group 2: Cookie Consent Banner & Pre-Consent Blocking"]
    G2 --> G3["Group 3: User Data Deletion & Privacy Rights Workflow"]
    G3 --> G4["Group 4: Accessibility (WCAG 2.1 AA) Remediation & Audit"]
    G4 --> G5["Group 5: Third-Party SDK & Font/Asset Licensing Audit"]
    G5 --> G6["Group 6: Official Payment Receipts & Authenticity Verification"]
```

### Group 1: Legal Policies, Pricing & Business Identity Harmonization
- **Scope:** Canonical policy route consolidation (301 redirects for `/privacy` → `/privacy-policy`, `/terms` → `/terms-of-service`); eliminate unsupported marketing claims (no certified PDF/A or military-grade claims); integrate owner-confirmed business entity details via `src/config/company.ts` and environment variables; harmonize all pricing copy ($1, $3, $27).
- **Prerequisite:** Owner confirmation of Company Details (Item 1-3).
- **Deliverables:** Updated legal pages, consolidated routes, zero-claim verification tests.

### Group 2: Cookie Consent Banner & Pre-Consent Tracking Defense
- **Scope:** Build accessible, non-intrusive Cookie Consent Banner component; implement client-side cookie preference store (`docunexa-consent`); enforce pre-consent blocking of Monetag ad scripts (`<MonetagZone>`) in opt-in regions; provide footer link to re-open cookie preferences anytime.
- **Prerequisite:** Group 1.
- **Deliverables:** `src/components/common/CookieConsentBanner.tsx`, updated `MonetagZone.tsx`, automated consent-blocking tests.

### Group 3: User Data Deletion & Privacy Rights Workflow
- **Scope:** Define data deletion scope and legal retention exceptions (accounting/tax records in `payment_orders`); build authenticated endpoint `POST /api/account/delete`; implement password/session re-authentication gate; cascade deletion of profiles, user sessions, support tickets, and telemetry; add self-service "Delete Account" button in `/account`.
- **Prerequisite:** Group 1.
- **Deliverables:** Account deletion API, UI deletion modal with confirmation safeguard, database cascade cleanup tests.

### Group 4: Accessibility (WCAG 2.1 AA) Remediation & Verification
- **Scope:** Audit and remediate focus management across all modal dialogs (`CutConfirmationModal`, `BybitPaymentModal`, `PdfPreviewModal`); add `aria-live` announcement regions for tool processing progress; verify contrast ratios on all text and button states; reconcile `src/app/accessibility/page.tsx` with verified test results.
- **Prerequisite:** Group 2.
- **Deliverables:** Hardened modal focus traps, screen reader live regions, automated axe-core / Playwright accessibility test suite.

### Group 5: Third-Party SDK & Asset Licensing Audit
- **Scope:** Audit all 17 runtime npm dependencies in `package.json` for telemetry, licensing (MIT, Apache, BSD, ISC), and data transmission; verify bundled font licenses in `public/standard_fonts` (Liberation Sans, Foxit); verify SVG icons and brand assets; publish formal subprocessor and license documentation.
- **Prerequisite:** Group 1.
- **Deliverables:** `docs/DOCUNEXA_2.0_THIRD_PARTY_SDK_AND_LICENSE_AUDIT.md`, updated `src/app/subprocessors/page.tsx`.

### Group 6: Official Payment Receipts & Authenticity Verification Subsystem
- **Scope:** Additive schema migration `public.payment_receipts`; dual cryptographic signing utility (`src/lib/payments/receiptSigner.ts`); PDF receipt generator using `pdf-lib` and `qrcode` (`src/lib/payments/receiptGenerator.ts`); public verification route `src/app/verify-receipt/page.tsx` with zero PII leakage; user profile receipt download table in `src/app/account/AccountView.tsx`; transactional email attachment wiring; refund/void lifecycle synchronization.
- **Prerequisite:** Group 1, Group 3.
- **Deliverables:** Complete receipt generation and verification pipeline, dedicated unit and integration test suite, zero-production activation verification.

---

## 7. Database & Infrastructure Dependencies

```sql
-- Phase 8 Additive Migration Schema (Draft Specification)
-- File: supabase/migrations/20261125000000_phase8_payment_receipts.sql

CREATE TABLE IF NOT EXISTS public.payment_receipts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    receipt_number VARCHAR(32) NOT NULL UNIQUE,
    order_id UUID NOT NULL REFERENCES public.payment_orders(id) ON DELETE RESTRICT,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    
    -- Transaction Financials (Immutable Snapshot)
    amount_total NUMERIC(12, 4) NOT NULL,
    amount_tax NUMERIC(12, 4) DEFAULT 0.0000,
    amount_discount NUMERIC(12, 4) DEFAULT 0.0000,
    currency VARCHAR(10) NOT NULL,
    payment_method VARCHAR(32) NOT NULL,
    provider_reference VARCHAR(128) NOT NULL,
    purchased_item VARCHAR(128) NOT NULL,
    
    -- Sanitized Customer Identity Snapshot
    customer_email VARCHAR(255) NOT NULL,
    customer_name VARCHAR(128),
    
    -- Dual Cryptographic Signatures
    verification_token VARCHAR(64) NOT NULL UNIQUE,
    payload_digest VARCHAR(64) NOT NULL,
    record_signature TEXT NOT NULL,
    pdf_digest VARCHAR(64) NOT NULL,
    pdf_signature TEXT NOT NULL,
    signature_key_id VARCHAR(32) NOT NULL,
    
    -- Lifecycle State
    status VARCHAR(24) NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'refunded', 'reversed', 'void')),
    void_reason TEXT,
    status_updated_at TIMESTAMPTZ,
    
    -- Delivery Tracking
    email_dispatched_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_payment_receipts_lookup ON public.payment_receipts(receipt_number);
CREATE INDEX IF NOT EXISTS idx_payment_receipts_token ON public.payment_receipts(verification_token);
CREATE INDEX IF NOT EXISTS idx_payment_receipts_user ON public.payment_receipts(user_id, created_at DESC);
```

---

## 8. Detailed Test Strategy & Safety Gates

### 8.1 Automated Test Suites to Be Created:
1. `test/phase8-legal-and-pricing-harmony.test.ts`:
   - Verifies 301 redirects for legacy legal paths (`/privacy` → `/privacy-policy`, `/terms` → `/terms-of-service`).
   - Verifies zero instances of unsupported marketing claims ("Certified PDF/A", "Military-grade").
   - Asserts pricing statements match $1, $3, $27 across all pages.
2. `test/phase8-cookie-consent-defense.test.ts`:
   - Verifies Monetag scripts are blocked when consent cookie is absent or rejected.
   - Verifies Monetag scripts initialize only when explicit affirmative consent is granted.
   - Verifies cookie banner UI accessible keyboard dismissal.
3. `test/phase8-user-data-deletion.test.ts`:
   - Verifies deletion endpoint rejects unauthenticated or password-mismatched requests.
   - Verifies cascading deletion cleans profile, auth tokens, and tickets.
   - Verifies financial records in `payment_orders` are retained in anonymized form for statutory accounting compliance.
4. `test/phase8-accessibility-audit.test.ts`:
   - Verifies all modal dialogs trap focus and release focus on `Escape`.
   - Verifies image `alt` attributes and icon ARIA descriptions.
   - Validates color contrast ratios programmatically against WCAG AA 4.5:1 threshold.
5. `test/phase8-payment-receipts-crypto.test.ts`:
   - Generates test receipt PDF; verifies PDF document signature and record signature.
   - Tamper-detection test: modifies 1 byte in the generated PDF; asserts signature validation fails.
   - QR code resolution test: verifies QR URL resolves to `/verify-receipt`.
   - Privacy test: asserts `/verify-receipt` payload contains zero customer email, name, or payment credentials.
   - Lifecycle test: triggers refund transition; asserts verification page displays `REFUNDED` status.
   - Webhook idempotency test: replays webhook; asserts exactly 1 receipt record is created.

### 8.2 Staging & Production Safety Gates:
- **Zero Production Payment Activation:** All receipt generation and webhook tests run strictly against mock or testnet endpoints.
- **Zero Real Email Dispatch During Testing:** Nodemailer configured with mock transport in test environments.
- **Zero Database Drops:** Migration is strictly additive (`CREATE TABLE IF NOT EXISTS`).

---

## 9. Next Actions & Owner Decision Request

To proceed from planning into execution, the following two steps are required:

1. **Review and resolve the Missing Business Information** (Section 3 above):
   - Legal Entity Name
   - Business Physical Address
   - Authoritative Support Email
   - Tax/TIN Number (or tax-exempt indicator)
2. **Authorize Implementation of Group 1 & Group 2**, or provide any adjustments to the proposed implementation sequence.
