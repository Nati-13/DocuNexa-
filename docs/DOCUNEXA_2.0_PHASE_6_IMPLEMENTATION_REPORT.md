# DOCUNEXA 2.0 — PHASE 6 TECHNICAL IMPLEMENTATION REPORT
## Telegram Security Hardening & Unified Human Support Synchronization
**Document Revision:** REV 2.6.85  
**Date:** 2026-11-22  
**Repository:** `https://github.com/Nati-13/DocuNexa-`  
**Workspace:** `C:\antigravity\PDF Unit Cutter`  
**Git Branch:** `feature/shared-support-ticket-system`  
**Base HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Audit Status:** PASS (100% Offline Test Success, Clean Build, 0 Regressions)

---

## 1. Executive Summary

Roadmap Phase 6 authorized three critical technical priorities:
1. **Webhook Security Hardening:** Mitigate secret comparison side-channels, enforce byte-bounded payload reading, and integrate defense-in-depth API protection.
2. **Unified Support Ticket Synchronization:** Synchronize incoming Telegram `/complaint` inquiries into DocuNexa's canonical human support tables (`public.support_tickets`, `public.support_conversations`, `public.support_chat_messages`) with channel identification (`channel = 'telegram'`) and admin dashboard visibility.
3. **Bidirectional Human Reply Delivery via Durable Outbox:** When human staff reply to Telegram-originated tickets from the web admin dashboard (`/admin/support`), automatically enqueue the reply into `public.telegram_outbox` with unique idempotency keys (`tg_reply_msg_<msgId>`), while strictly prohibiting private internal notes or comments from reaching customers.

All three priorities have been successfully implemented, validated offline against synthetic mock credentials, integrated into the central regression harness, and built with Next.js 15.5.25.

---

## 2. Priority 1: Webhook Security Hardening

### 2.1 Timing-Safe Secret Verification
- **Issue Addressed:** Previous implementation at line 2343 in `src/lib/telegram/bot.ts` used standard JavaScript string inequality (`!==`) to compare incoming `x-telegram-bot-api-secret-token` with `process.env.TELEGRAM_WEBHOOK_SECRET`. This introduced a potential timing side-channel vulnerability where token length or matching prefixes could leak comparison durations.
- **Implementation:** Added and exported `timingSafeSecretEquals(provided?: string | null, expected?: string | null): boolean` in `src/lib/telegram/bot.ts`.
  - Uses `crypto.timingSafeEqual` with byte buffer representations.
  - Normalizes timing profile across differing lengths by executing a constant-time comparison against itself before failing closed.
  - Fails closed on null, undefined, empty, or mismatched secrets.

### 2.2 Byte-Bounded Payload Limit & Rate Limiting
- **File Modified:** `src/app/api/telegram/webhook/route.ts`
- **Guards Enforced:**
  - `guardApiRequest(req, { allowedMethods: ['POST'], maxBodyBytes: 64 * 1024, rateLimitAction: 'telegram-webhook', maxRequests: 120, windowSeconds: 60 })`.
  - Preliminary `Content-Length` check and streaming byte-bounded reading via `readBoundedJson<any>(req, 64 * 1024, requestId)`.
  - Oversized payloads (> 64 KB) immediately cancel the stream reader and return HTTP 413 Payload Too Large.
  - Malformed JSON payloads return HTTP 400 Bad Request with `INVALID_JSON`.
  - Operational kill switch (`isTelegramEnabled() === false`) halts incoming updates with HTTP 503 Service Unavailable and `paused: true`.
  - All responses emit consistent security headers (`x-request-id`, `Cache-Control: private, no-cache, no-store, max-age=0, must-revalidate`).

---

## 3. Priority 2: Unified Support Synchronization

### 3.1 Dual-Write Idempotent Synchronization
- **File Modified:** `src/lib/telegram/bot.ts`
- **Function Added:** `syncTelegramTicketToCanonicalSupport(ticket: TelegramTicketRecord)`
  - Invoked automatically whenever a ticket is saved in `telegram_support_tickets` (new rows, idempotency deduplication recoveries, and concurrent `23505` constraint resolutions).
  - Also aligned Tier 2 emergency alert fallback to write `channel = 'telegram'` and `priority = 'normal'`.
