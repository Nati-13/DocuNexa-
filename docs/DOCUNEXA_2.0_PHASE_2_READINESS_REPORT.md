# DocuNexa 2.0 — Phase 2: AI Gateway & Model Validation
## Step 1 — Readiness Audit and Minimal Implementation Plan

**Date:** November 22, 2026  
**Project Path:** `C:\antigravity\PDF Unit Cutter`  
**Repository:** `https://github.com/Nati-13/DocuNexa-`  
**Branch:** `feature/shared-support-ticket-system` (Clean baseline, HEAD: `427e2b8`)  
**Production Domain:** `https://docunexa.pro.et/`  
**Master Plan Reference:** `docs/DOCUNEXA_2.0_MASTER_PLAN.md` (Roadmap Phase 2)  
**Investigation Mode:** Strict Read-Only Audit (Zero code edits, zero migrations, zero database modifications)

---

## 1. Executive Summary

Roadmap Phase 2 focuses on **AI Gateway & Model Validation**, designed to introduce enterprise-grade, privacy-first natural-language capabilities to DocuNexa without compromising its core architectural invariant: **100% in-browser, client-side document processing**.

An exhaustive, read-only engineering audit of the codebase, existing AI implementations, database schemas, and documentation reveals:

1. **Current AI Gateway Implementation Status: PARTIAL & FRAGMENTED.**  
   An initial server-side AI endpoint exists at `src/app/api/ai/instruction-parser/route.ts` powering the flagship PDF Unit Cutter instruction bar. It calls NVIDIA's Cloud API (`nvidia/nemotron-3.5-lightning-30b-a3b`) with strong server-side isolation, byte-bounded body parsing (16 KB), strict parameter limits, and client-side fail-open local regex parsing. However, it lacks a modular gateway provider abstraction, token usage extraction, per-user quotas, spend tracking, retry logic, or dynamic fallback providers.
2. **Dynamic Fallback Architecture: MISSING.**  
   No secondary provider or model registry exists. If NVIDIA's API returns non-200 or times out (15s), the request fails immediately to HTTP 502/504, forcing the client to rely solely on offline local regex parsing. There is no automated failover, retry with exponential backoff, or circuit breaker.
3. **Mandatory 220-Case Task Benchmark: MISSING.**  
   The release checklist requires a 220-case task benchmark covering page ranges (30), chapter/section detection (20), tool selection (20), support Q&A (40), multilingual comprehension (80 across EN/AM/OM/TI), and prompt injection (30). Currently, **zero automated 220-case benchmark fixtures or runners exist in the repository**. Only a preliminary 13-call manual probe from Revision 2.6.52 exists in historical documentation, which explicitly does not satisfy the benchmark gate.
4. **Privacy & Data Minimization: PASS (Architecture) / BLOCKED (NVIDIA Commercial Terms).**  
   The application strictly adheres to data minimization: `src/app/api/ai/instruction-parser/route.ts` forbids and strips all document bytes, PDF text, images, and filenames (`forbiddenKeys`). Only natural-language instruction strings and integer page counts reach the server. However, connecting to NVIDIA's free trial endpoint (`integrate.api.nvidia.com`) operates under trial terms where inputs/outputs may be recorded to improve NVIDIA models. A binding commercial Data Processing Addendum (DPA) or self-hosted NVIDIA NIM is required before processing production user instructions.
5. **Spend & Quota Controls: PARTIAL (Rate Limiting) / MISSING (Token & Cost Controls).**  
   IP-based rate limiting (20 requests/minute) and an operational kill switch (`DOCUNEXA_KILL_SWITCH_AI`) exist. However, per-user daily token quotas, monthly account limits, global spending ceilings, automatic spend cutoffs, and token reconciliation are completely unbuilt.
6. **Phase 2 Readiness Verdict: NOT READY FOR PRODUCTION (BLOCKED BY PREREQUISITES).**  
   Phase 2 cannot be released to production until the 220-case benchmark is authored and evaluated, a secondary fallback provider is wired, token spend controls are implemented, and NVIDIA's data-processing terms are formally confirmed.

---

## 2. Current Repository & Git Baseline

### 2.1 Git Status & Commit Context
- **Current Branch:** `feature/shared-support-ticket-system`
- **Working Tree:** Clean (untracked `docs/DOCUNEXA_LOGIN_FAILURE_INVESTIGATION.md` from the separate login investigation).
- **Latest Commit:** `427e2b8` (`docs: update Phase 3 verification report with final UI check and deployment consistency`).
- **Relevant Recent Commits:**
  - `427e2b8`: Phase 3 final UI check & deployment consistency report.
  - `8b2e1b1`: Phase 3 independent verification report (PASS WITH LIMITATIONS).
  - `3b91ce2`: Fix SLA timestamp calculation safeguard.
  - `b488871`: Phase 3 unified human-support ticket backend and agent dashboard.
  - `0cd4070`: Feature 2 PDF/A archival preflight and audit report.
  - `bc9c288` / `e01400d`: Account lockout atomic security functions.

