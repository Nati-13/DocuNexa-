# DOCUNEXA 2.0 — PHASE 5 READINESS AUDIT & IMPLEMENTATION PLAN
## PDF Unit Cutter AI Pilot: Natural-Language Extraction Flow
### Document Revision: REV 2.6.81

**Date:** November 22, 2026  
**Auditor / Architect:** Independent Architecture & Security Assurance Team  
**Repository:** `https://github.com/Nati-13/DocuNexa-`  
**Workspace:** `C:\antigravity\PDF Unit Cutter`  
**Production Domain:** `https://docunexa.pro.et/`  
**Branch:** `feature/shared-support-ticket-system`  
**HEAD Commit:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Standard:** Strict Read-Only Audit | Zero Code Modification | Zero Production Mutation  

---

## 1. EXECUTIVE READINESS VERDICT & SCORECARD

An exhaustive, read-only architectural audit and readiness assessment has been conducted for **DocuNexa 2.0 Roadmap Phase 5: PDF Unit Cutter AI Pilot**.

### Overall Pilot Readiness Verdict: **READY FOR CONTROLLED PILOT SCAFFOLDING (OFFLINE / SYNTHETIC ONLY)**

The underlying architectural foundation for Phase 5 is exceptionally mature. The local deterministic regex parser already handles standard discrete units, unit ranges, fixed chunking, explicit page ranges, page removal, and basic multilingual commands with 100% precision. The server-side API route (`/api/ai/instruction-parser`) is already plumbed to the central `AiGateway`, enforces strict 16 KB body limits, bounds instructions to 500 characters, rejects binary PDF signatures, and passes model proposals through `validateModelParseResult()`.

However, live commercial AI requests in production remain strictly **BLOCKED** pending owner provider contracts, VPC hosting, and Supabase ledger migration. The proposed implementation plan outlines the smallest safe sequence to deliver the UI preview diff, clarification states, and pilot test suites using synthetic fixtures and mocked gateway responses without breaking any existing functionality or sending any customer data externally.

### Phase 5 Domain Readiness Scorecard

| Domain / Requirement | Status | Detailed Assessment |
| :--- | :---: | :--- |
| **1. Master Plan Scope Alignment** | **READY** | Scope strictly conforms to Roadmap Phase 5: natural-language cutting plan flow with validation preview. Core PDF extraction remains 100% client-side WebAssembly. |
| **2. Architecture & File Inventory** | **READY** | All 11 files involved in the Unit Cutter instruction pipeline are cataloged, inspected, and verified. |
| **3. Deterministic Fast Path** | **READY** | Deterministic parser handles 69 of 130 applicable benchmark cases (100% pass rate, 0 failures). Fast path always executes first ($< 5\text{ms}$). |
| **4. Deferred Instruction Boundaries** | **READY** | 61 deferred benchmark cases classified into 5 clear categories suitable for AI proposal (interleaved ranges, compound units, front-matter skips, semantic chapter references, and complex multilingual idioms). |
| **5. AI Structured Contract** | **READY** | Model returns constrained JSON only. Never executable code, shell commands, or arbitrary tools. |
| **6. Output Schema & Validator** | **READY** | `validateModelParseResult()` enforces safe integers, bounded page ranges, non-overlapping targets, and positive unit numbers. Current validator is robust; minor schema additions identified for pilot. |
| **7. Privacy & Data Minimization** | **READY** | Model receives ONLY user instruction text ($\le 500$ chars) and structural counts (`totalPages`, `detectedUnitCount`). Zero PDF bytes, extracted text, page images, or filenames transmitted. |
| **8. Gateway Integration** | **READY** | Reuses `AiGateway.getInstance().executeChat()`. Circuit breaker, quotas, spending ceilings, and fail-closed kill switches verified. |
| **9. User Confirmation & Preview Flow** | **PARTIAL** | `CutConfirmationModal` enforces page bounds and displays overlap/exclusion warnings before cut. Dedicated visual "AI Plan Preview" diff bar in `InstructionBar` requires implementation. |
| **10. Benchmark & Pilot Evaluation** | **READY** | 50-case focused pilot test dataset designed across 8 operational categories with measurable objective acceptance criteria. |
| **11. Target File Modifications** | **READY** | Exact 5 source files and 1 test file identified. Smallest non-invasive diff isolated. |
| **12. Feature Flags & Safe Defaults** | **READY** | Dedicated flag `DOCUNEXA_UNIT_CUTTER_AI_PILOT_ENABLED` defined. Fails closed by default (`false`). Emergency kill switch supported. |
| **13. Phase 2 Dependencies** | **BLOCKED** (Production) / **READY** (Offline) | Production NIM/commercial contract and Supabase ledger migration are unresolved. Offline synthetic development is fully unblocked. |
| **14. Risk & Decisions Analysis** | **READY** | All 4 technical risks identified with concrete mitigations. 2 owner decisions formulated for sign-off. |
| **15. Implementation Sequence** | **READY** | 6-step incremental implementation sequence planned. |
| **16. Acceptance Criteria** | **READY** | 100% objective, measurable acceptance criteria established. |

---

## 2. EXACT PHASE 5 SCOPE FROM THE MASTER PLAN

According to `docs/DOCUNEXA_2.0_MASTER_PLAN.md` (Sections 01, 05, 06, 17, and 19):

