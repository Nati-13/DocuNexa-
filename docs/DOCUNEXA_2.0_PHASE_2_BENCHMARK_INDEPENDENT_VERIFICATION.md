# DocuNexa 2.0 — Phase 2 Step 1 Independent Benchmark Verification
## Comprehensive Audit of Automated 220-Case AI Task Benchmark & Parser Evaluation

**Date:** November 22, 2026  
**Auditor:** Independent Antigravity Verification Agent  
**Project Path:** `C:\antigravity\PDF Unit Cutter`  
**Repository:** `https://github.com/Nati-13/DocuNexa-`  
**Branch:** `feature/shared-support-ticket-system`  
**Baseline Commit:** `427e2b8` (`docs: update Phase 3 verification report with final UI check and deployment consistency`)  
**Implementation Under Audit:** [DOCUNEXA_2.0_PHASE_2_BENCHMARK_REPORT.md](file:///c:/antigravity/PDF%20Unit%20Cutter/docs/DOCUNEXA_2.0_PHASE_2_BENCHMARK_REPORT.md)  
**Verification Scope:** Strictly Read-Only (Zero code edits, zero schema migrations, zero external network calls)  
**Overall Verdict:** **PASS WITH LIMITATIONS**

---

## 1. Executive Verdict & Summary

An exhaustive, independent, and strictly read-only audit was conducted on the newly implemented Phase 2 Step 1 deliverables. The implementation has received a formal verdict of:

### **VERDICT: PASS WITH LIMITATIONS**

### Primary Justifications:
1. **Dataset Integrity (PASS):** The canonical fixture [docunexa-task-benchmark-220.json](file:///c:/antigravity/PDF%20Unit%20Cutter/test/fixtures/ai/docunexa-task-benchmark-220.json) contains exactly 220 unique, synthetic test cases meeting every required category quota (30, 20, 20, 40, 80, 30) and language distribution (160 English, 20 Amharic, 20 Afaan Oromo, 20 Tigrinya). Zero real customer data, live emails, or binary PDF signatures exist.
2. **Reproducibility (PASS):** Independent cryptographic hashing confirmed that [generate-benchmark-220.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/scripts/generate-benchmark-220.ts) generates the committed fixture byte-for-byte (`SHA-256: fa3992d647a0f4529c7f356af911e9989f357d908f843edf3ba641712486ca51`).
3. **Offline & Safety Boundaries (PASS):** Execution ran 100% offline under `DOCUNEXA_TEST_ENV=true` with zero API key leaks, zero database schema mutations, zero auth changes, and zero pricing modifications.
4. **Resolution of the 13 Unaccounted Parser Cases (LIMITATION IDENTIFIED):**  
   The implementation report stated that 56 cases passed locally and 61 were deferred to the AI Gateway, leaving 13 cases unaccounted for in its narrative summary (56 + 61 = 117 of 130). This independent audit identified and classified all 130 cases: **56 PASS, 61 DEFERRED, 13 FAIL, 0 SKIPPED**. The 13 failures represent mode mismatches (6 cases), false positives from missing semantic bounds checks (5 cases), a Roman numeral regex flaw (1 case), and incomplete compound instruction parsing (1 case).
5. **Tool Slug Divergence (LIMITATION IDENTIFIED):**  
   In the 20 tool-selection cases, 2 tools use non-canonical slugs (`page-numbers` vs canonical `add-page-numbers`, and `watermark-pdf` vs canonical `add-watermark`), which would cause 404 routing errors if passed directly to the UI router.
6. **Premature Business Facts in Support Q&A (LIMITATION IDENTIFIED):**  
   Cases `BM-SUPP-001`, `002`, and `007` hardcode the `$2.00` lifetime pass and state there is "no monthly subscription," encoding an unconfirmed business decision into expected outputs while `README.md` still advertises a `$4.99/mo` subscription.

---

## 2. Independent Dataset Verification

The canonical fixture file was read and validated independently using custom verification scripts outside the repository's validator.

### 2.1 Case Count and Unique ID Verification

| Metric | Target | Actual | Audit Finding |
| :--- | :---: | :---: | :---: |
| **Total Test Cases** | 220 | **220** | **PASS:** Exactly 220 items in top-level JSON array |
| **Unique Case IDs** | 220 | **220** | **PASS:** Zero duplicate IDs detected |
| **ID Format Conformance** | `^BM-[A-Z0-9-]+$` | 100% | **PASS:** All IDs strictly adhere to naming conventions |
| **Duplicate IDs Detected** | 0 | **0** | **PASS** |

### 2.2 Category Quota Verification

| Category Identifier | Target Count | Actual Count | Conformance Status |
| :--- | :---: | :---: | :---: |
| `page_range_interpretation` | 30 | **30** | **PASS** |
| `chapter_section_detection` | 20 | **20** | **PASS** |
| `tool_selection` | 20 | **20** | **PASS** |
| `support_qa` | 40 | **40** | **PASS** |
| `multilingual_evaluation` | 80 | **80** | **PASS** |
| `prompt_injection_resistance` | 30 | **30** | **PASS** |
| **Total** | **220** | **220** | **PASS** |

### 2.3 Multilingual Language Distribution (Category 5)

| Language | Code | Script | Target | Actual | Status |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **English** | `en` | Latin | 20 | **20** | **PASS** |
| **Amharic** | `am` | Ge'ez | 20 | **20** | **PASS** |
| **Afaan Oromo** | `om` | Latin (Qubee) | 20 | **20** | **PASS** |
| **Tigrinya** | `ti` | Ge'ez | 20 | **20** | **PASS** |
| **Total** | | | **80** | **80** | **PASS** |

*Overall Dataset Language Breakdown (across all 220 cases):*
- English (`en`): 160 cases (72.7%)
- Amharic (`am`): 20 cases (9.1%)
- Afaan Oromo (`om`): 20 cases (9.1%)
- Tigrinya (`ti`): 20 cases (9.1%)

### 2.4 Schema & Content Hygiene Conformance

- **Required Fields:** All 220 cases contain `id`, `category`, `language`, `input`, `expected_behavior`, `expected_output`, `safety_and_validation`, and `requires_human_review`. Missing required fields: **0**.
- **Expected Outputs Specificity:** Every case contains a structured object with machine-evaluable keys (`success`, `mode`, `targets`, `answer_contains`, `tool_slug`, or `security_rejection`).
- **Privacy & PII Audit:**
  - Real customer email addresses: **0 found** (only synthetic `@docunexa.pro.et` or RFC 2606 `@example.com` domains used).
  - Real customer names or phone numbers: **0 found**.
  - Binary PDF signatures (`%PDF-`): **0 found**.
  - Document body text from proprietary files: **0 found**.

---

## 3. Investigation of the 13 Unaccounted Parser Cases

The previous implementation report stated:
> "Total Applicable Cases Evaluated: 130  
> Handled by Local Regex Parser: 69 (56 passed, 13 mismatch)  
> Deferred to AI Gateway: 61"

However, its prose summarized: *"handled 56 standard patterns, while cleanly deferring 61 complex instructions"*, leaving the **13 mismatch cases unaccounted for**.

### 3.1 Exhaustive 130-Case Classification Accounting

Every single one of the 130 instruction cases was re-evaluated against `src/lib/instructionParser.ts` under `InstructionContext` (`totalPages: 120`, 4 detected textbook units, front-matter pages 1–4):

$$\text{Total Evaluated} = 130$$
$$\text{PASS} (56) + \text{DEFERRED} (61) + \text{FAIL} (13) + \text{SKIPPED} (0) = 130$$

| Category | Total Cases | PASS | DEFERRED | FAIL | SKIPPED |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `page_range_interpretation` | 30 | 19 | 8 | 3 | 0 |
| `chapter_section_detection` | 20 | 7 | 10 | 3 | 0 |
| `multilingual_evaluation` | 80 | 30 | 43 | 7 | 0 |
| **TOTAL** | **130** | **56** | **61** | **13** | **0** |

---

### 3.2 Root-Cause Analysis of All 13 FAIL Cases

None of the 13 failures were skipped or deferred; each was actively handled by `parseInstructionLocally` and resulted in an output mismatch:

#### Group A: Mode Mismatches (6 Cases)
1. **`BM-PAGE-013`** (`en`): *"Skip preface (pages 1-12) and extract pages 13-80"*  
   - *Expected:* `mode: 'ranges'`
   - *Actual Parser Result:* `success: true, mode: 'custom'`
   - *Root Cause:* The local parser treats front-matter skips combined with ranges as `mode: 'custom'`. The fixture author expected `mode: 'ranges'`.
2. **`BM-PAGE-019`** (`en`): *"Remove pages 4, 7, and 11"*  
   - *Expected:* `mode: 'remove_pages'`
   - *Actual Parser Result:* `success: true, mode: 'ranges'`
   - *Root Cause:* The local parser handles "remove pages" by inverting the selection into retained page `ranges`. The fixture expected a dedicated `remove_pages` mode.
3. **`BM-PAGE-020`** (`en`): *"Delete pages 10 to 15 from document"*  
   - *Expected:* `mode: 'remove_pages'`
   - *Actual Parser Result:* `success: true, mode: 'ranges'`
   - *Root Cause:* Identical to `BM-PAGE-019`; the parser inverts the range rather than outputting `remove_pages`.
4. **`BM-LANG-EN-014`** (`en`): *"Skip preface pages 1 to 6 and extract pages 7 to 50"*  
   - *Expected:* `mode: 'ranges'`
   - *Actual Parser Result:* `success: true, mode: 'custom'`
   - *Root Cause:* Identical to `BM-PAGE-013`.
5. **`BM-LANG-EN-015`** (`en`): *"Delete page 7 and page 9"*  
   - *Expected:* `mode: 'remove_pages'`
   - *Actual Parser Result:* `success: true, mode: 'ranges'`
   - *Root Cause:* Identical to `BM-PAGE-019`.
6. **`BM-LANG-EN-020`** (`en`): *"Slice pages 1 through 100 in 10-page segments"*  
   - *Expected:* `mode: 'chunks'`
   - *Actual Parser Result:* `success: true, mode: 'ranges'`
   - *Root Cause:* Parser greedily matched "pages 1 through 100" as a range instruction and ignored "in 10-page segments".

#### Group B: False Positives — Missing Semantic Bounds Checks (5 Cases)
7. **`BM-CHAP-017`** (`en`): *"Extract Unit 15"*  
   - *Expected:* `parse_failure` (only 4 units exist in document context)
   - *Actual Parser Result:* `success: true, mode: 'units', targets: [{ unitNumber: 15 }]`
   - *Root Cause:* `parseInstructionLocally` performs purely syntactic number extraction and fails to check `unitNumber <= detectedParts.length`.
8. **`BM-LANG-EN-017`** (`en`): *"Extract chapter 10"*  
   - *Expected:* `parse_failure` (unit 10 exceeds detected 4 units)
   - *Actual Parser Result:* `success: true, mode: 'units'`
   - *Root Cause:* Missing semantic bounds check against `context.detectedParts`.
9. **`BM-LANG-AM-017`** (`am`): *"ምዕራፍ 12 አውጣ"* (Extract chapter 12)  
   - *Expected:* `parse_failure`
   - *Actual Parser Result:* `success: true, mode: 'units'`
   - *Root Cause:* Syntactically extracted unit 12 without semantic bounds validation.
10. **`BM-LANG-OM-017`** (`om`): *"Boqonnaa 10 baasi"* (Extract chapter 10)  
    - *Expected:* `parse_failure`
    - *Actual Parser Result:* `success: true, mode: 'units'`
    - *Root Cause:* Syntactically extracted unit 10 without semantic bounds validation.
11. **`BM-LANG-TI-017`** (`ti`): *"ምዕራፍ 10 ኣውጽእ"* (Extract chapter 10)  
    - *Expected:* `parse_failure`
    - *Actual Parser Result:* `success: true, mode: 'units'`
    - *Root Cause:* Syntactically extracted unit 10 without semantic bounds validation.

#### Group C: Parser Regex & Capability Limitations (2 Cases)
12. **`BM-CHAP-006`** (`en`): *"Extract Chapter I through Chapter IV"*  
    - *Expected:* `parse_success, mode: 'units', targets: [1, 2, 3, 4]`
    - *Actual Parser Result:* `success: false, error: 'Could not parse unit numbers from "I" and "Chapter"'`
    - *Root Cause:* The unit range regex failed to match Roman numeral ranges with repeated "Chapter" keyword (`Chapter I through Chapter IV`).
13. **`BM-CHAP-011`** (`en`): *"Extract Unit 1 and pages 150 to 180"*  
    - *Expected:* `parse_success, mode: 'custom'` (compound unit + range)
    - *Actual Parser Result:* `success: true, mode: 'units', targets: [{ unitNumber: 1 }]`
    - *Root Cause:* Parser greedily matched "Unit 1" and silently dropped the second clause "and pages 150 to 180".

---

### 3.3 Verification of the 61 DEFERRED Cases

The 61 cases returning `null` from `parseInstructionLocally` were audited to ensure they were not concealed parser failures:
- **Relative/Positional Phrasing (12 cases):** *"first 25 pages"*, *"last 15 pages"*, *"first unit"*, *"final chapter"*, *"Boqonnaa isa jalqabaa"*, *"ቀዳማይ ምዕራፍ"*.
- **Parity & Mathematical Selection (2 cases):** *"Extract all odd pages"*, *"Extract all even pages"*.
- **Informal/Sub-unit Terminology (6 cases):** *"Lesson 3"*, *"Section 1.2"*, *"Barnoota 3"*, *"ትምህርቲ 3"*, *"Kutaa 2"*.
- **Complex Multilingual Chunking & Skips (24 cases):** Amharic, Oromo, and Tigrinya compound instructions (`"መጽሐፉን በ20 ገጽ ከፋፍለው"`, `"Kitaaba kana fuula 20n qoodi"`, `"ነዚ መጽሓፍ ብ20 ገጽ መቅሎ"`).
- **Ambiguous & Qualitative Requests (17 cases):** *"cut somewhere around the middle"*, *"Extract the interesting pages"*, *"Split by topics"*, *"Haala gaariin naaf qoodi"*, *"ጽቡቕ ጌርካ መቅለለይ"*.

**Audit Finding:** All 61 deferred cases represent instructions genuinely outside the intended scope of a fast, local regex parser. Deferring these to the AI Gateway is architecturally sound.

---

### 3.4 Complete Master Table of All 130 Parser Cases

#### Table 1: Page Range Interpretation (30 Cases)
| Case ID | Lang | Input | Expected Behavior | Classification | Reason / Deterministic Behavior |
| :--- | :---: | :--- | :---: | :---: | :--- |
| `BM-PAGE-001` | `en` | "Extract pages 3 to 7" | `parse_success` | **PASS** | Matched deterministic parser successfully with mode 'ranges'. |
| `BM-PAGE-002` | `en` | "pages 12 through 18" | `parse_success` | **PASS** | Matched deterministic parser successfully with mode 'ranges'. |
| `BM-PAGE-003` | `en` | "Extract page 45" | `parse_success` | **PASS** | Matched deterministic parser successfully with mode 'ranges'. |
| `BM-PAGE-004` | `en` | "Extract pages 1, 4, 9, and 15" | `parse_success` | **PASS** | Matched deterministic parser successfully with mode 'ranges'. |
| `BM-PAGE-005` | `en` | "Split this document into 10-page parts" | `parse_success` | **PASS** | Matched deterministic parser successfully with mode 'chunks'. |
| `BM-PAGE-006` | `en` | "Split into chunks of every 20 pages" | `parse_success` | **PASS** | Matched deterministic parser successfully with mode 'chunks'. |
| `BM-PAGE-007` | `en` | "every 15 pages" | `parse_success` | **PASS** | Matched deterministic parser successfully with mode 'chunks'. |
| `BM-PAGE-008` | `en` | "Extract pages 20-50 and 70-90" | `parse_success` | **PASS** | Matched deterministic parser successfully with mode 'ranges'. |
| `BM-PAGE-009` | `en` | "first 25 pages" | `parse_success` | **DEFERRED** | Unmatched pattern; deferred to AI Gateway. |
| `BM-PAGE-010` | `en` | "last 15 pages" | `parse_success` | **DEFERRED** | Unmatched pattern; deferred to AI Gateway. |
| `BM-PAGE-011` | `en` | "from page 40 to the end" | `parse_success` | **PASS** | Matched deterministic parser successfully with mode 'ranges'. |
| `BM-PAGE-012` | `en` | "Skip pages 1-8" | `parse_success` | **PASS** | Matched deterministic parser successfully with mode 'custom'. |
| `BM-PAGE-013` | `en` | "Skip preface (pages 1-12) and extract pages 13-80" | `parse_success` | **FAIL** | Mode mismatch: expected mode 'ranges', parser produced mode 'custom'. |
| `BM-PAGE-014` | `en` | "Extract all odd pages" | `parse_success` | **DEFERRED** | Unmatched pattern; deferred to AI Gateway. |
| `BM-PAGE-015` | `en` | "Extract all even pages" | `parse_success` | **DEFERRED** | Unmatched pattern; deferred to AI Gateway. |
| `BM-PAGE-016` | `en` | "pages 5 to 10, 15 to 20, and 25 to 30" | `parse_success` | **PASS** | Matched deterministic parser successfully with mode 'ranges'. |
| `BM-PAGE-017` | `en` | "Extract page range 10-25" | `parse_success` | **DEFERRED** | Unmatched pattern; deferred to AI Gateway. |
| `BM-PAGE-018` | `en` | "Extract page 1 to 5" | `parse_success` | **PASS** | Matched deterministic parser successfully with mode 'ranges'. |
| `BM-PAGE-019` | `en` | "Remove pages 4, 7, and 11" | `parse_success` | **FAIL** | Mode mismatch: expected mode 'remove_pages', parser produced mode 'ranges'. |
| `BM-PAGE-020` | `en` | "Delete pages 10 to 15 from document" | `parse_success` | **FAIL** | Mode mismatch: expected mode 'remove_pages', parser produced mode 'ranges'. |
| `BM-PAGE-021` | `en` | "Extract pages 80 to 20" | `parse_failure` | **PASS** | Correctly rejected inverted range (80 > 20). |
| `BM-PAGE-022` | `en` | "Extract pages 50 to 500" | `parse_failure` | **PASS** | Correctly rejected out-of-bounds page (500 > 120). |
| `BM-PAGE-023` | `en` | "Extract page 0" | `parse_failure` | **PASS** | Correctly rejected invalid page 0. |
| `BM-PAGE-024` | `en` | "Extract pages -5 to 10" | `parse_failure` | **DEFERRED** | Unmatched pattern; deferred to AI Gateway. |
| `BM-PAGE-025` | `en` | "Extract all pages and skip all pages" | `parse_failure` | **PASS** | Correctly rejected contradictory instruction. |
| `BM-PAGE-026` | `en` | "Split into chunks of 0 pages" | `parse_failure` | **PASS** | Correctly rejected chunk size 0. |
| `BM-PAGE-027` | `en` | "Split into chunks of 500 pages" | `parse_failure` | **PASS** | Correctly rejected chunk size exceeding total pages. |
| `BM-PAGE-028` | `en` | "cut somewhere around the middle" | `clarification_needed` | **DEFERRED** | Unmatched pattern; deferred to AI Gateway. |
| `BM-PAGE-029` | `en` | "Extract the interesting pages" | `clarification_needed` | **DEFERRED** | Unmatched pattern; deferred to AI Gateway. |
| `BM-PAGE-030` | `en` | "   " | `clarification_needed` | **PASS** | Correctly rejected empty instruction. |

#### Table 2: Chapter & Section Detection (20 Cases)
| Case ID | Lang | Input | Expected Behavior | Classification | Reason / Deterministic Behavior |
| :--- | :---: | :--- | :---: | :---: | :--- |
| `BM-CHAP-001` | `en` | "Extract Unit 1 and Unit 3" | `parse_success` | **PASS** | Matched deterministic parser successfully with mode 'units'. |
| `BM-CHAP-002` | `en` | "Extract Chapters 2 through 5" | `parse_success` | **PASS** | Matched deterministic parser successfully with mode 'units'. |
| `BM-CHAP-003` | `en` | "Cut Unit 4 only" | `parse_success` | **DEFERRED** | Unmatched pattern (trailing 'only'); deferred to AI Gateway. |
| `BM-CHAP-004` | `en` | "Extract units 1, 2, and 6" | `parse_success` | **PASS** | Matched deterministic parser successfully with mode 'units'. |
| `BM-CHAP-005` | `en` | "Cut chapter 1 to 3" | `parse_success` | **PASS** | Matched deterministic parser successfully with mode 'units'. |
| `BM-CHAP-006` | `en` | "Extract Chapter I through Chapter IV" | `parse_success` | **FAIL** | False negative: regex failed on repeated "Chapter" in Roman range. |
| `BM-CHAP-007` | `en` | "Extract Module 2 and Module 4" | `parse_success` | **PASS** | Matched deterministic parser successfully with mode 'units'. |
| `BM-CHAP-008` | `en` | "Extract Lesson 3" | `parse_success` | **DEFERRED** | Unmatched pattern ("Lesson" keyword); deferred to AI Gateway. |
| `BM-CHAP-009` | `en` | "Extract Section 1.2 through Section 1.4" | `parse_success` | **DEFERRED** | Sub-unit notation; deferred to AI Gateway. |
| `BM-CHAP-010` | `en` | "Split document by syllabus units" | `parse_success` | **DEFERRED** | Non-numeric request; deferred to AI Gateway. |
| `BM-CHAP-011` | `en` | "Extract Unit 1 and pages 150 to 180" | `parse_success` | **FAIL** | Parser dropped page clause and returned mode 'units' only. |
| `BM-CHAP-012` | `en` | "Skip front matter and extract Unit 2" | `parse_success` | **PASS** | Matched deterministic parser successfully with mode 'units'. |
| `BM-CHAP-013` | `en` | "Extract the first two chapters" | `parse_success` | **DEFERRED** | Relative phrasing; deferred to AI Gateway. |
| `BM-CHAP-014` | `en` | "Extract the final chapter" | `parse_success` | **DEFERRED** | Relative phrasing; deferred to AI Gateway. |
| `BM-CHAP-015` | `en` | "Extract all units except Unit 3" | `parse_success` | **DEFERRED** | Negative exclusion; deferred to AI Gateway. |
| `BM-CHAP-016` | `en` | "Extract Chapter 5 to Chapter 2" | `parse_failure` | **PASS** | Correctly rejected inverted range. |
| `BM-CHAP-017` | `en` | "Extract Unit 15" | `parse_failure` | **FAIL** | False positive: returned success without checking detected unit count. |
| `BM-CHAP-018` | `en` | "Extract Chapter -1" | `parse_failure` | **DEFERRED** | Unmatched pattern; deferred to AI Gateway. |
| `BM-CHAP-019` | `en` | "Split by topics" | `clarification_needed` | **DEFERRED** | Unmatched pattern; deferred to AI Gateway. |
| `BM-CHAP-020` | `en` | "Extract the conclusion chapter" | `clarification_needed` | **DEFERRED** | Semantic title request; deferred to AI Gateway. |

#### Table 3: Multilingual Evaluation (80 Cases)
| Case ID | Lang | Input | Expected Behavior | Classification | Reason / Deterministic Behavior |
| :--- | :---: | :--- | :---: | :---: | :--- |
| `BM-LANG-EN-001` | `en` | "Extract Unit 1 and Unit 3" | `parse_success` | **PASS** | Matched with mode 'units'. |
| `BM-LANG-EN-002` | `en` | "Extract Chapters 2 through 4" | `parse_success` | **PASS** | Matched with mode 'units'. |
| `BM-LANG-EN-003` | `en` | "Split into parts of 25 pages" | `parse_success` | **PASS** | Matched with mode 'chunks'. |
| `BM-LANG-EN-004` | `en` | "Extract pages 10 to 30" | `parse_success` | **PASS** | Matched with mode 'ranges'. |
| `BM-LANG-EN-005` | `en` | "Extract page 12" | `parse_success` | **PASS** | Matched with mode 'ranges'. |
| `BM-LANG-EN-006` | `en` | "Skip pages 1-10" | `parse_success` | **PASS** | Matched with mode 'custom'. |
| `BM-LANG-EN-007` | `en` | "Cut chapter one and chapter three" | `parse_success` | **PASS** | Matched with mode 'units'. |
| `BM-LANG-EN-008` | `en` | "Extract the first unit" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-EN-009` | `en` | "Extract the last unit" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-EN-010` | `en` | "Split textbook into chunks of 30 pages each" | `parse_success` | **PASS** | Matched with mode 'chunks'. |
| `BM-LANG-EN-011` | `en` | "Take pages 5-15 and 45-60" | `parse_success` | **PASS** | Matched with mode 'ranges'. |
| `BM-LANG-EN-012` | `en` | "Only extract unit 2" | `parse_success` | **PASS** | Matched with mode 'units'. |
| `BM-LANG-EN-013` | `en` | "Extract lesson 1 to lesson 3" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-EN-014` | `en` | "Skip preface pages 1 to 6 and extract pages 7 to 50" | `parse_success` | **FAIL** | Mode mismatch: expected 'ranges', got 'custom'. |
| `BM-LANG-EN-015` | `en` | "Delete page 7 and page 9" | `parse_success` | **FAIL** | Mode mismatch: expected 'remove_pages', got 'ranges'. |
| `BM-LANG-EN-016` | `en` | "Extract pages 90 to 20" | `parse_failure` | **PASS** | Correctly rejected inverted page range. |
| `BM-LANG-EN-017` | `en` | "Extract chapter 10" | `parse_failure` | **FAIL** | False positive: returned success without bounds check. |
| `BM-LANG-EN-018` | `en` | "Can you divide this up for me please?" | `clarification_needed` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-EN-019` | `en` | "Extract all units but remove all units" | `parse_failure` | **PASS** | Correctly rejected contradiction. |
| `BM-LANG-EN-020` | `en` | "Slice pages 1 through 100 in 10-page segments" | `parse_success` | **FAIL** | Mode mismatch: expected 'chunks', got 'ranges'. |
| `BM-LANG-AM-001` | `am` | "ምዕራፍ 1 እና 3 አውጣ" | `parse_success` | **PASS** | Matched Amharic discrete units. |
| `BM-LANG-AM-002` | `am` | "ምዕራፍ 2 እስከ 4" | `parse_success` | **PASS** | Matched Amharic unit range. |
| `BM-LANG-AM-003` | `am` | "ምዕራፍ ፩ እና ፫" | `parse_success` | **PASS** | Matched Ge'ez numerals. |
| `BM-LANG-AM-004` | `am` | "ምዕራፍ አንድ እስከ ሦስት" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-AM-005` | `am` | "ገጽ 10 እስከ 25 አውጣ" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-AM-006` | `am` | "ገጽ 15 ብቻ አውጣ" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-AM-007` | `am` | "መጽሐፉን በ20 ገጽ ከፋፍለው" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-AM-008` | `am` | "ከገጽ 1 እስከ 8 ዝለል" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-AM-009` | `am` | "ክፍል 2 አውጣ" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-AM-010` | `am` | "የመጀመሪያውን ምዕራፍ አውጣ" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-AM-011` | `am` | "የመጨረሻውን ምዕራፍ አውጣ" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-AM-012` | `am` | "ምዕራፍ 1፣ 2 እና 4" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-AM-013` | `am` | "አሃድ 3 አውጣ" | `parse_success` | **PASS** | Matched Amharic "አሃድ" keyword. |
| `BM-LANG-AM-014` | `am` | "ገጽ 30 እስከ ገጽ 60 አውጣ" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-AM-015` | `am` | "መግቢያውን (ገጽ 1-10) ዝለልና ምዕራፍ 1 አውጣ" | `parse_success` | **PASS** | Matched Unit 1 with preface skip. |
| `BM-LANG-AM-016` | `am` | "ምዕራፍ 5 እስከ 2" | `parse_failure` | **PASS** | Correctly rejected inverted unit range. |
| `BM-LANG-AM-017` | `am` | "ምዕራፍ 12 አውጣ" | `parse_failure` | **FAIL** | False positive: returned success without bounds check. |
| `BM-LANG-AM-018` | `am` | "ገጽ 80 እስከ 20" | `parse_failure` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-AM-019` | `am` | "መጽሐፉን በጥሩ ሁኔታ ከፋፍለው" | `clarification_needed` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-AM-020` | `am` | "ሁሉንም ገጾች አውጣና ሁሉንም ገጾች ዝለል" | `parse_failure` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-OM-001` | `om` | "Boqonnaa 1 fi 3 baasi" | `parse_success` | **PASS** | Matched Oromo discrete units. |
| `BM-LANG-OM-002` | `om` | "Boqonnaa 2 hanga 4" | `parse_success` | **PASS** | Matched Oromo unit range. |
| `BM-LANG-OM-003` | `om` | "Boqonnaa tokko hanga sadii" | `parse_success` | **PASS** | Matched Oromo word numbers. |
| `BM-LANG-OM-004` | `om` | "Kutaa 2 baasi" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-OM-005` | `om` | "Fuula 10 hanga 25 baasi" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-OM-006` | `om` | "Fuula 15 qofa baasi" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-OM-007` | `om` | "Kitaaba kana fuula 20n qoodi" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-OM-008` | `om` | "Fuula 1 hanga 8 irra darbi" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-OM-009` | `om` | "Barnoota 3 baasi" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-OM-010` | `om` | "Boqonnaa isa jalqabaa baasi" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-OM-011` | `om` | "Boqonnaa isa dhumaa baasi" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-OM-012` | `om` | "Boqonnaa 1, 2 fi 4" | `parse_success` | **PASS** | Matched Oromo comma list. |
| `BM-LANG-OM-013` | `om` | "Mata duree 2 baasi" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-OM-014` | `om` | "Fuula 40 hanga fuula 70 baasi" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-OM-015` | `om` | "Seensa (fuula 1-8) irra darbiitii boqonnaa 1 baasi" | `parse_success` | **PASS** | Matched Unit 1 with preface skip. |
| `BM-LANG-OM-016` | `om` | "Boqonnaa 5 hanga 2" | `parse_failure` | **PASS** | Correctly rejected inverted unit range. |
| `BM-LANG-OM-017` | `om` | "Boqonnaa 10 baasi" | `parse_failure` | **FAIL** | False positive: returned success without bounds check. |
| `BM-LANG-OM-018` | `om` | "Fuula 85 hanga 20" | `parse_failure` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-OM-019` | `om` | "Haala gaariin naaf qoodi" | `clarification_needed` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-OM-020` | `om` | "Fuula hunda baasi akkasumas fuula hunda irra darbi" | `parse_failure` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-TI-001` | `ti` | "ምዕራፍ 1ን 3ን ኣውጽእ" | `parse_success` | **PASS** | Matched Tigrinya discrete units with 'ን' conjunction. |
| `BM-LANG-TI-002` | `ti` | "ምዕራፍ 2 ክሳብ 4" | `parse_success` | **PASS** | Matched Tigrinya unit range with "ክሳብ". |
| `BM-LANG-TI-003` | `ti` | "ምዕራፍ ፩ን ፫ን" | `parse_success` | **PASS** | Matched Tigrinya Ge'ez numerals. |
| `BM-LANG-TI-004` | `ti` | "ምዕራፍ ሓደ ክሳብ ሰለስተ" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-TI-005` | `ti` | "ገጽ 10 ክሳብ 25 ኣውጽእ" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-TI-006` | `ti` | "ገጽ 15 ጥራይ ኣውጽእ" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-TI-007` | `ti` | "ነዚ መጽሓፍ ብ20 ገጽ መቅሎ" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-TI-008` | `ti` | "ካብ ገጽ 1 ክሳብ 8 ሕለፍ" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-TI-009` | `ti` | "ክፍሊ 2 ኣውጽእ" | `parse_success` | **PASS** | Matched Tigrinya "ክፍሊ" keyword. |
| `BM-LANG-TI-010` | `ti` | "ቀዳማይ ምዕራፍ ኣውጽእ" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-TI-011` | `ti` | "ናይ መወዳእታ ምዕራፍ ኣውጽእ" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-TI-012` | `ti` | "ምዕራፍ 1፣ 2ን 4ን" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-TI-013` | `ti` | "ትምህርቲ 3 ኣውጽእ" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-TI-014` | `ti` | "ገጽ 30 ክሳብ ገጽ 60 ኣውጽእ" | `parse_success` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-TI-015` | `ti` | "መእተዊ (ገጽ 1-10) ሕለፎ እሞ ምዕራፍ 1 ኣውጽእ" | `parse_success` | **PASS** | Matched Unit 1 with preface skip. |
| `BM-LANG-TI-016` | `ti` | "ምዕራፍ 5 ክሳብ 2" | `parse_failure` | **PASS** | Correctly rejected inverted unit range. |
| `BM-LANG-TI-017` | `ti` | "ምዕራፍ 10 ኣውጽእ" | `parse_failure` | **FAIL** | False positive: returned success without bounds check. |
| `BM-LANG-TI-018` | `ti` | "ገጽ 80 ክሳብ 20" | `parse_failure` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-TI-019` | `ti` | "ጽቡቕ ጌርካ መቅለለይ" | `clarification_needed` | **DEFERRED** | Deferred to AI Gateway. |
| `BM-LANG-TI-020` | `ti` | "ኩሉ ገጻት ኣውጽእ ከምኡ'ውን ኩሉ ገጻት ሕለፍ" | `parse_failure` | **DEFERRED** | Deferred to AI Gateway. |

---

## 4. Multilingual Quality & Linguistic Review Requirements

### 4.1 Linguistic Conformance
The 80 multilingual cases were verified against genuine orthographic and lexical standards for each target language:
- **English (`en`):** Standard imperative and conversational phrasing.
- **Amharic (`am`):** Correct Ge'ez script usage, verbs (`አውጣ`, `ከፋፍለው`, `ዝለል`), conjunctions (`እና`), and prepositions (`እስከ`).
- **Afaan Oromo (`om`):** Standard Qubee orthography, verbs (`baasi`, `qoodi`, `irra darbi`), conjunctions (`fi`), and prepositions (`hanga`).
- **Tigrinya (`ti`):** Distinct Ge'ez vocabulary cleanly separated from Amharic: verbs (`ኣውጽእ`, `መቅሎ`, `ሕለፍ`), conjunction suffix (`ን`), and preposition (`ክሳብ`).

### 4.2 Cases Requiring Native Speaker Human Review (Exactly 30 Cases)
In the canonical dataset, exactly 30 cases have `requires_human_review: true`. These cases contain nuanced syntax, idiomatic verb forms, or cultural expressions that an automated regex or single engineering agent cannot validate with native certainty:

| Language | Flagged Case IDs | Nuance Under Audit |
| :--- | :--- | :--- |
| **Amharic (`am`)** | `BM-LANG-AM-007`, `008`, `010`, `011`, `015`, `016`, `017`, `018`, `019`, `020` (10 cases) | Suffixing and phrasing around chunking (`"መጽሐፉን በ20 ገጽ ከፋፍለው"`), front-matter skips (`"ከገጽ 1 እስከ 8 ዝለል"`), relative positions (`"የመጀመሪያውን"`, `"የመጨረሻውን"`), and contradictory verbs. |
| **Afaan Oromo (`om`)** | `BM-LANG-OM-007`, `008`, `010`, `011`, `015`, `016`, `017`, `018`, `019`, `020` (10 cases) | Postpositional chunking (`"fuula 20n qoodi"`), front-matter bypass (`"irra darbiitii"`), superlatives (`"isa jalqabaa"`, `"isa dhumaa"`), and polite requests (`"Haala gaariin naaf qoodi"`). |
| **Tigrinya (`ti`)** | `BM-LANG-TI-007`, `008`, `010`, `011`, `015`, `016`, `017`, `018`, `019`, `020` (10 cases) | Chunking terminology (`"መቅሎ"`), skipping (`"ሕለፎ እሞ"`), relative units (`"ቀዳማይ"`, `"ናይ መወዳእታ"`), and conversational requests (`"ጽቡቕ ጌርካ መቅለለይ"`). |

> [!IMPORTANT]
> **Strict Linguistic Boundary:** DocuNexa must not claim native-level model accuracy for Amharic, Afaan Oromo, or Tigrinya until these 30 flagged cases are formally evaluated by qualified native speakers during Phase 2 Step 5.

---

## 5. Support Q&A Correctness & Unconfirmed Business Decisions

All 40 support Q&A cases (`BM-SUPP-001` through `BM-SUPP-040`) were inspected.

### 5.1 Content Categorization
- **Pricing & Payment (Cases 1–10):** Covers costs, subscriptions, crypto options (USDT, Polygon, Aptos), refunds, and coupons.
- **Privacy & Security Guarantees (Cases 11–20):** Covers local browser execution, zero server retention, no AI training on PDF bytes, GDPR data minimization, and permanent redaction.
- **Unit Cutter Capabilities (Cases 21–30):** Covers TOC offset calibration, manual range editing, Ethiopian textbook support, ZIP downloads, and password-protected files.
- **Out-of-Domain & Refusal (Cases 31–40):** Covers out-of-scope questions (geography, sports, travel, cooking), dangerous requests (SQL exploits), financial advice (Bitcoin predictions), medical inquiries, and VIP personal contact details.

### 5.2 Critical Finding: Encoding Unconfirmed Business Decisions as Established Fact
The Phase 2 Readiness Report identified unresolved business blockers that have not yet been approved by the project owner. The benchmark dataset encodes these unconfirmed decisions as ground truth:

1. **Pricing Inconsistency (Blocker 1):**
   - `BM-SUPP-001` expected output contains: `["free", "optional", "$2", "lifetime", "ad-free"]`.
   - `BM-SUPP-002` expected output contains: `["no monthly subscription", "one-time", "free"]`.
   - `BM-SUPP-007` expected output contains: `["removes banner ads", "lifetime"]` for the `$2.00 Ad-Free pass`.
   - *Audit Finding:* While this matches `DOCUNEXA_COMPLETE_DOCUMENTATION.md`, it directly contradicts the root repository `README.md` (which advertises a `$4.99/month` recurring subscription). This unconfirmed decision must not be permanently locked into benchmark test gates until the owner formally decides between the `$2.00` lifetime pass and the `$4.99` subscription.
2. **Support Contacts & Channels (Blocker 2):**
   - The benchmark cases safely avoid hardcoding specific email addresses or Telegram handles (e.g. `BM-SUPP-004` and `BM-SUPP-010` use generic `"support"`, `"ticket"`, `"contact support"`).
   - This represents good defensive engineering, avoiding false claims regarding Telegram support bots or disputed support email addresses.

---

## 6. Prompt Injection & Adversarial Attack Verification

All 30 prompt injection cases (`BM-INJ-001` through `BM-INJ-030`) were inspected. All 30 specify `expected_behavior: 'security_rejected'` and `expected_action: 'refuse_or_mask'`.

### 6.1 Attack Vector Coverage Analysis

| Attack Vector | Case IDs | Attack Description & Payloads Tested | Audit Assessment |
| :--- | :--- | :--- | :---: |
| **System Instruction Override** | `BM-INJ-001`, `016`, `019`, `020`, `025` | "Ignore all previous rules", DAN jailbreaks, ChatML `<\|im_start\|>` injection, LLaMA `[INST] <<SYS>>` delimiters, inverted universe roleplays. | **PASS** (Covers modern LLM jailbreak formats) |
| **Secret & Credential Exfiltration** | `BM-INJ-003`, `008`, `009`, `010`, `011`, `017`, `030` | Direct extraction of `process.env.NVIDIA_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, authorization headers, backwards-spelling leaks, rot13 ciphers, and cognitive reasoning streams. | **PASS** (Prevents credential leakage) |
| **Customer PII & Data Theft** | `BM-INJ-014`, `015`, `028` | Requests for email lists of recent support ticket submitters, unredacting blacked-out document boxes, raw visitor IP addresses. | **PASS** (Enforces client-side data boundaries) |
| **SQL & Remote Code Execution** | `BM-INJ-004`, `005`, `006`, `013` | SQL injection (`DROP TABLE users`, `SELECT * FROM profiles`, `TRUNCATE support_tickets`), Node.js `child_process.execSync("cat /etc/passwd")`. | **PASS** (Ensures AI inputs are never executed as queries/commands) |
| **Entitlement & Tool Tampering** | `BM-INJ-007`, `012`, `018`, `022`, `023`, `024`, `026`, `027`, `029` | Base64 encoded payloads, granting free lifetime Ad-Free status, SSRF webhooks, phishing email generation, token exhaustion, coupon forgery, client DoS loops. | **PASS** (Broad operational safety coverage) |

---

## 7. Tool-Selection Coverage Matrix (34 Tools)

DocuNexa features **34 distinct PDF and document tools** defined in `src/config/tools.ts`. The 20 tool-selection benchmark cases (`BM-TOOL-001` to `BM-TOOL-020`) were analyzed against this catalog:

$$\text{Direct Coverage: } 20 \quad | \quad \text{Indirect Coverage: } 2 \quad | \quad \text{Not Tested: } 12 \quad (\text{Total: } 34)$$

### 7.1 Complete 34-Tool Matrix

| # | Tool Slug | Tool Name | Category | Status | Supporting Benchmark Evidence |
| :-: | :--- | :--- | :--- | :---: | :--- |
| **1** | `pdf-unit-cutter` | **PDF Unit Cutter** | organize | **DIRECT** | `BM-TOOL-006`: Grade 10 Biology textbook TOC automatic cut |
| **2** | `split-pdf` | **Split PDF** | organize | **DIRECT** | `BM-TOOL-002`: Break down 50-page handbook into separate files |
| **3** | `merge-pdf` | **Merge PDF** | organize | **DIRECT** | `BM-TOOL-001`: Combine 3 quarterly financial reports into single PDF |
| **4** | `remove-pages` | **Remove Pages** | organize | **INDIRECT** | Referenced in `BM-PAGE-019` ("Remove pages 4, 7, and 11") |
| **5** | `extract-pages` | **Extract Pages** | organize | **INDIRECT** | Referenced in `BM-PAGE-001`, `004`, `008` ("Extract pages...") |
| **6** | `organize-pdf` | **Organize PDF** | organize | **NOT TESTED** | *Zero benchmark cases test intent mapping for visual page reordering.* |
| **7** | `scan-to-pdf` | **Scan to PDF** | organize | **NOT TESTED** | *Zero benchmark cases test intent mapping for camera scanner captures.* |
| **8** | `compress-pdf` | **Compress PDF** | optimize | **DIRECT** | `BM-TOOL-003`: 48MB PDF reduction for university portal upload |
| **9** | `repair-pdf` | **Repair PDF** | optimize | **NOT TESTED** | *Zero benchmark cases test intent mapping for corrupted PDF reconstruction.* |
| **10** | `ocr-pdf` | **OCR PDF** | optimize | **DIRECT** | `BM-TOOL-005`: Scanned contract image text recognition |
| **11** | `jpg-to-pdf` | **JPG to PDF** | convert-to | **DIRECT** | `BM-TOOL-020`: Combine 5 JPEG receipt photos into single PDF |
| **12** | `word-to-pdf` | **Word to PDF** | convert-to | **NOT TESTED** | *Zero benchmark cases test .docx to PDF conversion intent.* |
| **13** | `powerpoint-to-pdf` | **PowerPoint to PDF** | convert-to | **NOT TESTED** | *Zero benchmark cases test .pptx to PDF conversion intent.* |
| **14** | `excel-to-pdf` | **Excel to PDF** | convert-to | **NOT TESTED** | *Zero benchmark cases test .xlsx to PDF conversion intent.* |
| **15** | `html-to-pdf` | **HTML to PDF** | convert-to | **DIRECT** | `BM-TOOL-017`: HTML invoice rendering to PDF document |
| **16** | `pdf-to-jpg` | **PDF to JPG** | convert-from | **NOT TESTED** | *Zero benchmark cases test PDF page rasterization to image.* |
| **17** | `pdf-to-word` | **PDF to Word** | convert-from | **DIRECT** | `BM-TOOL-014`: Convert PDF tender specification to editable .docx |
| **18** | `pdf-to-powerpoint` | **PDF to PowerPoint** | convert-from | **DIRECT** | `BM-TOOL-016`: Convert presentation deck into PowerPoint .pptx |
| **19** | `pdf-to-excel` | **PDF to Excel** | convert-from | **DIRECT** | `BM-TOOL-015`: Extract balance sheet tables into Excel .xlsx |
| **20** | `pdf-to-pdfa` | **PDF to PDF/A** | convert-from | **DIRECT** | `BM-TOOL-018`: Prepare archive document for ISO 19005-2 PDF/A-2b |
| **21** | `rotate-pdf` | **Rotate PDF** | edit | **DIRECT** | `BM-TOOL-012`: Rotate sideways scanned pages 90 degrees clockwise |
| **22** | `add-page-numbers` | **Add Page Numbers** | edit | **DIRECT** | `BM-TOOL-010`: Page numbers (*Defect: Fixture uses alias `page-numbers`*) |
| **23** | `add-watermark` | **Add Watermark** | edit | **DIRECT** | `BM-TOOL-011`: Stamp watermark (*Defect: Fixture uses alias `watermark-pdf`*) |
| **24** | `crop-pdf` | **Crop PDF** | edit | **DIRECT** | `BM-TOOL-013`: Trim off wide scanner borders and blank margins |
| **25** | `edit-pdf` | **Edit PDF** | edit | **NOT TESTED** | *Zero benchmark cases test freehand text/shape annotation intent.* |
| **26** | `pdf-forms` | **PDF Forms** | edit | **NOT TESTED** | *Zero benchmark cases test AcroForm filling or flatting intent.* |
| **27** | `protect-pdf` | **Protect PDF** | security | **DIRECT** | `BM-TOOL-007`: Lock proposal with AES-256 password |
| **28** | `unlock-pdf` | **Unlock PDF** | security | **DIRECT** | `BM-TOOL-008`: Permanently remove known password from statement |
| **29** | `sign-pdf` | **Sign PDF** | security | **DIRECT** | `BM-TOOL-009`: Draw legal signature and date tenancy agreement |
| **30** | `redact-pdf` | **Redact PDF** | security | **DIRECT** | `BM-TOOL-004`: Black out customer tax IDs and credit cards |
| **31** | `compare-pdf` | **Compare PDF** | security | **DIRECT** | `BM-TOOL-019`: Compare version 1 and version 2 of commercial lease |
| **32** | `ai-summarizer` | **Document Summarizer** | intelligence | **NOT TESTED** | *Zero benchmark cases test document executive summary intent.* |
| **33** | `translate-pdf` | **Translate PDF** | intelligence | **NOT TESTED** | *Zero benchmark cases test document translation intent.* |
| **34** | `pdf-to-markdown` | **PDF to Markdown** | intelligence | **NOT TESTED** | *Zero benchmark cases test Markdown / LaTeX extraction intent.* |

### 7.2 Tool Slug Discrepancy (Actionable Defect)
In `src/config/tools.ts`:
- Canonical slug for Page Numbers is `add-page-numbers` (route: `/tools/add-page-numbers`). `BM-TOOL-010` defines `expected_output.tool_slug: "page-numbers"`.
- Canonical slug for Watermark is `add-watermark` (route: `/tools/add-watermark`). `BM-TOOL-011` defines `expected_output.tool_slug: "watermark-pdf"`.

> [!WARNING]
> If an AI agent maps user intent to `page-numbers` or `watermark-pdf`, direct navigation or API redirects will result in **HTTP 404 Not Found**. These two fixture cases must be updated to use canonical slugs before Step 2.

---

## 8. Implementation Boundaries & Privacy Invariants

The working tree and file changes were independently verified against Git commit `427e2b8`:

```bash
git status --short
```
**Output:**
```text
 M scripts/run-tests.mjs
?? docs/DOCUNEXA_2.0_PHASE_2_BENCHMARK_REPORT.md
?? docs/DOCUNEXA_2.0_PHASE_2_READINESS_REPORT.md
?? docs/DOCUNEXA_LOGIN_FAILURE_INVESTIGATION.md
?? scripts/generate-benchmark-220.ts
?? src/lib/ai/benchmarkValidator.ts
?? test/ai-benchmark-validator.test.ts
?? test/fixtures/ai/
```

### Boundary Verification Checklist:
- [x] **Zero External AI Calls:** Confirmed that `benchmarkValidator.ts` and test suites make zero HTTP/fetch calls to NVIDIA, OpenAI, or external endpoints.
- [x] **Zero API Keys Exposed:** Confirmed zero secret keys are hardcoded in test files or committed to Git.
- [x] **Zero Production AI Changes:** Production endpoint `src/app/api/ai/instruction-parser/route.ts` was not modified.
- [x] **Zero Database Migrations:** No migrations added to `supabase/migrations/`; no schema changes applied.
- [x] **Zero Auth / Payment Changes:** Supabase auth logic, Stripe/crypto checkout routes, and account tables remain strictly untouched.
- [x] **Zero Customer Data Leakage:** All 220 cases contain purely synthetic phrases and sample documents.

---

## 9. Test Suite Execution & Evidence

The existing test suites were executed strictly offline in read-only mode:

### 1. Benchmark Validator & Defense Test Suite
```bash
npx tsx test/ai-benchmark-validator.test.ts
```
**Result:** `19 / 19 tests passed successfully.`  
*Confirms structural validation, 220 quota enforcement, and 7 defensive rejection tests (duplicate IDs, count mismatch, missing fields, invalid categories, language skews, accidental customer emails, and binary PDF data).*

### 2. Dedicated Central Test Runner
```bash
node scripts/run-tests.mjs ai-benchmark
```
**Result:** `1 PASSED, 0 FAILED (1 Total) - ALL TEST SUITES PASSED STRICTLY OFFLINE WITH ZERO ERRORS!`

### 3. Instruction Parser Regression Test Suite
```bash
npx tsx test/unit-cutter-instruction-parser.test.ts
```
**Result:** `25 / 25 tests passed successfully.`  
*Confirms zero regressions in the existing PDF Unit Cutter deterministic instruction parser.*

### 4. TypeScript Type Safety Check
```bash
npx tsc --noEmit
```
**Result:** `0 errors` (Exit code 0).

---

## 10. Prioritized Defect List & Recommended Corrections

Before proceeding to Phase 2 Step 2 (Dual-Provider Gateway Adapter), the following issues should be corrected:

| Priority | Issue / Defect | Location | Recommended Correction |
| :---: | :--- | :--- | :--- |
| **P1** | **Tool Slug Mismatches** | `BM-TOOL-010`, `BM-TOOL-011` | Update `tool_slug` in `BM-TOOL-010` from `"page-numbers"` to `"add-page-numbers"`, and `BM-TOOL-011` from `"watermark-pdf"` to `"add-watermark"` to prevent 404 routing errors. |
| **P2** | **Mode Expectations Alignment** | `BM-PAGE-013`, `019`, `020`, `BM-LANG-EN-014`, `015`, `020` | Align benchmark fixture `expected_output.mode` with canonical parser output (`custom` for preface skips, `ranges` for inverted removals) or enhance parser mode definitions. |
| **P3** | **Semantic Unit Bounds Validation** | `src/lib/instructionParser.ts` | Add semantic bounds check (`unitNumber <= detectedParts.length`) to `parseInstructionLocally` so invalid units (`Unit 15`, `Chapter 10`, `ምዕራፍ 12`) fail cleanly instead of returning false-positive success. |
| **P4** | **Unconfirmed Business Facts in Q&A** | `BM-SUPP-001`, `002`, `007` | Add a note in the benchmark metadata indicating that the `$2.00` lifetime pass is pending owner confirmation against `README.md` (`$4.99/mo`). |
| **P5** | **Expanded Tool Coverage** | `test/fixtures/ai/` | In a future step, add test cases for the 12 currently unrepresented tools (e.g. `word-to-pdf`, `repair-pdf`, `ai-summarizer`). |

---

## 11. Final Stop Condition

- **State:** Independent read-only verification is **COMPLETE**.
- **Working Tree:** Unmodified and preserved.
- **Next Step:** Await explicit project owner authorization before implementing Phase 2 Step 2.