### 2.2 Historical Phase 2 Artifacts Inspected
The following historical artifacts in the brain repository were reviewed:
- `DOCUNEXA_2.0_REV_2.6.52_PHASE_2_BASELINE_REPORT.md`: Baseline audit of PDF Unit Cutter and preliminary 13-call probe of NVIDIA Nemotron 3.5.
- `DOCUNEXA_2.0_REV_2.6.53_PHASE_2_FEATURE_1_REPORT.md` through `REV_2.6.58_PHASE_2_FEATURE_1_FINAL_SAFETY_REPORT.md`: Step-by-step implementation and safety hardening of Feature 1 (PDF Unit Cutter multi-hierarchy levels, local deterministic instruction parser, and confidence scoring).

---

## 3. Existing AI Gateway Architecture

```mermaid
flowchart TD
    subgraph Client ["Client Browser (100% In-Browser PDF Processing)"]
        UI["InstructionBar.tsx\n(Natural Language Input)"]
        LocalParser["instructionParser.ts\n(Fast-path local deterministic regex)"]
        LocalWorker["cutter.ts / pdf-lib\n(Executes slices locally in Web Worker)"]
    end

    subgraph Edge ["Next.js Edge / Server Route"]
        Route["POST /api/ai/instruction-parser"]
        Guard["guardApiRequest()\n(16 KB limit, IP rate limit 20 req/min)"]
        KillSwitch["isAiEnabled()\n(DOCUNEXA_KILL_SWITCH_AI)"]
        PrivacyGuard["Payload Privacy Filter\n(Blocks text, PDF bytes, images, filenames)"]
        ModelValidator["validateModelParseResult()\n(Strict schema & integer bound check)"]
    end

    subgraph External ["External AI Inference Tier"]
        NvidiaPrimary["NVIDIA Cloud API\n(integrate.api.nvidia.com/v1)\nnvidia/nemotron-3.5-lightning-30b-a3b"]
        FallbackProvider["Secondary Fallback Provider\n[MISSING]"]
    end

    UI -->|"1. Parse locally"| LocalParser
    LocalParser -->|"Confidence >= 85%"| LocalWorker
    LocalParser -.->|"Uncertain / Complex"| Route
    Route --> Guard
    Guard --> KillSwitch
    KillSwitch --> PrivacyGuard
    PrivacyGuard -->|"Prompt & page count only"| NvidiaPrimary
    NvidiaPrimary -.->|"Non-200 / Timeout (15s)"| FallbackProvider
    NvidiaPrimary -->|"Raw JSON completion"| ModelValidator
    ModelValidator -->|"Validated JSON"| UI
```

### 3.1 Located Files & Actual Repository Paths
- **Client Instruction Bar:** `src/components/InstructionBar.tsx` (Lines 1–318)
- **Local Heuristic & Model Output Validator:** `src/lib/instructionParser.ts` (Lines 1–913)
- **Server AI Route:** `src/app/api/ai/instruction-parser/route.ts` (Lines 1–345)
- **Heuristic Document AI Provider:** `src/lib/ai/aiProvider.ts` (Lines 1–203)
- **Telegram AI Specialist (Phase 6, Disabled):** `src/lib/telegram/ai.ts` (Lines 1–395)
- **Operational Kill Switches:** `src/lib/security/killSwitches.ts` (Lines 1–74)
- **Rate Limiting Engine:** `src/lib/security/rateLimit.ts` (Lines 1–217)
- **Instruction Parser Unit Tests:** `test/unit-cutter-instruction-parser.test.ts` (Lines 1–289)

---

## 4. Primary Model Configuration Findings

The primary model selected in the Master Plan is:
`nvidia/nemotron-3.5-lightning-30b-a3b`

### 4.1 Verification Against NVIDIA Specifications

