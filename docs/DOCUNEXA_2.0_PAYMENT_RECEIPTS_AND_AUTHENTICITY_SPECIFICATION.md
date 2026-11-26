# DocuNexa 2.0 — Official Payment Receipts & Authenticity Verification Specification
## Architectural Blueprint & Security Standard

**Document ID:** `DOCUNEXA_2.0_REV_2.8.0_PAYMENT_RECEIPTS_AUTHENTICITY_SPECIFICATION`  
**Date:** November 24, 2026  
**Status:** **OWNER-APPROVED ARCHITECTURAL SPECIFICATION — PENDING IMPLEMENTATION PLAN**  
**Classification:** Financial Integrity, Cryptographic Verification & Legal Compliance  
**Workspace:** `C:\antigravity\PDF Unit Cutter`  
**Git Branch:** `feature/shared-support-ticket-system`  
**Commit Baseline HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  

---

## 1. Executive Summary & Governance Gate

This document formalizes the mandatory requirements, cryptographic architecture, data lifecycle, and security controls for **DocuNexa Official Payment Receipts & Authenticity Verification**, established as an Owner-Approved Requirement for DocuNexa 2.0.

> [!IMPORTANT]
> **Mandatory Implementation & Production Gates:**
> 1. **Separate Implementation Plan Required:** This feature requires a dedicated, separately reviewed, and approved technical implementation plan prior to code execution.
> 2. **Production Activation Prohibition:** This capability must **NOT** be activated against any production payment provider (Bybit, Chapa, Telebirr, Stripe, or others) without explicit, separate Product Owner authorization.
> 3. **Zero Secret Leakage:** No card numbers (PAN), CVVs, banking credentials, private keys, or provider API secrets may ever appear in receipts, logs, or client-accessible payloads.
> 4. **No Fabricated Business Data:** Corporate identity, tax registration numbers, registered addresses, and contact numbers must be populated strictly from verified system configuration variables (`DOCUNEXA_COMPANY_*`). If unconfigured, honest placeholders must be presented; details must never be hallucinated.

---

## 2. Core Functional Requirements

For every successfully completed payment, DocuNexa must generate and issue an official payment confirmation PDF meeting five inviolable criteria:

```mermaid
flowchart TD
    subgraph Provider ["Payment Gateway / Provider"]
        P1["Payment Settled"] --> P2["Signed Webhook Dispatch"]
    end

    subgraph Server ["DocuNexa Server Core"]
        P2 --> S1["Webhook Signature Validation & Idempotency Check"]
        S1 --> S2["Authoritative Payment Record Confirmed (payment_orders)"]
        S2 --> S3["Generate Unique Receipt Number (DNX-RCP-YYYYMMDD-XXXXXX)"]
        S3 --> S4["Generate Cryptographic Digest & Signature"]
        S4 --> S5["Insert Authoritative Receipt Record (payment_receipts)"]
        S5 --> S6["Render Official Receipt PDF with QR Code"]
    end

    subgraph Delivery ["Dual-Channel Delivery"]
        S6 --> D1["Channel 1: Transactional Email to Customer"]
        S6 --> D2["Channel 2: Authenticated Profile under Billing & Payments"]
    end

    subgraph Verification ["Authenticity & Verification"]
        D1 & D2 --> V1["Scan QR Code / Visit /verify-receipt"]
        V1 --> V2["Server Validates Cryptographic Signature against Authoritative DB"]
        V2 --> V3["Display Real-time Verified Status (Paid, Refunded, Void)"]
    end
```

### 2.1 The Five Pillars of Receipt Authenticity
1. **Cryptographically Digitally Signed:** Each receipt PDF is signed with a server-side cryptographic private key (Ed25519 or RSA-SHA256). Unauthorized post-issuance alterations to dates, amounts, plans, or identifiers invalidate the cryptographic signature and are immediately detectable.
2. **Unique Receipt Number:** Every receipt is assigned an immutable, non-repeating identifier following a standardized sequence format: `DNX-RCP-YYYYMMDD-XXXXXX`.
3. **QR Code Verification Link:** Each receipt features a high-contrast QR code resolving directly to an authoritative verification URL (`https://docunexa.com/verify-receipt?id={receipt_id}&token={verification_token}`).
4. **Authoritative Server-Side Record:** Authenticity does not rely solely on offline document analysis; the verification endpoint queries the authoritative, append-only database record in Supabase.
5. **Lifecycle State Synchronization:** When a payment undergoes an operational lifecycle transition (refund, chargeback reversal, administrative void), the authoritative receipt record is atomically updated, and the public verification page immediately displays the updated state (e.g., `REFUNDED` or `VOID`).

---

## 3. Data Minimization, Privacy & Security Guardrails

