import { ALL_TOOLS, TOOL_CATEGORIES } from '@/config/tools';
import { SEO_TOOL_RECORDS } from '@/config/seoInventory';
import {
  getToolDailyRunLimit,
  getToolWorkloadClass,
  type ToolQuotaTier,
} from '@/lib/tools/toolUsagePolicy';
import { requiresProTestAccess } from '@/lib/tools/featureEntitlements';
import { SUPPORTED_LANGUAGES, SUPPORTED_OCR_LANGUAGES } from '@/lib/multilingual';

export interface ManualChapter {
  id: string;
  title: string;
  intro: string;
  paragraphs?: string[];
  bullets?: string[];
  steps?: string[];
  links?: Array<{ label: string; href: string }>;
}

export interface ManualFaq {
  question: string;
  answer: string;
}

export interface ManualToolEntry {
  slug: string;
  name: string;
  categoryId: string;
  categoryName: string;
  status: 'Available' | 'Beta';
  badge: string;
  inputFormat: string;
  outputFormat: string;
  whatItDoes: string;
  capabilities: string[];
  limitations: string[];
  howToSteps: string[];
  keywords: string[];
  access: string;
  workload: string;
  quotas: Record<ToolQuotaTier, number>;
  canonicalUrl: string;
}

export const MANUAL_REVISION = '2026-12-30';

const OCR_MODEL_NAMES = SUPPORTED_OCR_LANGUAGES.map((code) => SUPPORTED_LANGUAGES[code].name);
const OCR_UNSUPPORTED_LANGUAGE_NOTES = Object.values(SUPPORTED_LANGUAGES)
  .filter((language) => !language.ocrSupported)
  .map((language) => language.name + ' has no official Tesseract OCR model.')
  .join(' ');
const OCR_MODEL_SUMMARY =
  'PDF Unit Cutter offers ' + SUPPORTED_OCR_LANGUAGES.length +
  ' verified Tesseract OCR models: ' + OCR_MODEL_NAMES.join(', ') + '.' +
  (OCR_UNSUPPORTED_LANGUAGE_NOTES ? ' ' + OCR_UNSUPPORTED_LANGUAGE_NOTES : '') +
  ' OCR runs in your browser; first use may download the selected language data.';
const isTranslatePdfPublic = ALL_TOOLS.some(
  (tool) => tool.slug === 'translate-pdf' && !tool.isHidden && tool.status !== 'hidden',
);


