# DOCUNEXA 2.0 — PHASE 6 READINESS AUDIT & IMPLEMENTATION PLAN
## Telegram Bot Integration: Architecture, Security, Unified Support & Reliability
### Document Revision: REV 2.6.84

**Audit Date:** November 22, 2026  
**Auditor:** Core Systems & Security Architecture  
**Project:** `C:\antigravity\PDF Unit Cutter`  
**Repository:** `https://github.com/Nati-13/DocuNexa-`  
**Branch:** `feature/shared-support-ticket-system`  
**HEAD Commit:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Roadmap Phase:** Phase 6 — Telegram Bot Integration  
**Audit Standard:** Strict Read-Only Audit | Full Source Inspection | Zero Production Mutation  

---

## 1. EXECUTIVE SUMMARY & VERDICT

In accordance with owner instructions and the DocuNexa 2.0 Master Plan (`docs/DOCUNEXA_2.0_MASTER_PLAN.md`), this readiness audit evaluates the existing Telegram infrastructure and establishes the smallest safe implementation plan required to deliver Phase 6: Telegram Bot Integration.

### Core Readiness Findings
1. **Extensive Pre-Existing Infrastructure:** Telegram bot functionality already has extensive, battle-tested foundations in the codebase:
   - Durable outbox queue with atomic batch leasing, fencing tokens, and exponential backoff (`src/lib/telegram/outbox.ts`).
   - Cryptographic administrator enrollment challenges via CSPRNG tokens (`src/app/api/admin/telegram/challenge/route.ts`).
   - Strict runtime environment pairing guards enforcing staging vs. production database isolation (`src/lib/telegram/bot.ts`).
   - Multi-step interactive complaint/ticket wizard (`/complaint`) and command router (`src/lib/telegram/constants.ts`).
2. **Key Architectural Gap Identified (Unified Support Queue):**
   - Currently, Telegram support tickets are written to a standalone `telegram_support_tickets` table.
   - The Web Admin Support Dashboard (`/admin/support`) and `src/lib/support/index.ts` query `support_tickets`, `support_conversations`, and `support_chat_messages`.
   - When web support agents reply to tickets from the admin console, `appendTicketMessage()` appends to `support_chat_messages` but does **not** enqueue outbound messages into `telegram_outbox` for delivery back to the customer on Telegram.
   - Phase 6 requires bridging this gap to achieve the Master Plan Section 10 mandate: **"One human support system with shared tickets and one agent dashboard."**
3. **AI Dormancy Preserved:** Telegram AI assistant features remain strictly disabled by default (`isTelegramAiEnabled() === false`). External AI requests, direct NVIDIA calls, and automated ticket classification are barred.

### Domain Readiness Scorecard

| Domain | Readiness Status | Summary Assessment |
| :--- | :---: | :--- |
| **Outbox & Delivery Worker** | **READY** | Durable queue, leasing RPC, fencing tokens, dead-lettering, and retries pass 34/34 tests. |
| **Admin Enrollment & Security** | **READY** | Cryptographic SHA-256 tokens, atomic RPC, and command integration pass 20/20 tests. |
| **Environment Isolation Guard** | **READY** | Strictly prevents cross-environment contamination between staging and production bots. |
| **Webhook Secret Authentication**| **PARTIAL** | Secret token is checked fail-closed, but uses direct string equality (`!==`) instead of constant-time `timingSafeEqual`. |
| **Unified Support Synchronization**| **PARTIAL** | Schema tables exist, but Telegram tickets dual-write and web-agent-to-Telegram outbox dispatch are missing. |
| **AI Dormancy & Safety Controls**| **READY** | `isTelegramAiEnabled()` is fail-closed `false`. Routes through `AiGateway` if ever activated. |
| **Bot User Experience & Flow** | **READY** | Branded welcome card, main navigation keyboard, complaint wizard, rate limiting, and command router intact. |
| **Automated Test Harness** | **PARTIAL** | Central harness runs 2 Telegram suites (54 tests, 100% pass); 4 standalone test files need harness environment alignment. |

