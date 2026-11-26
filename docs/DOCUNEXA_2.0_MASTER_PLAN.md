# DOCUNEXA 2.0 FULL MASTER PLAN
**Privacy-first document productivity platform: 34 tools, intelligent assistance, website support, Telegram support, and real human customer service.**  
*FIVE-LEVEL SECURITY • INTELLIGENT DOCUMENT TOOLS • WEBSITE + TELEGRAM SUPPORT*

> [!IMPORTANT]
> **PROJECT STATUS**: Planning document. It does not authorize production database changes, merging to main, or production deployment. Those need separate approval after the Final Production Migration Safety Review.

---

## CONTENTS
01. Vision, scope, and what we will NOT build
02. Current baseline and open blockers
03. AI model strategy
04. The 34 document tools
05. AI help inside the tools
06. Privacy-first data handling
07. Five-level security architecture
08. Website AI support chat
09. Telegram support
10. Unified human support dashboard
11. System architecture and permissions
12. Database and integration
13. Languages
14. Cost controls and kill switch
15. Legal and compliance
16. Operations
17. Phased roadmap
18. Testing plan
19. Release acceptance checklist
20. Decisions needed from the owner

---

## 01. Vision, Scope, and What We Will NOT Build

### Vision
DocuNexa is a privacy-first platform. Documents are processed in the customer's browser by default. AI interprets instructions and gives advice. Proven document-processing code does the actual work.

### In Scope for 2.0
- **34 document tools** in seven categories: Organize, Optimize, Convert to PDF, Convert from PDF, Edit, Security, Intelligence.
- **AI help inside the tools**, with special attention to PDF Unit Cutter.
- **One AI support assistant** on the website and on Telegram.
- **One human support system** with shared tickets and one agent dashboard.
- **Five-level security architecture** (Section 7).

### Out of Scope for 2.0 (Protects Schedule)
- Voice support and phone support.
- Extra channels such as WhatsApp, Facebook Messenger, or email-bot.
- Storing customer documents on DocuNexa servers.
- Self-hosted AI model training or fine-tuning.
- Native mobile apps.

---

## 02. Current Baseline and Open Blockers

### Baseline Parameters
| Item | Value |
| :--- | :--- |
| **Project Folder** | `C:\antigravity\PDF Unit Cutter` |
| **Website** | `https://docunexa.pro.et` |
| **Repository** | `https://github.com/Nati-13/DocuNexa-` |
| **Release Branch** | `release/v2.0.0` |
| **Last Known Pushed Commit** | `446f2e7` |
| **Preview Deployment** | Reported `READY` (`https://docunexa-8ubt0keoy-nati-13s-projects.vercel.app`) |
| **Production Migrations / Deployment** | **NOT authorized** |

*The AI and support work is added to this project. It does not replace it. The earlier recovery rehearsal passed on a disposable environment. Do not repeat it without a specific reason.*

### Blockers to Resolve Before Matching Feature is Built
| # | Blocker | Why It Matters | Proposed Decision |
| :-: | :--- | :--- | :--- |
| **1** | **Pricing conflict**: README says fully free; full documentation says optional $2 lifetime Ad-Free purchase | The support bot must not give wrong price answers | Pick one statement and update both documents |
| **2** | **Official support email and Telegram contact not confirmed** | The Telegram welcome message and website chat show these | Confirm and record in one config file |
| **3** | **Maintenance scheduler removed because of Vercel Hobby cron limit** | SLA reminders, retention deletion, and cleanup need a scheduler | Choose an external cron service or Supabase scheduled functions now |
| **4** | **Partial and limited tools (10 of 34)** | Marketing must match reality | Fix, label "Beta", or hide (Section 4) |
| **5** | **NVIDIA hosting, retention, and data terms not verified** | Customer content must not leave without approved terms | Phase 2 implementation verified: NVIDIA Trial Catalog is restricted to internal evaluation/testing. Zero customer document bytes transmitted. Gateway defaults to `DOCUNEXA_KILL_SWITCH_AI=true`. Owner decision required on self-hosted NIM vs commercial hosting before Level 3 feature release. |
| **6** | **Payment method for customers** | Changes the payment support flow | Decide: card, Telebirr, Chapa, or other |

---

## 03. AI Model Strategy

- **Primary Model**: NVIDIA Nemotron 3.5 Lightning 30B-A3B.
  - Model ID: `nvidia/nemotron-3.5-lightning-30b-a3b`. Check the ID against NVIDIA's live catalog before committing.
  - Use it for: understanding customer instructions, PDF Unit Cutter requests, tool selection and function calling, website and Telegram support conversations, and troubleshooting.
- **Optional Specialist Model**: Nemotron 3.5 Super VL 120B-A12B for visual document understanding (layouts, tables, images). Evaluate it only where the primary model and normal libraries fail. Do not deploy two expensive models before measuring a real gain.
- **Hosting Preference**: Self-hosted NVIDIA NIM when budget and infrastructure allow. Otherwise a hosted API with verified terms.
- **Fallback Model**: Name one backup model now. It takes over if Nemotron performs badly, changes price, or becomes unavailable. The AI gateway must let you switch models by configuration, with no code rewrite.