export const MANUAL_CHAPTERS: ManualChapter[] = [
  {
    id: 'overview',
    title: '1. About DocuNexa',
    intro: 'DocuNexa is a browser-based workspace for organizing, converting, optimizing, editing, securing, and reviewing PDF and document files.',
    paragraphs: [
      'The manual describes the current public tool registry and the documented behavior of each published tool. Individual tool pages remain the final authority for the current interface, accepted input, access banner, page and file limits, and exact output behavior.',
      'Use a current desktop browser with JavaScript and WebAssembly enabled. No fixed minimum browser version is published in the application configuration. Keep your browser updated and use a Chromium-based browser when you need the optional folder-save workflow; the File System Access API is not available in every browser.',
      'Processing capacity depends on the document, browser, device memory, and the selected tool. There is no single global page limit for every tool. Check the limits displayed on the tool page before starting a large job.',
    ],
    bullets: [
      'The published directory contains ' + ALL_TOOLS.filter((tool) => !tool.isHidden && tool.status !== 'hidden').length + ' public tools across ' + TOOL_CATEGORIES.length + ' categories.',
      'Some tools are labelled Beta and may have narrower format support or known limitations.',
      'PDF Intelligence workspaces are currently restricted to users with an active Pro subscription or administrator access during the beta test period.',
      'A file picker or drag-and-drop action selects a document for the chosen tool; it does not mean every website feature works offline.',
    ],
    links: [
      { label: 'All tools', href: '/tools' },
      { label: 'How DocuNexa works', href: '/how-it-works' },
      { label: 'Security and processing architecture', href: '/security' },
    ],
  },
  {
    id: 'getting-started',
    title: '2. Getting started',
    intro: 'Most document tasks follow the same basic workflow, although individual tools can add extra settings or verification steps.',
    steps: [
      'Open the public tool directory and choose the tool that matches the job. Read its input, output, access, and limitation notes before selecting a file.',
      'Select a supported file using the upload area or drag-and-drop control. For multi-file tools, select the required documents in the order described by that tool.',
      'Configure the available options, such as page ranges, output format, rotation, language, or compression level. Leave defaults unchanged when you are unsure.',
      'Start the operation and allow the browser to finish. Keep the tab open while a long task is running; avoid closing the page or putting the device to sleep during processing.',
      'Review any preview, validation message, extracted rows, detected sections, or result summary. Correct warnings before exporting.',
      'Download the generated file or ZIP bundle. Open the result and confirm that the expected pages and content are present before deleting the original.',
    ],
    bullets: [
      'Keep an unchanged copy of important source documents.',
      'Do not upload a password-protected PDF unless the selected tool supports it and you know the correct password.',
      'A failed or cancelled local operation normally leaves the original source file unchanged; verify the output instead of assuming a partial result is complete.',
      'File-size and page limits vary by tool. The homepage quick-upload area lists a 250 MB ceiling for its supported file types, but individual tools may impose lower limits.',
    ],
    links: [{ label: 'Browse the tool directory', href: '/tools' }],
  },
  {
    id: 'tool-catalogue',
    title: '3. Public tool catalogue',
    intro: 'This catalogue is generated from the application tool registry and the same SEO inventory used by individual tool pages. Search by tool name, purpose, format, or task. The Beta label and access note are taken from the current code-level policy.',
    paragraphs: [
      'The catalogue excludes hidden tools. A tool marked Available is not a promise of unlimited use: per-tool daily allowances, account access settings, browser limits, and the page-specific limitations still apply.',
      'The live tool page shows the current UI and any sign-in or Pro/Admin access gate. Some non-Intelligence tools can be configured to require sign-in; where an access banner appears, follow it rather than relying on this offline reference.',
    ],
  },
  {
    id: 'unit-cutter',
    title: '4. PDF Unit Cutter — textbook chapters and units',
    intro: 'PDF Unit Cutter is designed for textbooks, course packs, and other structured PDFs. It uses bookmarks, table-of-contents entries, and heading patterns to suggest chapter or unit boundaries that you can review before exporting.',
    steps: [
      'Open PDF Unit Cutter and select the source textbook PDF. Confirm that the document opens and that its page count is detected.',
      'Choose Analyze & Detect Units. The tool checks bookmarks, table-of-contents text, and heading structure. If the initial text extraction identifies a scanned or low-text PDF, Unit Cutter automatically starts browser OCR before detecting units; when the document is already marked as scanned, the main action reads Run OCR & Detect Units. Confirm the Document Language before starting. If recognition or boundaries remain uncertain, select another supported language and use Run OCR Recognition to retry.',
      'Review the detected section list, confidence indicators, and page previews. Printed page numbers can differ from PDF page indexes when a document contains a cover or roman-numeral front matter.',
      'Check every start and end page. Use the available controls to rename, move, split, merge, or manually add sections when the suggested boundaries are not correct.',
      'Resolve validation warnings such as overlapping sections, gaps, or duplicate output names. Do not continue until the section list matches the intended chapter boundaries.',
      'Confirm the cut plan and choose Process & Download Units. Save individual PDF sections or the ZIP bundle offered by the workspace.',
      'When you need to resume later, save the project JSON where the tool offers it. A project file stores the cutting plan; keep the original PDF as well.',
      'Open several exported files and verify their first and last pages before sharing or deleting the source.',
    ],
    bullets: [
      OCR_MODEL_SUMMARY,
      'For scanned/image-only PDFs, the first Analyze & Detect Units action automatically routes the document through browser OCR when the initial text scan detects very little selectable text. Use Run OCR Recognition to retry with a different supported language when the result remains unverified.',
      'Non-standard chapter numbering, unusual page labels, or very large files can require manual correction.',
      'Detection provides suggestions, not a guarantee that every textbook heading is a true chapter boundary.',
      'Use Split PDF when you already know the exact page ranges. Use Crop PDF when you need to trim page margins rather than divide the document into chapters.',
    ],
    links: [
      { label: 'Open PDF Unit Cutter', href: '/tools/pdf-unit-cutter' },
      { label: 'Textbook chapter splitting guide', href: '/guides/split-textbook-pdf-into-chapters' },
      { label: 'Scanned PDF OCR guide', href: '/guides/ocr-scanned-pdf-extract-text' },
    ],
  },
  {
    id: 'accounts',
    title: '5. Accounts and sign-in',
    intro: 'An account is needed for account-only workflows, subscription management, and Pro/Admin-only PDF Intelligence access.',
    steps: [
      'Open Sign Up, enter a valid email address, choose a password that meets the form requirements, confirm the password, and accept the Terms of Service and Privacy Policy.',
      'Check the inbox for the eight-character email verification code. Enter the code on the verification screen to confirm the address. A code is valid for 10 minutes; resend is subject to a 60-second cooldown.',
      'After successful server-side verification, use the verified email address and password to sign in. If the code expires, request a new code rather than repeatedly entering the expired one.',
      'Use the password-reset link on the sign-in screen if you cannot access your account. Follow the instructions sent to your registered email address.',
      'Use the account menu to sign out when finished on a shared device. Do not save passwords on public or shared computers.',
      'To request account deletion, sign in and use the account deletion control where available. The server requires an authenticated session. Read the retention exceptions shown when the request completes.',
    ],
    bullets: [
      'An account remains unverified until a valid code is confirmed by the server. Do not assume that an expired code confirms the account or that the signup process is complete.',
      'If a verification email does not arrive, check spam/junk, confirm the address, wait for the resend cooldown, and try once more. Contact Support if delivery continues to fail.',
      'A successful account deletion removes the authentication identity, profile, and active sessions; certain payment records or public blockchain transaction records may be retained or remain immutable as explained in the Privacy Policy.',
      'Never share a verification code, password, session cookie, or password-reset link with support staff or another person.',
    ],
    links: [
      { label: 'Sign up', href: '/signup' },
      { label: 'Sign in', href: '/login' },
      { label: 'Privacy Policy', href: '/privacy-policy' },
      { label: 'Terms of Service', href: '/terms-of-service' },
    ],
  },
  {
    id: 'plans-quotas',
    title: '6. Plans, subscriptions, and daily allowances',
    intro: 'Usage is measured separately for each tool. The following allowances are the current code-level defaults; a tool page or account screen may show a more specific entitlement or a temporary access restriction.',
    paragraphs: [
      'Free usage is ad-supported. Weekly and Monthly plans remove ads and use the Standard quota tier. Weekly Pro and Monthly Pro provide the Pro tier and early access to eligible beta features. PDF Intelligence currently requires an active Pro entitlement or administrator access even if a Standard plan has unused runs. Grandfathered Lifetime Ad-Free accounts receive the Lifetime quota tier; lifetime ad removal does not mean unlimited processing.',
      'The plan catalogue currently lists Free at $0, Weekly at $1/week, Weekly Pro at $2/week, Monthly at $3/month, and Monthly Pro at $6/month. Yearly ($27/year) and Yearly Pro ($54/year) are marked provisional and pending final rate authorization; confirm the current Choose Plan screen before treating either as an available offer. The former standalone Ad-Free purchase is retired; Lifetime Ad-Free is retained only for grandfathered accounts.',
      'The plan catalogue describes manual renewal, not automatic card rebilling. Checkout creates a payment order with a 20-minute validity window. Current checkout methods include Polygon USDT, Aptos USDT, TRON USDT, Polygon USDC, and Bybit UID (USDT); an option may be temporarily unavailable if its receiving configuration is not available. Start checkout first, read the new order instructions, and send only the exact amount, token, and network shown for that order. Do not send funds to an address copied from an old receipt, message, or offline manual.',
    ],
    bullets: [
      'Daily allowances reset at 00:00 UTC. Each tool has its own counter; using one tool does not consume another tool’s allowance.',
      'Light text tools: Free 15, Standard 60, Pro 120, Lifetime 60 runs per tool per day.',
      'Standard PDF tools: Free 5, Standard 25, Pro 60, Lifetime 25 runs per tool per day.',
      'Conversion tools: Free 3, Standard 15, Pro 30, Lifetime 15 runs per tool per day.',
      'Resource-intensive tools: Free 1, Standard 8, Pro 15, Lifetime 8 runs per tool per day.',
      'When an allowance is exhausted, note the reset time shown on the page and avoid repeatedly resubmitting the same request.',
      'Coupon codes are validated during checkout. A discount is not active until the server confirms the order or entitlement.',
    ],
    links: [
      { label: 'Pricing and current offers', href: '/pricing' },
      { label: 'Choose a plan', href: '/choose-plan' },
      { label: 'Payment policy', href: '/payment-policy' },
      { label: 'Refund policy', href: '/refund-policy' },
    ],
  },
  {
    id: 'privacy-security',
    title: '7. Privacy and security',
    intro: 'Many supported document transformations run in browser memory. Website services such as authentication, entitlements, daily-use accounting, support, payments, analytics, consented advertising, and some public asset downloads use network services.',
    paragraphs: [
      'For a tool whose page documents browser-local processing, the selected document is processed in the browser rather than uploaded to DocuNexa for that transformation. Do not generalize that statement to every tool or every website feature. Review the tool page and Privacy Policy before processing sensitive material.',
      'OCR processing runs in a browser worker. On first use, the browser may download public language-model data from a CDN; this is a download of static resources and is separate from sending the user’s document to a cloud OCR service.',
      'Do not send document contents, passwords, payment card details, private keys, wallet recovery phrases, verification codes, or session tokens in support tickets or chats. Share only the error message, tool name, browser version, approximate file size/page count, and steps needed to reproduce the issue.',
      'Protect PDF applies document-password encryption using the supported PDF encryption engine. Unlock PDF requires the correct password and authorization. Sign PDF stamps a visible signature appearance; it is not a certificate-backed cryptographic digital signature.',
      'Secure PDF Redaction is an experimental beta that rasterizes selected regions. Review every exported page and do not treat the tool as a certified legal or forensic redaction service. The separate legacy Redact PDF entry is hidden and is not part of the public catalogue.',
    ],
    links: [
      { label: 'Security architecture', href: '/security' },
      { label: 'Privacy Policy', href: '/privacy-policy' },
      { label: 'Security Policy', href: '/security-policy' },
      { label: 'Subprocessors', href: '/subprocessors' },
    ],
  },
  {
    id: 'support',
    title: '8. Support and tickets',
    intro: 'The website support form is the recommended route for technical, account, and payment questions. It can accept a ticket from a guest; signing in also enables an account holder to view their own ticket history.',
    steps: [
      'Open Support and complete your name, email address, category, subject, and message.',
      'Describe the issue in a concise, reproducible way: the tool name, input format, browser, approximate file size or page count, what you expected, and what happened.',
      'Submit the form once. When the ticket is saved, copy the ticket reference shown on screen.',
      'Keep the ticket reference and use the Support page for follow-up. If a message reports that submission failed, check for an existing ticket before submitting again.',
    ],
    bullets: [
      'A Telegram contact may be shown on the live Support page. Use only the link displayed there; its availability can depend on deployment configuration.',
      'Do not attach confidential documents unless a support agent explicitly requests an appropriate, redacted sample through an approved channel.',
      'Never include passwords, verification codes, private keys, payment-card numbers, recovery phrases, or full session details.',
    ],
    links: [
      { label: 'Open Support Center', href: '/support' },
      { label: 'Contact DocuNexa', href: '/contact' },
    ],
  },
  {
    id: 'troubleshooting',
    title: '9. Troubleshooting',
    intro: 'Try the safe checks below before repeating a large or payment-related operation.',
    bullets: [
      'Unsupported format: check the accepted input formats shown on the tool page. Rename an extension only when the file’s actual format matches; changing the filename does not convert a file.',
      'Corrupt or unreadable PDF: make a fresh copy, confirm it opens in a trusted PDF reader, and try the Repair PDF beta only for the documented recoverable cases. It does not rebuild every damaged PDF structure.',
      'Password-protected PDF: use Unlock PDF only when you know the correct password and are authorized to create an unencrypted copy.',
      'Slow or failed large task: close other heavy tabs, keep the browser open, retry with a smaller page range, or split the work into smaller files. Browser memory and device capacity affect results.',
      'Scanned PDF has no selectable text: in PDF Unit Cutter confirm Document Language and click Analyze & Detect Units. When initial text extraction identifies a scan, browser OCR starts automatically before chapter detection; an already marked scan shows Run OCR & Detect Units. If recognition or boundaries remain uncertain, choose a different supported language and click Run OCR Recognition to retry. Review every detected boundary and output.',
      'Conversion looks different from the source: read the conversion tool’s limitation notes. Some converters rebuild text or tables, and PDF-to-PowerPoint creates image-based slide artwork rather than editable native shapes.',
      'Download did not start: allow downloads for the site, check the browser download panel, and make sure the destination drive has free space. Retry after confirming that no earlier output is still downloading.',
      'Sign-in or verification issue: check the email address, resend cooldown, spam folder, and code expiry. Do not share a code with anyone.',
      'Quota message: check which tool reached its own allowance and the UTC reset time. Buying or changing a plan does not bypass a Pro/Admin gate unless the account has an active qualifying Pro entitlement.',
      'Payment issue: do not send a second payment immediately. Save the order ID, transaction hash, token, network, exact amount, and timestamp; submit one support ticket and wait for verification.',
    ],
    links: [
      { label: 'Repair PDF', href: '/tools/repair-pdf' },
      { label: 'OCR PDF', href: '/tools/ocr-pdf' },
      { label: 'Unlock PDF', href: '/tools/unlock-pdf' },
      { label: 'Support Center', href: '/support' },
    ],
  },
  {
    id: 'service-recovery',
    title: '10. Service interruptions and safe recovery',
    intro: 'If DocuNexa or a specific tool is temporarily unavailable, protect the original document and avoid creating duplicate payment or support activity.',
    steps: [
      'Keep the original file and any completed output. Do not overwrite the only copy of an important document.',
      'Check the visible site notice and the tool page. If the site reports maintenance or a temporary service issue, wait before repeating account, quota, or payment actions.',
      'For a browser-local document task, reopen the tool and try a smaller page range only after confirming the previous task stopped and no output was downloaded.',
      'For sign-in, usage, or account errors, retry once after refreshing the page. If the issue remains, submit a support ticket with the request time and displayed error.',
      'For a pending payment, do not create another order or send another transfer until the first order is checked. Keep the order ID and transaction details for the support team.',
      'When the service is restored, check the account plan and transaction status before resuming paid work.',
    ],
    bullets: [
      'The manual is customer guidance, not a real-time service-status feed. The visible notice on the website and a support ticket are the sources for current incidents.',
      'Never attempt to bypass a disabled tool, quota gate, account check, or payment verification screen.',
    ],
    links: [
      { label: 'Support Center', href: '/support' },
      { label: 'Payment policy', href: '/payment-policy' },
    ],
  },
  {
    id: 'glossary',
    title: '11. Glossary and legal information',
    intro: 'A few terms used throughout the site and tool pages.',
    bullets: [
      'AcroForm: the standard interactive PDF form-field model supported by the Fill and Flatten workflows. XFA forms and static scanned forms are not universally supported.',
      'OCR: optical character recognition, which attempts to convert text in a scanned page image into selectable text.',
      'PDF page index: the page position inside the PDF file. It can differ from the printed page number shown in a textbook.',
      'Pro/Admin gate: access to PDF Intelligence during the beta period is limited to accounts with an active Pro subscription or administrator entitlement.',
      'Per-tool allowance: the number of daily runs available for one specific tool and account tier.',
      'Rasterization: converting page content or selected regions into pixels. Rasterized output is not equivalent to preserving editable vector/text objects.',
    ],
    links: [
      { label: 'Terms of Service', href: '/terms-of-service' },
      { label: 'Privacy Policy', href: '/privacy-policy' },
      { label: 'Refund Policy', href: '/refund-policy' },
      { label: 'Acceptable Use Policy', href: '/acceptable-use' },
      { label: 'Payment Policy', href: '/payment-policy' },
      { label: 'Cookie Policy', href: '/cookie-policy' },
      { label: 'Accessibility', href: '/accessibility' },
    ],
  },
  {
    id: 'revision-history',
    title: '12. Revision history',
    intro: 'This is the first consolidated customer manual edition. Future revisions should reflect verified changes to the public tool registry, access policy, plan definitions, and customer-facing workflows.',
    bullets: [
      '2026-12-21 — Initial release-candidate edition: added the complete public tool catalogue, per-tool access and daily allowance notes, PDF Unit Cutter instructions, account and payment guidance, privacy cautions, troubleshooting, and service-recovery steps.',
      '2026-12-30 — Added a direct PDF download generated from the same current public manual source, including the live tool catalogue, access notices, limitations, and per-tool daily allowances.',
      '2026-12-30 — Corrected scanned PDF instructions to match the automatic OCR handoff and retry controls; made the published OCR model list follow the verified language registry; aligned the Translate PDF FAQ with public-tool availability; and documented Noto Sans Ethiopic embedding and exact Ethiopic sequence verification, with transcript fallback whenever the extracted PDF sequence differs from the OCR-recognized sequence.',
      'The online manual and offline HTML download are generated from the same source records so their public tool lists and quota notes do not drift independently.',
      'The individual tool pages, Pricing page, Privacy Policy, and current checkout screen take precedence whenever a displayed product rule changes after this revision.',
    ],
    links: [
      { label: 'All tools', href: '/tools' },
      { label: 'Pricing', href: '/pricing' },
      { label: 'Support Center', href: '/support' },
    ],
  },
];