### 3.1 Strict Payment Secret Sanitization
| Sensitive Element | Handling Rule | Receipt Representation |
| :--- | :--- | :--- |
| **Card Number (PAN)** | NEVER stored or printed in full. | Masked: `•••• •••• •••• 4242` or omitted entirely. |
| **CVV / CVC** | NEVER captured, stored, logged, or printed. | Strictly prohibited. |
| **Bank Account / IBAN** | Never exposed unmasked. | Masked: `••••••••1234`. |
| **Blockchain Private Keys / Seeds** | Strictly prohibited from system access. | Zero exposure. |
| **Blockchain Transaction Hashes** | Truncated / linked to official block explorer. | E.g., `0x7a8b...3f9c` (safe public reference). |
| **Provider API Secrets** | Server-side environment variables only. | Zero exposure in client bundles or PDFs. |

### 3.2 Authentic Business & Legal Entity Details
All entity metadata rendered on the receipt must be driven by validated configuration:
- `DOCUNEXA_LEGAL_ENTITY_NAME`: Formal registered business name.
- `DOCUNEXA_BUSINESS_TAX_ID`: Official Tax Identification Number / TIN.
- `DOCUNEXA_BUSINESS_ADDRESS`: Verified registered office address.
- `DOCUNEXA_SUPPORT_EMAIL`: Confirmed customer support email address.
- `DOCUNEXA_OFFICIAL_URL`: Canonical web address (`https://docunexa.com`).

*Rule:* If any of these environment variables are absent in a development or staging environment, the receipt generator must output an explicit placeholder (e.g., `[Pending Business Registration Configuration]`) rather than fabricating fictitious corporate details.

### 3.3 Fraud Prevention Realism
- **Watermarks & Permissions:** Passwords, permission flags (disallowing printing or editing), and visual watermarks may be applied as operational deterrents.
- **Explicit Invariant:** Security documentation and user interfaces must **never** claim that PDF permissions provide guaranteed copy or alteration prevention. Genuine document authenticity and non-repudiation are established exclusively through cryptographic signatures and authoritative server-side record verification.

---

## 4. Architectural & Database Schema Design

### 4.1 Authoritative Schema: `payment_receipts`
```sql
-- Migration: Additive payment receipts ledger
CREATE TABLE IF NOT EXISTS public.payment_receipts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    receipt_number VARCHAR(32) NOT NULL UNIQUE,
    order_id UUID NOT NULL REFERENCES public.payment_orders(id) ON DELETE RESTRICT,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    
    -- Transaction Snapshot (Immutable)
    amount_total NUMERIC(12, 4) NOT NULL,
    amount_tax NUMERIC(12, 4) DEFAULT 0.0000,
    amount_discount NUMERIC(12, 4) DEFAULT 0.0000,
    currency VARCHAR(10) NOT NULL, -- 'USD', 'USDT', 'USDC', 'ETB'
    payment_method VARCHAR(32) NOT NULL, -- 'Polygon_USDT', 'Bybit_UID', 'Telebirr', etc.
    provider_reference VARCHAR(128) NOT NULL, -- on-chain tx_hash or gateway payment_id
    purchased_item VARCHAR(128) NOT NULL, -- e.g., 'DocuNexa Pro - Monthly Subscription'
    
    -- Customer Identity Snapshot (Sanitized)
    customer_email VARCHAR(255) NOT NULL,
    customer_name VARCHAR(128),
    
    -- Authenticity & Cryptography
    verification_token VARCHAR(64) NOT NULL UNIQUE,
    payload_digest VARCHAR(64) NOT NULL, -- SHA-256 of canonical JSON transaction snapshot
    digital_signature TEXT NOT NULL, -- Cryptographic signature of payload_digest
    signature_key_id VARCHAR(32) NOT NULL, -- Reference to active public key
    
    -- Lifecycle Status
    status VARCHAR(24) NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'refunded', 'reversed', 'void')),
    void_reason TEXT,
    status_updated_at TIMESTAMPTZ,
    
    -- Storage & Delivery
    pdf_storage_path TEXT, -- Secure S3/Supabase storage path
    email_dispatched_at TIMESTAMPTZ,
    
    -- Timestamps
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Indexing for instantaneous verification and user profile queries
CREATE INDEX IF NOT EXISTS idx_payment_receipts_lookup ON public.payment_receipts(receipt_number);
CREATE INDEX IF NOT EXISTS idx_payment_receipts_verification ON public.payment_receipts(verification_token);
CREATE INDEX IF NOT EXISTS idx_payment_receipts_user ON public.payment_receipts(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_receipts_order ON public.payment_receipts(order_id);
```

### 4.2 Webhook Signature Validation & Idempotency
1. **Webhook Gate:** Incoming payment provider webhooks must be validated using `crypto.timingSafeEqual` over the provider's signature header (e.g. `X-Signature` or HMAC-SHA256).
2. **Idempotency Protection:** Processing must execute inside a database transaction checking `consumed_payment_evidence` or checking for existing `order_id` in `payment_receipts`. If an order has already generated a receipt, redundant events must return HTTP 200 without creating duplicate receipts or re-sending redundant customer emails.

---

## 5. Cryptographic Signing & Document Verification Protocol