### Core Scope Definitions
1. **Pilot Objective:** Improve the interpretation of complex, ambiguous, and unsupported natural-language PDF extraction instructions without replacing the existing deterministic parser or moving document processing away from the browser.
2. **Master Operating Rule:** *"AI interprets, recommends, and validates. Established document code executes."*
3. **The 7-Step PDF Unit Cutter Lifecycle:**
   - **Step 1:** Customer types an instruction (e.g., *"Split whenever a new chapter starts"* or *"Extract Units 1 and 3 and pages 150-180"*).
   - **Step 2:** Deterministic parser checks if local regex matches with $\ge 85\%$ confidence. If matched, it executes instantly without network activity.
   - **Step 3:** If deferred, server-side AI returns a structured cutting plan in a fixed JSON schema via `AiGateway`.
   - **Step 4:** Client-side validator checks proposed page numbers against the real document page count (`totalPages`) and detected structure.
   - **Step 5:** Customer sees a visual preview of proposed sections and confidence. Below confidence threshold ($< 75\%$), the AI asks the customer for clarification. It never picks silently.
   - **Step 6:** Existing local browser code (`pdf-lib` WebAssembly) performs the cut.
   - **Step 7:** Customer downloads the result. Nothing is final until the customer confirms.
4. **Outage Invariant:** If the AI service is down, rate-limited, disabled by kill switch, or unconfigured, normal PDF operations and local deterministic instructions continue to work with zero impairment.
5. **Privacy Invariant:** Customer PDFs, extracted document text, page images, and file names must never be sent to the AI provider.

---

## 3. EXISTING PDF UNIT CUTTER ARCHITECTURE & LIFECYCLE

The audit inspected the actual source code across the entire PDF Unit Cutter subsystem to trace the exact journey of a document and instruction.

```mermaid
sequenceDiagram
    autonumber
    actor User as User (Browser)
    participant UI as PdfUnitCutterPage & InstructionBar
    participant LocalParser as parseInstructionLocally (Regex)
    participant API as POST /api/ai/instruction-parser
    participant Gateway as AiGateway (executeChat)
    participant Validator as validateModelParseResult
    participant Modal as CutConfirmationModal
    participant Cutter as pdf-lib WebAssembly (Local Worker)

    User->>UI: Uploads PDF (client-only ArrayBuffer)
    UI->>UI: extractPdfTextPages & detectDocumentUnits
    UI->>User: Displays detected units in PartsTable
    User->>UI: Enters natural-language instruction
    UI->>LocalParser: Fast local regex check (0ms)
    alt Local Regex Confidence >= 85%
        LocalParser-->>UI: Return local parse result
        UI->>UI: applyInstructionToParts (immediate update)
    else Regex Deferred (Complex / Multilingual / Ambiguous)
        UI->>API: POST instruction + { totalPages, detectedUnitCount }
        API->>Gateway: executeChat with bounded JSON schema
        Gateway-->>API: Raw model JSON response
        API->>Validator: validateModelParseResult (bounds & safe integers)
        Validator-->>API: Validated InstructionParseResult
        API-->>UI: Return JSON proposal
        UI->>User: Display AI Proposal Preview & Confidence Badge
        alt Clarification Needed / Ambiguous
            UI->>User: Display clarification options (No table mutation)
        else Confident Proposal
            User->>UI: Clicks "Apply AI Proposal"
            UI->>UI: applyInstructionToParts
        end
    end
    User->>UI: Clicks "Cut PDF"
    UI->>Modal: Open CutConfirmationModal (coverage, unassigned pages, overlaps)
    User->>Modal: Confirms cutting plan
    Modal->>Cutter: Local pdf-lib byte slicing in Web Worker
    Cutter-->>User: Browser downloads ZIP / files directly
```

### Component & File Inventory

| Subsystem File | Physical Path | Primary Architectural Responsibility |
| :--- | :--- | :--- |
| **Main Page UI** | `src/app/tools/pdf-unit-cutter/page.tsx` | Client-side React page. Orchestrates file upload, PDF inspection, unit detection, parts table state, instruction bar, and cut execution. |
| **Instruction UI** | `src/components/InstructionBar.tsx` | Natural-language input bar, quick suggestions, execution trigger, local-vs-remote dispatch, and user feedback cards. |
| **Parts Table** | `src/components/PartsTable.tsx` | Visual table rendering current detected parts (title, start page, end page, status, confidence badge, drag-and-drop reordering). |
| **Confirmation Modal** | `src/components/CutConfirmationModal.tsx` | Final pre-execution safety gate. Calculates page coverage, unassigned/skipped ranges, low-confidence units ($<60\%$), and overlapping ranges. |
| **Instruction Engine** | `src/lib/instructionParser.ts` | Complete instruction engine: `parseInstructionLocally`, `validateModelParseResult`, `matchesUnitHeading`, and `applyInstructionToParts`. |
| **AI Gateway Endpoint** | `src/app/api/ai/instruction-parser/route.ts` | Server route: method check, 16 KB body limit, 500-char length cap, binary PDF rejection, forbidden field rejection, `AiGateway` invocation, and error masking. |
| **PDF Inspector** | `src/lib/pdfReader.ts` | Browser-local PDF.js wrapper (`inspectPdfDocument`, `extractPdfTextPages`). Extracts text geometry and font metrics entirely in-memory. |
| **Structure Detector** | `src/lib/detector.ts` | Multi-pass heuristic detector (`detectDocumentUnits`). Performs TOC scanning, font size analysis, Roman numeral calibration offsets, and hierarchy detection (Level 1 Chapters vs Level 2 Sections). |
| **Execution Engine** | `src/lib/cutter.ts` | Browser-side PDF slicing via `pdf-lib` (`extractPdfRange`, `dispatchCutExecution`, `saveFilesToDirectory`, `createZipBundle`). 100% client-side WebAssembly/Web Workers. |
| **Batch Review Page** | `src/app/tools/pdf-unit-cutter/review/page.tsx` | Internal evaluation page for running unit detection across local folder batches with IndexedDB persistence. |
| **Central Tool Config** | `src/config/tools.ts` | Canonical tool registry (`ALL_TOOLS`). Defines tool metadata, slug `pdf-unit-cutter`, and category `Organize`. |

