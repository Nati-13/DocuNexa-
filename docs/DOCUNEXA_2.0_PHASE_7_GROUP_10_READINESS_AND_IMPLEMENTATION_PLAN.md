# DocuNexa 2.0 — Phase 7 Group 10 Readiness & Implementation Plan

**Document ID:** `DOCUNEXA_2.0_REV_2.7.25_PHASE_7_GROUP_10_READINESS_AND_IMPLEMENTATION_PLAN`  
**Scope:** Phase 7 Group 10 Readiness Assessment & Architectural Boundary Review  
**Date:** November 24, 2026  
**Project Workspace:** `C:\antigravity\PDF Unit Cutter`  
**Git Branch:** `feature/shared-support-ticket-system`  
**Baseline HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Status:** READINESS PLANNING COMPLETE — PENDING PRODUCT OWNER DECISION  

---

## 1. Executive Summary & Context

With the successful formal closeout of Phase 7 Group 9, DocuNexa 2.0 has implemented privacy-preserving, natural-language AI assistance across **16 premier PDF tools**:
- **Group 1:** Split PDF (`split-pdf`) & Extract Pages (`extract-pages`)
- **Group 3:** Merge PDF (`merge-pdf`) & Organize PDF (`organize-pdf`)
- **Group 4:** Remove Pages (`remove-pages`) & Rotate PDF (`rotate-pdf`)
- **Group 5:** Add Page Numbers (`add-page-numbers`) & Add Watermark (`add-watermark`)
- **Group 6:** Crop PDF (`crop-pdf`) & Compress PDF (`compress-pdf`)
- **Group 7:** JPG to PDF (`jpg-to-pdf`) & PDF to JPG (`pdf-to-jpg`)
- **Group 8:** PDF to Word (`pdf-to-word`) & PDF to Excel (`pdf-to-excel`)
- **Group 9:** PDF to PowerPoint (`pdf-to-powerpoint`) & Scan to PDF (`scan-to-pdf`)

Additionally:
- **Group 2:** Remediated 10 weak tools, hid Redact PDF from public navigation, and established language tiers.
- **Phase 5:** PDF Unit Cutter has its dedicated offline deterministic and AI pilot planning flow (`unitCutterPlanner.ts`).
- **Document Intelligence (Level 3):** `ai-summarizer`, `translate-pdf`, and `pdf-to-markdown` are assigned to dedicated Document Intelligence and are not part of general tool planning.

This readiness assessment evaluates the six remaining candidate tools in the DocuNexa catalog to determine whether any further tool can safely and beneficially receive AI assistance, or whether Phase 7 has reached its natural, secure, and complete architectural boundary.

---

## 2. In-Depth Candidate Evaluation

The six remaining deferred candidate tools have been inspected across their engine implementations, user interfaces, security postures, and privacy risks:

| Candidate Tool | Engine & Location | Core Function & Input | Privacy & Security Risk Assessment | AI Feasibility & Value | Recommendation |
| :--- | :--- | :--- | :--- | :--- | :---: |
| **1. Protect PDF** (`protect-pdf`) | `encryptPdf()` in `src/lib/pdfEngine.ts` | PDF file + user password + owner password + permission checkboxes | **CRITICAL SECURITY RISK.** An AI prompt bar invites users to enter secret passwords (e.g., *"protect with password MySecret123"*). Storing, transmitting, or logging passwords violates DocuNexa Level 5 security invariants. Passwords must never be transmitted to external LLMs. | Zero legitimate AI value. Password generation/storage is unsafe via natural-language prompt bars. | **EXCLUDE PERMANENTLY** |
| **2. Unlock PDF** (`unlock-pdf`) | `decryptPdf()` in `src/lib/pdfEngine.ts` | PDF file + decryption password | **CRITICAL SECURITY RISK.** The sole input is the secret decryption password. Providing an AI instruction bar invites password leakage or creates a misleading impression that AI can brute-force/crack PDF encryption. | Zero legitimate AI value. PDF decryption requires the exact secret key, not natural-language interpretation. | **EXCLUDE PERMANENTLY** |
| **3. PDF Forms** (`pdf-forms`) | `detectPdfFormFields()` & `fillPdfForm()` in `src/lib/tools/pdfForms.ts` | PDF file + interactive AcroForm field values (text, checkboxes) | **HIGH PRIVACY RISK (PII LEAKAGE).** Form fields contain highly sensitive PII: legal names, SSNs, tax numbers, addresses, and medical records. Instructing an AI to fill forms transmits PII over the wire. Mapping fields also requires exposing document field names to the AI. | Low incremental value over existing UI. `PdfFormsTool.tsx` already renders direct form inputs for every detected field. | **EXCLUDE** |
| **4. Compare PDF** (`compare-pdf`) | `comparePdfs()` in `src/lib/pdfEngine.ts` | Two PDF files (`fileA`, `fileB`) | **CRITICAL PRIVACY INVARIANT BREACH.** Comparing documents requires analyzing text and visual differences. Sending document text to an LLM violates DocuNexa's zero-document-content transmission principle. Without document text, the AI has zero parameters to adjust. | Zero safe AI value. One-click comparison already executes 100% locally in `ComparePdfTool.tsx`. | **EXCLUDE** |
| **5. HTML to PDF** (`html-to-pdf`) | `convertHtmlToPdf()` in `src/lib/tools/officeToPdf.ts` | Raw HTML file (`.html`, `.htm`) | **LOW PRIVACY RISK / LOW UTILITY.** Input is unpaginated raw HTML text. The engine strips tags and writes plain text with Helvetica onto A4 pages. There are no page numbers, no layout presets, and no configurable options. | Negligible customer value. Adding a prompt bar to an unpaginated single-click text stripper is unnecessary complexity. | **DEFER / LOW UTILITY** |
| **6. Sign PDF** (`sign-pdf`) | `applySignatureToPdf()` in `src/lib/pdfEngine.ts` | PDF file + signature canvas image / typed name + page + $(x, y, w, h)$ | **MODERATE RISK (CAN BE MITIGATED).** Signature drawing and typed names must remain 100% local. An AI planner could safely configure *only* target page (`targetPage: number`) and preset position (`bottom-right`, `bottom-left`, etc.) without ever transmitting signature data. | High customer usefulness ("sign last page bottom right"), but signature stamping is fundamentally a visual/tactile operation where users prefer dragging on the canvas preview. | **POTENTIAL CONDITIONAL CANDIDATE** |

