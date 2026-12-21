import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPageLayout } from '@/components/legal/LegalPageLayout';
import { ShieldCheck, Lock, CheckCircle2, EyeOff, ServerOff, Cookie, Megaphone } from 'lucide-react';
import { ALL_TOOLS } from '@/config/tools';

export const metadata: Metadata = {
  title: 'Privacy Policy — DocuNexa',
  description:
    'Learn how DocuNexa handles browser-local document processing, account and payment data, usage checks, support communications, analytics, cookies, and consented advertising.',
  alternates: {
    canonical: 'https://docunexa.pro.et/privacy-policy',
  },
};

const TOC = [
  { id: 'introduction', title: '1. Introduction & Philosophy' },
  { id: 'zero-uploads', title: '2. Browser-Local Processing for Supported Workflows' },
  { id: 'data-collected', title: '3. Information We Collect' },
  { id: 'uploaded-files', title: '4. Handling of Uploaded PDF Files' },
  { id: 'analytics', title: '5. Privacy-Preserving Analytics' },
  { id: 'cookies', title: '6. Cookies & Local Browser Storage' },
  { id: 'payments', title: '7. Payment Data & Transaction Records' },
  { id: 'email-support', title: '8. Email & Support Communications' },
  { id: 'third-parties', title: '9. Third-Party Service Providers' },
  { id: 'retention-deletion', title: '10. Data Retention & Account Deletion' },
  { id: 'security-measures', title: '11. Technical & Organizational Security' },
  { id: 'international-transfers', title: '12. International Data Transfers' },
  { id: 'gdpr-rights', title: '13. European GDPR & UK GDPR Rights' },
  { id: 'california-rights', title: '14. California Privacy Rights (CCPA / CPRA)' },
  { id: 'children', title: '15. Children’s Privacy (COPPA & Global Standards)' },
  { id: 'breach-notification', title: '16. Security Incidents & Breach Notification' },
  { id: 'updates', title: '17. Changes to this Privacy Policy' },
  { id: 'contact', title: '18. Data Protection Officer & Contact' },
];