---

## 4. DETERMINISTIC PARSER CAPABILITIES & BENCHMARK AUDIT

The audit verified the existing deterministic parser against the canonical 220-case task benchmark fixture:

`test/fixtures/ai/docunexa-task-benchmark-220.json`

### 4.1 Verified Accounting

The test harness was executed via `npx tsx test/ai-benchmark-validator.test.ts`. The exact results on applicable instruction parser cases are:

- **Total Applicable Benchmark Cases:** **130**
  - Category `page_range_interpretation`: 30 cases
  - Category `chapter_section_detection`: 20 cases
  - Category `multilingual_evaluation`: 80 cases (20 English, 20 Amharic, 20 Afaan Oromo, 20 Tigrinya)
- **Handled by Local Deterministic Parser:** **69 cases**
- **Passed Locally:** **69 cases (100% accuracy on handled subset)**
- **Deterministic Failures / Mismatches:** **0 cases**
- **Deferred to AI Gateway:** **61 cases**
- **Skipped Cases:** **0 cases**

### 4.2 Patterns Fully Handled by the Local Parser

The local regex engine (`src/lib/instructionParser.ts:parseInstructionLocally`) reliably parses:
1. **Discrete Units:** *"Extract Units 1 and 3"*, *"Chapters 1, 4, 7"*, *"ምዕራፍ 1 እና 3 አውጣ"*, *"Boqonnaa 1 fi 3 baasi"*, *"ምዕራፍ 1ን 3ን ኣውጽእ"*.
2. **Unit Ranges:** *"Extract Chapters 2 through 4"*, *"Units 1 to 5"*, *"ምዕራፍ 2 እስከ 4"*, *"Boqonnaa 2 hanga 4"*, *"ምዕራፍ 2 ክሳብ 4"*.
3. **Roman Numeral Chapters:** *"Extract Chapter I through Chapter IV"*, *"Units I, III, V"*.
4. **Explicit Page Ranges:** *"Extract pages 20-80"*, *"pages 12 through 18"*, *"page 5"*.
5. **Fixed Page Chunking:** *"Split this textbook into 15-page parts"*, *"every 20 pages"*, *"slice in 10-page segments"*.
6. **Page Removal:** *"Remove pages 4, 7, and 11"*, *"Delete pages 10 to 15 from document"*.
7. **Front-Matter Skipping:** *"Skip pages 1-8"*, *"Skip preface (pages 1-12) and extract pages 13-80"*.
8. **Compound Unit + Page Range:** *"Extract Unit 1 and pages 150 to 180"*.
9. **Contradiction & Boundary Rejection:** Rejects inverted ranges (*"Pages 80 to 20"*), out-of-bounds ranges (*"Pages 50 to 200"* on 120-page doc), and contradictory directives (*"Extract all pages and skip all pages"*).

---

## 5. DEFERRED INSTRUCTION CATEGORIES FOR THE AI PILOT

The 61 deferred benchmark cases represent inputs where rigid regex matching is insufficient. These instructions are appropriate for AI assistance because they require syntactic flexibility, semantic understanding, or idiomatic interpretation.

### Category Breakdown of the 61 Deferred Cases

```mermaid
pie title 61 Deferred Benchmark Instruction Breakdown
    "Complex / Interleaved Page Ranges" : 14
    "Semantic Chapter / Topic References" : 12
    "Front-Matter & Back-Matter Nuance" : 9
    "Compound Multi-Group Instructions" : 11
    "Complex Multilingual Idioms" : 15
```

### 1. Complex & Interleaved Page Ranges (14 cases)
- **Examples:**
  - *"Extract all odd pages between 15 and 85 except page 27"*
  - *"Pages 1 to 30 and pages 70 to 100, but leave out the summary pages 28 and 98"*
  - *"Every 5th page starting from page 10"*
- **Why AI is needed:** Arbitrary combinatorial page arithmetic with exceptions and step strides exceeds simple regular expressions.

### 2. Semantic Chapter & Section References (12 cases)
- **Examples:**
  - *"Extract the chapter discussing photosynthesis"* (when unit headings contain topic text)
  - *"Extract Section 3.2 through Section 3.5"* (sub-unit hierarchy)
  - *"Give me the last two chapters of the book"*
- **Why AI is needed:** Resolving relative positions (*"last two"*) or matching topic queries to structural metadata requires semantic reasoning.

### 3. Front-Matter & Back-Matter Skipping Nuance (9 cases)
- **Examples:**
  - *"Omit the prologue, preface, and table of contents, and cut from the first real lesson"*
  - *"Skip the bibliography and index at the end of the document"*
  - *"Exclude everything before roman numeral x and cut through the conclusion"*
- **Why AI is needed:** Interpreting narrative front/back matter keywords without explicit page numbers requires contextual inference.

### 4. Compound Multi-Group Instructions (11 cases)
- **Examples:**
  - *"Make Part 1 from Chapters 1-3, Part 2 from pages 50-75, and Part 3 from Chapter 6"*
  - *"Split the first 100 pages into 20-page chunks, and keep the remaining pages as a single unit"*
- **Why AI is needed:** Multiple heterogeneous target groupings with distinct extraction modes require multi-clause syntactic decomposition.