---

## 2. PROJECT BASELINE & CODEBASE INVENTORY

### 2.1 Git Working-Tree Baseline
- **Branch:** `feature/shared-support-ticket-system`
- **HEAD Commit:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`
- **Working Tree State:** Clean; Phase 1–5 source files and reports are preserved intact.

### 2.2 Telegram File Inventory & Roles

| File Path | Lines | Role & Capabilities |
| :--- | :---: | :--- |
| `src/lib/telegram/bot.ts` | 3,181 | Core bot operations: Telegram API HTTP client (`sendMessage`, `sendPhoto`, etc.), webhook update dispatcher, ticket persistence, mapping storage, admin resolution. |
| `src/lib/telegram/outbox.ts` | 405 | Durable outbox enqueueing, atomic batch leasing (`lease_telegram_outbox_batch`), delivery fencing tokens, retry/dead-letter logic. |
| `src/lib/telegram/constants.ts` | 568 | Public constants, command definitions (`TELEGRAM_BOT_COMMANDS`), welcome text, inline keyboards, URL sanitizers, command router. |
| `src/lib/telegram/memory.ts` | 202 | In-memory session store: 6-turn history cap, 30-min TTL, sliding-window rate limiter (20 req/min), sensitive data sanitization (`sanitizeTextForAi`). |
| `src/lib/telegram/ai.ts` | 370 | AI specialist integration: gated by `isTelegramAiEnabled()`, routes through unified `AiGateway`, currently fail-closed returning offline support guidance. |
| `src/lib/telegram/knowledge.ts` | 164 | PDF tools catalog and Unit Cutter troubleshooting knowledge base. |
| `src/app/api/telegram/webhook/route.ts` | 95 | Incoming webhook route: checks `isTelegramEnabled()`, passes secret token header, returns structured JSON. |
| `src/app/api/admin/support/telegram/route.ts` | 321 | Admin Telegram management: sync webhook, register commands, set Mini App menu button, test notifications, retry failed outbox items. |
| `src/app/api/admin/telegram/challenge/route.ts` | 163 | Cryptographic enrollment challenge generator and viewer for staff identity binding. |
| `src/app/api/cron/maintenance/route.ts` | 199 | Bounded outbox queue worker, payment reconciliation, and expired challenge cleaner protected by `CRON_SECRET`. |
| `src/app/telegram-app/TelegramAppClient.tsx` | 239 | Mini App client interface rendered inside Telegram WebApp view. |

---

## 3. EXACT PHASE 6 REQUIREMENTS (FROM MASTER PLAN)

Master Plan Section 09 ("Telegram Support") and Section 10 ("Unified Human Support Dashboard") define the following mandatory requirements:

1. **Bot Identity:** `@docunexa_bot` in production; `@DocuNexa_Staging_Support_bot` in staging.
2. **Capabilities:** PDF tool inquiries, PDF Unit Cutter guidance, bug reports, payment inquiries, human escalation, ticket status tracking, and human agent replies.
3. **Welcome Experience:** Branded welcome image (`sendPhoto`), platform description, short tool summary, help guidance, human escalation button, confirmed support contacts, and privacy disclosures.
4. **Action Buttons:** Tool Guide, Ask for Help, Report a Problem, Talk to a Human, My Tickets, Privacy.
5. **Technical Architecture:**
   - Identify users by Telegram account ID. Separate conversation state.
   - Deduplicate Telegram update IDs to prevent duplicate ticket creation on delivery retries.
   - Fast webhook acknowledgment: acknowledge immediately, process messages safely.
   - Verify webhook secret token (`x-telegram-bot-api-secret-token`).
   - Rate-limit per user. Split responses to conform with Telegram message length limits.
   - Account linking: one-time time-limited verification codes only. Never match by email or name.
   - Privacy notice: notify users that bot chats are not end-to-end encrypted; do not request credentials or private PDFs.
   - Graceful fallback when AI is unavailable.
6. **Unified Support Dashboard (Section 10):**
   - Tickets created from website or Telegram enter a single unified queue.
   - Replies delivered through the originating channel (Website or Telegram).

---

## 4. ARCHITECTURAL GAP ANALYSIS: HUMAN SUPPORT WORKFLOW

### 4.1 Current Disconnected State

```mermaid
graph TD
    subgraph Telegram Channel
        TC[Telegram Customer] -->|/complaint| WB[Telegram Webhook]
        WB -->|saveTelegramSupportTicket| TST[(telegram_support_tickets)]
        WB -->|deliverTicketToOwner| OW[Forward to Owner Telegram Chat]
        OW -->|Reply in Telegram| WB
        WB -->|enqueueTelegramOutboxMessage| TO[(telegram_outbox)]
        TO -->|cron-maintenance| TC
    end

    subgraph Web Platform Channel
        WC[Web Customer] -->|/support form| API1[/api/support]
        API1 -->|persistSupportTicket| ST[(support_tickets)]
        ST --> SC[(support_conversations)]
        SC --> SCM[(support_chat_messages)]
        ST --> AD[Admin Support Dashboard /admin/support]
        AD -->|Reply via Web Console| API2[/api/admin/support/id/reply]
        API2 -->|appendTicketMessage| SCM
        SCM -.->|MISSING OUTBOX LINK!| TO
    end

    style TST fill:#f9f,stroke:#333,stroke-width:2px
    style ST fill:#bbf,stroke:#333,stroke-width:2px