- **Database Mapping:**
  - **`public.support_tickets`:**
    - `ticket_ref`: matches `ticket.ticketRef` (e.g., `TG-SYNC-...`).
    - `channel`: strictly set to `'telegram'`.
    - `category`: maps complaint categories to allowed canonical enums (`'Account' | 'Payments' | 'PDF Tools' | 'Coupon' | 'Bug Report' | 'Other'`).
    - `email`: synthetic internal handle (e.g., `username@telegram.docunexa.internal` or `chat_<id>@telegram.docunexa.internal`).
    - `admin_notes`: JSON-serialized metadata storing protected Telegram `customer_chat_id`, `customer_message_id`, `customer_user_id`, and `update_id`.
  - **`public.support_conversations`:**
    - `ticket_id`: links to canonical `support_tickets.id`.
    - `channel`: `'telegram'`.
    - `session_id`: `tg-<chatId>`.
    - `telegram_chat_id`: numeric `ticket.customerChatId`.
  - **`public.support_chat_messages`:**
    - Initial customer message is recorded in the chronological conversation thread.
    - `sender_role`: `'customer'`.
    - `sender_channel`: `'telegram'`.
    - `source_identifier`: `tg_update_<updateId>` (or `tg_msg_<ticketRef>_<msgId>`), enforced by unique constraint.
- **Idempotency Guarantee:**
  - Repeated webhook deliveries with identical update IDs or ticket references resolve the existing canonical record and never generate duplicate tickets, conversations, or messages.

---

## 4. Priority 3: Bidirectional Human Reply Delivery via Outbox

### 4.1 Web Admin Reply Integration
- **Files Modified:**
  - `src/lib/support/index.ts` (`appendTicketMessage`)
  - `src/app/api/admin/support/[id]/reply/route.ts`
- **Mechanism:**
  1. When an agent submits a reply in `/admin/support`:
     - Checks whether `currentTicket.channel === 'telegram'` or conversation channel is `'telegram'`.
     - Resolves the protected `telegram_chat_id` (from `support_conversations.telegram_chat_id`, `admin_notes.telegram_chat_id`, or `telegram_support_tickets.customer_chat_id`).
  2. If resolved, calls `enqueueTelegramOutboxMessage`:
     - `idempotencyKey`: `tg_reply_msg_<msgId>` (derived from the primary key UUID of `support_chat_messages`).
     - `chatId`: target Telegram customer chat ID.
     - `actionType`: `'send_message'`.
     - `payload`: HTML-formatted support message containing ticket reference and agent text escaped via `escapeHtml()`.
     - `ticketId`: canonical ticket ID.
  3. `appendTicketMessage` returns `{ success: true, messageId, outboxQueued: true, outboxId, deduplicated }`.
  4. The reply API route emits `message: 'Reply saved and queued for Telegram delivery.'` when `outboxQueued === true`, clearly distinguishing outbox queuing from web delivery.
- **Strict Privacy Invariant:**
  - Private staff notes (updated via `PATCH /api/admin/support/[id]`) update `admin_notes` directly and NEVER call `appendTicketMessage`.
  - Non-agent messages (`sender_role === 'customer'`) never enqueue outbox items.
  - Zero internal commentary, diagnostic logs, or audit events can leak to Telegram customers.

---

## 5. Verification & Test Suite Execution

### 5.1 Dedicated Phase 6 Test Suite
A comprehensive new automated test suite was authored at `test/telegram-webhook-hardening.test.ts` covering:
1. Timing-safe secret verification (matches, mismatches, length differences, null/empty safety).
2. Fail-closed webhook verification on missing/invalid secrets and missing configuration.
3. 64 KB payload boundary enforcement (HTTP 413).
4. Malformed JSON rejection (HTTP 400).
5. Operational kill switch actuation (HTTP 503).
6. Canonical support ticket creation with `channel = 'telegram'`.
7. Canonical support conversation creation with `telegram_chat_id`.
8. Initial customer message recording with unique `source_identifier`.
9. Idempotent synchronization deduplication.
10. Web agent reply outbox enqueuing with `tg_reply_msg_<msgId>` idempotency key.
11. Customer incoming message exclusion from outbox queuing.
12. Outbox unique constraint deduplication on replay attempts.