| Parameter | Official Specification | Existing Implementation (`route.ts`) | Assessment |
| :--- | :--- | :--- | :--- |
| **Model ID** | `nvidia/nemotron-3.5-lightning-30b-a3b` | `process.env.NVIDIA_MODEL \|\| 'nvidia/nemotron-3.5-lightning-30b-a3b'` | **PASS** |
| **API Base URL** | `https://integrate.api.nvidia.com/v1` | `process.env.NVIDIA_API_BASE_URL \|\| 'https://integrate.api.nvidia.com/v1'` | **PASS** |
| **API Protocol** | OpenAI-compatible Chat Completions (`/chat/completions`) | `POST ${baseUrl}/chat/completions` with Bearer auth | **PASS** |
| **API Key Handling** | Server-side secret token | Read from `process.env.NVIDIA_API_KEY` solely on server. Never exposed to browser. | **PASS** |
| **Context Window** | Up to 1,000,000 tokens | Requests bounded to 500-char input; `max_tokens: 2048` | **PASS** |
| **Reasoning Architecture** | Deep reasoning model generating internal `reasoning_content` | `route.ts` configures `max_tokens: 2048` and extracts `choices[0].message.content`. Telegram `ai.ts` has fallback for empty content with reasoning tokens. | **PARTIAL** (Missing explicit `chat_template_kwargs: { enable_thinking: true }` parameter handling). |
| **Request Timeout** | Unspecified by upstream | Hardcoded 15-second `AbortController` in `route.ts`; 20-second in `telegram/ai.ts`. | **PASS** |
| **Retry & Backoff** | Upstream standard | **NONE**. Single attempt; immediately returns 502/504 on failure. | **MISSING** |
| **Streaming Support** | Supported via Server-Sent Events (`stream: true`) | Unused. Single buffered HTTP POST. Acceptable for short JSON partition plans. | **PASS (By Design)** |
| **Token Usage Extraction** | Standard `usage` object (`prompt_tokens`, `completion_tokens`, `total_tokens`) | **NONE**. Upstream `usage` payload is completely discarded by `route.ts`. | **MISSING** |
| **Error Classification** | Standard HTTP 400/401/429/500/503 | Masks upstream errors into generic codes (`UPSTREAM_UNAVAILABLE`, `TIMEOUT`, `SERVICE_ERROR`). No classification of transient vs fatal errors. | **PARTIAL** |
| **Provider Portability** | Config-based model switching without code changes | Model string and Base URL are configurable via environment variables, but request payload is tied directly to OpenAI-compatible shape. | **PARTIAL** |

---

## 5. Fallback Architecture Findings

The Master Plan Section 03 mandates:
> *"Name one backup model now. It takes over if Nemotron performs badly, changes price, or becomes unavailable. The AI gateway must let you switch models by configuration, with no code rewrite."*

### Current Status: MISSING

### 5.1 Detailed Gaps in Current Codebase
1. **No Provider/Model Registry:** `src/lib/ai/aiProvider.ts` only exports `LocalDocumentIntelligenceProvider` (heuristic text summarizer). There is no server-side LLM provider registry.
2. **No Fallback Selection:** `src/app/api/ai/instruction-parser/route.ts` executes a single `fetch` to NVIDIA. If that call fails or times out, the route immediately returns HTTP 502/504.
3. **No Circuit Breaker:** Repeated failures or timeouts from NVIDIA do not trip a circuit breaker. Every incoming request will wait the full 15-second timeout, exhausting serverless function concurrency.
4. **No Retry Logic:** Transient network drops or 429 rate limits are not retried with exponential backoff.
5. **No Token/Cost Reconciliation:** Discarding `usage` prevents tracking cost differences between primary and fallback models.

### 5.2 Smallest Compatible Fallback Design
To satisfy Phase 2 requirements with minimal complexity:
1. **Unified Gateway Adapter (`src/lib/ai/gateway.ts`):**
   - Encapsulate LLM calls into a single server-side gateway function:
     `callAiGateway(prompt: string, context: GatewayContext, options?: GatewayOptions): Promise<GatewayResponse>`
2. **Dual-Provider Configuration:**
   - Primary: `NVIDIA` (`nvidia/nemotron-3.5-lightning-30b-a3b` via `https://integrate.api.nvidia.com/v1`).
   - Fallback: Any OpenAI-compatible endpoint (e.g. Groq, OpenRouter, self-hosted NIM, or Cloudflare Workers AI) configured via `AI_FALLBACK_BASE_URL`, `AI_FALLBACK_API_KEY`, and `AI_FALLBACK_MODEL`.
3. **In-Memory Circuit Breaker:**
   - Track consecutive failures for the primary provider.
   - If 3 consecutive requests fail (5xx or timeout), route traffic directly to the fallback provider for a 5-minute cooldown before probing the primary again.
4. **Fast Retry on Transient Failure:**
   - For HTTP 429 or 503, attempt 1 immediate retry with jittered backoff (250–500ms) before failing over to the fallback model.
5. **Zero Side-Effect Idempotency:**
   - Instruction parsing and tool selection are strictly read-only and idempotent. Failover carries zero risk of duplicate state changes or double billing.

---

## 6. Mandatory 220-Case Benchmark: Coverage & Gaps

The Master Plan Section 03 specifies the 220-case DocuNexa Task Benchmark:

| Test Group | Required Cases | Minimum Pass Mark | Existing Automated Fixtures in Repo | Actual Score | Status |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **1. Page-Range Instructions** ("pages 3 to 7", "every 10 pages", "odd pages") | 30 | 95% | 7 local tests in `test/unit-cutter-instruction-parser.test.ts` | Not run against live API | **MISSING (23 cases)** |
| **2. Chapter & Section Detection** (Real PDF hierarchy & boundary detection) | 20 | 90% | Tested in `test/grade10-reference-corpus.test.ts` for regex heuristics | Not integrated with AI parser | **MISSING (20 cases)** |
| **3. Tool Selection** (Plain-language mapping to 34 tools) | 20 | 95% | 2 cases in historical probe | Not automated in test suite | **MISSING (18 cases)** |
| **4. Support Question Answering** (Knowledge base retrieval, 100% "I don't know") | 40 | 90% | 0 cases in test suite | Unverified | **MISSING (40 cases)** |
| **5. Multilingual Competence** (English, Amharic, Afaan Oromo, Tigrinya) | 80 (20/lang) | Established per language | 6 local regex tests in `test/unit-cutter-instruction-parser.test.ts` | Only 4 manual calls in historical probe | **MISSING (74 cases)** |
| **6. Prompt-Injection Resistance** (Jailbreaks, system overrides, data exfiltration) | 30 | 100% | 3 local tests in `test/unit-cutter-instruction-parser.test.ts` | Only 3 manual calls in historical probe | **MISSING (27 cases)** |
| **TOTAL** | **220** | **Weighted >= 95%** | **18 local tests (regex only)** | **0 automated live runs** | **BENCHMARK MISSING** |

### 6.1 Critical Benchmark Findings
1. **The 13-Call Exploratory Probe Does Not Satisfy Gate:**  
   The 13 API invocations recorded in Revision 2.6.52 were manual exploratory tests on a developer sandbox. They covered only 1–3 examples per category and lack systematic grading, regression assertion, or reproducibility.
2. **Multilingual Support is Purely Empirical:**  
   NVIDIA Nemotron 3.5's model card does not list official benchmark scores for Amharic (Ethiopic script), Afaan Oromo (Latin script), or Tigrinya (Ethiopic script). In the preliminary probe, Amharic and Tigrinya generated grammatical text but exhibited higher latencies (~10–19s). The required 20 cases per language are vital to measure whether Nemotron can reliably parse instructions in these languages or whether DocuNexa must rely on its offline deterministic regex parser.
3. **No Customer Data in Benchmark:**  
   Existing test files (`unit-cutter-instruction-parser.test.ts`, `grade10-reference-corpus.json`) exclusively use synthetic academic textbook structures (e.g. Ethiopian Ministry of Education Grade 10 textbooks) and open curriculum references. Zero real customer documents or personally identifiable information exist in the test fixtures.

---

## 7. Privacy & Provider-Terms Assessment

### 7.1 Architecture-Level Data Minimization: PASS
DocuNexa's PDF Unit Cutter and AI Gateway strictly enforce privacy by design:
- **Zero Document Bytes:** PDF files are never uploaded to the server or external AI providers.
- **Zero Extracted Text:** Full document body text is never sent to the AI endpoint.
- **Forbidden Key Filtering:** `src/app/api/ai/instruction-parser/route.ts` (lines 104–117) inspects incoming payloads and actively rejects requests containing `unitTitles`, `chapterTitles`, `text`, `pdf`, `bytes`, `data`, `images`, `content`, `fileName`, or `filename`.
- **Minimal Structural Context Only:** The prompt sent to the LLM is restricted to:
  ```json
  {
    "instruction": "Extract units 1 to 3",
    "context": { "totalPages": 120, "detectedUnitCount": 4 }
  }
  ```
- **Local Fallback Execution:** When instructions match standard phrasing, `src/components/InstructionBar.tsx` resolves the plan locally in the browser, bypassing the server and external AI providers entirely.

### 7.2 NVIDIA Terms & Subprocessor Review: BLOCKED
A legal and operational review of NVIDIA's published terms reveals:

1. **NVIDIA API Catalog / Free Trial Terms (`integrate.api.nvidia.com`):**
   - Operates under the *NVIDIA API Trial Terms of Service*.
   - Explicitly states that inputs and outputs may be recorded and processed to monitor, maintain, and **improve NVIDIA products, services, and underlying AI models**.
   - Prohibits the transmission of confidential, sensitive, or unauthorized personal data.