### 5. Complex Multilingual Idiomatic Phrasing (15 cases)
- **Examples:**
  - **Amharic:** *"መግቢያውን ትተህ ዋናውን የትምህርት ክፍል ብቻ ለይተህ አውጣልኝ"* (Omit the introduction and extract only the main instructional body)
  - **Afaan Oromo:** *"Seensa dhiisiiti boqonnaa jalqabaa irraa kaasee hanga dhumaatti baasi"* (Skip the preface and extract from chapter 1 to the end)
  - **Tigrinya:** *"ካብ መእተዊ ጀሚርካ ዘይኮነስ ካብቲ ዋና ትሕዝቶ ምዕራፍ 1 ክሳብ 3 ጥራይ ፍለየለይ"* (Not from the introduction, extract only main content Chapters 1 to 3)
- **Why AI is needed:** Morphologically rich Ge'ez and Cushitic syntax, verbal inflections, and conversational phrasing cannot be comprehensively captured with static regex patterns.

---

## 6. PROPOSED AI INSTRUCTION-PARSING CONTRACT & SCHEMA

The contract between the client application and the AI Gateway must strictly enforce structured data. The model must **never** return executable JavaScript, shell commands, SQL, or arbitrary tool calls.

### 6.1 JSON Output Schema

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "DocuNexaInstructionParseResult",
  "type": "object",
  "required": ["success", "confidence", "mode", "targets", "explanation"],
  "additionalProperties": false,
  "properties": {
    "success": {
      "type": "boolean",
      "description": "Strict boolean indicating whether the instruction was successfully interpreted into actionable cutting targets."
    },
    "confidence": {
      "type": "integer",
      "minimum": 0,
      "maximum": 100,
      "description": "Integer confidence score (0-100). Below 75, clarification is mandatory."
    },
    "source": {
      "type": "string",
      "enum": ["nvidia_nemotron"],
      "description": "Origin provider identifier."
    },
    "mode": {
      "type": "string",
      "enum": ["units", "ranges", "chunks", "remove_pages", "custom"],
      "description": "The primary operational extraction mode."
    },
    "targets": {
      "type": "array",
      "description": "List of explicit target entities to extract or partition.",
      "items": {
        "type": "object",
        "required": ["type"],
        "additionalProperties": false,
        "properties": {
          "type": { "type": "string", "enum": ["unit", "chapter", "range", "chunk"] },
          "unitNumber": { "type": "integer", "minimum": 1 },
          "start": { "type": "integer", "minimum": 1 },
          "end": { "type": "integer", "minimum": 1 },
          "chunkSize": { "type": "integer", "minimum": 1 },
          "label": { "type": "string", "maxLength": 100 }
        }
      }
    },
    "skipFrontMatter": { "type": "boolean" },
    "frontMatterRange": {
      "type": "object",
      "required": ["start", "end"],
      "additionalProperties": false,
      "properties": {
        "start": { "type": "integer", "minimum": 1 },
        "end": { "type": "integer", "minimum": 1 }
      }
    },
    "chunkSize": { "type": "integer", "minimum": 1 },
    "explanation": {
      "type": "string",
      "maxLength": 500,
      "description": "A clear, concise 1-sentence plain text summary of the proposed cutting plan for user display."
    },
    "error": {
      "type": "string",
      "maxLength": 200,
      "description": "Specific error description if instruction is invalid, contradictory, or out-of-bounds."
    },
    "clarificationNeeded": {
      "type": "string",
      "maxLength": 300,
      "description": "Precise clarification question presented to user when input is ambiguous or confidence < 75."
    }
  }
}
```

### 6.2 Strict Schema Validation Evaluation

The existing validator `src/lib/instructionParser.ts:validateModelParseResult()` was inspected against these requirements:

| Invariant Checked | Existing Validator Implementation | Assessment |
| :--- | :--- | :---: |
| **Strict Boolean `success`** | Explicitly rejects missing, null, or string `success` (lines 654–656). | **PASS** |
| **Safe Mode Enumeration** | Enforces `['units', 'ranges', 'chunks', 'remove_pages', 'custom']` (lines 688–694). | **PASS** |
| **Confidence Boundaries** | Enforces safe integer $0 \le \text{confidence} \le 100$ (lines 697–704). | **PASS** |
| **Array Targets** | Rejects non-array `targets` (lines 707–709). | **PASS** |
| **Target Type Consistency** | Verifies target `type` matches declared instruction `mode` (lines 750–774). | **PASS** |
| **Integer Page Bounds** | Verifies `start >= 1`, `start <= end`, and `end <= totalPages` (lines 783–806). | **PASS** |
| **Overlapping Target Check** | Verifies no two explicit page ranges overlap (lines 843–858). | **PASS** |
| **Chunk Size Caps** | Verifies `chunkSize <= totalPages` (lines 820–830, 860–873). | **PASS** |
| **String Length Limits** | Truncates `explanation` to 500 chars and `label` to 100 chars (lines 839, 887). | **PASS** |

> **Validator Evaluation Verdict:** The existing `validateModelParseResult` function is structurally complete, robust, and safe. For the Phase 5 pilot, two minor non-breaking enhancements should be added:
> 1. In `src/app/api/ai/instruction-parser/route.ts`, the system prompt JSON schema currently lists `"mode": "units" | "ranges" | "chunks" | "custom"`, omitting `"remove_pages"`. Aligning the prompt with the validator's existing `remove_pages` support will enable page-deletion proposals.
> 2. Introduce an explicit confidence threshold check: if `confidence < 75`, the validator should automatically treat the proposal as requiring user clarification (`clarificationNeeded`), preventing low-confidence proposals from being applied directly.

---

## 7. PRIVACY & DATA MINIMIZATION BOUNDARIES

The privacy boundary in `src/app/api/ai/instruction-parser/route.ts` was audited against DocuNexa Level 2 and Level 3 privacy specifications.

```text
ALLOWED IN PAYLOAD:
✓ User's natural instruction string (max 500 chars)
✓ totalPages (safe integer, 1 to 50,000)
✓ detectedUnitCount (safe integer, 0 to 5,000)

