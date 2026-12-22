/**
 * DocuNexa — Telegram Bot Public Constants, Commands, and Keyboards
 * Client-safe (no server dependencies, no secrets)
 */

const DEFAULT_PRODUCTION_SITE_URL = 'https://docunexa.pro.et';
const DEFAULT_PRODUCTION_BOT_USERNAME = 'docunexa_bot';
const TELEGRAM_USERNAME_PATTERN = /^[a-zA-Z0-9_]{3,64}$/;

/**
 * Validates a configured site URL origin strictly (HTTPS, or loopback HTTP for local testing).
 * Rejects wildcards, embedded credentials, whitespace, and non-HTTP(S) schemes.
 */
export function validateConfiguredSiteOrigin(
  rawSiteUrl?: string | null
): { valid: boolean; origin: string | null; reason?: string } {
  if (!rawSiteUrl || typeof rawSiteUrl !== 'string') {
    return { valid: false, origin: null, reason: 'NEXT_PUBLIC_SITE_URL is not configured.' };
  }

  const trimmed = rawSiteUrl.trim();
  if (!trimmed || /[\s*;,'"<>\\`]/.test(trimmed)) {
    return {
      valid: false,
      origin: null,
      reason: 'Site URL contains prohibited whitespace, wildcards, or delimiters.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, origin: null, reason: 'Malformed site URL.' };
  }

  if (parsed.username || parsed.password || parsed.hostname.includes('*')) {
    return {
      valid: false,
      origin: null,
      reason: 'Site URL must not include embedded credentials or wildcards.',
    };
  }

  if (parsed.protocol === 'https:') {
    return { valid: true, origin: parsed.origin };
  }

  if (
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
  ) {
    return { valid: true, origin: parsed.origin };
  }

  return {
    valid: false,
    origin: null,
    reason: 'Site URL must use HTTPS (or loopback HTTP for local development).',
  };
}

/**
 * Resolves the active environment's validated site origin, falling back to production only when unset.
 */
export function getActiveSiteUrl(rawSiteUrl = process.env.NEXT_PUBLIC_SITE_URL): string {
  const res = validateConfiguredSiteOrigin(rawSiteUrl);
  if (res.valid && res.origin) {
    return res.origin;
  }
  return DEFAULT_PRODUCTION_SITE_URL;
}

/**
 * Validates and returns the active Telegram bot username (without leading '@').
 */
export function getActiveTelegramBotUsername(
  rawUsername = process.env.TELEGRAM_BOT_USERNAME || process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME
): string {
  if (rawUsername && typeof rawUsername === 'string') {
    const cleaned = rawUsername.trim().replace(/^@+/, '');
    if (TELEGRAM_USERNAME_PATTERN.test(cleaned)) {
      return cleaned;
    }
  }
  return DEFAULT_PRODUCTION_BOT_USERNAME;
}

export function getActiveTelegramBotHandle(
  rawUsername = process.env.TELEGRAM_BOT_USERNAME || process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME
): string {
  return `@${getActiveTelegramBotUsername(rawUsername)}`;
}

export function getActiveTelegramBotUrl(
  rawUsername = process.env.TELEGRAM_BOT_USERNAME || process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME
): string {
  return `https://t.me/${getActiveTelegramBotUsername(rawUsername)}`;
}

export function getActiveMiniAppUrl(rawSiteUrl = process.env.NEXT_PUBLIC_SITE_URL): string {
  return `${getActiveSiteUrl(rawSiteUrl)}/telegram-app`;
}

export function getActiveWelcomeImageUrl(rawSiteUrl = process.env.NEXT_PUBLIC_SITE_URL): string {
  return `${getActiveSiteUrl(rawSiteUrl)}/images/docunexa-telegram-welcome.png`;
}

/**
 * Strips ONLY the configured active bot's @username suffix from a Telegram slash command.
 */
export function stripTelegramCommandSuffix(
  firstWord: string,
  botUsername = getActiveTelegramBotUsername()
): string {
  const lower = (firstWord || '').trim().toLowerCase();
  if (!lower.startsWith('/')) {
    return lower;
  }
  const expectedSuffix = `@${botUsername.toLowerCase()}`;
  let stripped = lower.endsWith(expectedSuffix)
    ? lower.slice(0, lower.length - expectedSuffix.length)
    : lower;

  if (stripped.includes('@')) {
    const atIdx = stripped.indexOf('@');
    const suffixPart = stripped.slice(atIdx + 1);
    if (suffixPart === 'docunexa_bot' || suffixPart === 'docunexa_staging_support_bot') {
      stripped = stripped.slice(0, atIdx);
    }
  }

  return stripped.slice(1);
}

/**
 * Strictly validates an explicit Telegram webhook target URL against an explicitly configured
 * active HTTPS site origin. Never defaults to a hardcoded production URL.
 */
export function validateExplicitTelegramWebhookUrl(
  candidateUrl?: unknown,
  configuredSiteUrl = process.env.NEXT_PUBLIC_SITE_URL
): { valid: boolean; url?: string; error?: string } {
  const siteCheck = validateConfiguredSiteOrigin(configuredSiteUrl);
  if (!siteCheck.valid || !siteCheck.origin) {
    return {
      valid: false,
      error:
        siteCheck.reason ||
        'NEXT_PUBLIC_SITE_URL must be explicitly configured on the server before syncing the Telegram webhook.',
    };
  }

  let activeSiteParsed: URL;
  try {
    activeSiteParsed = new URL(siteCheck.origin);
  } catch {
    return { valid: false, error: 'Configured active site URL is invalid.' };
  }

  if (activeSiteParsed.protocol !== 'https:') {
    return {
      valid: false,
      error: `Configured active site URL (${siteCheck.origin}) must use HTTPS for Telegram webhook registration.`,
    };
  }

  if (typeof candidateUrl !== 'string' || !candidateUrl.trim()) {
    return {
      valid: false,
      error: 'An explicit webhook URL is required in the request body (url).',
    };
  }

  const trimmed = candidateUrl.trim();
  if (/[\s*;,'"<>\\`]/.test(trimmed)) {
    return {
      valid: false,
      error: 'Webhook URL contains prohibited whitespace, wildcards, or delimiter characters.',
    };
  }

  let parsedTarget: URL;
  try {
    parsedTarget = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Invalid webhook URL format.' };
  }

  if (parsedTarget.username || parsedTarget.password) {
    return { valid: false, error: 'Webhook URL must not contain embedded credentials.' };
  }

  if (parsedTarget.protocol !== 'https:') {
    return { valid: false, error: 'Telegram webhook URL must use HTTPS.' };
  }

  if (parsedTarget.origin !== activeSiteParsed.origin) {
    return {
      valid: false,
      error: `Webhook URL origin (${parsedTarget.origin}) does not match configured active site origin (${activeSiteParsed.origin}).`,
    };
  }

  if (parsedTarget.pathname !== '/api/telegram/webhook' || parsedTarget.search || parsedTarget.hash) {
    return {
      valid: false,
      error: 'Webhook URL path must be exactly /api/telegram/webhook without query parameters or fragments.',
    };
  }

  return { valid: true, url: parsedTarget.toString() };
}

export const TELEGRAM_BOT_USERNAME = getActiveTelegramBotUsername();
export const TELEGRAM_BOT_HANDLE = getActiveTelegramBotHandle();
export const TELEGRAM_BOT_URL = getActiveTelegramBotUrl();
export const DOCUNEXA_SITE_URL = getActiveSiteUrl();
export const DOCUNEXA_MINI_APP_URL = getActiveMiniAppUrl();
export const DOCUNEXA_WELCOME_IMAGE_URL = getActiveWelcomeImageUrl();

export interface TelegramBotStatus {
  username: string;
  handle: string;
  url: string;
  configured: boolean;
  ownerConfigured: boolean;
  webhookSecretConfigured: boolean;
  message: string;
}

/**
 * Standard Customer Command Definitions registered via official setMyCommands
 */
export const TELEGRAM_BOT_COMMANDS = [
  { command: 'start', description: 'Welcome experience and main menu' },
  { command: 'help', description: 'How the AI assistant and support work' },
  { command: 'menu', description: 'Open interactive navigation menu' },
  { command: 'tools', description: 'Browse all 34 browser-based PDF tools' },
  { command: 'unitcutter', description: 'PDF Unit Cutter step-by-step guide' },
  { command: 'cutter', description: 'Help with PDF Unit Cutter' },
  { command: 'complaint', description: 'Submit a problem report or complaint' },
  { command: 'support', description: 'Contact human support team' },
  { command: 'ticket', description: 'Check status of an existing ticket' },
  { command: 'coupon', description: 'Explain how to apply a coupon' },
  { command: 'privacy', description: 'AI and privacy disclosures' },
  { command: 'website', description: 'Open the DocuNexa website' },
  { command: 'cancel', description: 'Cancel active flow or reset memory' },
  { command: 'enroll', description: 'Administrator staff verification' },
];

/**
 * Official Welcome Message Text (used in captions and fallback text)
 */
export const TELEGRAM_WELCOME_MESSAGE = `👋 Welcome to DocuNexa Support!
Your online PDF workspace helps you split textbooks into units, merge and convert documents, and browse the current public tool catalogue across seven categories.

🤖 What I Can Do For You:
• 🛠 Browse the current public PDF tools
• ✂️ Open PDF Unit Cutter (automated syllabus & textbook slicing)
• 🎁 View Coupon Information (redeem discount codes)
• 🎟 Contact Human Support (submit complaints, bug reports, and tickets)
• 🌐 Open DocuNexa Mini App for mobile access

💬 Optional AI assistance is disabled by default and may be unavailable. Human support is available through the ticket workflow.
When you need to process a document, open the relevant website tool and review its supported formats, access requirements, and limits.

For personal assistance, submit a support ticket so our human support team can review your request.`;

/**
 * Reusable Telegram Inline Navigation Keyboard
 */
export function getMainNavigationKeyboard(
  siteUrl = getActiveSiteUrl(),
  miniAppUrl = `${siteUrl}/telegram-app`
) {
  return {
    inline_keyboard: [
      [
        { text: '🌐 Open DocuNexa', web_app: { url: miniAppUrl } },
      ],
      [
        { text: '🛠 Browse PDF Tools', url: `${siteUrl}/tools` },
        { text: '✂️ Open PDF Unit Cutter', url: `${siteUrl}/tools/pdf-unit-cutter` },
      ],
      [
        { text: '🎁 View Coupon Information', url: `${siteUrl}/choose-plan` },
        { text: '🎟 Contact Human Support', url: `${siteUrl}/support` },
      ],
      [
        { text: '💬 Ask AI Assistant', callback_data: 'action_ask_ai' },
        { text: '⚠️ Submit a Complaint', callback_data: 'action_complaint' },
      ],
      [
        { text: '✂️ PDF Unit Cutter Help', callback_data: 'action_unitcutter' },
        { text: '🔒 Privacy Information', callback_data: 'action_privacy' },
      ],
    ],
  };
}

/**
 * Keyboard for selecting a complaint category
 */
export function getComplaintCategoryKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: '✂️ PDF Unit Cutter Problem', callback_data: 'complaint_cat_unitcutter' },
        { text: '🛠️ Other PDF Tool Problem', callback_data: 'complaint_cat_pdftool' },
      ],
      [
        { text: '👤 Account / Login Problem', callback_data: 'complaint_cat_account' },
        { text: '💳 Payment / Subscription Issue', callback_data: 'complaint_cat_payment' },
      ],
      [
        { text: '🐛 Bug Report', callback_data: 'complaint_cat_bug' },
        { text: '💡 Feature Request', callback_data: 'complaint_cat_feature' },
      ],
      [
        { text: '📝 Other Complaint', callback_data: 'complaint_cat_other' },
      ],
      [
        { text: '❌ Cancel Flow', callback_data: 'action_cancel' },
      ],
    ],
  };
}