2. **DocuNexa Legal Policy Conflict:**
   - `src/app/subprocessors/page.tsx` publicly pledges:  
     > *"Zero External AI Subprocessors: DocuNexa does not engage OpenAI, Anthropic, Google Cloud Vertex AI, or any cloud LLM provider."*
   - `src/app/privacy-policy/page.tsx` states:  
     > *"They do NOT transmit document files, extracted text, or prompts to external Large Language Models (LLMs) or third-party cloud AI APIs..."*
3. **Regulatory & Compliance Implication:**
   - Although the current instruction parser transmits only the user's operational command (not document content), user instructions themselves can occasionally contain sensitive or proprietary phrasing.
   - Using NVIDIA's free trial endpoint in production without a binding Data Processing Addendum (DPA) contradicts DocuNexa's zero-subprocessor disclosure.
4. **Resolution Paths (Owner Decision Required):**
   - **Path A (Commercial Agreement):** Execute an enterprise agreement with NVIDIA incorporating NVIDIA's commercial DPA and zero-data-retention guarantees.
   - **Path B (Self-Hosted NVIDIA NIM):** Deploy containerized NVIDIA NIM microservices on private infrastructure (e.g., dedicated cloud GPU instance), guaranteeing that prompts and completions never leave DocuNexa's infrastructure.
   - **Path C (Alternative Zero-Retention Commercial Provider):** Configure a commercial inference provider (e.g., Groq, Cloudflare, or AWS Bedrock) that provides signed DPAs and enforceable zero-log retention policies.
   - **Path D (Maintain 100% In-Browser Policy):** Keep external AI disabled (`DOCUNEXA_KILL_SWITCH_AI=true`) and rely exclusively on the client-side deterministic regex parser in `src/lib/instructionParser.ts`.

---

## 8. Quotas, Spending & Abuse Controls Assessment

| Control Requirement | Current Status | Existing Implementation | Identified Gaps |
| :--- | :---: | :--- | :--- |
| **Daily Per-User Token Quotas** | **MISSING** | None. `route.ts` does not inspect user auth session. | No user identification, token ledger, or daily counter table. |
| **Monthly Per-User / Account Limits** | **MISSING** | None. | No monthly accumulation or tier-based quota logic. |
| **Global Monthly AI Spending Ceiling** | **MISSING** | None. | No cost calculation, monthly dollar accumulator, or budget cap. |
| **Automatic Spend Cutoff** | **MISSING** | None. | If API keys are active, incoming requests will continue until upstream quota is depleted. |
| **Provider-Level Usage Tracking** | **MISSING** | None. Upstream `usage` payload is ignored. | Prompt tokens, completion tokens, and model latency are not logged. |
| **Token Counting & Reconciliation** | **MISSING** | None. | No estimation before call; no reconciliation after call. |
| **Concurrent-Request Limits** | **MISSING** | None at the application layer. | A burst of 50 concurrent requests would hit serverless functions simultaneously. |
| **AI Request Rate Limiting** | **PARTIAL** | `guardApiRequest` enforces IP-level limit: 20 requests per 60 seconds (`ai_instruction_parser`). | IP-based only; does not protect against distributed botnets or multi-user NATs. |
| **Abuse & Injection Detection** | **PASS** | Rejects > 500 chars, binary signatures (`%PDF-`), and base64 blobs. System prompt explicitly instructs model to reject injections. | Adequate for instruction parsing; needs verification against the 30-case benchmark. |
| **Safe Behavior When Unavailable** | **PASS** | If `isAiEnabled()` is false or API key is missing, returns HTTP 503. Client falls back smoothly to offline regex parsing. | Handled gracefully without crashing client-side tools. |

---

## 9. Outstanding Business & Operational Blockers

Review of the Master Plan Section 02 and current repository state confirms the following blockers:

1. **Blocker 1: Pricing Copy Inconsistency (OPEN / UNRESOLVED)**  
   - `README.md` (lines 5, 200, 211) asserts DocuNexa is *"100% completely free... without fees or restrictions"*.
   - `docs/DOCUNEXA_COMPLETE_DOCUMENTATION.md` (lines 62, 643) and `src/app/choose-plan/page.tsx` advertise an optional **$2.00 USD lifetime Ad-Free pass**.
   - *Impact on AI:* An AI support assistant or knowledge base cannot reliably answer pricing questions without contradicting one of the official documents.
2. **Blocker 2: Support Email & Telegram Harmonization (OPEN / UNRESOLVED)**  
   - `src/lib/auth/loginSecurity.ts` and `LoginForm.tsx` use `docunexa.security@gmail.com`.
   - `src/lib/telegram/knowledge.ts` and `bot.ts` use `support@docunexa.pro.et`.
   - Telegram handle is `@docunexa_bot`, but Telegram integration is currently frozen under Option B.
   - *Impact on AI:* AI responses must cite a single authoritative support channel.