export const MANUAL_FAQ: ManualFaq[] = [
  {
    question: 'Can I download a PDF copy of the user manual?',
    answer: 'Yes. Use Download PDF on the public manual page. The PDF is generated from the current public manual and tool catalogue. It does not include the private Owner Operations Manual.',
  },
  {
    question: 'Are all DocuNexa document tasks fully offline?',
    answer: 'No. Many supported document transformations run locally in the browser, but authentication, entitlement checks, daily-use accounting, support, payments, analytics, consented advertising, and some required public assets use network services.',
  },
  {
    question: 'How do daily run limits work?',
    answer: 'Each tool has its own daily allowance based on its workload class and your plan tier. Allowances reset at 00:00 UTC. The tool page shows the current remaining count when it can be retrieved.',
  },
  {
    question: 'Does PDF Unit Cutter automatically split every textbook correctly?',
    answer: 'No. It suggests boundaries from bookmarks, table-of-contents entries, and heading patterns. Review every boundary and correct gaps or overlaps before exporting.',
  },
  {
    question: 'Which languages support OCR in PDF Unit Cutter?',
    answer: OCR_MODEL_SUMMARY + ' Searchable PDFs in languages without a Tesseract model can still be analyzed and manually split by physical page range.',
  },
  {
    question: 'Can OCR read Amharic?',
    answer: 'The OCR PDF tool preserves recognized Amharic/Ethiopic characters in its UTF-8 transcript. When Ethiopic characters are recognized, the release candidate attempts to embed the bundled Noto Sans Ethiopic font in the PDF and independently verifies that the Ethiopic character sequence extracted from the generated PDF exactly matches the sequence recognized by OCR. If Ethiopic characters cannot be verified in the PDF, use the transcript download for complete Amharic text search and copying. OCR accuracy still depends on scan quality.',
  },
  ...(isTranslatePdfPublic ? [{
    question: 'Does Translate PDF translate every sentence?',
    answer: 'No. The currently described Translate PDF beta applies a limited local English-to-Amharic glossary to selectable PDF text. It is not full-sentence translation and does not produce a fully translated PDF.',
  }] : []),
  {
    question: 'Is Sign PDF a cryptographic digital signature?',
    answer: 'No. Sign PDF stamps a visible signature appearance onto a page. It is not a certificate-backed cryptographic digital signature.',
  },
  {
    question: 'Is Secure PDF Redaction certified for legal or forensic use?',
    answer: 'No. It is an experimental beta that rasterizes selected regions. Review all exported pages and obtain a separately validated redaction workflow for legal or forensic requirements.',
  },
  {
    question: 'What should I do if a payment is still pending?',
    answer: 'Do not pay again immediately. Keep the order ID and transaction details, then submit one support ticket so the existing order can be checked.',
  },
];

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const QUOTA_TIERS: ToolQuotaTier[] = ['free', 'standard', 'pro', 'lifetime'];
const WORKLOAD_LABELS: Record<string, string> = {
  light: 'Light text',
  standard: 'Standard PDF',
  conversion: 'Conversion',
  heavy: 'Resource-intensive',
};