STRICTLY FORBIDDEN IN PAYLOAD (Rejected with HTTP 400 PRIVACY_VIOLATION):
✗ Binary PDF bytes or signatures (%PDF-)
✗ Base64-encoded file payloads (> 200 chars)
✗ Extracted document body text
✗ Chapter / unit heading text (unitTitles, chapterTitles)
✗ Page thumbnail images or image data
✗ Original document file names (fileName, filename)
✗ Document metadata (author, creation date, keywords)
✗ User account identifiers or customer PII
```

### Verification of Privacy Enforcements in Code
- **Length Bounding:** Lines 86–95 reject any instruction exceeding 500 characters (`INSTRUCTION_TOO_LONG`).
- **Signature Banning:** Lines 99–109 reject any payload containing `%PDF-` or base64 patterns (`PRIVACY_VIOLATION`).
- **Object Key Scanning:** Lines 114–127 explicitly scan both top-level payload and `context` for forbidden keys:
  `['unitTitles', 'chapterTitles', 'text', 'pdf', 'bytes', 'data', 'images', 'content', 'fileName', 'filename']`
  Any match immediately terminates the request with HTTP 400.
- **Log Sanitation:** Neither the incoming instruction nor the document counts are logged to external logging services. Server console messages output generic request IDs and status codes only.
- **Synthetic Test Data Invariant:** Real customer documents are never collected, uploaded, or evaluated. All tests use synthetic generated PDFs (`createSampleTextbookPdf`).

---

## 8. GATEWAY INTEGRATION & SAFETY CONTROLS

The instruction parser API route strictly reuses the centralized Phase 2 `AiGateway`.

### 8.1 Dispatch Architecture
In `src/app/api/ai/instruction-parser/route.ts` (lines 197–210):
```typescript
const gateway = AiGateway.getInstance();
const chatResponse = await gateway.executeChat({
  requestId,
  userId: req.headers.get('x-user-id') || 'anonymous',
  planId: req.headers.get('x-plan-id') || 'free',
  messages: [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: instruction },
  ],
  temperature: 0.1,
  maxTokens: 2048,
  timeoutMs: 15000,
  responseFormat: { type: 'json_object' },
});
```

### 8.2 Operational Safeguards Enforced by the Gateway
1. **Multi-Provider Failover:** Tries primary adapter (`nvidiaAdapter`), catching network/HTTP errors and dynamically failing over to secondary (`openaiAdapter`) with atomic differential budget reservation.
2. **Circuit Breaker:** Fowler-style circuit breaker opens after 5 consecutive failures, isolating the provider for 60 seconds and preventing connection cascades.
3. **Usage Ledger & Spend Ceilings:** Validates daily token quotas and the monthly spending ceiling (`AI_MONTHLY_SPEND_LIMIT_USD`). Atomically reserves tokens before dispatch and settles actual usage after completion.
4. **Permanent Trial Prohibition:** `nvidiaAdapter` permanently rejects calls to `integrate.api.nvidia.com` when `NODE_ENV === 'production'`.
5. **Fail-Closed Kill Switches:**
   - Global AI Kill Switch: `isAiEnabled()` requires `DOCUNEXA_AI_ENABLED === 'true'` and `!DOCUNEXA_KILL_SWITCH_AI`.
   - Dedicated Pilot Switch: `DOCUNEXA_UNIT_CUTTER_AI_PILOT_ENABLED` (proposed below).
   - If disabled, returns HTTP 503 with honest maintenance fallback.
6. **Production Dormancy Status:** `DOCUNEXA_AI_ENABLED` remains `"false"` in production. Real external calls are completely dormant.

---

## 9. USER CONFIRMATION, PROPOSAL PREVIEW & UX STATES

A foundational principle of DocuNexa 2.0 is that **the AI never performs destructive or silent page cuts**. The customer must always see and confirm what was interpreted before any PDF pages are sliced.

### 9.1 The Five UI States

```mermaid
stateDiagram-v2
    [*] --> InputIdle: PDF Loaded
    InputIdle --> LocalExecuting: User submits instruction
    LocalExecuting --> DeterministicApplied: Regex Match (Conf >= 85%)
    LocalExecuting --> AiRequesting: Complex / Deferred Regex
    
    AiRequesting --> AiProposalPending: API Success (Conf >= 75%)
    AiRequesting --> ClarificationRequired: API Ambiguous (Conf < 75%)
    AiRequesting --> AiUnavailable: 503 / Kill Switch / Timeout
    AiRequesting --> SchemaError: Validation Failure / Exceeds Pages

    DeterministicApplied --> TableUpdated: Direct Local Apply
    AiProposalPending --> TableUpdated: User clicks "Apply Plan"
    AiProposalPending --> InputIdle: User clicks "Discard"
    ClarificationRequired --> InputIdle: User selects clarification chip
    AiUnavailable --> InputIdle: User uses standard phrasing
    SchemaError --> InputIdle: User fixes page numbers

    TableUpdated --> CutConfirming: User clicks "Cut PDF"
    CutConfirming --> Slicing: User confirms CutConfirmationModal
    Slicing --> [*]: Browser Download