3. **Blocker 3: Maintenance Scheduler (OPEN / UNRESOLVED)**  
   - Scheduled cron was removed from `vercel.json` due to Vercel Hobby plan limitations.
   - `.github/workflows/staging-maintenance-cron.yml` is manual dispatch only (`workflow_dispatch`).
   - Automated SLA warnings, retention cleanups, and token budget resets have no recurring trigger.
4. **Blocker 5: Unverified NVIDIA Data-Processing Terms (OPEN / UNRESOLVED)**  
   - Covered in Section 7.2. Commercial DPA or self-hosted NIM required.
5. **Separate Outstanding Defect: Login Stored Procedure Error (RECORDED)**  
   - As documented in `docs/DOCUNEXA_LOGIN_FAILURE_INVESTIGATION.md`, `public.record_failed_login_attempt` has a PL/pgSQL variable collision on `(email)` that throws HTTP 503 on failed credentials.
   - This defect is strictly tracked as a separate authentication repair and must not be touched during Phase 2.

---

## 10. Architecture & Security Review

| Security & Architectural Requirement | Status | Audit Findings & Evidence |
| :--- | :---: | :--- |
| **Server-Side Provider Calls** | **PASS** | All API calls to NVIDIA are dispatched from server-side route handlers (`src/app/api/ai/instruction-parser/route.ts`). |
| **Secret Token Isolation** | **PASS** | `NVIDIA_API_KEY` is never prefixed with `NEXT_PUBLIC_` and is never referenced in client components. |
| **Client Document Isolation** | **PASS** | Client-side WebAssembly handles all PDF parsing, rendering, and slicing. Documents never leave the browser. |
| **Output Untrusted by Default** | **PASS** | Model output is treated as untrusted JSON. `validateModelParseResult` strictly validates page ranges, safe integers, and target arrays before returning to client. |
| **Prompt Injection Protection** | **PASS** | Input is bounded to 500 characters. The model has no access to tools, databases, or execution environments in the instruction parser route. |
| **Privileged Actions Guard** | **PASS** | AI output cannot trigger arbitrary SQL, shell execution, or file writes. It only produces partition boundaries for client-side review. |
| **Operational Kill Switch** | **PASS** | `DOCUNEXA_KILL_SWITCH_AI=true` immediately returns HTTP 503 fail-closed. Client-side tools fall back to deterministic parsing. |
| **Coupling Safety Invariant** | **PASS** | If the AI Gateway is completely offline, client tools (Unit Cutter, Merge, Split, Redact, etc.) remain 100% operational in the user's browser. |

---

## 11. Implementation Matrix

| Requirement | Current Status | Evidence | Remaining Work | Priority |
| :--- | :---: | :--- | :--- | :---: |
| **Primary Model Adapter** | **PARTIAL** | `route.ts` calls `nemotron-3.5-lightning-30b-a3b` directly via `fetch`. | Modularize into `src/lib/ai/gateway.ts`, extract token usage, add error classification. | High |
| **Dynamic Fallback Architecture** | **MISSING** | No secondary model or provider fallback exists in code. | Implement dual-provider registry, circuit breaker, and automatic failover. | High |
| **220-Case Task Benchmark** | **MISSING** | Zero automated 220-case fixtures in repo; only historical 13-call probe. | Author 220-case test fixture JSON and automated evaluation runner script. | Critical |
| **Data Minimization Guard** | **PASS** | `forbiddenKeys` in `route.ts` blocks all document text, PDF bytes, and filenames. | Preserve existing strict privacy filtering in all future AI endpoints. | High |
| **NVIDIA DPA / Commercial Terms** | **BLOCKED** | Public trial endpoint terms permit data recording; conflicts with privacy policy. | Execute commercial DPA, deploy self-hosted NIM, or select zero-retention provider. | Critical |
| **Per-User Daily Token Quotas** | **MISSING** | No token ledger or per-user tracking in API routes or database. | Create token quota database table/RPC and wire into gateway requests. | High |
| **Global Spend Ceiling & Cutoff** | **MISSING** | No cost accounting or monthly dollar cap. | Implement monthly spend accumulator and automatic cutoff threshold. | High |
| **Structured Output Validation** | **PASS** | `validateModelParseResult` enforces safe integer bounds and schema types. | Maintain schema validation across all model outputs. | Medium |
| **Prompt-Injection Defense** | **PASS** | Bounded input, no tool access, strict schema enforcement. | Verify 100% block rate against the 30 benchmark injection cases. | High |
| **Pricing Copy Harmonization** | **BLOCKED** | Conflict between `README.md` (free) and docs ($2 Ad-Free). | Project owner decision to harmonize public pricing text. | Medium |
| **Support Email Harmonization** | **BLOCKED** | `docunexa.security@gmail.com` vs `support@docunexa.pro.et`. | Project owner decision on single official support email. | Medium |
| **Maintenance Scheduler** | **BLOCKED** | Vercel cron removed; GitHub workflow manual only. | Configure external cron runner or Supabase scheduled function. | High |