export default function PrivacyPolicyPage() {
  const publicToolCount = ALL_TOOLS.filter((tool) => !tool.isHidden && tool.status !== 'hidden').length;
  const lastUpdated = 'December 20, 2026';
  const version = '2026.12-rev1';

  return (
    <LegalPageLayout
      title="Privacy Policy"
      subtitle="Disclosure of browser-local document workflows, account and payment records, support data, analytics, cookies, advertising, and international rights."
      badge="Privacy & Trust"
      badgeIcon={ShieldCheck}
      lastUpdated={lastUpdated}
      version={version}
      canonicalPath="/privacy-policy"
      toc={TOC}
    >
      {/* 1. Introduction & Philosophy */}
      <section id="introduction" className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          1. Introduction & Privacy Philosophy
        </h2>
        <p>
          DocuNexa (&quot;DocuNexa&quot;, &quot;we&quot;, &quot;us&quot;, or &quot;our&quot;) provides browser-based PDF and document tools. Many supported document transformations run locally in the browser, while account authentication, entitlements, daily-usage accounting, payments, support, analytics, and consented advertising use separate service infrastructure. We aim to collect and retain only the information needed for these operations.
        </p>
        <p>
          This Privacy Policy explains the specific types of data collected when you visit{' '}
          <a href="https://docunexa.pro.et" className="text-brand hover:underline">
            https://docunexa.pro.et
          </a>, how optional account information is stored, and how your privacy is protected under global frameworks including the EU General Data Protection Regulation (GDPR), the UK GDPR, and the California Consumer Privacy Act (CCPA/CPRA).
        </p>
      </section>

      {/* 2. Browser-local processing for supported workflows */}
      <section id="zero-uploads" className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          2. Browser-Local Processing for Supported Workflows
        </h2>
        <div className="p-5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs sm:text-sm text-emerald-950 dark:text-emerald-100 space-y-3">
          <div className="flex items-center gap-2 font-bold text-emerald-700 dark:text-emerald-300">
            <ServerOff size={18} className="shrink-0" />
            <span>Document processing stays in the browser where the tool specifies a local workflow</span>
          </div>
          <p className="leading-relaxed">
            For supported browser-local workflows such as page organization, splitting, merging, conversion, and editing, the selected document is processed in the browser using JavaScript, WebAssembly, and browser workers. The document bytes are not intentionally uploaded to DocuNexa for those local transformations.
          </p>
          <p className="leading-relaxed">
            This is not a claim that the entire website is offline or that no network requests occur. Sign-in, entitlement checks, daily-usage accounting, payments, support, analytics, public fonts, and first-use OCR language-model downloads may communicate with DocuNexa or named service providers. Advertising scripts are ordinary page scripts rather than sandboxed iframes and may receive standard request metadata and browser/device signals according to the visitor&apos;s consent and account settings. Review the relevant provider disclosures before processing highly sensitive files.
          </p>
        </div>
      </section>

      {/* 3. Information We Collect */}
      <section id="data-collected" className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          3. Information We Collect
        </h2>
        <p>
          We process information needed to operate the website, manage optional user accounts and entitlements, account for daily tool usage, process payments, respond to support requests, maintain security, and deliver consented advertising:
        </p>
        <ul className="list-disc pl-5 space-y-2 text-xs sm:text-sm text-muted">
          <li>
            <strong>Optional Account Credentials:</strong> If you register an account (e.g. to purchase the Ad-Free upgrade), we collect your email address and an encrypted password hash managed securely via Supabase Auth. We never see or store plaintext passwords.
          </li>
          <li>
            <strong>Account Profile:</strong> Your account identifier (UUID), plan status (<code>free</code> or <code>ad_free</code>), creation timestamp, and policy acceptance records (terms version and timestamp).
          </li>
          <li>
            <strong>Payment Records:</strong> Unique order identifiers, designated USDT amount, target blockchain network (Polygon or Aptos), transaction hash, and on-chain confirmation timestamps. We do NOT collect credit card numbers, bank account numbers, or wallet private keys.
          </li>
          <li>
            <strong>Support Communications:</strong> Inquiries submitted via our contact form or support center, including your name, email address, category, and message text.
          </li>
          <li>
            <strong>Technical Log Data:</strong> Ephemeral HTTP server logs generated by our hosting provider (Vercel) containing standard request headers, browser user-agent, and coarse IP routing details used solely for DDoS prevention and network security.
          </li>
        </ul>
      </section>

      {/* 4. Handling of Uploaded PDF Files & Data Movement Taxonomy */}
      <section id="uploaded-files" className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          4. Handling of Uploaded PDF Files &amp; Technical Data Movement Taxonomy
        </h2>
        <p className="text-xs sm:text-sm text-muted leading-relaxed">
          DocuNexa currently publishes {publicToolCount} public PDF and document tool pages. The categories below describe the main document-processing and network data flows; they are not a promise that every page script or account feature is offline:
        </p>
        <div className="space-y-3 text-xs sm:text-sm">
          <div className="p-4 rounded-md bg-surface border border-border space-y-1.5">
            <h3 className="font-bold text-ink flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Category A: Browser-Local Document-Processing Workflows
            </h3>
            <p className="text-muted leading-relaxed">
              Examples include PDF Unit Cutter, Split PDF, Merge PDF, page organization, supported conversions, compression, editing, protection, signing, and comparison workflows. For these browser-local operations, selected files are processed in browser memory rather than uploaded to DocuNexa for the transformation. Tool availability, output behavior, format support, and page/file caps vary; consult the individual tool page. Account, entitlement, and quota requests are separate network operations.
            </p>
          </div>

          <div className="p-4 rounded-md bg-surface border border-border space-y-1.5">
            <h3 className="font-bold text-ink flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-blue-500" />
              Category B: Local WebAssembly with Public Static Model Download (1 Tool: OCR PDF - Beta)
            </h3>
            <p className="text-muted leading-relaxed">
              Optical Character Recognition runs locally in a browser Web Worker via Tesseract.js WebAssembly. On first use, the engine downloads public, open-source language dictionary weights (<code>.traineddata.gz</code>) from the public jsDelivr CDN repository into local browser cache. <strong>Crucial Distinction:</strong> This is an inbound download of public static model files. <strong>ZERO user document bytes, canvas pixels, or recognized transcript text are transmitted to jsDelivr or any third-party server.</strong>
            </p>
          </div>

          <div className="p-4 rounded-md bg-surface border border-border space-y-1.5">
            <h3 className="font-bold text-ink flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-purple-500" />
              Category C: Natural-Language AI Tool Instruction Assistance (16 Modernized Core Tools)
            </h3>
            <p className="text-muted leading-relaxed">
              Sixteen high-volume tools (Split, Extract, Merge, Organize, Remove, Rotate, Add Page Numbers, Watermark, Crop, Compress, JPG to PDF, PDF to JPG, PDF to Word, PDF to Excel, PDF to PowerPoint, and Scan to PDF) feature an optional natural-language instruction bar.
            </p>
            <ul className="list-disc pl-5 space-y-1 text-muted text-xs">
              <li><strong>Local deterministic evaluation:</strong> Supported simple instructions (e.g. &quot;extract pages 1-5&quot; or &quot;rotate landscape pages 90 degrees&quot;) are parsed in the browser with a local pattern matcher. More complex requests may use the optional remote planning path only when its separate feature flags and provider checks allow it.</li>
              <li><strong>Payload Minimization Invariant:</strong> When remote planning is invoked, the request contains the tool identifier and user instruction plus only bounded structural metadata required for that operation, such as <code>&#123; toolId, instruction, totalPages &#125;</code>, <code>imageCount</code>, anonymous file indices, merge-file counts, per-file page counts, and per-file byte sizes. It does not contain source filenames or document content.</li>
              <li><strong>Zero document-content transmission in Category C:</strong> For these instruction-assistance flows, ZERO document bytes, ZERO extracted text characters, ZERO table cell data, ZERO presentation slide notes, ZERO camera frames, and ZERO source filenames are sent to the AI planning provider.</li>
              <li><strong>Provider retention:</strong> Requests sent to an external provider are subject to that provider’s applicable privacy and retention terms. DocuNexa does not guarantee zero retention by an upstream provider. Do not include sensitive personal information or confidential content in AI instructions.</li>
              <li><strong>Conditional provider processing:</strong> If a non-production tool-planning feature is explicitly enabled and a provider passes its safety checks, the user&apos;s natural-language instruction and minimum structural metadata may be sent to the configured AI provider. The NVIDIA API Catalog trial endpoint is restricted to synthetic evaluation content and rejects real customer instructions, Telegram chat text, and personal data. Vercel Production AI is hard-disabled; customer traffic requires an approved commercial endpoint and a separate commercial agreement. Telegram AI is separately disabled by default.</li>
              <li><strong>Separate website support rewrite:</strong> The optional support rewrite route, when its own feature flag and provider credentials are configured outside Production, sends only a verified knowledge-base answer and a fixed rewrite instruction to its configured provider. It does not forward the visitor&apos;s original question or conversation history. Without provider credentials it falls back to the offline guide and human support.</li>
              <li><strong>Legacy redaction feature:</strong> Redact PDF has been removed from public navigation pending independent security verification. It is not a certified or forensic redaction tool. The separate Secure PDF Redaction beta is a different experimental feature and must not be treated as a certified legal or forensic redaction service.</li>
            </ul>
          </div>

          <div className="p-4 rounded-md bg-surface border border-border space-y-1.5">
            <h3 className="font-bold text-ink flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-brand text-brand-fg" />
              Category D: Local Heuristic Intelligence Tools (Document Summarizer &amp; Translate PDF)
            </h3>
            <p className="text-muted leading-relaxed">
              Our Document Summarizer and Translate PDF tools operate using 100% deterministic, rule-based heuristics and local dictionary lookup directly in browser memory. <strong>They do NOT transmit document files, extracted text, or prompts to external Large Language Models (LLMs) or third-party cloud AI APIs (such as OpenAI, Anthropic, or Google Gemini).</strong>
            </p>
          </div>

          <div className="p-4 rounded-md bg-surface border border-border space-y-1.5">
            <h3 className="font-bold text-ink flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-slate-400" />
              Category E: Server-Side File Storage &amp; Transmission (Zero Tools)
            </h3>
            <p className="text-muted leading-relaxed">
              The standard browser-local document workflows described above do not use a DocuNexa cloud document-storage bucket to retain source files. This does not mean DocuNexa stores no user information: account profiles, entitlement records, payment/order metadata, support messages, and security or operational logs are processed or retained as described in the other sections of this policy. Do not include confidential document contents in support tickets or chat messages.
            </p>
          </div>
        </div>
      </section>

      {/* 5. Privacy-Preserving Analytics */}
      <section id="analytics" className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          5. Privacy-Preserving Analytics Architecture
        </h2>
        <p>
          DocuNexa operates a first-party, privacy-preserving analytics tracker designed to monitor page views and tool popularity without profiling individuals:
        </p>
        <ul className="list-disc pl-5 space-y-2 text-xs sm:text-sm text-muted">
          <li>
            <strong>Cryptographic Visitor Salt:</strong> Visitor hashes are generated using HMAC-SHA256 combining a server-only salt (<code>ANALYTICS_SALT</code>), the daily date, the user-agent, and the client IP address.
          </li>
          <li>
            <strong>No Raw IP Storage:</strong> Raw IP addresses are NEVER written to our database. Hashes rotate automatically every 24 hours, preventing cross-day behavioral tracking or user profiling.
          </li>
          <li>
            <strong>Coarse Country Code:</strong> We record a high-level 2-letter country code (derived from Vercel edge headers) to gauge global tool traffic without identifying physical cities or coordinates.
          </li>
        </ul>
      </section>

      {/* 6. Cookies & Local Browser Storage */}
      <section id="cookies" className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          6. Cookies & Local Browser Storage
        </h2>
        <p>
          Our use of cookies is detailed in our companion <Link href="/cookie-policy" className="text-brand hover:underline">Cookie Policy</Link>:
        </p>
        <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-muted">
          <li><strong>Essential Authentication Cookies:</strong> <code>sb-*-auth-token</code> cookies issued by Supabase Auth to maintain secure authenticated sessions for logged-in users.</li>
          <li><strong>Local Browser Storage:</strong> HTML5 <code>localStorage</code> is used to persist your dark/light theme preference and UI workspace states. No personal trackers are placed in local storage.</li>
          <li><strong>Advertising (Opt-In):</strong> For visitors who affirmatively enable advertising in Cookie Preferences, third-party Monetag scripts may process standard network request metadata, browser/device signals, and ad impression or interaction signals, and may use cookies or similar storage. Advertising tags are designed to remain off before consent and are suppressed for Ad-Free accounts and excluded sensitive routes. See Section 9 and the Cookie Policy for the execution-boundary disclosure.</li>
        </ul>
      </section>

      {/* 7. Payment Data & Transaction Records */}
      <section id="payments" className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          7. Payment Data & Transaction Records
        </h2>
        <p>
          When you purchase a paid plan, payment verification occurs using the supported Polygon PoS or Aptos Mainnet USDT rails shown at checkout. Planned or disabled networks are not supported for payment:
        </p>
        <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-muted">
          <li><strong>Public Blockchain Immutability:</strong> On-chain cryptocurrency payments are recorded on public decentralized distributed ledgers. Originating wallet addresses, transaction hashes (TXIDs), block timestamps, and transfer amounts are permanently inscribed onto public blockchains. These public network records cannot be modified, erased, or reversed by DocuNexa or any party.</li>
          <li><strong>Internal Order Verification:</strong> DocuNexa records order metadata (order ID, plan, currency, amount, and transaction hash) in our secure database to verify receipt and activate ad-free subscriptions.</li>
          <li><strong>Zero Private Key Custody:</strong> We never request, access, or store your private keys, seed phrases, or external wallet credentials.</li>
        </ul>
      </section>

      {/* 8. Email & Support Communications */}
      <section id="email-support" className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          8. Email & Support Communications
        </h2>
        <p>
          If you request a password reset or submit a support ticket:
        </p>
        <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-muted">
          <li>Password reset verification tokens are delivered to your registered email address via secure SMTP. Tokens expire automatically after 15 minutes.</li>
          <li>Support tickets submitted through our web portal (<code>/support</code>) or via our official Telegram bot (<code>@docunexa_bot</code>) are recorded in our secure database to resolve technical issues, bug reports, and payment exception inquiries. Inquiries sent via chat are processed by an automated AI support assistant operating with ephemeral conversational memory. Users are strictly advised not to share passwords, payment card numbers, private keys, or confidential document content in support chats.</li>
          <li>We send transactional notifications only (such as payment receipts, account security alerts, and support responses). We do not operate promotional marketing lists.</li>
        </ul>
      </section>

      {/* 9. Third-Party Service Providers */}
      <section id="third-parties" className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          9. Third-Party Service Providers (Subprocessors)
        </h2>
        <p>
          To maintain high availability and security worldwide, DocuNexa relies on trusted cloud infrastructure partners listed in our{' '}
          <Link href="/subprocessors" className="text-brand hover:underline">
            Subprocessors Directory
          </Link>:
        </p>
        <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-muted">
          <li><strong>Vercel Inc. (USA / Global CDN):</strong> Serverless application hosting, edge SSL termination, and static asset distribution.</li>
          <li><strong>Supabase Inc. (USA / AWS EU/US):</strong> Managed PostgreSQL database, authentication, and Row Level Security (RLS).</li>
          <li><strong>Bybit Fintech Ltd:</strong> Read-only server-to-server V5 API queries to verify Polygon PoS USDT deposits.</li>
          <li><strong>Aptos Labs:</strong> Public decentralized indexer GraphQL queries to verify Aptos Mainnet USDT transfers.</li>
          <li><strong>Google Workspace / SMTP:</strong> Transactional password recovery and security notification dispatch.</li>
          <li><strong>jsDelivr CDN (ProspectOne SP. Z O.O.):</strong> Open-source public CDN utilized solely for client-side download of static OCR dictionary model weights. Zero document data transmitted.</li>
          <li><strong>Google Fonts (Google LLC):</strong> Static web typography asset delivery. Zero document data transmitted.</li>
          <li><strong>Monetag Advertising Network (scripts served from <code>al5sm.com</code> and <code>quge5.com</code>):</strong> Consent-gated advertising for visitors who opt in on the free plan. The network and its demand partners may receive standard network request metadata, browser/device signals, and ad impression or interaction signals, and may use cookies or similar storage for delivery and fraud prevention. These are ordinary page scripts, not sandboxed iframes; DocuNexa does not claim they are technically isolated from page DOM or application state. Advertising is suppressed before consent, for Ad-Free accounts, and on excluded sensitive routes.</li>
          <li><strong>Hosted document-AI inference status:</strong> Hosted generative AI inference for public document tools is not enabled for use in the current release. Locally implemented instruction parsing, heuristic summarization, and glossary transformations operate in the browser. Any future hosted model provider, data payload, and retention terms must be disclosed before that feature is enabled for users.</li>
        </ul>
      </section>

      {/* 10. Data Retention & Account Deletion */}
      <section id="retention-deletion" className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          10. Data Retention & Account Deletion
        </h2>
        <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-muted">
          <li><strong>Document Files:</strong> 0 seconds. Files are purged immediately from volatile memory when the browser session terminates.</li>
          <li><strong>Analytics Events:</strong> Visitor hashes are unrecoverable after 24 hours due to rotating daily salt hashing. Aggregated anonymous counts are retained for historical traffic graphs.</li>
          <li><strong>Account & Personal Data Deletion:</strong> Retained until you request account deletion. Upon verified deletion, your authentication credentials, user profile row, and active sessions are permanently deleted. Linked support tickets and conversations are unlinked, customer message bodies are redacted, and token usage ledgers are disassociated.</li>
          <li><strong>Statutory Financial Retention (Schedule: UNCONFIRMED):</strong> Payment order records and on-chain transaction metadata are unlinked from your deleted personal identity and retained in an anonymized ledger for legitimate tax, commercial accounting, and anti-fraud audit compliance. The exact applicable statutory retention schedule is currently designated as UNCONFIRMED pending formal legal counsel confirmation.</li>
          <li><strong>Blockchain Immutability Notice:</strong> Historical transaction hashes and deposit records on public blockchains cannot be deleted or altered from decentralized distributed ledgers upon account deletion.</li>
        </ul>
      </section>

      {/* 11. Technical & Organizational Security */}
      <section id="security-measures" className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          11. Technical & Organizational Security Measures
        </h2>
        <p>
          We employ multi-layered security controls documented in our{' '}
          <Link href="/security-policy" className="text-brand hover:underline">
            Security Policy
          </Link>:
        </p>
        <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-muted">
          <li>HTTPS enforcement with TLS 1.3 encryption across all public web traffic.</li>
          <li>Strict Content Security Policy (CSP), HTTP Strict Transport Security (HSTS), X-Frame-Options: DENY, and X-Content-Type-Options: nosniff headers.</li>
          <li>Row Level Security (RLS) on all database tables ensuring users can only read their own profile and order data.</li>
          <li>Standard AES-256 and AES-128 client-side PDF encryption engines executing in WebAssembly.</li>
          <li>Filtration of dangerous binary magic bytes and automatic sanitization of output filenames to protect against path traversal attacks.</li>
        </ul>
      </section>

      {/* 12. International Data Transfers */}
      <section id="international-transfers" className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          12. International Data Transfers
        </h2>
        <p>
          DocuNexa operates globally. Where optional account information or technical logs are processed by our cloud infrastructure providers
          in the United States or other jurisdictions, transfers are safeguarded under Standard Contractual Clauses (SCCs) and robust data processing agreements.
        </p>
      </section>

      {/* 13. European GDPR & UK GDPR Rights */}
      <section id="gdpr-rights" className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          13. European Union (GDPR) & United Kingdom Privacy Rights
        </h2>
        <p>
          If you reside in the European Economic Area (EEA) or the United Kingdom, you have comprehensive statutory rights under the GDPR:
        </p>
        <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-muted">
          <li><strong>Right of Access (Art. 15 GDPR):</strong> Request a copy of your personal data stored in our systems.</li>
          <li><strong>Right to Rectification (Art. 16 GDPR):</strong> Request correction of inaccurate or incomplete personal records.</li>
          <li><strong>Right to Erasure / &quot;Right to be Forgotten&quot; (Art. 17 GDPR):</strong> Request permanent deletion of your account and personal data.</li>
          <li><strong>Right to Restriction of Processing (Art. 18 GDPR):</strong> Request restriction of processing under certain legal conditions.</li>
          <li><strong>Right to Data Portability (Art. 20 GDPR):</strong> Receive your personal data in a structured, machine-readable JSON format.</li>
          <li><strong>Right to Object (Art. 21 GDPR):</strong> Object to processing based on legitimate interests.</li>
          <li><strong>Right to Lodge a Complaint:</strong> File a grievance with your national data protection supervisory authority.</li>
        </ul>
        <p className="text-xs text-muted">
          To exercise any of these rights, email your request to <a href="mailto:docunexa.security@gmail.com" className="text-brand hover:underline">docunexa.security@gmail.com</a>. We respond to all verified requests within thirty (30) days without charge. <em>Disclaimer: DocuNexa respects international data protection principles and provides accessible rights fulfillment; we do not claim independent third-party statutory compliance certifications.</em>
        </p>
      </section>

      {/* 14. California Privacy Rights (CCPA / CPRA) */}
      <section id="california-rights" className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          14. California Privacy Rights (CCPA / CPRA)
        </h2>
        <p>
          For residents of California under the California Consumer Privacy Act (CCPA) and California Privacy Rights Act (CPRA):
        </p>
        <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-muted">
          <li><strong>We Do Not Sell Personal Information:</strong> DocuNexa does not sell, rent, or trade your personal information or document contents to third parties for monetary or commercial consideration.</li>
          <li><strong>Right to Know & Delete:</strong> You have the right to request disclosure of categories of personal information collected and to request deletion of personal information.</li>
          <li><strong>Non-Discrimination:</strong> We will never discriminate against you (by denying services, charging different rates, or altering quality) for exercising your California privacy rights.</li>
        </ul>
      </section>

      {/* 15. Children’s Privacy */}
      <section id="children" className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          15. Children&apos;s Privacy (COPPA & Global Safeguards)
        </h2>
        <p>
          DocuNexa is not directed to children under 13 years of age (or under 16 in certain jurisdictions).
          We do not knowingly collect personal information from children. If we discover that an account has been registered by a child
          without verified parental consent, we will promptly delete the associated records.
        </p>
      </section>

      {/* 16. Security Incidents & Breach Notification */}
      <section id="breach-notification" className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          16. Security Incidents & Breach Notification
        </h2>
        <p>
          A security incident affecting DocuNexa account or payment services is not expected to expose document files that remained in browser-local workflows and were never sent to those services. This statement does not cover files stored or transmitted by a user to another service, browser extensions, compromised devices, third-party page scripts, or other external providers.
          In the event of an incident affecting account credentials or payment metadata, DocuNexa will notify affected users and relevant regulatory authorities within 72 hours of verification, in full accordance with applicable law.
        </p>
      </section>

      {/* 17. Changes to this Privacy Policy */}
      <section id="updates" className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          17. Changes to this Privacy Policy
        </h2>
        <p>
          We may update this Privacy Policy periodically to reflect enhancements to our tool suite, regulatory evolutions, or operational adjustments.
          The current version and effective date are clearly posted at the top of this document. Continued use of DocuNexa constitutes acknowledgment of the updated policy.
        </p>
      </section>

      {/* 18. Contact & Privacy Inquiries */}
      <section id="contact" className="space-y-4 pt-4 border-t border-border">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          18. Data Protection Officer & Privacy Inquiries
        </h2>
        <p>
          For privacy inquiries, data subject access requests (DSARs), or compliance questions, please contact our designated privacy team:
        </p>
        <div className="p-5 rounded-md bg-surface border border-border space-y-1.5 text-xs sm:text-sm font-mono text-ink">
          <p><strong>Privacy Office:</strong> <a href="mailto:docunexa.security@gmail.com" className="text-brand hover:underline">docunexa.security@gmail.com</a></p>
          <p><strong>Subject Tag:</strong> [Privacy Request / Data Rights]</p>
          <p><strong>Platform:</strong> DocuNexa (https://docunexa.pro.et)</p>
          <p><strong>Operator:</strong> DocuNexa Project Maintainers &amp; Contributors</p>
          <p className="text-muted text-[11px] font-sans pt-1">
            <em>Notice: Formal corporate registration details and physical business address are awaiting final Product Owner confirmation and will be published upon formal registration.</em>
          </p>
        </div>
      </section>
    </LegalPageLayout>
  );
}