export function buildManualCatalog(): ManualToolEntry[] {
  const publicTools = ALL_TOOLS.filter((tool) => !tool.isHidden && tool.status !== 'hidden');
  const seoBySlug = new Map(SEO_TOOL_RECORDS.map((record) => [record.slug, record]));

  return TOOL_CATEGORIES.flatMap((category) =>
    publicTools
      .filter((tool) => tool.category === category.id)
      .map((tool) => {
        const seo = seoBySlug.get(tool.slug);
        if (!seo) {
          throw new Error('Missing SEO/manual content for public tool: ' + tool.slug);
        }
        const workloadClass = getToolWorkloadClass(tool.slug);
        const quotas = Object.fromEntries(
          QUOTA_TIERS.map((tier) => [tier, getToolDailyRunLimit(tool.slug, tier)]),
        ) as Record<ToolQuotaTier, number>;

        return {
          slug: tool.slug,
          name: tool.name,
          categoryId: category.id,
          categoryName: category.name,
          status: String(tool.status || '').toLowerCase().includes('beta') ? 'Beta' : 'Available',
          badge: tool.badge || '',
          inputFormat: seo.inputFormat,
          outputFormat: seo.outputFormat,
          whatItDoes: seo.whatItDoes,
          capabilities: seo.capabilities,
          limitations: seo.limitations,
          howToSteps: seo.howToSteps,
          keywords: seo.keywords,
          access: requiresProTestAccess(tool.category)
            ? 'Active Pro subscription or administrator access during the beta period.'
            : 'Public by default. A configured sign-in requirement may apply; follow the live tool-page access banner.',
          workload: workloadClass ? WORKLOAD_LABELS[workloadClass] : 'Check the tool page for its current allowance.',
          quotas,
          canonicalUrl: seo.canonicalUrl,
        };
      }),
  );
}