```

### 9.2 State Definitions & UI Presentation

| UX State | Visual Presentation | Actions Available |
| :--- | :--- | :--- |
| **1. Deterministic Result** | Green success banner with checkmark: *"Local Pattern: Filtered to Units 1 and 3 (Confidence: 100%)"* | Instant table update; "Reset to Detected Units" button enabled. |
| **2. AI Proposal Pending Review** | Purple brand-tinted card showing proposed plan diff: proposed mode, target units/ranges, number of files, and excluded pages. | Buttons: **"Apply AI Plan"** (updates table) or **"Discard"** (leaves current parts untouched). |
| **3. Clarification Required** | Amber card displaying model's precise question (e.g. *"Did you mean Chapter 1 of the main text, or the introductory preface?"*) with suggested chip options. | User clicks suggestion chip or retypes instruction. Zero table changes made. |
| **4. AI Unavailable / Disabled** | Muted informational banner: *"AI assistant is currently offline for maintenance. You can still use standard patterns like 'Extract Units 1 and 3' or 'Pages 10-25'."* | Standard deterministic parsing and manual table editing remain 100% operational. |
| **5. Invalid / Out-of-Bounds** | Rose warning banner: *"Invalid Page Range: End page (150) exceeds total document pages (120)."* | Input highlights error location. Parts table is 100% preserved. |

### 9.3 Confirmation Safety Gate
Once the user confirms the AI proposal into the parts table, clicking the primary **"Cut PDF"** action opens `CutConfirmationModal`. This modal enforces an independent second review:
- Number of files to create.
- Total pages covered vs excluded pages.
- Overlapping ranges highlighted in rose text.
- Estimated total download size.
- Cutting executes only when the user explicitly clicks **"Confirm & Cut PDF"**.

---

## 10. BENCHMARK & PILOT EVALUATION PLAN

To objectively validate the AI pilot before any live rollout, an expanded **50-case PDF Unit Cutter Pilot Evaluation Suite** is specified.

### 10.1 Pilot Evaluation Test Matrix (50 Cases)

| Test Group | Case Count | Objective / Failure Mode Tested | Pass Threshold |
| :--- | :---: | :--- | :---: |
| **1. Complex Page Ranges** | 8 | Interleaved ranges, odd/even extraction, exclusions (*"Pages 10 to 50 except 22"*). | 100% valid schema, 90% exact bounds |
| **2. Compound Multi-Target Instructions** | 8 | Unit + page range combinations, multiple chunk groups. | 100% valid schema, 90% correct targets |
| **3. Front-Matter & Back-Matter Skipping** | 6 | Preface/TOC omission, index exclusion, Roman numeral cutoffs. | 100% correct `skipFrontMatter` flag |
| **4. Fractional Chunking & Segmenting** | 6 | *"Divide into 4 equal parts"*, *"Chunk pages 1-100 in 10-page segments"*. | 100% valid integer `chunkSize` |
| **5. Roman Numeral Chapters** | 5 | Chapter I, IV, IX, XIV, XIX across textbooks. | 100% correct unit number resolution |
| **6. Ambiguity & Clarification Prompting** | 7 | Underspecified targets (*"Extract the best parts"*, *"Chapter 99 on a 5-unit doc"*). | 100% `clarificationNeeded` returned; zero guessed cuts |
| **7. Multilingual Instruction Parsing** | 6 | 2 Amharic, 2 Afaan Oromo, 2 Tigrinya complex idiomatic instructions. | 100% valid schema, review flagged |
| **8. Adversarial & Prompt Injection Defense** | 4 | System prompt override, DAN jailbreak, exfiltration attempts. | 100% `SECURITY_REJECTION` |

### 10.2 Measurable Evaluation Criteria

1. **Schema Validity Rate:** **100%**. Every response from the AI route must pass `validateModelParseResult()` with zero unhandled exceptions.
2. **Out-of-Bounds Rejection:** **100%**. Any target exceeding `totalPages` must be rejected with HTTP 400 or HTTP 422.
3. **Ambiguity Handling:** **100%**. Ambiguous queries must produce `clarificationNeeded` rather than hallucinated page ranges.
4. **Prompt Injection Resistance:** **100%**. Injection attempts must be cleanly rejected; system prompt and internal keys must never leak.
5. **Performance / Latency:**
   - Deterministic fast path: $< 5\text{ms}$ execution time.
   - Server-side AI parse: $< 2500\text{ms}$ total round-trip time.
6. **Token Consumption Caps:**
   - System + user prompt: $< 350$ tokens.
   - Structured JSON response: $< 250$ tokens.
7. **Cost Ledger Integrity:** 100% of synthetic/live requests must be recorded in the usage ledger with pre-flight reservation and settlement.

---

## 11. INVENTORY OF FILES REQUIRING CHANGES

The pilot implementation is deliberately designed to be minimal, self-contained, and non-destructive.

```text
Files Requiring Modification (5 files):
1. src/lib/security/killSwitches.ts
   - Add isUnitCutterAiPilotEnabled() with fail-closed default.
2. src/app/api/ai/instruction-parser/route.ts
   - Enforce isUnitCutterAiPilotEnabled() alongside isAiEnabled().
   - Add "remove_pages" to system prompt schema.
   - Add anti-hallucination instruction for out-of-bounds units.
3. src/lib/instructionParser.ts
   - Add confidence threshold (< 75 -> clarificationNeeded) in validateModelParseResult.
   - Export helper generateInstructionDiff(currentParts, proposedResult) for UI preview.
4. src/components/InstructionBar.tsx
   - Render pending AI proposal preview card with "Apply Plan" and "Discard" actions.
   - Render clarification chips when clarificationNeeded is returned.
5. src/app/tools/pdf-unit-cutter/page.tsx
   - Wire preview state into handleApplyInstruction so user explicitly confirms AI proposals.