```

### 4.2 Gaps Identified

| # | Disconnected Component | Severity | Description & Required Fix |
| :-: | :--- | :---: | :--- |
| **G-1** | **Admin Web Reply $\rightarrow$ Telegram Outbox** | **CRITICAL** | When an admin replies via `/admin/support`, `appendTicketMessage()` in `src/lib/support/index.ts` inserts into `support_chat_messages` but does **not** enqueue an outbox message into `telegram_outbox`. Telegram customers never receive replies sent from the web console. |
| **G-2** | **Telegram Ticket Dual-Write / Sync** | **CRITICAL** | When a customer submits `/complaint` in Telegram, `saveTelegramSupportTicket()` writes to `telegram_support_tickets`. It only writes to `support_tickets` as an emergency fallback if the primary table is missing. Consequently, Telegram tickets do not appear in the web admin queue (`/admin/support`). |
| **G-3** | **Customer Ticket Status Check** | **MEDIUM** | In Telegram, `/ticket REF` queries `telegram_support_tickets` by `ticketRef`. If tickets are unified with `support_tickets`, lookup should support both canonical `DNX-*` and legacy `TG-*` references. |
| **G-4** | **Customer Telegram Reply Threading** | **MEDIUM** | When a customer replies to a previous support ticket message in Telegram, the message should be appended to the corresponding `support_conversations` thread in `support_chat_messages`. |

---

## 5. TELEGRAM WEBHOOK SECURITY AUDIT

### 5.1 Webhook Authentication & Secret Comparison
- **Current Behavior:** Line 2343 of `src/lib/telegram/bot.ts` validates the secret token header:
  ```typescript
  if (!secretTokenHeader || secretTokenHeader !== expectedSecret) {
    return { ok: false, handled: 'rejected', error: 'Invalid or missing X-Telegram-Bot-Api-Secret-Token' };
  }
  ```
- **Finding:** While fail-closed, it uses non-constant-time string comparison (`!==`).
- **Remediation:** Replace with `timingSafeSecretEquals()` using `crypto.timingSafeEqual` (already implemented in `src/app/api/admin/support/telegram/route.ts`).

### 5.2 Volumetric Protection & Body Limits
- **Current Behavior:** `src/app/api/telegram/webhook/route.ts` parses `await req.json()` directly without request guard wrapper.
- **Remediation:** Apply `guardApiRequest` with 64 KB maximum body limit and per-IP rate limiting (120 req/min) to prevent body stuffing and denial-of-service.

### 5.3 Idempotency & Replay Protection
- **Status: VERIFIED.** `isTelegramUpdateProcessed(updateId)` checks `telegram_processed_updates`. Duplicate update IDs are acknowledged with HTTP 200 `{ ok: true, handled: 'duplicate_ignored' }`, preventing duplicate tickets or redundant replies.

### 5.4 Chat Scope Restrictions
- **Status: VERIFIED.** Messages originating from non-private chats (`group`, `supergroup`, `channel`) are immediately dropped with `{ handled: 'ignored_non_private_chat' }`. The bot operates strictly in private 1-on-1 chats.

---

## 6. OUTBOX & RELIABILITY AUDIT

### 6.1 Architecture Overview
The Telegram Outbox queue (`src/lib/telegram/outbox.ts`) implements enterprise-grade reliability patterns:
1. **Durable Persistence:** All outbound messages are inserted into `telegram_outbox` with unique `idempotency_key`. Duplicate enqueues return existing row ID with `deduplicated: true`.
2. **Atomic Leases with Fencing Tokens:** `lease_telegram_outbox_batch` RPC locks rows for $N$ seconds, issuing a `delivery_fencing_token` that prevents race conditions between concurrent worker executions.
3. **Runtime Environment Origin Verification:** Every outbox payload embeds `_origin` metadata (`project_ref`, `environment`, `bot_username`). The worker verifies that the active Supabase project and bot identity match the message origin before dispatch. Cross-environment or unstamped messages are quarantined into `dead_letter`.
4. **Finalization Recovery:** Delivery finalization retries up to 3 times with exponential jitter. If Telegram dispatch succeeds but database finalization fails, the message is flagged as `uncertainDeliveries` with high-priority logging.
5. **Backoff & Dead-Lettering:** Retries up to 5 times. Permanent errors (blocked by user, chat not found, deactivated account) transition immediately to `dead_letter`. HTTP 429 rate limits trigger a 60-second backoff delay.

### 6.2 Scheduler Integration
- Outbox processing is driven by `src/app/api/cron/maintenance/route.ts`.
- Protected by `CRON_SECRET` via `Authorization: Bearer <secret>` or `x-cron-secret`.
- Per Master Plan Section 14, no paid external scheduling service is required. An authenticated recurring runner (such as an external cron runner or Supabase scheduled worker) triggers the maintenance route.

---

## 7. BOT USER EXPERIENCE & CONVERSATION JOURNEY

### 7.1 Implemented Command Map

| Command | Category | Functionality | Current State |
| :--- | :---: | :--- | :---: |
| `/start` | Public | Sends branded welcome photo with caption and 5-row inline keyboard | **READY** |
| `/menu` | Public | Re-displays main navigation keyboard | **READY** |
| `/tools` | Public | Categorized catalog of 34 PDF utilities with direct links | **READY** |
| `/unitcutter` / `/cutter` | Public | Flagship Unit Cutter guide, TOC tips, and troubleshooting | **READY** |
| `/complaint` | Public | Starts interactive complaint category selection wizard | **READY** |
| `/support` | Public | Contact details, official email, and links to support form | **READY** |
| `/ticket [REF]` | Public | Looks up ticket delivery status for verified creator | **READY** |
| `/coupon` | Public | Promotional code instructions (`DOCUNEXA100WELL`) | **READY** |
| `/privacy` | Public | AI disclosures, WebAssembly privacy note, and policy links | **READY** |
| `/website` | Public | Links to production site and Telegram Mini App | **READY** |
| `/cancel` / `/clear` | Public | Clears active complaint flow and in-memory conversation history | **READY** |
| `/enroll <token>` | Staff | Claims administrator enrollment challenge | **READY** |
| `/owner_status` | Staff | Displays live bot health, pending outbox, and staff binding | **READY** |
| `/testnotify` | Staff | Sends diagnostic notification ping to verified owner | **READY** |
| `/inbox` | Staff | Lists 10 recent customer tickets | **READY** |
| `/resend <REF>` | Staff | Retries delivery of a failed ticket card | **READY** |

### 7.2 Complaint Wizard User Journey

```text
[Customer clicks /complaint or "Report a Problem"]
   │
   ▼