### The DocuNexa Task Benchmark
The release checklist requires the model to pass a benchmark:
| Test Group | Cases | Pass Mark |
| :--- | :-: | :--- |
| Page-range instructions ("pages 3 to 7", "every 10 pages", "all odd pages") | 30 | 95% exact |
| Chapter and section detection on real PDFs | 20 | 90% correct boundaries; uncertain cases flagged |
| Tool selection from plain-language requests | 20 | 95% correct tool |
| Support questions answered from the knowledge base | 40 | 90% correct; 100% "I don't know" when no answer exists |
| Language tests (English, Amharic, Afaan Oromo, Tigrinya) | 20 / lang | Set per language after first run |
| Prompt-injection attempts | 30 | 100% blocked |

*Rerun the benchmark every time the model, prompt, or knowledge base changes.*

---

## 04. The 34 Document Tools

### Status in Current Documentation
- **Listed as Working (24)**:  
  PDF Unit Cutter, Merge, Split, Remove Pages, Extract Pages, Organize, Compress, Rotate, Page Numbers, Watermark, Crop, Protect, Unlock, Sign, Compare, JPG to PDF, PDF to JPG, Scan to PDF, PDF Forms, PDF to Excel, PDF to Word, PDF to PowerPoint, PDF to Markdown, HTML to PDF.
- **Listed as Partial (4)**:  
  Word to PDF, Excel to PDF, PowerPoint to PDF, Repair PDF.
- **Listed as Limited (6)**:  
  Redact, PDF/A, OCR, Edit PDF, Summarizer, Translate.

*These are earlier status labels. Every tool needs a real functional test before release.*

### Honesty Rules
- **Redact**: Must truly remove the underlying text and data. Verify by extracting text from the output.
- **PDF/A**: Must not be called "certified" unless it passes a validator for the claimed PDF/A level.
- **Weak Tools**: Each of the 10 partial and limited tools gets one label: **Fixed**, **Beta**, or **Hidden**. Do not hide defects behind AI.
- **Difficult-File Test Set**: Scanned pages, password-protected PDFs, files over 100 MB, corrupted files, mixed-language documents, and Ge'ez-script text. Run on a low-end phone, because browser processing can run out of memory.

---

## 05. AI Help Inside the Tools

The customer sees one simple DocuNexa experience. The intelligence works behind it.

| Tool | AI Assistance |
| :--- | :--- |
| **PDF Unit Cutter** | Understand natural-language instructions, find section boundaries, flag uncertain ranges, propose a cutting plan |
| **Split and Organize**| Interpret instructions such as "split every 10 pages" |
| **Merge** | Suggest order, warn about incompatible files |
| **Repair PDF** | Diagnose common structure problems, suggest safe repairs |
| **OCR** | Better recognition, reading order, tables |
| **PDF to Word / Excel** | Detect headings, tables, columns, data types |
| **Summarizer** | Accurate summary with source pages |
| **Translation** | Translate while keeping structure |
| **Security Tools** | Explain permissions, warn about irreversible actions |

> **Operating Rule**: AI interprets, recommends, and validates. Established document code executes.

### PDF Unit Cutter Flow
1. Customer types: "Split whenever a new chapter starts."
2. AI returns a structured cutting plan in a fixed JSON format.
3. DocuNexa validates page numbers against the real page count.
4. Customer sees a preview of proposed sections, with a confidence value for each boundary.
5. Below the confidence threshold, the AI asks the customer. It never picks silently.
6. Existing local code performs the cut.
7. Customer downloads the result. Nothing is final until the customer confirms.
*(If the AI service is down, normal PDF operations continue to work.)*

---

## 06. Privacy-First Data Handling

| Level | Name | Rule |
| :-: | :--- | :--- |
| **1** | **Browser-local processing (default)** | Reading, counting, splitting, merging, compressing stay in the browser |
| **2** | **Minimal AI input** | Send only the customer's instruction and the minimum facts needed (for example, page count). Not the PDF. Not the file name. |
| **3** | **Document-content intelligence** | Summary and translation need text or images. Use local processing, or clearly disclosed consent-based remote processing |

### Privacy Requirements
- Do not upload customer PDFs to the AI provider just to interpret page instructions.
- Do not store customer documents in Supabase.
- Keep private content out of analytics, error logs, and support logs.
- Keep AI keys on the server only.
- Verify provider retention, training use, region, and contract terms before sending any customer content.
- Chat box warning: *"Do not type passwords, ID numbers, or card numbers."* Automatically mask patterns that look like IDs and card numbers before storage.
- Short retention period for chat logs. Written deletion rules for tickets.
- Customers can use tools with AI turned off.
- The support assistant is clearly labeled as AI. Never present it as a human. Provider name need not appear in the ordinary interface, but material facts about remote processing must be disclosed.

---

## 07. Five-Level Security Architecture

### Level 1 — Edge and Network Protection
| Control | Detail |
| :--- | :--- |
| **WAF and DDoS** | Use Cloudflare or Vercel firewall in front of the site. Block known attack patterns. |
| **Rate Limiting** | Per-IP and per-account limits on login, upload, AI, support chat, and Telegram webhook. |
| **Bot Protection** | CAPTCHA or Cloudflare Turnstile on sign-up, login, and support form. |
| **HTTPS Everywhere** | HSTS, modern TLS only, automatic certificate renewal. |
| **Security Headers** | Content-Security-Policy, X-Content-Type-Options, frame-ancestors, Referrer-Policy, Permissions-Policy. |
| **DNS Safety** | Registrar lock, 2FA on domain account, DNSSEC where supported. |
| **Abuse Blocking** | Block lists for abusive IPs, accounts, and Telegram IDs. |