function renderChapterHtml(chapter: ManualChapter, baseUrl: string): string {
  const paragraphs = (chapter.paragraphs || [])
    .map((paragraph) => '<p>' + escapeHtml(paragraph) + '</p>')
    .join('');
  const bullets = (chapter.bullets || []).length
    ? '<ul>' + chapter.bullets!.map((item) => '<li>' + escapeHtml(item) + '</li>').join('') + '</ul>'
    : '';
  const steps = (chapter.steps || []).length
    ? '<ol>' + chapter.steps!.map((item) => '<li>' + escapeHtml(item) + '</li>').join('') + '</ol>'
    : '';
  const links = (chapter.links || []).length
    ? '<p class="related">' + chapter.links!.map((link) =>
        '<a href="' + escapeHtml(new URL(link.href, baseUrl).toString()) + '">' + escapeHtml(link.label) + '</a>',
      ).join(' · ') + '</p>'
    : '';

  return '<section class="chapter" id="' + escapeHtml(chapter.id) + '">' +
    '<h2>' + escapeHtml(chapter.title) + '</h2>' +
    '<p class="intro">' + escapeHtml(chapter.intro) + '</p>' +
    paragraphs + bullets + steps + links +
    '</section>';
}

function renderToolHtml(tool: ManualToolEntry, baseUrl: string): string {
  const steps = tool.howToSteps.map((step) => '<li>' + escapeHtml(step) + '</li>').join('');
  const capabilities = tool.capabilities.map((item) => '<li>' + escapeHtml(item) + '</li>').join('');
  const limitations = tool.limitations.map((item) => '<li>' + escapeHtml(item) + '</li>').join('');
  const quota = 'Free ' + tool.quotas.free + '/day · Standard ' + tool.quotas.standard +
    '/day · Pro ' + tool.quotas.pro + '/day · Lifetime ' + tool.quotas.lifetime + '/day';
  const searchable = [tool.name, tool.categoryName, tool.whatItDoes, tool.inputFormat, tool.outputFormat, ...tool.keywords].join(' ');
  const url = new URL('/tools/' + tool.slug, baseUrl).toString();

  return '<article class="tool-card" data-tool-card data-search="' + escapeHtml(searchable.toLowerCase()) +
    '" data-category="' + escapeHtml(tool.categoryId) + '">' +
    '<div class="tool-title"><h3><a href="' + escapeHtml(url) + '">' + escapeHtml(tool.name) +
    '</a></h3><span class="status ' + (tool.status === 'Beta' ? 'beta' : 'available') + '">' +
    escapeHtml(tool.status) + '</span></div>' +
    '<p>' + escapeHtml(tool.whatItDoes) + '</p>' +
    '<dl><dt>Category</dt><dd>' + escapeHtml(tool.categoryName) + '</dd>' +
    '<dt>Input</dt><dd>' + escapeHtml(tool.inputFormat) + '</dd>' +
    '<dt>Output</dt><dd>' + escapeHtml(tool.outputFormat) + '</dd>' +
    '<dt>Access</dt><dd>' + escapeHtml(tool.access) + '</dd>' +
    '<dt>Workload</dt><dd>' + escapeHtml(tool.workload) + '</dd>' +
    '<dt>Per-tool daily quota</dt><dd>' + escapeHtml(quota) + ' (resets 00:00 UTC)</dd></dl>' +
    '<details><summary>How to use, capabilities, and limitations</summary>' +
    '<h4>Steps</h4><ol>' + steps + '</ol>' +
    '<h4>Capabilities</h4><ul>' + capabilities + '</ul>' +
    '<h4>Limitations</h4><ul>' + limitations + '</ul></details></article>';
}