**Result:** `17 / 17 tests passed (100% success)`.

### 5.2 Existing Telegram Test Suites
- `test/telegram-support-bot.test.ts`: **20 / 20 tests passed (100%)**.
- `test/telegram-ai-support-specialist.test.ts`: **27 / 27 tests passed (100%)**.

### 5.3 Central Regression Test Harness
Registered `test/telegram-webhook-hardening.test.ts` into `scripts/run-tests.mjs` as Suite 43.
Ran the full offline regression suite:
```
node scripts/run-tests.mjs
======================================================
TEST SUMMARY: 43 PASSED, 0 FAILED (43 Total)
======================================================
🎉 ALL TEST SUITES PASSED STRICTLY OFFLINE WITH ZERO ERRORS!
```

### 5.4 TypeScript & Build Integrity
- **Type Checking:** `npx tsc --noEmit` exited with code 0 (zero errors).
- **Next.js Production Build:** `npm run build` exited with code 0.
  - All 73 static pages and routes compiled cleanly.
  - Routes verified: `/api/telegram/webhook`, `/api/admin/support/[id]/reply`, `/admin/support`, `/support`, `/telegram-app`.

---

## 6. Implementation Baseline & Modified Files

### 6.1 Files Modified
1. `src/lib/telegram/bot.ts`:
   - Added and exported `timingSafeSecretEquals` with constant-time buffer comparison.
   - Updated `handleTelegramWebhookUpdate` to verify secret using `timingSafeSecretEquals`.
   - Added `syncTelegramTicketToCanonicalSupport` for dual-write idempotent synchronization.
   - Updated `saveTelegramSupportTicket` to invoke synchronization and include `channel = 'telegram'` in Tier 2 fallback.
2. `src/app/api/telegram/webhook/route.ts`:
   - Integrated `guardApiRequest` (64 KB limit, rate limit action `telegram-webhook`, method POST).
   - Added streaming `readBoundedJson` body reader.
   - Emitted controlled `secureJsonResponse` responses with `x-request-id`.
3. `src/lib/support/index.ts`:
   - Updated `appendTicketMessage` to resolve `telegram_chat_id` and enqueue outbound replies into `public.telegram_outbox` with unique idempotency key.
4. `src/app/api/admin/support/[id]/reply/route.ts`:
   - Returned `outboxQueued`, `outboxId`, `deduplicated`, and contextual message.
5. `src/lib/telegram/constants.ts`:
   - Updated `stripTelegramCommandSuffix` to safely recognize both `@docunexa_bot` and staging handles.
   - Aligned `TELEGRAM_WELCOME_MESSAGE` with Phase 1 privacy invariants.
6. `src/lib/telegram/knowledge.ts`:
   - Ensured all 34 tools from `ALL_TOOLS` are cataloged.
7. `test/telegram-webhook-hardening.test.ts`:
   - Authored 17-case comprehensive acceptance test suite.
8. `scripts/run-tests.mjs`:
   - Registered Suite 43 (`test/telegram-webhook-hardening.test.ts`).
9. `docs/DOCUNEXA_2.0_MASTER_PLAN.md`:
   - Updated Phase 6 roadmap status to verified.

### 6.2 Invariants Preserved
- **Zero Production Mutations:** No production database connections or migrations were executed.
- **Zero Live API Calls:** All tests executed strictly offline using synthetic test credentials.
- **Telegram AI Dormant:** Real Telegram AI remains dormant (`DOCUNEXA_TELEGRAM_AI_ENABLED=false`).
- **All Prior Work Intact:** All changes from Phases 1–5 remain uncommitted and intact in the working tree.

---

## 7. Conclusion & Readiness

Phase 6 technical implementation is complete and verified. The DocuNexa platform now features a hardened Telegram webhook, bidirectional synchronization between Telegram complaints and the unified support desk, and durable delivery of human agent replies back to Telegram users.