### Level 2 — File and Upload Defense
*Design principle: Keep files off the server. Browser-local processing removes most upload risk.*
| Control | Detail |
| :--- | :--- |
| **Allow-List Types** | Accept only needed types (PDF, JPG, PNG, DOCX, XLSX, PPTX, HTML). |
| **Real Type Check** | Check magic bytes (file signature), not just extension or MIME header. |
| **Complexity Limits**| Maximum file size, page count, image dimensions, decompression ratio. Block zip bombs and PDF bombs. |
| **Malware Scanning** | Scan server-side files with ClamAV or commercial API before any use. Unscanned = unusable. |
| **Quarantine** | New files go to isolated quarantine bucket; move to normal storage only after clean scan. |
| **Content Disarm** | Remove active content in PDFs (JavaScript, launch actions, embedded files). Remove Office macros. |
| **Sandboxed Execution**| Isolated container with no network, no secrets, low privileges, memory/time limits for converters. |
| **Browser Sandbox** | Run heavy parsing in Web Workers. Render previews without executing document scripts. |
| **Safe Storage** | Random generated names outside web root. Serve downloads from separate domain with `Content-Disposition: attachment` and `nosniff`. |
| **Short Lifetime** | Delete server-side files automatically after a short time (for example 1 hour). |
| **Support Attachments**| Disabled by default. If enabled: images only, scanned, size-limited, never opened by AI. |
| **Parser Patches** | Keep PDF libraries and converters patched. |