### 5.1 Canonical Payload Digest Calculation
To ensure that any alteration of receipt data is detectable, a canonical payload string is constructed:
```typescript
interface CanonicalReceiptSnapshot {
  receiptNumber: string;
  orderId: string;
  userId: string;
  amount: string;
  currency: string;
  purchasedItem: string;
  issuedAt: string; // ISO 8601
  providerReference: string;
}

function computeReceiptDigest(snapshot: CanonicalReceiptSnapshot): string {
  // Deterministic lexicographical JSON serialization
  const canonicalString = JSON.stringify(snapshot, Object.keys(snapshot).sort());
  return crypto.createHash('sha256').update(canonicalString).digest('hex');
}
```

### 5.2 PDF Digital Signature & Verification Token
1. The server signs `payloadDigest` using the DocuNexa Receipt Private Key (Ed25519 or RSA 4096-bit).
2. The resulting signature and `keyId` are embedded into:
   - The PDF document metadata (`/DocuNexaSignature`, `/DocuNexaDigest`, `/DocuNexaKeyId`).
   - A visual cryptographic seal block printed at the bottom of the receipt PDF.
   - The authoritative `payment_receipts` table.
3. The QR code encodes:
   `https://docunexa.com/verify-receipt?num=DNX-RCP-20261124-849201&token=a8f9c0e...`

### 5.3 Authoritative Verification Page (`/verify-receipt`)
When a user, auditor, or customer scans the QR code or opens the verification link:
1. The server loads the receipt record by `receipt_number` and verifies `verification_token`.
2. The server dynamically verifies the cryptographic signature against the public key.
3. The page displays the real-time status banner:
   - **VALID / VERIFIED (Green):** Authentic, tamper-free, payment confirmed.
   - **REFUNDED (Amber):** Payment was refunded on `[Date]`; original receipt is voided.
   - **REVERSED / VOID (Red):** Transaction was canceled or reversed.
   - **TAMPERED / INVALID (Red Alert):** Document hash mismatch or unverified record.

---

## 6. Dual-Channel Delivery Pipeline

```
+---------------------------------------------------------------------------------+
|                               Payment Confirmed                                 |
+---------------------------------------------------------------------------------+
                                         |
                        +----------------+----------------+
                        |                                 |
                        v                                 v
          [Channel 1: Transactional Email]   [Channel 2: Profile / Billing]
          - Dispatched via configured SMTP    - Mounted in /account view
          - Subject: DocuNexa Receipt #[Num]  - Live download button for PDF
          - Includes signed PDF attachment    - Direct link to /verify-receipt
          - Zero tracking pixels / pure text  - Status badge (Paid/Refunded)
```

1. **Transactional Email:** Sent to the user's authenticated email. Employs clean, high-deliverability HTML with the signed PDF receipt directly attached.
2. **Authenticated Account Profile (`/account`):** Under the *Billing & Payments* section, the user's order history is augmented with a "Download Official Receipt" button and a "Verify Authenticity" button for every completed order.

---

## 7. State Machine & Lifecycle Transitions

```mermaid
stateDiagram-v2
    [*] --> Pending: Order Created
    Pending --> Paid: Verified Webhook Settlement
    Paid --> Refunded: Full/Partial Refund Granted
    Paid --> Reversed: Chargeback / Network Reversal
    Paid --> Void: Administrative Invalidation
    
    note right of Paid
      Receipt PDF Generated,
      Signed & Delivered
    end note
    
    note right of Refunded
      Authoritative Record Updated;
      Verification Page Displays "REFUNDED"
    end note
    
    note right of Void
      Authoritative Record Updated;
      Verification Page Displays "VOID"
    end note
```

- When `admin_approve_payment_atomic` or a refund webhook executes, it must trigger a status transition in `payment_receipts`.
- When an updated status is queried on `/verify-receipt`, the system displays the timestamp and reason for the status change, preventing presentation of outdated receipts as active proof of payment.

---

## 8. Release Acceptance Criteria & Implementation Checklist

Prior to activating this capability, the following gates must be satisfied:

- [ ] **Implementation Plan Approval:** Formal engineering plan reviewed and authorized by Owner.
- [ ] **Zero Secret Exposure:** Verified by automated security test that no CVV, PAN, or secret keys exist in database columns or generated PDFs.
- [ ] **Signature Tamper-Detection Test:** Unit tests verify that modifying even 1 byte of receipt payload fails verification.
- [ ] **Idempotency & Replay Defense Test:** Replaying the identical settlement webhook produces exactly 1 receipt record and 1 email dispatch.
- [ ] **QR Code Scannability:** QR code resolves accurately to `/verify-receipt` with valid query parameters.
- [ ] **Offline & Staging Isolation:** Feature thoroughly verified in staging environment using mock webhooks; production payment gateway triggers remain blocked.
- [ ] **Dual Delivery Verification:** Automated test confirms email dispatch queue entry and user profile UI rendering.
- [ ] **Lifecycle Transition Test:** Processing a refund event updates the authoritative receipt status and verification page in real time.