/**
 * Dynamically builds FAQ topics for the active environment's website URL.
 */
export function getTelegramFaqTopics(siteUrl = getActiveSiteUrl()): Record<string, string> {
  return {
    tools: `🛠️ <b>DocuNexa PDF Tools (34 Available Across 7 Categories):</b>
• <b>Organize:</b> PDF Unit Cutter, Split PDF, Merge PDF, Remove Pages, Extract Pages, Organize PDF, Scan to PDF.
• <b>Optimize:</b> Compress PDF, Repair PDF, OCR PDF (searchable text in English & Amharic).
• <b>Convert to PDF:</b> JPG to PDF, Word to PDF, PowerPoint to PDF, Excel to PDF, HTML to PDF.
• <b>Convert from PDF:</b> PDF to JPG, PDF to Word, PDF to PowerPoint, PDF to Excel, PDF/A.
• <b>Edit:</b> Rotate PDF, Add Page Numbers, Add Watermark, Crop PDF, Edit PDF, PDF Forms.
• <b>Security:</b> Protect PDF, Unlock PDF, Sign PDF, Redact PDF, Compare PDF.
• <b>Intelligence:</b> Document Summarizer, Translate PDF, PDF to Markdown.

🌐 <a href="${siteUrl}/tools">Open All Tools on DocuNexa</a>`,

    unitcutter: `✂️ <b>PDF Unit Cutter Guide:</b>
DocuNexa PDF Unit Cutter automatically recognizes textbook units, chapters, and sections from Table of Contents or body headers.

<b>How to use it:</b>
1. Open <a href="${siteUrl}/tools/pdf-unit-cutter">PDF Unit Cutter</a> in your browser.
2. Select your textbook PDF.
3. Review detected units or specify custom page ranges (e.g. <code>1-15, 20-35</code>).
4. Download cleanly sliced syllabus units instantly.

<b>Troubleshooting Tips:</b>
• <b>Scanned Textbooks:</b> If auto-detection finds 0 units, the document is an image scan. Use <a href="${siteUrl}/tools/ocr-pdf">OCR PDF</a> first.
• <b>Offset Issues:</b> Roman numeral preface pages shift printed numbers relative to PDF page index. Use the calibration slider.
• <b>Memory Limits:</b> For 600+ page books, export 2-3 units at a time.`,

    coupon: `🏷️ <b>Coupons &amp; Upgrades:</b>
DocuNexa offers promotional coupon codes for Ad-Free upgrades.
• Enter coupon on the checkout page: <code>DOCUNEXA100well</code> gives 100% off Ad-Free access!
• Activate at: <a href="${siteUrl}/choose-plan">${siteUrl}/choose-plan</a>`,

    privacy: `🔒 <b>DocuNexa Privacy &amp; Architecture:</b>
• <b>Client-Side Document Tools:</b> PDF utilities (Unit Cutter, Split, Merge, Compress, conversions) execute 100% locally in your web browser via WebAssembly. Your files are NEVER uploaded to DocuNexa servers for core processing.
• <b>Telegram Assistant &amp; AI Processing:</b> Text inquiries sent in this chat are processed via DocuNexa's AI support assistant for customer service. Conversation memory is ephemeral.
• <b>Support Tickets &amp; Files:</b> Structured tickets are securely stored in DocuNexa's database. File attachments and screenshots are routed directly to human support staff, never submitted to AI.
• <b>Data Minimization:</b> Do not share passwords, payment card numbers, or private keys in chat.

🛡️ <a href="${siteUrl}/security">Security Architecture</a> | <a href="${siteUrl}/privacy-policy">Privacy Policy</a>`,

    support: `📩 <b>DocuNexa Customer Support:</b>
Need human assistance?
• 💬 <b>Telegram:</b> Type <code>/complaint</code> or send your inquiry here. Our support team is notified directly!
• 🌐 <b>Web Support Form:</b> <a href="${siteUrl}/support">${siteUrl}/support</a>
• 📧 <b>Official Support Email:</b> support@docunexa.pro.et
• 🛡️ <b>Security Disclosures:</b> docunexa.security@gmail.com`,

    help: `💡 <b>DocuNexa Telegram Assistant Commands:</b>
• <code>/start</code> — Welcome experience &amp; main menu
• <code>/help</code> — How this assistant works
• <code>/tools</code> — List all 34 browser-based PDF utilities
• <code>/unitcutter</code> — Guide for flagship PDF Unit Cutter
• <code>/complaint</code> — Submit a problem report or bug
• <code>/support</code> — Contact our human support team
• <code>/ticket [REF]</code> — Check status of a support ticket
• <code>/privacy</code> — AI &amp; privacy explanation
• <code>/cancel</code> — Reset conversation context or cancel flow

💬 <i>You can also just type any question in plain English, and our AI support assistant will answer immediately!</i>`,
  };
}