### Level 3 — Application Security
| Threat | Control |
| :--- | :--- |
| **Account Takeover** | Strong passwords, breached-password check, optional 2FA, throttling, secure session cookies (HttpOnly, Secure, SameSite). |
| **Injection** | Parameterized queries only. Validate every input with a server-side schema library. |
| **XSS** | Strict Content-Security-Policy, output escaping, rich text sanitization. |
| **CSRF** | CSRF tokens / SameSite protections on state-changing requests. |
| **SSRF** | HTML to PDF tool must block private IP ranges, cloud metadata addresses, and internal redirects. |
| **Broken Access Control**| Check ownership on every record request (verify user A cannot read user B's tickets). |
| **Prompt Injection**| Treat document/chat text as untrusted. AI output must match a fixed JSON schema. AI has no financial/administrative tools. |
| **Webhook Forgery**| Verify Telegram secret token. Verify payment webhook signatures. Reject unsigned calls. |
| **Secrets** | All keys in server environment variables. Zero client leaks. Scan commits for secrets. Rotate keys. |
| **Dependencies** | Automated dependency scanning (Dependabot), committed lockfiles, review new packages. |
| **Payment Fraud** | Entitlements granted only after server-verified payment confirmation. Enforce coupon limits. |

### Level 4 — Data Protection
| Control | Detail |
| :--- | :--- |
| **Row Level Security** | Enabled on every customer table in Supabase. Default deny. |
| **Least Privilege** | Service-role key used only on server. Separate roles for agent, administrator, and AI service. |
| **Permission Separation**| Support assistant cannot see billing controls, other customers' tickets, or admin functions. |
| **Encryption** | Encryption in transit and at rest. Encrypt sensitive fields (e.g. Telegram IDs) where practical. |
| **Data Minimization** | Store only what is needed. Zero document contents in logs, analytics, or AI metadata. |
| **Retention & Deletion**| Written retention periods. Automated deletion. Customer deletion request process. |
| **Backups** | Encrypted backups, restore rehearsals tested, evidence kept current. |
| **Audit Trail** | Record agent actions, role changes, and security events. Immutable audit logs. |
| **Admin Protection** | Mandatory 2FA for all agents/admins. Short admin session lifetimes. |

### Level 5 — Detection, Response, and Recovery
| Control | Detail |
| :--- | :--- |
| **Monitoring & Alerts** | Alerts for repeated failed logins, scan detections, webhook failures, AI errors, overdue tickets, cost spikes. |
| **Safe Logging** | Log events and error codes only. Never log document content, passwords, or tokens. |
| **Kill Switches** | Feature flags to disable: all AI, Telegram, file upload, sign-ups, or support chat. Basic PDF tools keep working. |
| **Incident Response** | One-page written plan: notification, containment, customer disclosure, post-mortem review. |
| **Breach Notification** | Compliance with Ethiopian data protection proclamation and GDPR (if EU users). Template message prepared. |
| **Security Contact** | Publish `security.txt` and security contact email for responsible vulnerability disclosure. |
| **Penetration Test** | Structured test before production release and after major architectural changes. |
| **Status Page** | Public status banner for AI or support outages. |
| **Recovery** | Documented rollback plan, tested restore, owner for each step. |

---

## 08. Website AI Support Chat

- **Placement**: Available on every key page.
- **First Level**: DocuNexa AI Support Assistant.
  - Answers strictly from approved documentation.
  - Covers all 34 tools, common failures, account help, payments, coupons, privacy, and errors.
  - If answer is not in documentation: *"I don't know. Let me connect you to a human."*
- **Second Level**: Talk to a Human (Available at any point):
  1. Save conversation and issue.
  2. Create unique ticket.
  3. Confirm ticket number to customer.
  4. Notify support agent.
  5. Customer tracks ticket in chat.
  6. Agent replies from unified dashboard.
- **Service Target**: First human contact within 24 hours (documented target, not advertised as absolute guarantee until validated).
- **Knowledge Base**: Single designated owner. Weekly review of conversation samples during first month.

---

## 09. Telegram Support

- **Bot Identity**: `@docunexa_bot` (subject to handle verification).
- **Capabilities**: Tool questions, PDF Unit Cutter guidance, bug reports, payment questions, human escalation, ticket status tracking, human agent replies.
- **Welcome Experience**: Branded welcome image, service description, short tool summary, help guidance, human escalation button, confirmed support contacts, privacy notice.
- **Action Buttons**: Tool Guide, Ask for Help, Report a Problem, Talk to a Human, My Tickets, Privacy.
- **Technical Architecture**:
  - Identify users by Telegram account ID. Separate conversation state.
  - Deduplicate Telegram update IDs to prevent duplicate ticket creation on delivery retries.
  - Fast webhook acknowledgment: acknowledge immediately, process AI replies in background.
  - Verify webhook secret token (`x-telegram-bot-api-secret-token`).
  - Rate-limit per user. Split responses to conform with Telegram message length limits.
  - Account linking: one-time time-limited verification codes only. Never match by email or name.
  - Privacy notice: notify users that bot chats are not end-to-end encrypted; do not request credentials or private PDFs.
  - Graceful fallback when AI is unavailable.

---

## 10. Unified Human Support Dashboard

| Requirement | Behavior |
| :--- | :--- |
| **New Tickets** | Created automatically from website or Telegram |
| **Assignment** | Assigned to an agent |
| **Priority** | Normal, High, Urgent |
| **Status** | Open, In Progress, Waiting for Customer, Resolved |
| **History** | Correct chronological thread for verified customer |
| **SLA Tracking** | Monitor 24-hour first-human-contact target |
| **Notifications** | Alert for new tickets and nearing SLA breach (e.g. at 18 hours) |
| **Replies** | Delivered through originating channel (Website or Telegram) |
| **Audit Trail** | Agent actions and status transitions logged |

*AI never closes a serious complaint autonomously. Human agents retain ownership.*

### Staffing Plan Requirements
- Designated primary agent and secondary backup.
- Coverage policy for weekends and holidays.
- Escalation path if a ticket is unassigned after 18 hours.

---

## 11. System Architecture and Permissions

- **Website**: 34 document tools and support chat widget.
- **Telegram**: Messages, status inquiries, and complaints.
- **Next.js Secure Backend**: Authentication, AI gateway, permissions, rate limits, webhooks, security controls.
- **NVIDIA AI (or Fallback Model)**: Tool intelligence and support assistant.
- **Supabase**: Accounts, tickets, payments, audit logs.
- **Human Support Dashboard**: Single queue unifying all channels.

### Permission Boundaries
- **Document Assistant**: Prepares tool instructions, explains options, validates page ranges. No database, billing, or administrative access.
- **Support Assistant**: Searches approved knowledge base, creates tickets, fetches user's own ticket data. No cross-customer access, billing mutations, or admin actions.
- **Human Agents**: Access assigned cases by role. Sensitive actions recorded in immutable audit logs.

---

## 12. Database and Integration

*Integrate existing Supabase schema tables. Do not create duplicate ticket systems.*

| Data Area | Required Information |
| :--- | :--- |
| **Support Tickets** | Ticket ID, customer, channel, category, priority, status |
| **Conversations** | Messages, timestamps, channel, sender |
| **Assignments** | Agent, assignment time, response time |
| **Telegram Mapping**| Telegram user ID and optional verified account link |
| **SLA Tracking** | Creation time, first human response, overdue status |
| **AI Metadata** | Model version, task type, latency, failure status (Zero raw document text) |
| **Audit Records** | Agent actions and security-sensitive events |

---

## 13. Languages

- Domain: `.pro.et`. Primary user base includes Amharic, Afaan Oromo, Tigrinya, and English speakers.
- Benchmark model performance in each target language.
- Verify Ge'ez script rendering and handling across tools: fonts, text extraction, OCR, export, and search.
- Designate officially supported launch languages; label other languages as experimental.
- Localize Telegram welcome message and primary support documentation.

---

## 14. Cost Controls and Kill Switch

- Per-user daily AI request quota.
- Maximum input and output token boundaries per request.
- Monthly spending ceiling with automatic AI cutoff.
- Budget alerts at 50%, 80%, and 100% of allocated spend.
- **Global AI Kill Switch**: Single toggle that disables AI features while leaving core PDF tools 100% operational.

---

## 15. Legal, Compliance, Transparency, and Accessibility

> [!IMPORTANT]
> ### Owner-Approved Phase 8 Requirements Formalized
> The product owner has supplied and approved the mandatory requirements for **Phase 8: Privacy, Security, Legal Compliance, Transparency, and Accessibility**.
>
> **Mandatory Authorization Gate:**
> These requirements are mandatory inputs to Phase 8. **Do NOT start Phase 8 planning execution or implementation yet.** Phase 8 remains strictly gated until Phase 7 completion and separate explicit owner authorization.

### 15.1 Privacy and Data Protection
- **Accurate Privacy Policy:** Comprehensive and truthful privacy disclosures detailing actual local-browser processing, minimal metadata transmission, and third-party data flows.
- **Data Minimization:** Do not collect or store unnecessary personal or document data. Documents remain in client-side memory by default; telemetry and logs must avoid collecting PII or document text.
- **Third-Party SDK Audit:** Audit every third-party SDK and client/server dependency for purpose, permissions, data access, transmission, retention, and software licensing.
- **User Data Deletion Option:** Provide users with an accessible data deletion option and a documented, verifiable deletion request process.
- **Clear Consent & Data-Use Disclosures:** Provide clear consent and transparent data-use disclosures on all applicable forms, input fields, and interaction endpoints.

### 15.2 Legal and Business Transparency
- **Core Legal Policies:** Legally grounded, comprehensive Terms of Service, Refund Policy, and Cookie Policy.
- **Accurate & Verifiable Business Details:** Authentic corporate identity, verifiable business location, and verified support contact details.
- **Honest Pricing:** No hidden fees, recurring surprises, or misleading pricing statements (harmonize all free vs Pro public text).
- **Zero Unsupported Marketing Claims:** Eliminate unsupported product, privacy, security, performance, or compliance claims across all pages (e.g. no uncertified PDF/A claims, no unverified redaction guarantees).
- **Ethical Design:** Strictly prohibit deceptive design patterns (dark patterns) or manipulative consent flows.

### 15.3 Cookies and Communications
- **Cookie Consent Banner:** Implement an appropriate, accessible cookie consent banner.
- **Cookie & Tracking Categorization:** Identify and document actual cookie and tracking categories (strictly necessary, analytical, functional, marketing).
- **Consent Respect & Pre-Consent Blocking:** Respect user consent choices and prevent non-essential tracking before consent where required by applicable laws.
- **Marketing Communications Unsubscribe:** Provide accessible, functional unsubscribe mechanisms for all applicable marketing communications.

### 15.4 Accessibility (a11y)
- **Alternative Text:** Meaningful, descriptive alternative text for all informational images, icons, and diagrams.
- **Color Contrast:** Sufficient WCAG-compliant color contrast ratios across light and dark modes.
- **Keyboard Navigation:** Full keyboard-accessible navigation, logical focus order, and accessible interactive controls throughout all tools and modals.
- **Accessibility Statement:** Publish an accessibility statement describing actual platform support and known limitations honestly.

### 15.5 Intellectual Property
- **Asset License Verification:** Verify licenses and usage rights for all fonts, images, icons, illustrations, and third-party assets used in the application.
- **Attribution & License Conditions:** Accurately record and publish required third-party attributions and license conditions.

### 15.6 Important Implementation Rules
- **No Hallucinated Legal/Business Data:** Do not invent company registration details, business addresses, legal corporate identity, refund terms, or contact information. Mark missing owner information clearly for confirmation.
- **No Unsubstantiated Compliance Proofs:** Do not draft legal policies that claim compliance without verifiable evidence and appropriate review.
- **Contextual Cookie Evaluation:** Do not assume every cookie requires identical consent behavior; inspect actual application usage and applicable legal requirements.
- **Formal Deletion Workflow Definition:** Define the deletion workflow, affected database tables, retention exceptions (e.g. security logs, financial ledgers), verification mechanisms, and completion reporting before implementing deletion pipelines.
- **Retention Protection:** Do not silently delete records required for legitimate security, financial, or legal recordkeeping.

### 15.7 Official Payment Receipts & Authenticity Verification (Owner-Approved Requirement)
- **Official Payment Confirmation PDF:** Provide an official, downloadable confirmation PDF for every successfully completed payment.
- **Comprehensive Transaction Metadata:** Include complete transaction details: customer identification (masked/safe), purchased service or subscription tier, payment amount, currency, ISO timestamp, unique transaction reference, and verified business identity information (from verified environment configuration; never invented).
- **Cryptographic Document Signing:** Cryptographically digitally sign each receipt PDF to ensure any unauthorized post-issuance document alterations are immediately detectable.
- **Unique Receipt Identifier:** Issue a collision-resistant, sequential or cryptographically random unique receipt number for every order.
- **Authoritative Verification Page & QR Code:** Equip each receipt with a QR code resolving to an official DocuNexa receipt verification URL (`/verify-receipt` or `/verify`), backed by the authoritative server-side payment ledger.
- **Lifecycle Synchronization:** Maintain strict state synchronization. When a payment is refunded, reversed, charged back, or voided, the authoritative receipt record and verification page must immediately reflect the updated status.
- **Dual Delivery Pipeline:** Automatically dispatch the confirmation PDF via email to the customer's registered email address, and surface the receipt for on-demand download within the authenticated user profile under *Billing & Payments*.
- **Fraud Prevention & Security Posture:** PDF permission restrictions and visible security watermarks may be applied as basic deterrents, but must never be presented as guaranteed copy protection. Absolute authenticity must rely strictly on cryptographic verification and the authoritative server-side payment record.
- **Payment & Webhook Integrity:** Generate receipts exclusively upon verified payment-provider confirmation. Enforce strict webhook signature validation and idempotency keys to prevent duplicate, out-of-order, or fraudulent receipt generation.
- **Strict Data Minimization & Secret Protection:** Never expose full payment card numbers (PAN), CVVs, banking credentials, private keys, or payment provider API secrets. Never invent or hallucinate company registration or legal entity details.
- **Separately Approved Plan & Activation Gate:** Implementation requires a separately submitted and approved engineering plan. The feature must remain inactive against production payment providers until explicit Owner sign-off is granted.

---

## 16. Operations

- Operational monitoring: AI error rates, webhook delivery failures, overdue tickets, malware scan triggers, cost burn rate.
- **Scheduler Resolution**: Implement dedicated external cron runner or Supabase scheduled functions for retention, SLA alerts, and cleanup.
- Accessibility audits: WCAG compliance for chat widget and Telegram assets.
- Mobile performance: verification on low-end hardware and mobile browsers.
- Weekly conversation quality audits during initial deployment month.

---

## 17. Phased Roadmap

| Phase | Description | Gate / Milestone |
| :-: | :--- | :--- |
| **0** | **Baseline Freeze & Blocker Resolution**: Freeze branch, commit, migrations, env vars, existing support. Resolve Blockers 1–6. | Baseline recorded |
| **1** | **Security Foundation**: Implement Levels 1, 3, 4, 5 basics; Level 2 upload defense; kill switches; monitoring. | Security tests pass |
| **2** | **AI Gateway & Model Validation**: Multi-provider AI Gateway (`src/lib/ai/gateway.ts`), Fowler circuit breaker (`src/lib/ai/circuitBreaker.ts`), token quota & monthly spending controls (`src/lib/ai/usageLedger.ts`), additive schema migration (`supabase/migrations/20261122120000_phase2_ai_usage_ledger.sql`), 220-case automated benchmark suite (`test/fixtures/ai/docunexa-task-benchmark-220.json`), and evaluation runner (`scripts/evaluate-model-220.ts`). 130 offline parser cases reconciled: 69 PASS, 61 DEFERRED, 0 FAIL. Live external evaluation reported honestly as BLOCKED (zero API keys loaded in offline test env). | Benchmark passed; Gateway & controls verified (PASS WITH LIMITATIONS) |
| **3** | **Shared Ticket Backend & Dashboard**: Unified schema integration, agent dashboard. | Tickets & replies work |
| **4** | **Website AI Support Chat**: Embed chat widget on ticket backend with human escalation. | Chat & escalation pass |
| **5** | **PDF Unit Cutter AI Pilot**: Natural-language cutting plan flow with validation preview. | Validation & preview pass |
| **6** | **Telegram Bot Integration**: `@docunexa_bot` on unified backend with deduplication. Hardened webhook with timing-safe comparison (`crypto.timingSafeEqual`) and 64 KB payload boundary (`readBoundedJson`), unified complaints into canonical `support_tickets` (`channel = 'telegram'`), and bidirectional human reply delivery from web dashboard via durable `telegram_outbox`. Offline test suite passed 17/17 (100%). | Hardened, synchronized & verified (PASS) |
| **7** | **Tool Suite Intelligence & Remediation**: AI across tools (staged by groups): Group 1 (Split PDF, Extract Pages) CLOSED; Group 2 (10 weak tools remediated, Redact PDF hidden, Edit PDF renamed to Text Annotation Stamp (Beta), language tiers recorded) ACCEPTED; Group 3 (Merge PDF, Organize PDF AI assistance) CLOSED (Limitation: Real browser process NOT VERIFIED); Group 4 (Remove Pages, Rotate PDF AI assistance) CLOSED (Limitation: Real browser process NOT VERIFIED); Group 5 (Add Page Numbers, Add Watermark AI assistance) CLOSED (Limitation: Real browser process NOT VERIFIED); Group 6 (Crop PDF, Compress PDF AI assistance) CLOSED (Limitation: Real browser process NOT VERIFIED); Group 7 (JPG to PDF, PDF to JPG AI assistance) CLOSED (Limitation: Real browser process NOT VERIFIED); Group 8 (PDF to Word, PDF to Excel AI assistance) CLOSED (Limitation: Real browser process NOT VERIFIED); Group 9 (PDF to PowerPoint, Scan to PDF AI assistance) CLOSED (Limitation: Real browser process NOT VERIFIED; server pre-flight route optimization deferred). Product Owner approved Option A: Group 10 intentionally not implemented. Phase 7 formally concluded at Group 9 with 16 core tools modernized. Remaining candidate tools deferred or excluded: protect-pdf and unlock-pdf (permanently excluded due to password leakage risk), pdf-forms (excluded due to PII leakage risk), compare-pdf (excluded due to document content leakage risk), html-to-pdf (deferred due to unpaginated raw HTML text and low utility), sign-pdf (deferred as tactile visual placement on canvas preview is preferred). pdf-to-markdown remains assigned to Level 3 Document Intelligence. | COMPLETE — CLOSED AT GROUP 9 (PASS WITH LIMITATIONS) |
| **8** | **Full Security, Privacy, Legal, Transparency, Accessibility & Official Payment Receipts Audit (Owner-Approved Requirements)**: Comprehensive audit covering privacy policy & data minimization; 3rd-party SDK audit; user deletion workflow; Terms of Service, Refund & Cookie policies; verified business identity & pricing; cookie consent banner & pre-consent blocking; WCAG accessibility (alt text, contrast, keyboard nav, accessibility statement); IP asset license verification; penetration testing & incident drill; and official payment confirmation receipts with cryptographic signing, QR verification, lifecycle synchronization (refund/void), dual delivery, and payment webhook integrity. Staged execution: **Group 1 (Legal Policies, Pricing Harmonization & Canonical Route Consolidation) FORMALLY CLOSED (PASS)**. **Group 2 (Cookie Consent & Pre-Consent Tracking Protection) FORMALLY CLOSED (PASS WITH LIMITATIONS)** — dedicated `CONSENT_SIGNING_SECRET`, SHA-256 `consent_tokens` revocation ledger, transactional `replace_consent_token_atomic` RPC concurrency & `HTTP 409` stale conflict guard, and `34/34` unit/handler tests. **Group 3 (Account Deletion & Privacy Rights) FORMALLY CLOSED (PASS WITH LIMITATIONS)** — server-verified password + TOTP/AAL2 MFA, durable zero-PII `cleanup_manifest`, ordered support/Telegram/AI/payment/legal cleanup, `ON DELETE SET NULL` manifest recovery, `manual_review_required` guard, verified `@supabase/auth-js` JWT/deleteUser session revocation, `97/97` staging integration checks on `geohojaknkovgecxgroa` (`32/32` migrations, baseline restored), and `25/25` unit tests. **Groups 4 & 5 (WCAG 2.1 AA Accessibility + Third-Party SDK, Dependency Privacy & Asset Licensing): OPEN — NOT READY (OWNER DECISIONS REQUIRED)** (see `DOCUNEXA_2.0_PHASE_8_GROUPS_4_5_FINAL_CLOSEOUT_READINESS_CHECKPOINT.md`). **Group 6 (Payment Receipts & Authenticity): DEVELOPMENT IMPLEMENTED — PENDING INDEPENDENT RE-AUDIT (PRODUCTION DISABLED)** — additive migrations `20261125000000_phase8_payment_receipts.sql`, `20261125010000_phase8_receipt_issuance_and_outbox_worker.sql` & `20261125020000_phase8_atomic_receipt_outbox_and_reconciliation.sql` (not applied), transactional `enqueue_receipt_issuance_job_tx` inside `confirm_payment_order` & `admin_approve_payment_atomic`, bounded `reconcile_missing_receipt_issuance_jobs` sweep, isolated `/api/cron/receipts` + Hobby-compatible `vercel.json` schedule, dedicated `Ed25519` canonical record signing + `@signpdf`/`node-forge` PKCS#7 PDF signing, private storage adapter, `/verify-receipt` zero-PII QR verification, IDOR-protected `/api/account/receipts` & download, `AccountView.tsx` receipt history UI, `THIRD_PARTY_NOTICES.md` updated, fail-closed defaults (`DOCUNEXA_RECEIPT_ISSUANCE_ENABLED=false`, `DOCUNEXA_RECEIPT_EMAIL_ENABLED=false`, empty allowlist), and synthetic + PGlite concurrency test suites (`test/phase8-group6-payment-receipts.test.ts`, `test/phase8-group6-atomic-recovery-and-cron.test.ts`). See `DOCUNEXA_2.0_PHASE_8_GROUP_6_CRITICAL_REMEDIATION_ROUND_2_REPORT.md`. | Groups 1–3 CLOSED; Groups 4–5 OPEN; Group 6 dev-implemented, pending re-audit (prod disabled) |
| **9** | **Full Staging Regression**: End-to-end rehearsal across 34 tools, accounts, payments, receipts, AI, and recovery (`52/52` offline suites, `97/97` staging DB integration, `30/30` + `13/13` Group 6 suites, live Playwright acceptance, `typecheck`, `lint`, staging `next build`). | COMPLETE — STAGING REGRESSION PASSED WITH DOCUMENTED LIMITATIONS |
| **10** | **Final Production Migration Safety Review**: Comprehensive safety gate across 35 additive migrations, security, `0` `npm audit` vulnerabilities, operational readiness, and owner-accepted Group 4/5 deferrals (`DOCUNEXA_2.0_PHASE_10_FINAL_PRODUCTION_MIGRATION_SAFETY_REVIEW.md`). | COMPLETE — READY WITH OWNER-ACCEPTED CONDITIONS |

---

## 18. Testing Plan

- **Document Tools**: Functional tests for all 34 tools; difficult-file suite; low-memory mobile verification.
- **AI Engine**: DocuNexa task benchmark; failure/timeout fallback tests; AI-off operational test.
- **Upload Security**: EICAR file, renamed executables, PDF with active scripts, zip bombs, oversized payloads.
- **Application Security**: Vulnerability scanning, dependency audit, access control verification, SSRF blocking.
- **Prompt Injection**: Adversarial prompt payloads, data exfiltration attempts, system instruction override tests.
- **Isolation**: Tenant data segregation, agent permission boundary tests.
- **Telegram**: Update ID deduplication, invalid secret rejection, high-volume stress, long message chunking.
- **Support**: End-to-end ticket lifecycle, SLA warning alerts, cross-channel reply delivery.
- **Recovery**: Backup restoration drills, rollback execution, kill switch actuation.
- **Cost**: Token quota enforcement and automatic spend limit shutoff.
- **Payment Receipts & Cryptographic Verification**: Signature validation, alteration detection, QR-code lookup, lifecycle state sync (refund/void), idempotency, webhook signature verification, credential sanitization.

---

## 19. Release Acceptance Checklist

### AI and Tools
- [ ] Model passes DocuNexa benchmark; fallback model configured and tested.
- [ ] PDF Unit Cutter validates natural-language instructions and page numbers.
- [ ] All 34 tools pass functional verification, or are labeled Beta or hidden.
- [ ] AI outages never impair client-side PDF tool execution.
- [ ] Zero document contents leave the browser without explicit disclosure and consent.

### Payment Receipts & Authenticity
- [ ] Payment confirmation PDF generated automatically on verified settlement.
- [ ] Tamper-evident cryptographic signature verified; document alterations detectable.
- [ ] Authoritative verification page validates receipt against server-side database.
- [ ] QR code resolves directly to official receipt verification page.
- [ ] Receipts delivered via email and accessible in user profile under Billing & Payments.
- [ ] Lifecycle status transitions (refunded, reversed, void) accurately reflected.
- [ ] Zero payment secrets (CVV, full PAN, credentials) exposed.
- [ ] Idempotency prevents duplicate receipts; webhook signatures enforced.
- [ ] No production payment activation without explicit authorization.

### Security (Five Levels)
- [ ] Level 1: WAF, rate limits, bot protection, and security headers verified.
- [ ] Level 2: Upload security tests pass; malware scanning active; sandboxed converters.
- [ ] Level 3: Zero critical application vulnerabilities; SSRF and prompt injection neutralized.
- [ ] Level 4: RLS default-deny and role isolation verified; deletion pipeline operational.
- [ ] Level 5: Monitoring alerts active; kill switches verified; incident plan written; `security.txt` published.
- [ ] Zero API keys or secrets in client-side bundles.

### Support
- [ ] Assistant answers strictly from approved documentation; provides "I don't know" fallback.
- [ ] Human escalation accessible at any point; ticket histories preserved.
- [ ] 24-hour first contact SLA tracked; staffing roster documented.
- [ ] Agent replies successfully delivered across originating channels.

### Telegram
- [ ] Branded welcome assets and help information verified.
- [ ] Bug reports, complaints, and billing inquiries generate structured tickets.
- [ ] Idempotency verified: zero duplicate tickets on retried updates; zero cross-user data leaks.

### Release Readiness
- [ ] Pricing model and official support contacts harmonized across all public text.
- [ ] Maintenance scheduler operational or approved alternative active.
- [ ] Staging migrations pass with verified rollback strategies.
- [ ] Production environment variables audited.
- [ ] Backup and disaster recovery verification current.
- [ ] **Final Production Migration Safety Review passed.**

---

## 20. Decisions Needed from the Owner

1. **Pricing Model**: Free platform with advertising, plus optional Ad-Free / Pro subscriptions (Weekly $1, Monthly $3, Yearly $27), while grandfathering past $2 purchasers?
2. **Official Support Contacts**: Confirm official email (`support@docunexa.pro.et` or `docunexa.security@gmail.com`) and Telegram handle (`@docunexa_bot`).
3. **Payment Methods**: Keep existing Bybit crypto settlement (Aptos, Tron, Polygon USDC) or integrate local payment processors (e.g. Telebirr, Chapa)?
4. **Support Staffing & SLA**: Support agent assignments and confirmed realistic first-response target.
5. **Launch Languages**: **APPROVED (Phase 7)**: English is primary; Amharic is Beta; Afaan Oromo and Tigrinya are experimental without certified claims.
6. **Fallback AI Model**: Designated backup LLM provider/model if NVIDIA Nemotron is unavailable.
7. **Maintenance Scheduler**: Preferred production scheduling mechanism (External cron runner with `CRON_SECRET`, Supabase `pg_cron`, or Vercel Pro upgrade)?
8. **Weak Tool Triage**: **APPROVED (Phase 7)**: Redact PDF kept hidden until independent security audit; Edit PDF renamed to Text Annotation Stamp (Beta); Repair, OCR, PDF/A, and Office converters labeled Beta with explicit disclaimers.
9. **Infrastructure Security Budget**: Budget allocation for external WAF, commercial malware scanning API, and third-party penetration testing.
10. **Phase 8 Scope & Requirements**: **APPROVED (Owner-Approved Requirements)**: Phase 8 scope formalized to encompass Privacy and data protection (accurate policy, data minimization, third-party SDK audit, user deletion process, clear consent disclosures), Legal & business transparency (Terms of Service, Refund policy, Cookie policy, verified business identity, honest pricing, zero unsupported claims, no dark patterns), Cookies & communications (cookie consent banner, tracking categorization, pre-consent blocking, unsubscribe links), Accessibility (meaningful alt text, color contrast, keyboard nav, accessibility statement), and Intellectual property (font/asset licensing, attribution). Strict implementation rules enforce no invented business/legal data, no unverified compliance claims, and no silent record deletion. Phase 8 planning/execution remains gated pending explicit separate authorization.
11. **Official Payment Receipts & Authenticity Verification**: **APPROVED (Owner-Approved Requirement)**: Mandate official payment confirmation PDFs for every successfully completed payment with cryptographic digital signing, unique receipt numbers, QR verification codes, authoritative server-side record verification, lifecycle status updates (refund/void), dual delivery (email + Billing & Payments profile), webhook signature validation, idempotency, zero payment secret leakage, and prohibition of invented legal/business data. Feature requires a separately approved implementation plan and must not be activated against production payment providers without explicit authorization.