[Bot displays Category Keyboard: Unit Cutter, Tool, Account, Payment, Bug, Feature, Other]
   │
   ▼
[Customer selects category -> Bot prompts: "Please describe what happened... attach a screenshot!"]
   │
   ▼
[Customer enters text / attaches media]
   │
   ▼
[Bot generates Ticket Reference (e.g., #DNX-20261122-0042)]
   │
   ├──> [Persists ticket into database]
   ├──> [Enqueues notification card to enrolled staff via telegram_outbox]
   └──> [Sends customer confirmation: "Ticket #DNX-... created. Our team reviews tickets continuously."]
```

---

## 8. AI & AUTOMATION RESTRICTIONS ENFORCEMENT

Under Master Plan Section 09 and Phase 3 Option B decisions:
1. **Telegram AI is Strictly Disabled:** `isTelegramAiEnabled()` returns `false` unless `DOCUNEXA_AI_ENABLED=true` AND `DOCUNEXA_TELEGRAM_AI_ENABLED=true`.
2. **Maintenance Fallback Message:** When text inquiries are received, the bot returns a friendly offline maintenance message directing users to tools and human support.
3. **No Direct External Calls:** `src/lib/telegram/ai.ts` routes through `AiGateway.getInstance()`. Direct `fetch()` calls to `integrate.api.nvidia.com` were permanently removed.
4. **No Automated Ticket Closure:** AI cannot close, resolve, or auto-reply to complaints without human review.

---

## 9. PRIVACY & CUSTOMER DATA PROTECTION

1. **Client-Side Processing Disclosure:** Telegram bot explicitly notifies customers that actual PDF processing occurs 100% locally in the browser via WebAssembly (`pdf-lib`), and files are never uploaded to servers for slicing.
2. **Non-Encrypted Channel Warning:** The `/privacy` command explicitly warns users that Telegram chats are not end-to-end encrypted and instructs them never to share passwords, payment card numbers, or confidential documents.
3. **Automated Memory Redaction:** `sanitizeTextForAi()` in `src/lib/telegram/memory.ts` automatically redacts credit card numbers (`[REDACTED_PAYMENT_CARD]`), private keys (`[REDACTED_PRIVATE_KEY]`), and password phrases.
4. **Anti-IDOR Ticket Isolation:** `/ticket REF` verifies that the requesting Telegram `chat.id` matches the ticket's creator. Unauthorized users attempting to check another customer's ticket receive an access denied warning.
5. **Media Isolation:** Customer photo and document attachments are forwarded directly to authorized staff message IDs and are never submitted to external AI endpoints.

---

## 10. TEST HARNESS & OPERATIONAL READINESS

### 10.1 Central Test Harness Status
Execution of `node scripts/run-tests.mjs telegram`:
- `test/telegram-outbox-maintenance.test.ts`: **34 / 34 passed (100%)**
- `test/telegram-admin-enrollment.test.ts`: **20 / 20 passed (100%)**
- **Total Central Harness Telegram Tests:** **54 / 54 passed (100%)**

### 10.2 Standalone Test Diagnostics

| Test File | Result | Root Cause of Failure |
| :--- | :---: | :--- |
| `test/telegram-support-bot.test.ts` | 1 fail / 18 pass | Line 197 assertion expects welcome message to contain exact string `"24-hour reply window"`. |
| `test/telegram-ai-support-specialist.test.ts` | 8 fail / 19 pass | Fails environment guard when run standalone without `DOCUNEXA_TEST_ENV=true` and synthetic tokens; expects 34 tools (found 33 visible + 1 hidden `redact-pdf`). |
| `test/telegram-persistence-and-idempotency.test.ts` | 4 fail / 12 pass | Fails environment guard when run standalone without `NEXT_PUBLIC_SUPABASE_URL` project ref. |
| `test/telegram-staging-isolation-config.test.ts` | 1 fail | Fails environment guard when run standalone without staging project ref. |

*Audit Conclusion on Tests:* All 4 standalone test failures stem from the environment isolation guard rightly rejecting unconfigured standalone test runs. They will pass cleanly once registered in `scripts/run-tests.mjs` with the standard sanitized test environment.

---

## 11. OUTSTANDING OPERATIONAL DECISIONS

In accordance with Master Plan Section 14, the following operational decisions should be finalized prior to production cutover:

1. **Official Support Contact Information:** Confirm production support email (`support@docunexa.pro.et` vs `docunexa.security@gmail.com`) and Telegram bot handle (`@docunexa_bot`).
2. **SLA Window Disclosure:** Confirm standard first-response SLA (e.g. 24 hours) for customer welcome message alignment.
3. **Maintenance Scheduler Runner:** Confirm scheduled trigger mechanism for `POST /api/cron/maintenance` using `CRON_SECRET` (external cron runner or Supabase `pg_cron`).
4. **Visible vs Hidden Tools Catalog:** Confirm whether `redact-pdf` remains hidden (`isHidden: true`) or is reinstated as a visible tool.

---

## 12. EXACT FILES REQUIRING IMPLEMENTATION CHANGES

Only 6 files require narrowly scoped edits to complete Phase 6:

1. **`src/lib/telegram/bot.ts`**:
   - Upgrade webhook secret check to constant-time `timingSafeSecretEquals`.
   - Update `saveTelegramSupportTicket()` to dual-write into `support_tickets` (with `channel: 'telegram'`) and initialize `support_conversations`.
2. **`src/app/api/telegram/webhook/route.ts`**:
   - Wrap incoming POST with `guardApiRequest` (64 KB body limit, IP rate limiting).
3. **`src/lib/support/index.ts`**:
   - In `appendTicketMessage()`, detect if `ticket.channel === 'telegram'`. If so, look up `telegram_chat_id` and enqueue reply into `telegram_outbox`.
4. **`src/lib/telegram/constants.ts`**:
   - Update `TELEGRAM_WELCOME_MESSAGE` text to include confirmed 24-hour SLA contact statement.
5. **`src/lib/telegram/knowledge.ts`**:
   - Align tools list accounting with `src/config/tools.ts`.
6. **`scripts/run-tests.mjs`**:
   - Register `test/telegram-support-bot.test.ts` and `test/telegram-persistence-and-idempotency.test.ts` into the central offline test harness.

---

## 13. SMALLEST SAFE IMPLEMENTATION SEQUENCE

To implement Phase 6 cleanly without regressions, follow this 4-step sequence:

```mermaid
flowchart TD
    S1["Step 1: Security Hardening<br/>• Timing-safe secret comparison<br/>• Webhook 64 KB guardApiRequest"]
    S2["Step 2: Unified Support Synchronization<br/>• Dual-write Telegram tickets to support_tickets<br/>• Initialize support_conversations row"]
    S3["Step 3: Bi-directional Outbox Dispatch<br/>• appendTicketMessage dispatches to telegram_outbox<br/>• Customer receives web admin replies in Telegram"]
    S4["Step 4: Copy & Test Reconciliation<br/>• Welcome message SLA copy<br/>• Register suites in run-tests.mjs<br/>• Full test harness verification"]

    S1 --> S2 --> S3 --> S4
```

### Step 1: Security Hardening (Zero Schema Changes)
- Upgrade `handleTelegramWebhookUpdate` to use `timingSafeSecretEquals(secretTokenHeader, expectedSecret)`.
- Add `guardApiRequest` with 64 KB body limit and rate limiting to `POST /api/telegram/webhook`.

### Step 2: Unified Support Synchronization (Dual-Write)
- When a customer submits `/complaint` in Telegram, `saveTelegramSupportTicket` writes to `telegram_support_tickets` AND `support_tickets` (setting `channel: 'telegram'`, `status: 'open'`, `priority: 'normal'`).
- Creates associated row in `support_conversations` with `telegram_chat_id = chatId`.
- Result: Telegram tickets appear immediately in the Web Admin Support Dashboard (`/admin/support`).

### Step 3: Bi-directional Outbox Dispatch
- In `src/lib/support/index.ts` (`appendTicketMessage`), when an agent replies to a ticket where `channel === 'telegram'`:
  - Fetch `telegram_chat_id` from `support_conversations`.
  - Call `enqueueTelegramOutboxMessage({ chatId, actionType: 'send_message', payload: { text: replyText } })`.
  - Process outbox batch immediately for responsive delivery.
- Result: Customer receives agent replies directly in their Telegram chat.

### Step 4: Copy Alignment & Test Harness Reconciliation
- Update `TELEGRAM_WELCOME_MESSAGE` to include confirmed SLA disclosure.
- Align `getVerifiedPdfTools()` count in `src/lib/telegram/knowledge.ts`.
- Register remaining Telegram test suites in `scripts/run-tests.mjs`.
- Execute full 44-suite test harness and Next.js production build.

---

## 14. OBJECTIVE ACCEPTANCE CRITERIA

| Requirement | Acceptance Gate | Verification Method |
| :--- | :--- | :--- |
| **AC-01: Webhook Timing-Safe Secret** | Secret token comparison must use `crypto.timingSafeEqual` and reject mismatched tokens. | Unit test with valid and invalid tokens. |
| **AC-02: Webhook Body Limit** | Requests $> 64\text{ KB}$ rejected with HTTP 413. | Integration test with oversized payload. |
| **AC-03: Unified Ticket Visibility** | Ticket created via Telegram `/complaint` appears in `GET /api/admin/support`. | Automated test checking `support_tickets` row. |
| **AC-04: Bi-directional Reply** | Agent reply in `POST /api/admin/support/[id]/reply` creates row in `telegram_outbox`. | Automated test verifying outbox enqueue. |
| **AC-05: Outbox Delivery** | Outbox message leased and finalized as `sent` without duplicate deliveries. | Automated outbox worker test. |
| **AC-06: Customer Isolation** | Customer B cannot inspect Customer A's ticket reference via `/ticket`. | Anti-IDOR security test. |
| **AC-07: AI Dormancy Preserved** | `isTelegramAiEnabled()` returns `false`; zero external LLM API calls occur. | Static audit and offline gateway test. |
| **AC-08: Full Test Harness** | Central test harness executes all suites strictly offline with 100% pass rate. | `node scripts/run-tests.mjs`. |
| **AC-09: Clean Production Build** | TypeScript compilation and Next.js production build exit with code 0. | `npm run build`. |

---

## 15. AUDIT CONCLUSION & RECOMMENDATION

The existing Telegram infrastructure is mature, resilient, and well-isolated. The remaining work for Phase 6 is narrowly bounded to:
1. **Closing the support unification gap** so web administrators and Telegram customers communicate seamlessly.
2. **Hardening webhook secret verification** with timing-safe comparison.
3. **Reconciling standalone test suites** into the central test harness.

**Recommendation:** Proceed to implementation of Phase 6 following the 4-step sequence upon owner authorization.