/**
 * Knowledge base answers for automated Telegram help & FAQs (default export preserved)
 */
export const TELEGRAM_FAQ_TOPICS: Record<string, string> = getTelegramFaqTopics();

/**
 * Dispatches an automated response to a customer command using active environment config
 */
export function getTelegramReplyForText(
  rawText: string,
  options?: { siteUrl?: string; botUsername?: string }
): {
  text: string;
  replyMarkup?: any;
  isCommand: boolean;
  commandName?: string;
  commandArg?: string;
} | null {
  const siteUrl = options?.siteUrl ? getActiveSiteUrl(options.siteUrl) : getActiveSiteUrl();
  const miniAppUrl = `${siteUrl}/telegram-app`;
  const botUsername = options?.botUsername
    ? getActiveTelegramBotUsername(options.botUsername)
    : getActiveTelegramBotUsername();
  const topics = getTelegramFaqTopics(siteUrl);

  const clean = (rawText || '').trim();
  if (!clean.startsWith('/')) {
    const lower = clean.toLowerCase();
    if (lower === 'hi' || lower === 'hello' || lower === 'hey') {
      return {
        text: TELEGRAM_WELCOME_MESSAGE,
        replyMarkup: getMainNavigationKeyboard(siteUrl, miniAppUrl),
        isCommand: true,
        commandName: 'start',
      };
    }
    return null;
  }

  const parts = clean.split(/\s+/);
  const command = stripTelegramCommandSuffix(parts[0], botUsername);
  const commandArg = parts.slice(1).join(' ').trim();

  switch (command) {
    case 'start':
    case 'menu':
      return {
        text: TELEGRAM_WELCOME_MESSAGE,
        replyMarkup: getMainNavigationKeyboard(siteUrl, miniAppUrl),
        isCommand: true,
        commandName: 'start',
      };

    case 'tools':
      return {
        text: topics.tools,
        replyMarkup: {
          inline_keyboard: [
            [{ text: '🛠️ Open All PDF Tools', url: `${siteUrl}/tools` }],
            [{ text: '✂️ PDF Unit Cutter', url: `${siteUrl}/tools/pdf-unit-cutter` }],
          ],
        },
        isCommand: true,
        commandName: 'tools',
      };

    case 'unitcutter':
    case 'cutter':
      return {
        text: topics.unitcutter,
        replyMarkup: {
          inline_keyboard: [
            [{ text: '✂️ Launch PDF Unit Cutter', url: `${siteUrl}/tools/pdf-unit-cutter` }],
            [{ text: '⚠️ Report a Cutter Issue', callback_data: 'complaint_cat_unitcutter' }],
          ],
        },
        isCommand: true,
        commandName: 'unitcutter',
      };

    case 'complaint':
      return {
        text: `📝 <b>Submit a Complaint or Bug Report</b>\n\nPlease select the category that best describes your issue so we can direct it properly:`,
        replyMarkup: getComplaintCategoryKeyboard(),
        isCommand: true,
        commandName: 'complaint',
      };

    case 'ticket':
      return {
        text: commandArg
          ? `🔍 Looking up support ticket <code>#${commandArg.replace(/^#/, '')}</code>...`
          : `🔍 <b>Check Support Ticket Status:</b>\nPlease specify your ticket reference, e.g.:\n<code>/ticket TG-M12345-ABCD</code>`,
        replyMarkup: {
          inline_keyboard: [
            [{ text: '🎟️ Web Support Center', url: `${siteUrl}/support` }],
          ],
        },
        isCommand: true,
        commandName: 'ticket',
        commandArg,
      };

    case 'coupon':
      return {
        text: topics.coupon,
        replyMarkup: {
          inline_keyboard: [
            [{ text: '🎁 Redeem DOCUNEXA100WELL', url: `${siteUrl}/choose-plan` }],
          ],
        },
        isCommand: true,
        commandName: 'coupon',
      };

    case 'privacy':
      return {
        text: topics.privacy,
        replyMarkup: {
          inline_keyboard: [
            [{ text: '🔒 Privacy & Security Architecture', url: `${siteUrl}/security` }],
          ],
        },
        isCommand: true,
        commandName: 'privacy',
      };

    case 'help':
    case 'faq':
      return {
        text: topics.help,
        replyMarkup: getMainNavigationKeyboard(siteUrl, miniAppUrl),
        isCommand: true,
        commandName: 'help',
      };

    case 'support':
      return {
        text: topics.support,
        replyMarkup: {
          inline_keyboard: [
            [{ text: '📝 Submit Support Ticket', callback_data: 'action_complaint' }],
            [{ text: '🎟️ Web Support Form', url: `${siteUrl}/support` }],
          ],
        },
        isCommand: true,
        commandName: 'support',
      };

    case 'cancel':
    case 'clear':
      return {
        text: `🧹 Conversation memory and active requests have been cleared. How can I assist you now?`,
        replyMarkup: getMainNavigationKeyboard(siteUrl, miniAppUrl),
        isCommand: true,
        commandName: 'cancel',
      };

    case 'enroll':
      return {
        text: `🔐 <b>DocuNexa Administrator Enrollment:</b>\nTo verify and link your Telegram account as an authorized administrator:\n\n1. Generate an enrollment challenge token in the Admin Console.\n2. Send: <code>/enroll YOUR_TOKEN</code>\n\n⚠️ <i>Tokens expire in 15 minutes and can only be used once.</i>`,
        isCommand: true,
        commandName: 'enroll',
        commandArg,
      };

    case 'website':
      return {
        text: `🌐 <b>DocuNexa Official Website:</b>\nVisit our fast, private, client-side PDF workspace at ${siteUrl}`,
        replyMarkup: {
          inline_keyboard: [
            [{ text: '🌐 Visit DocuNexa', url: siteUrl }],
            [{ text: '📱 Open Telegram Mini App', web_app: { url: miniAppUrl } }],
          ],
        },
        isCommand: true,
        commandName: 'website',
      };

    default:
      return null;
  }
}