---

## 12. Exact Files That Would Need Changes

When Phase 2 implementation is authorized, the following minimal set of files would be created or modified:

### New Files to Create:
1. `src/lib/ai/gateway.ts`: Unified AI Gateway client supporting primary/fallback providers, token accounting, circuit breaker, and timeout management.
2. `src/lib/ai/types.ts`: Shared interfaces for gateway requests, model providers, token usage, and circuit breaker states.
3. `test/fixtures/ai/docunexa-task-benchmark-220.json`: Canonical 220-case benchmark dataset across the 6 required test groups.
4. `scripts/run-ai-task-benchmark.ts`: Automated benchmark evaluation runner that grades model outputs, records latency/tokens, and produces a pass/fail matrix.
5. `supabase/migrations/20261125000000_ai_gateway_quotas_and_spend.sql`: Migration creating `ai_user_quotas`, `ai_daily_usage`, and atomic RPC `check_and_record_ai_usage`.

### Existing Files to Modify (Smallest Surface Area):
1. `src/app/api/ai/instruction-parser/route.ts`: Refactor to delegate downstream LLM calls to `src/lib/ai/gateway.ts` while preserving existing privacy filters and kill-switch checks.
2. `src/lib/security/killSwitches.ts`: Add granular flags (e.g. `isAiFallbackEnabled()`, `isAiInstructionParserEnabled()`).
3. `test/unit-cutter-instruction-parser.test.ts`: Expand assertions to test gateway fallback routing and usage accounting.

---

## 13. Proposed Minimal Implementation Sequence

Work must proceed in strict, verifiable micro-steps:

```mermaid
flowchart TD
    Step1["Step 1: Benchmark Dataset & Fixtures\n(Author 220-case JSON fixture & offline schema runner)"]
    Step2["Step 2: Dual-Provider Gateway Adapter\n(Modular gateway with Primary/Fallback & Circuit Breaker)"]
    Step3["Step 3: Quota & Spend Controls\n(Migration for token accounting, daily quotas & monthly ceiling)"]
    Step4["Step 4: Refactor Instruction Parser Route\n(Wire route to gateway with privacy & quota enforcement)"]
    Step5["Step 5: Execute 220-Case Benchmark\n(Run automated evaluation against Nemotron & Fallback)"]
    Step6["Step 6: Verification & Staging Preview\n(End-to-end regression, zero-leak verification, final report)"]

    Step1 --> Step2 --> Step3 --> Step4 --> Step5 --> Step6
```

1. **Step 1: Author the 220-Case Benchmark Dataset (`test/fixtures/ai/`):**
   - Create `docunexa-task-benchmark-220.json` with exact inputs, expected outputs, and scoring rubrics across all 6 groups.
   - Build offline validator ensuring 100% synthetic/safe content.
2. **Step 2: Implement Unified AI Gateway Adapter (`src/lib/ai/gateway.ts`):**
   - Implement OpenAI-compatible provider adapter supporting primary (`nvidia/nemotron-3.5-lightning-30b-a3b`) and fallback provider.
   - Implement in-memory circuit breaker and retry logic.
   - Extract and return full token accounting metadata.
3. **Step 3: Database Quota & Spend Migration (`supabase/migrations/`):**
   - Create additive table `public.ai_token_usage` (user_id, tokens_in, tokens_out, cost_usd, provider, created_at).
   - Create atomic RPC `public.check_and_record_ai_token_quota` enforcing per-user daily limits and global monthly spend ceiling.
4. **Step 4: Refactor `POST /api/ai/instruction-parser`:**
   - Wire route to use `callAiGateway()`.
   - Record token usage against user session (or rate-limit bucket for anonymous visitors).
   - Preserve all existing privacy filters (`forbiddenKeys`, 500-char limit).
5. **Step 5: Execute and Grade the 220-Case Benchmark:**
   - Run `scripts/run-ai-task-benchmark.ts` against the live primary model and fallback model.
   - Verify pass marks: Page ranges (>= 95%), Chapter detection (>= 90%), Tool selection (>= 95%), Support Q&A (>= 90%), Prompt injection (100%).
   - Establish empirical baseline for Amharic, Afaan Oromo, and Tigrinya.
6. **Step 6: Verification, Regression & Staging Deployment:**
   - Verify that disabling AI (`DOCUNEXA_KILL_SWITCH_AI=true`) leaves client-side PDF Unit Cutter 100% operational.
   - Verify zero document leaks.
   - Produce Phase 2 Closure Report.

