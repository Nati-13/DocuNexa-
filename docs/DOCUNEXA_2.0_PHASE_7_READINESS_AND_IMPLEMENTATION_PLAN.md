# DOCUNEXA 2.0 — PHASE 7 READINESS ASSESSMENT & IMPLEMENTATION PLAN
## AI Assistance Across 33 Document Tools, Weak Tool Reassessment & Per-Tool Verification Architecture

**Project:** `C:\antigravity\PDF Unit Cutter`  
**Repository:** `https://github.com/Nati-13/DocuNexa-`  
**Branch:** `feature/shared-support-ticket-system`  
**Commit / HEAD:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`  
**Revision:** REV 2.6.88 (Phase 7 Readiness Audit & Comprehensive Specification)  
**Date:** 2026-11-22  
**Status:** **READINESS APPROVED — PLANNING AND INSPECTION COMPLETE (ZERO CODE IMPLEMENTATION)**

---

## 1. Executive Summary & Readiness Verdict

DocuNexa 2.0 Roadmap Phase 7 encompasses three tightly coupled core mandates:
1. **Tool Suite Intelligence**: Integrate appropriate, privacy-preserving AI assistance across the thirty-three (33) document tools other than the flagship PDF Unit Cutter.
2. **Weak Tool Remediation**: Reassess the ten (10) historically flagged weak tools (`word-to-pdf`, `excel-to-pdf`, `powerpoint-to-pdf`, `repair-pdf`, `redact-pdf`, `pdf-to-pdfa`, `ocr-pdf`, `edit-pdf`, `ai-summarizer`, `translate-pdf`) based on empirical codebase inspection and definitively categorize each as **FIX**, **BETA**, or **HIDE**.
3. **Per-Tool Test Architecture**: Establish explicit per-tool unit, security, and verification test requirements before Phase 7 implementation acceptance.

### Readiness Verdict: **READY FOR CONTROLLED STAGED IMPLEMENTATION**
The system is architecturally ready for Phase 7 implementation under strict staged governance:
- **Phase 2 AI Gateway (`src/lib/ai/gateway.ts`)** and **Circuit Breaker (`src/lib/ai/circuitBreaker.ts`)** are fully verified and capable of handling structured tool requests.
- **Client-Side Document Execution Integrity** is verified: all core document transformations remain 100% browser-local (Web Workers, `pdf-lib`, `PDF.js`, `SheetJS`, `JSZip`, and `Tesseract.js`). Zero document bytes are uploaded to servers for deterministic transformations.
- **Fail-Closed Privacy Governance**: All AI features must adhere to the **DocuNexa Strict Privacy Doctrine**—AI only interprets, plans, guides, or extracts metadata; trusted deterministic code executes all mutations. Content-dependent AI requests strictly require explicit user consent, token cost transparency, and zero external API keys in client bundles.
- **AI Remains Dormant**: Production AI flags remain strictly disabled (`DOCUNEXA_AI_ENABLED=false`, `DOCUNEXA_TELEGRAM_AI_ENABLED=false`).

---

## 2. Git Baseline & Project Constraints

### 2.1 Repository Baseline
- **Current Branch:** `feature/shared-support-ticket-system`
- **Head Commit:** `427e2b89a6b042b02d1d8bdc043a7e9d4e2e7b92`
- **Working Tree Status:** Preserved with zero reset, zero stash, zero commits, and zero pushes.
- **Prior Phases Intact:**
  - Phase 1 (Security Foundation, upload defense, kill switches)
  - Phase 2 (AI Gateway, circuit breaker, usage ledger schema, 220-benchmark suite)
  - Phase 3 (Shared support backend, admin dashboard, cross-channel synchronization)
  - Phase 4 (Website AI support chat with human escalation)
  - Phase 5 (PDF Unit Cutter offline AI pilot with deterministic parser precedence)
  - Phase 6 (Telegram bot webhook hardening, ticket synchronization, outbox delivery)
- **TypeScript Health:** Verified (`npx tsc --noEmit` exited code 0).
- **Test Suite Status:** 43/43 suites passing under the dedicated offline test runner `scripts/run-tests.mjs`.

### 2.2 Invariant Architectural Constraints for Phase 7
1. **Preserve Client-Side Execution**: Under no circumstances may standard document manipulation (split, merge, rotate, compress, convert) be offloaded to a server backend.
2. **AI Precedence & Fallback**: AI assistance is strictly supplementary. Deterministic algorithms (regex, coordinate heuristics, file parsers) always take precedence or act as default fallback.
3. **Zero Silent Transmissions**: No document text, metadata, or user inputs may be transmitted to external LLM providers without explicit user opt-in and clear privacy disclosure.
4. **Zero Client Secrets**: Client bundles must never contain provider API keys (OpenAI, Anthropic, Google, NVIDIA, OpenRouter). All AI interactions must traverse the server-side `AiGateway` (`src/app/api/ai/...`).
5. **No Production Mutations**: Zero database schema alterations or migrations to production Supabase during planning.

---

## 3. Verified Complete Inventory of All 34 Tools

The DocuNexa platform comprises exactly 34 tools cataloged in [src/config/tools.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/src/config/tools.ts) and [src/lib/tools/toolRegistry.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/src/lib/tools/toolRegistry.ts):
- **1 Flagship Tool**: `pdf-unit-cutter` (Organize category)
- **33 Target Document Tools** across 7 functional categories:
  - Organize PDF (6 target tools)
  - Optimize PDF (3 target tools)
  - Convert to PDF (5 target tools)
  - Convert from PDF (5 target tools)
  - Edit PDF (6 target tools)
  - PDF Security (5 target tools)
  - PDF Intelligence (3 target tools)

### Comprehensive Registry Matrix (All 34 Tools)

| # | Tool ID | Tool Name | Category | Input Types | Output Type | Current Status | Engine Implementation |
| :-: | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **0** | `pdf-unit-cutter` *(Flagship)* | PDF Unit Cutter | Organize | `.pdf` | `.pdf`, `.zip` | `active` / Featured | Client-side TOC/pattern detector + offline Phase 5 AI pilot |
| **1** | `split-pdf` | Split PDF | Organize | `.pdf` | `.pdf`, `.zip` | `active` / Popular | `pdf-lib` page extraction by ranges or every N pages |
| **2** | `merge-pdf` | Merge PDF | Organize | `.pdf` | `.pdf` | `active` / Popular | `pdf-lib` document copier and page aggregator |
| **3** | `remove-pages` | Remove Pages | Organize | `.pdf` | `.pdf` | `active` | `pdf-lib` page index omission |
| **4** | `extract-pages` | Extract Pages | Organize | `.pdf` | `.pdf` | `active` | `pdf-lib` targeted page isolation |
| **5** | `organize-pdf` | Organize PDF | Organize | `.pdf` | `.pdf` | `active` | Visual thumbnail canvas reorder, rotate, discard |
| **6** | `scan-to-pdf` | Scan to PDF | Organize | `image/*`, `.pdf` | `.pdf` | `active` | Camera/scanner canvas capture to multi-page PDF |
| **7** | `compress-pdf` | Compress PDF | Optimize | `.pdf` | `.pdf` | `active` / Popular | Raster image downsampling & stream deduplication |
| **8** | `repair-pdf` | Repair PDF | Optimize | `.pdf` | `.pdf` | `active` (Weak #4) | Magic byte realigner, xref rebuilder, dual-parser verify |
| **9** | `ocr-pdf` | OCR PDF | Optimize | `.pdf`, `.jpg`, `.png` | `.pdf`, `.txt` | `active` (Weak #7) | Tesseract.js WebAssembly worker (English + Amharic) |
| **10** | `jpg-to-pdf` | JPG to PDF | Convert to | `.jpg`, `.png`, `.webp`, `.bmp` | `.pdf` | `active` / Popular | Direct canvas image embedding via `pdf-lib` |
| **11** | `word-to-pdf` | Word to PDF | Convert to | `.docx`, `.doc` | `.pdf` | `beta` (Weak #1) | JSZip OpenXML `document.xml` paragraph/heading layout |
| **12** | `powerpoint-to-pdf` | PowerPoint to PDF | Convert to | `.pptx`, `.ppt` | `.pdf` | `beta` (Weak #3) | JSZip OpenXML `slide*.xml` text & bullets to 16:9 slides |
| **13** | `excel-to-pdf` | Excel to PDF | Convert to | `.xlsx`, `.xls`, `.csv` | `.pdf` | `beta` (Weak #2) | SheetJS grid parser to paginated landscape tables |
| **14** | `html-to-pdf` | HTML to PDF | Convert to | `.html`, `.htm` | `.pdf` | `active` | Client HTML text extraction & structured line pagination |
| **15** | `pdf-to-jpg` | PDF to JPG | Convert from | `.pdf` | `.jpg`, `.zip` | `active` / Popular | PDF.js canvas rasterization (144–300 DPI) to ZIP |
| **16** | `pdf-to-word` | PDF to Word | Convert from | `.pdf` | `.docx` | `active` / Popular | PDF.js text extraction to genuine OpenXML `.docx` package |
| **17** | `pdf-to-powerpoint` | PDF to PowerPoint | Convert from | `.pdf` | `.pptx` | `active` | High-res slide rasterization into OpenXML `.pptx` slides |
| **18** | `pdf-to-excel` | PDF to Excel | Convert from | `.pdf` | `.xlsx` | `active` | Coordinate text clustering to SheetJS `.xlsx` workbook |
| **19** | `pdf-to-pdfa` | PDF to PDF/A | Convert from | `.pdf` | `.pdf` | `beta` (Weak #6) | sRGB ICC profile embed + ISO 19005-2 XMP metadata packet |
| **20** | `rotate-pdf` | Rotate PDF | Edit | `.pdf` | `.pdf` | `active` / Popular | `pdf-lib` page dictionary rotation angle mutation |
| **21** | `add-page-numbers` | Add Page Numbers | Edit | `.pdf` | `.pdf` | `active` | `pdf-lib` font text stamping with position/format offsets |
| **22** | `add-watermark` | Add Watermark | Edit | `.pdf` | `.pdf` | `active` | Vector text overlay with opacity and 45° rotation |
| **23** | `crop-pdf` | Crop PDF | Edit | `.pdf` | `.pdf` | `active` | Lossless `setCropBox` margin adjustments |
| **24** | `edit-pdf` | Edit PDF | Edit | `.pdf` | `.pdf` | `active` (Weak #8) | Single text watermark stamp overlay at (x,y) coords |
| **25** | `pdf-forms` | PDF Forms | Edit | `.pdf` | `.pdf` | `active` | `pdf-lib` AcroForm field detection and interactive fill |
| **26** | `protect-pdf` | Protect PDF | Security | `.pdf` | `.pdf` | `active` | Standard AES encryption with user/owner password |
| **27** | `unlock-pdf` | Unlock PDF | Security | `.pdf` | `.pdf` | `active` | Password decryption and unencrypted PDF re-saving |
| **28** | `sign-pdf` | Sign PDF | Security | `.pdf` | `.pdf` | `active` / Popular | Canvas signature drawing embedded into PDF page |
| **29** | `redact-pdf` | Redact PDF | Security | `.pdf` | `.pdf` | `hidden` (Weak #5) | Canvas rasterization + blackout burn-in + metadata strip |
| **30** | `compare-pdf` | Compare PDF | Security | `.pdf` | `.md` report | `active` | Dual-document text/page diff extraction and auditor |
| **31** | `ai-summarizer` | Document Summarizer | Intelligence | `.pdf` | `.md` summary | `beta` (Weak #9) | Rule-based regex heuristics (`important|crucial...`) |
| **32** | `translate-pdf` | Translate PDF | Intelligence | `.pdf` | `.txt` | `beta` (Weak #10) | 21-term local Amharic glossary lookup; others unsupported |
| **33** | `pdf-to-markdown` | PDF to Markdown | Intelligence | `.pdf` | `.md` | `active` / Popular | Layout-aware heading/paragraph hierarchy to Markdown |

---

## 4. Detailed 33-Tool AI Assistance Matrix

To prevent architectural bloat and privacy violations, AI assistance across the 33 target tools is stratified into three distinct **Privacy & Operational Tiers**:
- **Tier 0 (Deterministic Core / Zero AI):** Purely deterministic algorithms. No AI integration needed or permitted (e.g. `protect-pdf`, `unlock-pdf`).
- **Tier 1 (Metadata-Only Natural Language & Diagnostics):** AI interprets natural language user commands, maps form field names, explains corruption diagnostics, or structures page sequences. **Zero document text or document pages leave the browser.**
- **Tier 2 (Content-Dependent Intelligence — Strict Opt-In):** AI processes extracted text snippets or document summaries via `AiGateway` only after explicit user confirmation, token quota disclosure, and privacy agreement.

### 33-Tool AI Specification

| # | Tool ID | AI Assistance Role | Privacy Tier | Transmitted Payload | User Opt-In Required? | Fallback When AI Disabled |
| :-: | :--- | :--- | :-: | :--- | :-: | :--- |
| **1** | `split-pdf` | Natural-language range planner (e.g. "split units 1-3, every odd page, skip cover") | Tier 1 | User instruction string & total page count | No (Metadata only) | Standard range parser (`1-5, 8, 10-12`) |
| **2** | `merge-pdf` | Smart document sequencing (suggests logical order based on file names, e.g. "Cover -> Table of Contents -> Chapter 1 -> Index") | Tier 1 | List of file names and detected title text | No | Manual drag-and-drop file order |
| **3** | `remove-pages` | Natural-language deletion planner (e.g. "remove all blank pages, remove appendix") | Tier 1 | User instruction string & total page count | No | Manual page checkbox selection |
| **4** | `extract-pages` | Natural-language page isolate planner (e.g. "extract summary pages and syllabus") | Tier 1 | User instruction string & total page count | No | Manual range/page inputs |
| **5** | `organize-pdf` | Natural-language layout manager (e.g. "rotate portrait pages landscape, move page 10 to front") | Tier 1 | User instruction & page dimension array | No | Manual UI canvas manipulation |
| **6** | `scan-to-pdf` | Post-scan image cleanup & deskew recommendations | Tier 1 | Image dimension & aspect ratio metadata | No | Standard canvas aspect-fit compilation |
| **7** | `compress-pdf` | Compression profile advisor (evaluates PDF stream ratio to recommend Web, Print, or Maximum compression) | Tier 1 | File size, page count, image count metadata | No | Standard 3-tier preset selector |
| **8** | `repair-pdf` | Plain-language corruption diagnostic explainer (translates xref table errors and header offsets into clear explanations) | Tier 1 | Technical diagnostic error string | No | 4-tier diagnostic technical report |
| **9** | `ocr-pdf` | Language detector & OCR quality advisor (detects Ethiopic vs Latin script, recommends DPI adjustments) | Tier 1 | Script character sample (first 100 chars) | No | User manual language selector (`eng` / `amh`) |
| **10** | `jpg-to-pdf` | Smart multi-image layout & orientation sequencer | Tier 1 | Image dimensions and EXIF orientation | No | Manual image reordering |
| **11** | `word-to-pdf` | Document structure & heading hierarchy validator | Tier 1 | XML element tags count and paragraph counts | No | Standard OpenXML paragraph reconstruction |
| **12** | `powerpoint-to-pdf` | Slide layout & title hierarchy optimizer | Tier 1 | Slide counts, bullet counts, aspect ratios | No | Standard 16:9 slide template generator |
| **13** | `excel-to-pdf` | Table column fitting & landscape orientation advisor | Tier 1 | Column count, row count, column header names | No | Automatic 8-column truncate/landscape grid |
| **14** | `html-to-pdf` | CSS print media styling advisor | Tier 0 | None (Pure local HTML parser) | No | Standard HTML tag stripper & text renderer |
| **15** | `pdf-to-jpg` | Image DPI and resolution advisor based on page dimensions | Tier 1 | Page dimensions (points) and media boxes | No | Standard 144 / 300 DPI selector |
| **16** | `pdf-to-word` | Layout-aware paragraph & heading reconstructor | Tier 1 | Extracted text coordinate bounding boxes | No | Heuristic coordinate clustering |
| **17** | `pdf-to-powerpoint` | Slide deck split point & title suggester | Tier 1 | Page count and coordinate clusters | No | Full-page raster image slide deck |
| **18** | `pdf-to-excel` | Coordinate-based table grid boundary inferrer | Tier 1 | Text box coordinates `(x, y, w, h)` | No | Local coordinate clustering algorithm |
| **19** | `pdf-to-pdfa` | Archival compliance preflight explainer | Tier 1 | XMP metadata keys and preflight failure codes | No | Technical PDF/A preflight report |
| **20** | `rotate-pdf` | Auto-rotation detector (analyzes font text matrices to detect upside-down or sideways pages) | Tier 1 | Text matrix transformation angles | No | Manual 90°/180° rotation buttons |
| **21** | `add-page-numbers` | Pagination scheme advisor (e.g. roman numerals for front matter, Bates numbering) | Tier 1 | User instruction & page count | No | Standard header/footer dropdown settings |
| **22** | `add-watermark` | Contrast and placement advisor (prevents watermarks from obscuring vital page text) | Tier 1 | Target page text density coordinates | No | Default 45° diagonal center stamp |
| **23** | `crop-pdf` | Auto-margin detector (infers crop box from text content boundaries) | Tier 1 | Page bounding box coordinates | No | Manual crop slider inputs |
| **24** | `edit-pdf` | Annotation text formatting & placement assistant | Tier 1 | User annotation string & target coordinates | No | Standard single-line text stamp |
| **25** | `pdf-forms` | Form field label decipherer (translates cryptic AcroForm names like `f1_01[0]` to "Full Legal Name") | Tier 1 | AcroForm field names and field types array | No | Raw field names displayed in UI |
| **26** | `protect-pdf` | Password security & entropy advisor | Tier 0 | None (Local zxcvbn / heuristic check) | No | Purely client-side standard AES encryption |
| **27** | `unlock-pdf` | Permission troubleshooting guide | Tier 0 | None (Deterministic password unlock) | No | Purely client-side standard decryption |
| **28** | `sign-pdf` | Digital signature vs electronic stamp compliance explainer | Tier 0 | None (Local educational info) | No | Purely client-side canvas signature stamp |
| **29** | `redact-pdf` | Sensitive data pattern detector (detects PII, SSN, Ethiopian TIN, email, phone numbers) | Tier 1/2 | Local regex detection; optional AI confirmation | **YES** (if AI used) | Purely client-side regex search + manual boxes |
| **30** | `compare-pdf` | Executive revision summarizer (summarizes differences between Document A and Document B) | Tier 2 | Extracted difference text diff chunks | **YES** | Deterministic side-by-side text/page diff |
| **31** | `ai-summarizer` | Structured multi-page executive summaries, key concepts, study questions with citations | Tier 2 | Extracted document text chunks (up to token limit) | **YES** | Local rule-based regex heuristics (`important|...`) |
| **32** | `translate-pdf` | Multilingual translation across 25 languages with layout preservation | Tier 2 | Extracted document text chunks | **YES** | Local 21-term Amharic glossary lookup |
| **33** | `pdf-to-markdown` | Semantic document hierarchy formatter (tables, code blocks, math formulas) | Tier 2 | Extracted document text layout | **YES** | Deterministic layout-to-markdown converter |

---

## 5. Evidence-Based Reassessment of the 10 Weak Tools

The 10 previously identified weak tools were thoroughly inspected against their live implementation files ([src/lib/tools/officeToPdf.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/src/lib/tools/officeToPdf.ts), [src/lib/tools/repairPdf.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/src/lib/tools/repairPdf.ts), [src/lib/tools/ocrPdf.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/src/lib/tools/ocrPdf.ts), [src/lib/tools/pdfToPdfA.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/src/lib/tools/pdfToPdfA.ts), [src/lib/redactionEngine.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/src/lib/redactionEngine.ts), [src/components/tools/EditPdfTool.tsx](file:///c:/antigravity/PDF%20Unit%20Cutter/src/components/tools/EditPdfTool.tsx), [src/lib/tools/aiSummarizer.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/src/lib/tools/aiSummarizer.ts), and [src/lib/tools/translationProvider.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/src/lib/tools/translationProvider.ts)).

### Detailed Assessment & Classification

```mermaid
flowchart TD
    A["10 Weak Tools Audited"] --> B["Office Converters (3)"]
    A --> C["Security & Repair (3)"]
    A --> D["Editing & OCR (2)"]
    A --> E["Intelligence (2)"]

    B --> B1["word-to-pdf: BETA"]
    B --> B2["excel-to-pdf: BETA"]
    B --> B3["powerpoint-to-pdf: BETA"]

    C --> C1["repair-pdf: BETA"]
    C --> C2["pdf-to-pdfa: BETA"]
    C --> C3["redact-pdf: HIDE"]

    D --> D1["ocr-pdf: BETA"]
    D --> D2["edit-pdf: FIX & BETA"]

    E --> E1["ai-summarizer: FIX & BETA"]
    E --> E2["translate-pdf: FIX & BETA"]
```

#### 1. Word to PDF (`word-to-pdf`) -> **BETA**
- **Code Inspection:** In `src/lib/tools/officeToPdf.ts` (`convertWordToPdf`), parses `.docx` XML (`word/document.xml`), extracts headings, bullets, and body paragraphs via regex and JSZip, then lays them out using `pdf-lib`. Legacy `.doc` is blocked fail-closed with a clear message.
- **Limitation:** Cannot render complex Microsoft Word typography, shapes, tables with merged cells, or embedded objects.
- **Verdict & Action:** **BETA**. Retain status `beta`. Add explicit disclaimer in UI: *"Reconstructs text, headings, and outlines from modern .docx files. Complex typography, equations, and legacy .doc are not supported."*

#### 2. Excel to PDF (`excel-to-pdf`) -> **BETA**
- **Code Inspection:** In `src/lib/tools/officeToPdf.ts` (`convertExcelToPdf`), parses `.xlsx` workbooks using SheetJS, caps at 50 sheets, 5,000 rows per sheet, and 8 columns per landscape A4 page.
- **Limitation:** Cannot execute spreadsheet formulas, macros, or render charts/pivot tables.
- **Verdict & Action:** **BETA**. Retain status `beta`. Add explicit disclaimer: *"Grid table reconstruction up to 8 columns and 5,000 rows. Charts, pivot tables, and macros are not rendered."*

#### 3. PowerPoint to PDF (`powerpoint-to-pdf`) -> **BETA**
- **Code Inspection:** In `src/lib/tools/officeToPdf.ts` (`convertPowerPointToPdf`), extracts slide titles and bullet points from `ppt/slides/slide*.xml`, generating 16:9 widescreen slides with accent styling.
- **Limitation:** Cannot render slide animations, transitions, embedded videos, or complex vector shape groupings.
- **Verdict & Action:** **BETA**. Retain status `beta`. Add disclaimer: *"Slide outline reconstruction. Vector illustrations, animations, and legacy .ppt files are not supported."*

#### 4. Repair PDF (`repair-pdf`) -> **BETA**
- **Code Inspection:** In `src/lib/tools/repairPdf.ts`, scans for magic byte header `%PDF-`, trims leading corrupted bytes, rebuilds corrupted cross-reference (xref) tables, salvages uncorrupted pages, and verifies with dual parsers (`pdf-lib` + `PDF.js`).
- **Limitation:** Cannot synthesize destroyed or truncated stream content if page objects are physically missing from the file.
- **Verdict & Action:** **BETA**. Update badge from active to **BETA** in `src/config/tools.ts`. Transparently display the 4-tier status: `Healthy`, `Repaired`, `Partially Recovered`, `Unrecoverable`.

#### 5. Redact PDF (`redact-pdf`) -> **HIDE**
- **Code Inspection:** In `src/lib/redactionEngine.ts`, implements true client-side redaction by rasterizing the page to an HTML5 canvas, burning blackout boxes directly into the raw pixel buffer, copying unredacted pages as vectors, and stripping metadata. Currently configured as `status: 'hidden'`, `isHidden: true` in `src/config/tools.ts`.
- **Limitation:** Redacted pages lose text searchability because they are converted to images. While mathematically immune to text extraction leakage, users expecting searchable vector PDFs may be confused, and enterprise redaction carries high legal liability.
- **Verdict & Action:** **HIDE**. Maintain `isHidden: true` and `status: 'hidden'` for general public navigation. Retain the implementation in the codebase for security drills and direct URL access (`/tools/redact-pdf`) with explicit "Experimental / Destructive Rasterization" warnings. Do not expose in the public tool catalog until Phase 8 security auditing completes.

#### 6. PDF to PDF/A (`pdf-to-pdfa`) -> **BETA**
- **Code Inspection:** In `src/lib/pdfa/pdfaEngine.ts`, embeds an sRGB ICC color profile, injects an ISO 19005-2 compliant XMP metadata packet, removes prohibited JavaScript actions, and performs preflight validation. It explicitly disclaims veraPDF certification (`UNVERIFIED_BETA`).
- **Limitation:** Client-side processing cannot guarantee strict ISO 19005-1/2 archival legal compliance without full font glyph subsetting and commercial pre-press validators.
- **Verdict & Action:** **BETA**. Maintain label as **BETA** / *"Archive-ready PDF (Experimental)"*. Never claim legal or regulatory certification.

#### 7. OCR PDF (`ocr-pdf`) -> **BETA**
- **Code Inspection:** In `src/lib/tools/ocrPdf.ts`, executes Tesseract.js WebAssembly in a background Web Worker, recognizing English and Amharic text and embedding an invisible searchable text layer over image pages.
- **Limitation:** Client-side CPU and memory intensive (15–30 seconds per page). Large multi-page documents can exhaust mobile browser memory.
- **Verdict & Action:** **BETA**. Re-label from Popular to **BETA** in `src/config/tools.ts`. Add client-side performance recommendation: *"Recommended for 1–10 pages at a time on desktop or high-memory devices."*

#### 8. Edit PDF (`edit-pdf`) -> **FIX & BETA**
- **Code Inspection:** In `src/components/tools/EditPdfTool.tsx`, the implementation merely places a single text watermark at an `(x, y)` coordinate. However, `src/config/tools.ts` falsely claims: *"Add free text, shapes, highlights, drawings, and annotations onto document pages."*
- **Limitation:** Severe capability mismatch between marketing description and actual source code.
- **Verdict & Action:** **FIX & BETA**. Update tool title and description in `src/config/tools.ts` to reflect reality: *"Text Annotation Stamp (Beta) — Place custom text annotations and notes onto PDF pages."* Apply `status: 'beta'` and `badge: 'Beta'`.

#### 9. Document Summarizer (`ai-summarizer`) -> **FIX & BETA**
- **Code Inspection:** In `src/lib/tools/aiSummarizer.ts` and `src/lib/ai/aiProvider.ts`, uses local regex pattern matching (`important|crucial|essential...`) to generate heuristic summaries without any AI model.
- **Limitation:** Highly brittle; produces generic heuristic excerpts rather than genuine document comprehension.
- **Verdict & Action:** **FIX & BETA** (Primary Phase 7 AI Enhancement). Connect to `AiGateway` as an opt-in feature for genuine AI summaries with page citations, while retaining the local rule-based extractor as an offline fallback. Label clearly as **BETA**.

#### 10. Translate PDF (`translate-pdf`) -> **FIX & BETA**
- **Code Inspection:** In `src/lib/tools/translatePdf.ts` and `src/lib/tools/translationProvider.ts`, contains a hard-coded 21-word English-to-Amharic dictionary; all other 24 languages return `isSupported: false`.
- **Limitation:** Cannot translate arbitrary sentences or documents locally without an LLM.
- **Verdict & Action:** **FIX & BETA** (Primary Phase 7 AI Enhancement). Connect to `AiGateway` translation endpoint for genuine multi-language translation under explicit user opt-in, while retaining local glossary replacement as offline fallback. Label clearly as **BETA**.

---

## 6. AI & Privacy Architecture Preservation

Phase 7 must seamlessly adhere to the security, safety, and privacy boundaries established across Phases 1 through 6:

```mermaid
flowchart LR
    Browser["Client Browser (User PDF)"]
    DocuEngine["Deterministic Engine (pdf-lib, PDF.js, SheetJS)"]
    Gateway["AiGateway (/api/ai/...)"]
    Ledger[("ai_usage_ledger (Supabase)")]
    Providers["AI Providers (Anthropic, OpenAI, Gemini)"]

    Browser -->|"1. Local Document Processing (100% Client-Side)"| DocuEngine
    DocuEngine -->|"2. Processed Download"| Browser
    Browser -.->|"3. Optional Opt-in AI Request (Metadata or Text)"| Gateway
    Gateway -->|"4. Quota Check & Ledger Entry"| Ledger
    Gateway -->|"5. Bounded Structured Call"| Providers
```

### 6.1 Strict Invariants
1. **Zero Silent Uploads:** No document bytes are ever uploaded to DocuNexa servers during standard tool use.
2. **Explicit Consent & Token Disclosure:** Content-dependent AI operations (`ai-summarizer`, `translate-pdf`, `compare-pdf`) require the user to explicitly toggle "Enable AI Assistance", displaying estimated token cost and target model.
3. **Gateway Enforcement:** All AI calls must traverse `src/lib/ai/gateway.ts`:
   - Validated against Fowler Circuit Breaker (`src/lib/ai/circuitBreaker.ts`).
   - Recorded in `ai_usage_ledger` with user attribution, token count, and purpose.
   - Enforcing monthly budget caps and rate limits.
4. **Kill Switch Compliance:** All Phase 7 AI endpoints must check `isAiEnabled()` from `src/lib/security/killSwitches.ts`. If `DOCUNEXA_AI_ENABLED=false`, all tools must gracefully degrade to deterministic offline mode without error dialogs.
5. **Prompt Injection Defense:** Untrusted document text fed to `AiGateway` must be encapsulated in structured delimiters and validated via Zod schema output parsers.

---

## 7. Prioritized Implementation Roadmap

Phase 7 implementation is structured into four sequential, low-risk execution groups:

### Group 1: Metadata-Only Natural Language Organizers
- **Scope:** `split-pdf`, `merge-pdf`, `remove-pages`, `extract-pages`, `organize-pdf`.
- **Implementation:** Re-use the lightweight instruction parsing architecture developed in Phase 5 (`unitCutterPlanner.ts`) adapted for generic page ranges and sequences.
- **Risk:** Minimal. Zero document text sent over network; deterministic page execution.

### Group 2: Weak Tool Remediation & Label Alignment
- **Scope:** 10 weak tools.
  - Fix `edit-pdf` metadata and UI copy to "Text Annotation Stamp (Beta)".
  - Mark `repair-pdf`, `ocr-pdf` as `beta`.
  - Re-verify `redact-pdf` remains `isHidden: true`.
  - Add explicit limitation disclaimers to `word-to-pdf`, `excel-to-pdf`, `powerpoint-to-pdf`, `pdf-to-pdfa`.
- **Risk:** Zero technical risk; eliminates false advertising and aligns user expectations.

### Group 3: Document Diagnostics & Structure Intelligence
- **Scope:** `repair-pdf`, `ocr-pdf`, `pdf-to-excel`, `pdf-to-word`, `pdf-forms`.
- **Implementation:** AI assistance for error translation, OCR script detection, AcroForm field label deciphering, and coordinate table clustering.
- **Risk:** Low. Only bounding box coordinates, field keys, or error strings are processed.

### Group 4: Content-Dependent Text Intelligence (Opt-In Only)
- **Scope:** `ai-summarizer`, `translate-pdf`, `compare-pdf`, `pdf-to-markdown`.
- **Implementation:** Multi-page chunking through `AiGateway` with structured JSON schema outputs (executive overview, key points, translations, diff summaries).
- **Risk:** Moderate. Controlled via circuit breaker, user opt-in modal, token ledger tracking, and local heuristic fallback.

---

## 8. Focused Test & Acceptance Plan

Before Phase 7 can be certified complete, every tool must have explicit automated test verification:

### 8.1 Acceptance Criteria
1. **Per-Tool Unit Tests (33 Tools):**
   - Each tool must have a corresponding test suite verifying input parsing, transformation, and output generation.
   - Tools with AI integration must test both **AI-Enabled (mocked)** and **AI-Disabled (offline fallback)** code paths.
2. **Deterministic Precedence Test:**
   - Verify that standard manual inputs (e.g. typing "1-5" into Split PDF) completely bypass AI calls.
3. **Privacy Invariant Test:**
   - Assert that Tier 0 and Tier 1 tools never initiate network requests to `/api/ai/...`.
4. **Kill Switch Verification:**
   - When `DOCUNEXA_KILL_SWITCH_AI='true'`, all 34 tools must remain fully operational using local engines.
5. **Zero Regression Guarantee:**
   - All 43 existing test suites in `scripts/run-tests.mjs` must continue to pass 100%.

---

## 9. Owner Decisions (Recorded & Approved) & Outstanding Blockers

The product owner has formally reviewed the Phase 7 readiness recommendations and approved the following definitive operational decisions:

| # | Topic | Original Question / Recommendation | Owner Decision (Formal Approval) | Status |
| :-: | :--- | :--- | :--- | :-: |
| **1** | **Redact PDF Visibility** | Keep hidden or show with rasterization disclaimer? (Recommended: Keep Hidden) | **APPROVED: Keep Hidden.** `redact-pdf` remains strictly `isHidden: true` and `status: 'hidden'` from public navigation until independent Phase 8 security verification confirms zero data leakage across all PDF vector types. | **RESOLVED / INVARIANT** |
| **2** | **AI Quotas & Pricing** | Offer 3/mo free trial or restrict to Pro? (Recommended: 3/mo Trial Quota) | **APPROVED: Defer Quota Allocations.** Defer free and Pro AI quota allocation. Do not introduce new quotas, pricing tiers, or spending commitments at this stage. AI usage remains controlled by existing circuit breaker and usage ledger architecture without commercial commitments. | **DEFERRED (NO NEW QUOTAS)** |
| **3** | **Edit PDF Scope** | Keep as text annotation stamp or build full canvas drawing? (Recommended: Keep Annotation Stamp) | **APPROVED: Text Annotation Stamp (Beta).** Adopt the honest name "Text Annotation Stamp (Beta)". Defer full vector drawing, freehand drawing, and multi-layer shapes to future major releases (DocuNexa 3.0). | **RESOLVED / INVARIANT** |
| **4** | **Launch Languages** | English & Amharic vs Afaan Oromo & Tigrinya? (Recommended: English & Amharic) | **APPROVED: Tiered Language Classification.** English is the primary launch language; Amharic is classified as **Beta**; Afaan Oromo and Tigrinya are classified as **Experimental**. Do not claim formal language certification. | **RESOLVED / INVARIANT** |

### Outstanding Architectural Blockers
- **General Production AI Activation:** Live external AI calls remain blocked (`DOCUNEXA_AI_ENABLED=false`). Phase 7 implementation proceeds exclusively via offline testing, synthetic payloads, and mocked gateway integrations. No production AI activation is authorized without explicit owner sign-off following Phase 8 security audits.
- **Commercial Quota Entitlements:** While `ai_usage_ledger` tracks token consumption at the database level, end-user quota limits and subscription paywalls remain uncommitted until post-Phase-10 commercialization review.

---

## 10. Implementation Plan & Staged Execution

Following owner approval of the Phase 7 roadmap and key decisions, execution is phased across targeted groups:
1. **Group 1 (Selected for Initial Implementation):** Metadata-Only Natural Language Organizers.
   - Primary Focus: `split-pdf` (Split PDF) and `extract-pages` (Extract Pages).
   - Core Principle: Zero document bytes, zero extracted text, zero page images, and zero filenames transmitted. Strict metadata-only payload (`totalPages: number`, `instruction: string`). 100% deterministic local execution.
2. **Group 2:** Weak Tool Remediation & Label Alignment (`edit-pdf` rename to "Text Annotation Stamp (Beta)", weak tool disclaimers).
3. **Group 3:** Document Diagnostics & Structure Intelligence (`repair-pdf`, `ocr-pdf`, `pdf-to-excel`).
4. **Group 4:** Content-Dependent Text Intelligence (`ai-summarizer`, `translate-pdf` with tiered language classifications).
5. **Group 5:** Full 34-tool test regression and Phase 7 completion certification.

---
*Report authored in strict read-only mode. All existing uncommitted work, Git branches, and security foundations remain completely preserved.*