---

## 3. Strategic Architectural Recommendation

### Primary Recommendation: **CONCLUDE PHASE 7 AT GROUP 9 (RECOMMENDED)**
It is strongly recommended to **formally conclude Phase 7 at Group 9** and defer all remaining candidate tools:
1. **Comprehensive Coverage Achieved:** Phase 7 has successfully modernized **16 major document tools** spanning every high-volume PDF workflow (organize, optimize, convert-to, convert-from, and edit).
2. **Strict Security Boundaries Respected:** Every remaining tool in the catalog either:
   - Involves secrets/passwords (`protect-pdf`, `unlock-pdf`), where prompt bars present dangerous password-leak vectors.
   - Involves PII (`pdf-forms`), where prompt bars present severe personal data exfiltration risks.
   - Requires document content (`compare-pdf`), which directly breaches zero-content transmission guarantees.
3. **Natural Phase 7 Completion:** Concluding Phase 7 at Group 9 maintains DocuNexa's zero-compromise security posture, protects customer credentials and PII, and allows the project to proceed directly to Phase 8 (Comprehensive Security, Privacy, Legal, Transparency & Accessibility Audit) once authorized.

---

### Contingency Specification: **GROUP 10 (`sign-pdf` ONLY) IF OWNER DESIRES**
If the product owner specifically requests the implementation of a Group 10, it must be restricted **strictly to `sign-pdf` as a single focused tool**:

#### A. Scope & Capability
- **Target Page Selection:** Natural-language selection of the target page to sign (e.g., *"sign last page"*, *"sign page 2"*, *"cover page"*).
- **Placement Preset Mapping:** Natural-language positioning presets mapping to screen coordinates on the PDF page:
  - `"bottom-right"` (Default): $x = \text{width} - 220, y = \text{height} - 100$
  - `"bottom-left"`: $x = 40, y = \text{height} - 100$
  - `"bottom-center"`: $x = (\text{width} - 180)/2, y = \text{height} - 100$
  - `"top-right"`: $x = \text{width} - 220, y = 40$
- **Multilingual Support:** English, Amharic (`የመጨረሻው ገጽ ላይ ፈርም`, `ገጽ 1`), and Afaan Oromo (`fuula dhumaa`, `fuula 1`).

#### B. Strict Privacy & Payload Boundaries
- **Payload Sent to Planner:** `{ toolId: 'sign-pdf', instruction: string, totalPages: number }`
- **Data Strictly Withheld / Never Sent:**
  - **ZERO** signature drawings, canvas image bytes, base64 signature streams, or SVG paths.
  - **ZERO** typed legal names, initials, or user identities.
  - **ZERO** document text, titles, or PDF binary bytes.
- Signature creation (drawing/typing/uploading) remains 100% client-side in `SignPdfTool.tsx`.

#### C. Engine & UI Integration
- `SignPdfTool.tsx`: Mount `ToolInstructionBar` with placeholder *"e.g. 'sign last page', 'bottom right of page 2'"*.
- When proposal is received, update `targetPage` and `sigRect` screen coordinates.
- User retains 100% visual inspection in `PdfWorkspace` and can adjust the signature box before clicking *"Stamp Signature & Download PDF"*.

#### D. Operational Safeguards & Test Strategy
- Whitelist `sign-pdf` in `/api/ai/tool-planner/route.ts` with `totalPages: [1, 10000]`.
- Rejection of binary headers and base64 signatures (`DOCUMENT_CONTENT_REJECTED`).
- Fail-closed kill switches (`DOCUNEXA_KILL_SWITCH_AI`, `DOCUNEXA_KILL_SWITCH_TOOL_AI`).
- Dedicated test suite `test/sign-ai-planner.test.ts` (30+ tests covering local parsing, bounds validation, mock assistant, coordinate mapping, and security).

---

## 4. Comparison Summary Table

| Option | Scope | Security Risk | Implementation Complexity | Recommendation Status |
| :--- | :--- | :---: | :---: | :---: |
| **Option A (Conclude Phase 7)** | Formally conclude Phase 7 at Group 9 (16 tools modernized) | **ZERO** | None (Documentation only) | **STRONGLY RECOMMENDED** |
| **Option B (Group 10: Sign PDF)** | Implement natural-language page & position assistance for `sign-pdf` only | **LOW** (strictly metadata-only) | Moderate (UI + coordinate mapping) | **ACCEPTABLE CONTINGENCY** |
| **Option C (All Remaining)** | Implement `protect-pdf`, `unlock-pdf`, `pdf-forms`, `compare-pdf` | **CRITICAL** (Password & PII leaks) | High / Architecturally Unsound | **REJECTED** |

---

## 5. Next Steps

1. Stop and submit this readiness assessment for product owner review.
2. Await product owner decision:
   - **Decision 1:** Conclude Phase 7 at Group 9 and freeze the Phase 7 tool suite.
   - **Decision 2:** Authorize implementation of Group 10 (`sign-pdf` strictly).
3. Do not implement Group 10 or modify application code.
4. Phase 8 remains strictly **UNSTARTED** and **BLOCKED**.