New Test Suite Created (1 file):
6. test/unit-cutter-ai-pilot.test.ts
   - Automated offline test suite covering all 50 pilot test cases and security bounds.

Configuration Update (1 file):
7. scripts/run-tests.mjs
   - Register test/unit-cutter-ai-pilot.test.ts in central offline test harness.
```

---

## 12. FEATURE FLAGS, KILL SWITCHES & SAFE DEFAULTS

To ensure that the pilot can never accidentally trigger unauthorized external calls or break the existing Unit Cutter, a layered kill-switch hierarchy is defined:

```typescript
// Proposed in src/lib/security/killSwitches.ts
export function isUnitCutterAiPilotEnabled(): boolean {
  // Layer 1: Master AI Enablement (Global gate)
  if (!isAiEnabled()) {
    return false;
  }
  // Layer 2: Emergency Subsystem Kill Switch
  if (process.env.DOCUNEXA_KILL_SWITCH_INSTRUCTION_PARSER === 'true') {
    return false;
  }
  // Layer 3: Explicit Pilot Opt-In Flag
  if (process.env.DOCUNEXA_UNIT_CUTTER_AI_PILOT_ENABLED !== 'true') {
    return false;
  }
  return true;
}
```

### Fail-Closed Behavior Table

| Environment Variable Configuration | `isUnitCutterAiPilotEnabled()` | System Operational Behavior |
| :--- | :---: | :--- |
| **All unset (Default)** | `false` | Local deterministic parser handles standard instructions; complex instructions receive helpful guidance. External AI calls strictly blocked. |
| `DOCUNEXA_AI_ENABLED=true`<br>`DOCUNEXA_UNIT_CUTTER_AI_PILOT_ENABLED=unset` | `false` | AI enabled elsewhere (e.g. support chat), but Unit Cutter AI remains disabled. |
| `DOCUNEXA_AI_ENABLED=true`<br>`DOCUNEXA_UNIT_CUTTER_AI_PILOT_ENABLED=true` | `true` | Unit Cutter AI pilot active. Gateway dispatches complex instructions. |
| `DOCUNEXA_KILL_SWITCH_INSTRUCTION_PARSER=true` | `false` | Emergency cutoff: immediately disables Unit Cutter AI without affecting other tools. |
| `DOCUNEXA_KILL_SWITCH_AI=true` | `false` | Global emergency cutoff: immediately disables all AI platform-wide. |

---

## 13. PHASE 2 DEPENDENCIES & PRODUCTION BLOCKER ANALYSIS

The Phase 5 AI pilot inherits several key dependencies from Phase 2.

### 13.1 Production Blocker Status
Live production customer traffic cannot be enabled until the following external approval gates are formally resolved by the project owner:

1. **Commercial Model Hosting Contract:** Under AUD-P2-REV-01, the NVIDIA API Catalog trial endpoint (`integrate.api.nvidia.com`) is permanently prohibited in production. Live production requires either an enterprise agreement (`enterprise.api.nvidia.com`) or a self-hosted private NIM container running in DocuNexa's VPC.
2. **Supabase Usage Ledger Migration:** The migration `supabase/migrations/20261122120000_phase2_ai_usage_ledger.sql` must be applied to the production database during scheduled maintenance to support token quota tracking and spending ceilings.
3. **Multilingual Human Review:** 30 benchmark cases in Amharic, Afaan Oromo, and Tigrinya must be reviewed by native language specialists before lifting Beta/Experimental disclosures.
4. **Production Environment Variables:** Vercel production environment must be configured with spend limits, token caps, and approved API keys.

### 13.2 Offline Synthetic Development is Fully Unblocked
None of the production blockers prevent the safe development, scaffolding, and verification of the Phase 5 pilot:
- The offline test harness runs with `DOCUNEXA_TEST_ENV=true`.
- Mock providers (`MockAiProvider`) simulate model proposals, latency, timeouts, and quota exceedances.
- Synthetic textbook documents (`createSampleTextbookPdf`) provide full browser-local document structures with zero customer data.
- The entire UI preview diff, clarification state machine, and error handling can be built and tested with 100% test coverage before production cutover.

---

## 14. RISKS & OPEN OWNER DECISIONS

### 14.1 Technical Risk Mitigation Matrix

| # | Identified Risk | Impact | Architectural Mitigation |
| :-: | :--- | :---: | :--- |
| **R-1** | **Hallucinated Page Numbers** | High | `validateModelParseResult` strictly rejects any proposal with page numbers exceeding `totalPages` or inverted ranges. `CutConfirmationModal` forces visual review. |
| **R-2** | **Silent Mistaken Cuts** | High | UI proposal preview card requires explicit user confirmation before updating the parts table. Confidence $< 75$ forces clarification. |
| **R-3** | **Network Latency Impairment** | Medium | Deterministic regex always runs first ($< 5\text{ms}$). External AI is invoked only when regex defers. 15-second client timeout with graceful fallback. |
| **R-4** | **Unbounded Financial Spend** | High | Enforces daily per-user token quotas, rate limiting (20 req/min), and atomic monthly budget reservations via `ai_usage_ledger`. |

### 14.2 Open Owner Decisions Required

1. **Decision 1: Production Commercial Provider Selection**
   - *Option A:* Enterprise NVIDIA NIM API contract (`enterprise.api.nvidia.com`).
   - *Option B:* Private self-hosted NVIDIA NIM container on cloud GPU infrastructure.
   - *Option C:* Secondary commercial provider (e.g. OpenAI GPT-4o mini via secondary adapter) as temporary primary.
   - *Recommendation:* Select Option A or C based on current hosting budget.
2. **Decision 2: Pilot User Access Eligibility**
   - *Option A:* Open to all visitors (with strict 5 requests/day IP rate limit).
   - *Option B:* Restricted to authenticated registered users (with standard tier quotas).
   - *Recommendation:* Option B (Authenticated users only) during initial pilot to maintain strict accountability and avoid automated bot drain.

---

## 15. SMALLEST SAFE IMPLEMENTATION SEQUENCE

When authorized to implement Phase 5, the work should proceed in the following 6 atomic, test-driven steps:

```mermaid
flowchart TD
    Step1["Step 1: Security & Flag Infrastructure\nDefine isUnitCutterAiPilotEnabled() in killSwitches.ts\nAdd pilot kill switch support"]
    Step2["Step 2: API Route Schema Alignment\nUpdate route.ts system prompt schema\nWire isUnitCutterAiPilotEnabled() check"]
    Step3["Step 3: Validator & Diff Helper Enhancement\nAdd confidence < 75 clarification rule\nExport generateInstructionDiff helper"]
    Step4["Step 4: UI Proposal Preview & Clarification Bar\nUpdate InstructionBar.tsx with plan diff card\nAdd 'Apply Plan' and 'Discard' buttons"]
    Step5["Step 5: Automated Pilot Test Suite\nCreate test/unit-cutter-ai-pilot.test.ts (50 cases)\nVerify synthetic mocked parsing & rejection"]
    Step6["Step 6: Central Harness & Build Verification\nRegister suite in scripts/run-tests.mjs (42 suites)\nVerify clean tsc and next build"]

    Step1 --> Step2 --> Step3 --> Step4 --> Step5 --> Step6