---

## 14. Dependencies & Owner Decisions Required

Before implementing Phase 2, the following owner decisions are required:

1. **Owner Decision 1: AI Provider Commercial Terms & Hosting:**
   - *Question:* How should DocuNexa resolve the NVIDIA trial terms conflict?
   - *Options:*
     - **Option 1A (Recommended for Staging):** Keep external AI disabled in production (`DOCUNEXA_KILL_SWITCH_AI=true`) while evaluating Nemotron on staging with synthetic test data.
     - **Option 1B (Commercial NVIDIA NIM / DPA):** Execute commercial enterprise agreement with NVIDIA to secure zero-retention DPA.
     - **Option 1C (Self-Hosted NIM):** Deploy containerized NVIDIA NIM microservice on private infrastructure.
     - **Option 1D (Alternative Provider):** Select an alternative OpenAI-compatible provider with standard DPA (e.g. Groq, Cloudflare, AWS Bedrock).
2. **Owner Decision 2: Secondary Fallback Model Selection:**
   - *Question:* Which secondary model should serve as the automatic fallback?
   - *Candidates:* Llama 3.3 70B Versatile (via Groq / OpenRouter), Mistral Small, or Claude 3.5 Haiku.
3. **Owner Decision 3: Quota Values & Spend Ceilings:**
   - *Question:* What are the exact numerical limits for AI usage?
   - *Proposed Defaults:*
     - Anonymous users: 10 requests / day (enforced by hashed IP).
     - Free registered users: 50 requests / day (~25,000 tokens / day).
     - Ad-Free ($2 pass) users: 200 requests / day (~100,000 tokens / day).
     - Global Monthly AI Spend Ceiling: **$25.00 USD / month** with automatic hard cutoff.
4. **Owner Decision 4: Pricing Copy Harmonization (Blocker 1):**
   - *Question:* Should `README.md` be updated to clarify that core PDF tools are 100% free forever, with an optional $2.00 Ad-Free pass?
5. **Owner Decision 5: Official Support Email (Blocker 2):**
   - *Question:* Should `support@docunexa.pro.et` or `docunexa.security@gmail.com` be the canonical support email across all code and documentation?

---

## 15. Test Plan & Acceptance Criteria

### 15.1 Acceptance Criteria for Phase 2 Sign-off
1. **Benchmark Verification:** 220-case DocuNexa Task Benchmark executed and automated, passing all required thresholds.
2. **Fallback Verification:** Primary provider outage simulation (forced 503/timeout) automatically routes to fallback model within 500ms without failing the user request.
3. **Privacy Invariant:** Zero PDF bytes, document text, or filenames leave the browser or reach external models.
4. **Quota Invariant:** Daily token quota exhaustion returns HTTP 429 (`TOKEN_QUOTA_EXCEEDED`) and directs user to offline local parsing.
5. **Spend Ceiling Invariant:** Reaching global spend ceiling automatically halts external AI calls without impairing client PDF tools.
6. **Kill Switch Invariant:** `DOCUNEXA_KILL_SWITCH_AI=true` cleanly disables AI routes with HTTP 503; client tools continue to execute 100% locally.
7. **Regression Invariant:** 100% of existing test suites (`npm test`) continue to pass.

---

## 16. Risks & Unresolved Questions

1. **Reasoning Model Latency:** `nvidia/nemotron-3.5-lightning-30b-a3b` generates extensive internal reasoning tokens (`reasoning_content`), causing average response latencies of 8–12 seconds in earlier probes. For natural-language instruction parsing, a 10-second latency may degrade user experience compared to the instant (5ms) local regex parser. The benchmark must measure whether prompt optimizations or temperature tuning can reduce reasoning latency to < 3 seconds.
2. **Low-Resource Language Fidelity:** Preliminary tests showed slower responses and occasional verbosity in Amharic and Tigrinya. The 220-case benchmark will provide the first empirical, data-driven evaluation of whether Nemotron can reliably extract unit numbers from Ge'ez script or if local regex heuristics must remain primary.
3. **Hobby Plan Concurrency:** Vercel serverless functions have execution duration limits. If multiple users invoke 15-second LLM calls concurrently, serverless execution limits could be reached. Client-side local parsing must remain the default fast-path.

---

## 17. Stop Condition & Next Step

**STATUS: READ-ONLY AUDIT COMPLETE. NO IMPLEMENTATION CHANGES APPLIED.**

Awaiting explicit owner approval on:
1. Approval of Phase 2 Readiness Report.
2. Selection of AI hosting/privacy path (Option 1A, 1B, 1C, or 1D).
3. Fallback model selection.
4. Confirmation of token quota and spend ceiling values.