export function renderStandaloneManualHtml(): string {
  const baseUrl = 'https://docunexa.pro.et';
  const tools = buildManualCatalog();
  const categories = TOOL_CATEGORIES.map((category) => {
    const cards = tools.filter((tool) => tool.categoryId === category.id)
      .map((tool) => renderToolHtml(tool, baseUrl)).join('');
    return '<section class="chapter" id="category-' + escapeHtml(category.id) + '">' +
      '<h2>' + escapeHtml(category.name) + '</h2>' + cards + '</section>';
  }).join('');
  const toolCatalogue = '<section class="chapter" id="tool-catalogue">' +
    '<h2>3. Public tool catalogue</h2>' +
    '<p class="intro">Search the ' + tools.length + ' published tools. Open a tool card for its exact steps, capabilities, limitations, supported formats, access note, and quota class.</p>' +
    '<div class="searchbar"><label for="tool-search">Search tools</label><input id="tool-search" type="search" placeholder="Search tool, format, or task..." autocomplete="off"></div>' +
    categories + '</section>';
  const chapters = MANUAL_CHAPTERS
    .map((chapter) => chapter.id === 'tool-catalogue' ? toolCatalogue : renderChapterHtml(chapter, baseUrl))
    .join('');
  const faqHtml = MANUAL_FAQ.map((item) =>
    '<details class="faq"><summary>' + escapeHtml(item.question) + '</summary><p>' +
    escapeHtml(item.answer) + '</p></details>',
  ).join('');
  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: MANUAL_FAQ.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })),
  };

  return '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>DocuNexa User Manual — PDF Tools, Help and Troubleshooting</title>' +
    '<meta name="description" content="The DocuNexa user manual: instructions for ' + tools.length + ' PDF and document tools, plans, daily limits, privacy, support, and troubleshooting.">' +
    '<meta name="author" content="DocuNexa"><meta name="robots" content="noindex,follow">' +
    '<style>' +
    ':root{color-scheme:light;--ink:#18212f;--muted:#586579;--line:#d8dee8;--paper:#f7f8fb;--brand:#1d5f73;--panel:#fff}' +
    '*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.65 system-ui,-apple-system,"Segoe UI",sans-serif}' +
    'a{color:var(--brand);text-underline-offset:3px}a:focus-visible,button:focus-visible,input:focus-visible,summary:focus-visible{outline:3px solid #db9c35;outline-offset:3px}' +
    '.wrap{max-width:1120px;margin:0 auto;padding:28px 20px 72px}.hero{background:#fff;border:1px solid var(--line);border-radius:18px;padding:28px;margin-bottom:22px}' +
    '.eyebrow{color:var(--brand);font-weight:700;text-transform:uppercase;letter-spacing:.08em;font-size:.75rem}.hero h1{font-size:clamp(2rem,5vw,3.2rem);line-height:1.12;margin:.4rem 0 1rem}' +
    '.actions{display:flex;flex-wrap:wrap;gap:12px;margin-top:18px}.actions a{padding:9px 14px;border:1px solid var(--line);border-radius:9px;text-decoration:none;font-weight:650}' +
    '.layout{display:grid;grid-template-columns:255px minmax(0,1fr);gap:22px;align-items:start}.nav{position:sticky;top:16px;background:#fff;border:1px solid var(--line);border-radius:14px;padding:18px;max-height:calc(100vh - 32px);overflow:auto}.nav h2{font-size:1rem;margin:0 0 10px}.nav a{display:block;padding:5px 0;font-size:.88rem;text-decoration:none}' +
    'main{min-width:0}.chapter{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:22px;margin:0 0 18px;scroll-margin-top:16px}.chapter h2{font-size:1.45rem;margin:0 0 8px}.chapter h3{font-size:1.08rem;margin:0}.intro{font-size:1.04rem;color:var(--muted)}' +
    'p{margin:.7rem 0}li{margin:.38rem 0}ul,ol{padding-left:1.35rem}.related{border-top:1px solid var(--line);padding-top:12px}.related a{margin-right:10px}' +
    '.searchbar{display:flex;gap:10px;flex-wrap:wrap;margin:18px 0}.searchbar input{flex:1;min-width:180px;padding:12px;border:1px solid var(--line);border-radius:9px;font:inherit}.tool-card{border:1px solid var(--line);border-radius:12px;padding:16px;margin:12px 0;background:#fff}.tool-title{display:flex;justify-content:space-between;gap:12px;align-items:center}.tool-title h3{margin:0}.status{border-radius:999px;padding:2px 9px;font-size:.75rem;font-weight:700;white-space:nowrap}.available{background:#e7f4ee;color:#1d6245}.beta{background:#fff2d9;color:#7a4b00}.tool-card dl{display:grid;grid-template-columns:155px 1fr;gap:4px 12px}.tool-card dt{font-weight:700}.tool-card dd{margin:0;color:var(--muted)}.tool-card details,.faq{border-top:1px solid var(--line);padding-top:10px;margin-top:10px}.tool-card summary,.faq summary{cursor:pointer;font-weight:700}.tool-card h4{margin:12px 0 4px}.faq{padding:13px 0}.small{font-size:.88rem;color:var(--muted)}.stamp{margin-top:30px;border-top:1px solid var(--line);padding-top:18px;color:var(--muted);font-size:.85rem}' +
    '@media(max-width:800px){.layout{grid-template-columns:1fr}.nav{position:static;max-height:none}.nav-list{columns:2}.wrap{padding:14px 12px 48px}.chapter{padding:16px}}' +
    '@media(max-width:480px){.nav-list{columns:1}.tool-card dl{grid-template-columns:1fr}.tool-card dd{margin-bottom:8px}.tool-title{align-items:flex-start;flex-direction:column}}' +
    '@media print{body{background:#fff;font-size:11pt}.wrap{max-width:none;padding:0}.layout{display:block}.nav,.actions,.searchbar{display:none!important}.chapter,.tool-card{break-inside:avoid;border:0;padding:8px 0;margin:0 0 10px}.chapter h2{break-after:avoid}.tool-card details{display:block}.tool-card details>summary{display:none}.tool-card details>ol,.tool-card details>ul{display:block}.tool-card a{color:inherit;text-decoration:none}a[href^="http"]:after{content:" (" attr(href) ")";font-size:8pt;word-break:break-all}}' +
    '</style><script type="application/ld+json">' + JSON.stringify(faqJsonLd).replace(/</g, '\\u003c') + '</script></head><body><div class="wrap">' +
    '<header class="hero"><div class="eyebrow">Customer help and reference</div><h1>DocuNexa User Manual</h1>' +
    '<p>A practical guide to the public PDF and document tools, plans, account access, privacy, support, and safe recovery steps.</p>' +
    '<p class="small">Documentation revision: ' + MANUAL_REVISION + ' · ' + tools.length + ' public tools · ' + TOOL_CATEGORIES.length + ' categories</p>' +
    '<div class="actions"><a href="https://docunexa.pro.et/manual">Open the online manual</a><a href="https://docunexa.pro.et/support">Contact support</a><button type="button" onclick="window.print()">Print this manual</button></div></header>' +
    '<div class="layout"><aside class="nav" aria-label="Manual contents"><h2>Contents</h2><div class="nav-list">' +
    MANUAL_CHAPTERS.map((chapter) => '<a href="#' + escapeHtml(chapter.id) + '">' + escapeHtml(chapter.title) + '</a>').join('') +
    TOOL_CATEGORIES.map((category) => '<a href="#category-' + escapeHtml(category.id) + '">' + escapeHtml(category.name) + '</a>').join('') +
    '<a href="#faq">Frequently asked questions</a></div></aside><main>' +
    chapters +
    '<section class="chapter" id="faq"><h2>Frequently asked questions</h2>' + faqHtml + '</section>' +
    '<section class="chapter"><h2>Revision and source links</h2><p>This manual is generated from the current public tool registry, SEO/tool reference records, and daily usage policy. It is a customer guide, not a live service-status page or a substitute for the tool-specific notices.</p>' +
    '<p><a href="https://docunexa.pro.et/terms-of-service">Terms</a> · <a href="https://docunexa.pro.et/privacy-policy">Privacy</a> · <a href="https://docunexa.pro.et/payment-policy">Payments</a> · <a href="https://docunexa.pro.et/refund-policy">Refunds</a> · <a href="https://docunexa.pro.et/accessibility">Accessibility</a></p>' +
    '<p class="small">DocuNexa User Manual · Revision ' + MANUAL_REVISION + ' · https://docunexa.pro.et/manual</p></section>' +
    '</main></div></div>' +
    '<script>(function(){var input=document.getElementById("tool-search");if(!input)return;input.addEventListener("input",function(){var q=input.value.trim().toLowerCase();document.querySelectorAll("[data-tool-card]").forEach(function(card){card.hidden=q!==""&&!card.getAttribute("data-search").includes(q);});});})();</script>' +
    '</body></html>';
}