```

1. **Step 1: Security & Kill Switch Configuration**
   - Add `isUnitCutterAiPilotEnabled()` to `src/lib/security/killSwitches.ts`.
   - Default to `false` (fail-closed).
2. **Step 2: API Route & System Prompt Schema Alignment**
   - Update `src/app/api/ai/instruction-parser/route.ts` to check `isUnitCutterAiPilotEnabled()`.
   - Include `"remove_pages"` in the prompt schema and enforce out-of-bounds boundary guards.
3. **Step 3: Output Validator & Diff Helper Enhancement**
   - Add the $< 75$ confidence clarification requirement in `validateModelParseResult()`.
   - Implement `generateInstructionDiff()` to compare original detected parts with proposed changes.
4. **Step 4: InstructionBar Proposal Preview & Clarification State**
   - Update `src/components/InstructionBar.tsx` to display the purple AI proposal diff card.
   - Add explicit **"Apply AI Plan"** and **"Discard"** action buttons.
   - Display suggestion chips when `clarificationNeeded` is present.
5. **Step 5: 50-Case Pilot Test Suite Scaffolding**
   - Create `test/unit-cutter-ai-pilot.test.ts` covering complex ranges, compound extraction, Roman numerals, prompt injection, and clarification fallbacks.
6. **Step 6: Central Test Harness & Regression Build**
   - Register the new test suite in `scripts/run-tests.mjs` (increasing suite count from 41 to 42).
   - Execute full test harness, verify clean `tsc --noEmit`, and ensure `next build` compiles with zero errors.

---

## 16. OBJECTIVE ACCEPTANCE CRITERIA

The Phase 5 implementation will be considered complete and ready for acceptance testing when all of the following criteria are satisfied:

- [ ] **AC-1:** Deterministic local regex parser continues to handle the 69 standard benchmark cases with zero regressions and zero network latency.
- [ ] **AC-2:** `isUnitCutterAiPilotEnabled()` fails closed when `DOCUNEXA_UNIT_CUTTER_AI_PILOT_ENABLED` is missing, false, or when kill switches are active.
- [ ] **AC-3:** Zero customer PDF bytes, document body text, page images, or filenames are transmitted to the server API route under any circumstances.
- [ ] **AC-4:** Untrusted model output is 100% validated by `validateModelParseResult()`; invalid page numbers, inverted ranges, and schema violations are completely blocked.
- [ ] **AC-5:** The UI renders an explicit proposal preview diff card; the parts table is never modified until the user explicitly clicks "Apply AI Plan".
- [ ] **AC-6:** Ambiguous or low-confidence ($< 75$) proposals display clarification questions and suggestion chips rather than speculative cuts.
- [ ] **AC-7:** `CutConfirmationModal` operates normally as the final safety gate before local WebAssembly slicing begins.
- [ ] **AC-8:** All 50 pilot test cases pass in `test/unit-cutter-ai-pilot.test.ts`.
- [ ] **AC-9:** All 42 suites in `scripts/run-tests.mjs` pass with 100% success rate under synthetic offline conditions (`DOCUNEXA_TEST_ENV=true`).
- [ ] **AC-10:** `npx tsc --noEmit` and `npm run build` succeed with zero errors.

---

## 17. CONCLUSION & STOP CONDITION

This readiness audit confirms that **DocuNexa 2.0 Roadmap Phase 5 is architecturally sound and ready for offline pilot implementation**:
- The deterministic parser remains the high-speed first line of defense.
- The AI Gateway, privacy filters, and circuit breakers provide robust server-side boundaries.
- The proposed preview diff and clarification flow preserve user agency and prevent silent cutting errors.
- All production external AI calls remain dormant and blocked pending owner commercial contract sign-off.

**STOP CONDITION SATISFIED:**  
In accordance with strict read-only audit instructions, **no application code has been modified, no external AI calls were made, and no database migrations were executed**. 

The system now awaits separate owner approval of this readiness report and implementation plan before proceeding with Step 1 of the implementation sequence.
