/**
 * DocuNexa Authoritative Email Template Suite & Brand Identity
 * 
 * Implements clean, responsive, accessible, mobile-first transactional email templates
 * using the official Ink & Paper design system:
 * - Brand Navy: #1F3A5F
 * - Charcoal Ink: #1C1B19
 * - Surface / Paper: #FFFFFF / #FAF9F5
 * - Muted Accent: #6E6A63
 * - Border: #E5E7EB
 */

export const BRAND_COLORS = {
  navy: '#1F3A5F',
  ink: '#1C1B19',
  paper: '#FAF9F5',
  surface: '#FFFFFF',
  muted: '#6E6A63',
  border: '#E5E7EB',
  emerald: '#059669',
  emeraldBg: '#ECFDF5',
  amber: '#D97706',
  amberBg: '#FFFBEB',
  rose: '#E11D48',
  roseBg: '#FFF1F2',
};

export const BRAND_ASSETS = {
  logoUrl: 'https://docunexa.pro.et/images/docunexa-email-logo.png',
  brandmarkUrl: 'https://docunexa.pro.et/images/docunexa-brandmark.png',
  siteUrl: 'https://docunexa.pro.et',
  toolsUrl: 'https://docunexa.pro.et/tools',
  accountUrl: 'https://docunexa.pro.et/account',
  supportEmail: 'docunexa.security@gmail.com',
  telegramSupportUrl: 'https://t.me/docunexa_bot',
};

/**
 * Safely escapes HTML special characters to prevent markup injection in email clients.
 */
export function escapeHtml(str: unknown): string {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Validates and sanitizes HTTP/HTTPS URLs for safe anchor href attributes.
 */
export function sanitizeUrl(url: unknown): string {
  if (typeof url !== 'string') return '#';
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return escapeHtml(trimmed);
  }
  return '#';
}

/**
 * Base email layout wrapper providing responsive email client compatibility (Outlook, Gmail, iOS, Android).
 */
export function wrapEmailHtml(content: string, options: { previewText?: string; title?: string } = {}): string {
  const { previewText = 'DocuNexa — Private in-browser PDF workspace', title = 'DocuNexa' } = options;
  const safePreviewText = escapeHtml(previewText);
  const safeTitle = escapeHtml(title);

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <meta name="x-apple-disable-message-reformatting">
  <title>${safeTitle}</title>
  <!--[if mso]>
  <style>
    table, td, div, p, a, span { font-family: Arial, sans-serif !important; }
  </style>
  <![endif]-->
  <style>
    body { margin: 0; padding: 0; width: 100% !important; background-color: #F8F9FA; -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    img { border: 0; height: auto; line-height: 100%; outline: none; text-decoration: none; }
    table { border-collapse: collapse !important; }
    @media only screen and (max-width: 620px) {
      .email-container { width: 100% !important; padding: 12px !important; }
      .email-card { padding: 24px 16px !important; border-radius: 12px !important; }
      .email-heading { font-size: 20px !important; }
      .email-cta-btn { display: block !important; width: 100% !important; text-align: center !important; }
    }
  </style>
</head>
<body style="margin: 0; padding: 24px 0; background-color: #F8F9FA; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <!-- Preheader text (hidden in body, visible in inbox preview) -->
  <div style="display: none; font-size: 1px; color: #F8F9FA; line-height: 1px; max-height: 0px; max-width: 0px; opacity: 0; overflow: hidden;">
    ${safePreviewText}
  </div>

  <table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center" width="100%" style="max-width: 600px; margin: 0 auto;" class="email-container">
    <!-- Header with Official Logo -->
    <tr>
      <td align="center" style="padding: 16px 0 24px 0;">
        <a href="${BRAND_ASSETS.siteUrl}" target="_blank" style="text-decoration: none;">
          <img src="${BRAND_ASSETS.logoUrl}" alt="DocuNexa" width="220" height="55" style="display: block; max-width: 220px; width: 220px; height: auto; border: 0;" />
        </a>
      </td>
    </tr>

    <!-- Main Content Card -->
    <tr>
      <td>
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background-color: #FFFFFF; border: 1px solid ${BRAND_COLORS.border}; border-radius: 16px; box-shadow: 0 1px 3px rgba(0,0,0,0.04);" class="email-card">
          <tr>
            <td style="padding: 36px 32px;">
              ${content}
            </td>
          </tr>
        </table>
      </td>
    </tr>

    <!-- Official Brand Footer -->
    <tr>
      <td style="padding: 24px 16px; text-align: center; font-size: 12px; line-height: 1.6; color: ${BRAND_COLORS.muted};">
        <p style="margin: 0 0 8px 0; font-weight: 600; color: ${BRAND_COLORS.ink};">
          DocuNexa &bull; Every PDF tool. One simple workspace.
        </p>
        <p style="margin: 0 0 12px 0;">
          Private client-side document processing directly in your browser.
        </p>
        <p style="margin: 0 0 12px 0;">
          <a href="${BRAND_ASSETS.siteUrl}" style="color: ${BRAND_COLORS.navy}; text-decoration: underline;">Website</a> &bull;
          <a href="${BRAND_ASSETS.toolsUrl}" style="color: ${BRAND_COLORS.navy}; text-decoration: underline;">All Tools</a> &bull;
          <a href="${BRAND_ASSETS.siteUrl}/terms-of-service" style="color: ${BRAND_COLORS.navy}; text-decoration: underline;">Terms</a> &bull;
          <a href="${BRAND_ASSETS.siteUrl}/privacy-policy" style="color: ${BRAND_COLORS.navy}; text-decoration: underline;">Privacy</a> &bull;
          <a href="${BRAND_ASSETS.telegramSupportUrl}" style="color: ${BRAND_COLORS.navy}; text-decoration: underline;">Telegram Support</a>
        </p>
        <p style="margin: 0; font-size: 11px; color: #9CA3AF;">
          Need assistance? Contact our verified security & support desk at <a href="mailto:${BRAND_ASSETS.supportEmail}" style="color: #6B7280; text-decoration: underline;">${BRAND_ASSETS.supportEmail}</a>
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * 1. Welcome Email Template
 */
export function renderWelcomeEmail(params: { name?: string; email: string }) {
  const subject = 'Welcome to DocuNexa — Every PDF tool. One simple workspace.';
  const previewText = 'Your private in-browser PDF workspace is ready. Client-side document processing.';

  const html = wrapEmailHtml(`
    <div style="text-align: center; margin-bottom: 24px;">
      <span style="display: inline-block; padding: 4px 12px; background: rgba(31, 58, 95, 0.08); color: ${BRAND_COLORS.navy}; border-radius: 9999px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
        Account Created
      </span>
      <h1 class="email-heading" style="margin: 16px 0 8px 0; color: ${BRAND_COLORS.ink}; font-size: 24px; font-weight: 800; letter-spacing: -0.5px;">
        Welcome to DocuNexa
      </h1>
      <p style="margin: 0; font-size: 14px; color: ${BRAND_COLORS.muted};">
        Private client-side document processing in one clean workspace.
      </p>
    </div>

    <p style="font-size: 14px; line-height: 1.6; color: ${BRAND_COLORS.ink}; margin: 0 0 16px 0;">
      Thank you for registering with DocuNexa. Your account is active and ready to use.
    </p>

    <div style="background: ${BRAND_COLORS.paper}; border: 1px solid ${BRAND_COLORS.border}; border-radius: 12px; padding: 20px; margin: 20px 0;">
      <p style="margin: 0 0 12px 0; font-size: 12px; font-weight: 700; color: ${BRAND_COLORS.navy}; text-transform: uppercase; letter-spacing: 0.5px;">
        Platform Privacy & Architecture
      </p>
      <ul style="margin: 0; padding-left: 20px; font-size: 13px; line-height: 1.6; color: #374151;">
        <li style="margin-bottom: 6px;"><strong>PDF Unit Cutter:</strong> Split textbooks and documents by chapters or page units directly on your device.</li>
        <li style="margin-bottom: 6px;"><strong>Client-Side Processing:</strong> Document processing runs locally in your browser without uploading files to our servers.</li>
        <li><strong>Full Suite:</strong> 34 private PDF tools including merge, compress, protect, watermark, and OCR.</li>
      </ul>
    </div>

    <div style="text-align: center; margin: 32px 0 20px 0;">
      <a href="${BRAND_ASSETS.toolsUrl}" class="email-cta-btn" style="display: inline-block; background-color: ${BRAND_COLORS.navy}; color: #FFFFFF; text-decoration: none; padding: 13px 32px; font-size: 14px; font-weight: 700; border-radius: 8px; box-shadow: 0 1px 2px rgba(0,0,0,0.08);">
        Explore All 34 PDF Tools &rarr;
      </a>
    </div>
  `, { previewText, title: subject });

  const text = `Welcome to DocuNexa!

Thank you for registering with DocuNexa (https://docunexa.pro.et).

DocuNexa provides fast, private, browser-based PDF utilities engineered for client-side document processing. All standard PDF operations — including our flagship PDF Unit Cutter, page merging, splitting, OCR text extraction, watermarking, and document protection — execute directly inside your browser without dispatching document files to external servers.

Explore all available tools:
https://docunexa.pro.et/tools

Legal & Privacy Policies:
- Terms of Service: https://docunexa.pro.et/terms-of-service
- Privacy Policy: https://docunexa.pro.et/privacy-policy

Need support or have questions? Contact us at:
${BRAND_ASSETS.supportEmail}

Best regards,
The DocuNexa Team
https://docunexa.pro.et`;

  return { subject, html, text };
}

/**
 * 2. Email Verification Template
 */
export function renderEmailVerificationEmail(params: { verificationLink: string; code?: string }) {
  const subject = 'Verify your DocuNexa account';
  const previewText = 'Confirm your email address to complete your DocuNexa registration.';
  const safeLink = sanitizeUrl(params.verificationLink);
  const safeCode = params.code ? escapeHtml(params.code) : '';

  const html = wrapEmailHtml(`
    <div style="text-align: center; margin-bottom: 24px;">
      <span style="display: inline-block; padding: 4px 12px; background: rgba(31, 58, 95, 0.08); color: ${BRAND_COLORS.navy}; border-radius: 9999px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
        Account Verification
      </span>
      <h1 class="email-heading" style="margin: 16px 0 8px 0; color: ${BRAND_COLORS.ink}; font-size: 24px; font-weight: 800; letter-spacing: -0.5px;">
        Verify Your Email Address
      </h1>
      <p style="margin: 0; font-size: 14px; color: ${BRAND_COLORS.muted};">
        Click the button below to confirm your email and activate your account.
      </p>
    </div>

    ${params.code ? `
    <div style="background: ${BRAND_COLORS.paper}; border: 1px solid ${BRAND_COLORS.border}; border-radius: 12px; padding: 20px; text-align: center; margin: 24px 0;">
      <div style="font-size: 12px; font-weight: 600; color: ${BRAND_COLORS.muted}; margin-bottom: 8px; text-transform: uppercase; letter-spacing: 0.5px;">Verification Code</div>
      <span style="font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: 32px; font-weight: 800; letter-spacing: 6px; color: ${BRAND_COLORS.navy};">
        ${safeCode}
      </span>
    </div>
    ` : ''}

    <div style="text-align: center; margin: 32px 0 24px 0;">
      <a href="${safeLink}" class="email-cta-btn" style="display: inline-block; background-color: ${BRAND_COLORS.navy}; color: #FFFFFF; text-decoration: none; padding: 13px 32px; font-size: 14px; font-weight: 700; border-radius: 8px; box-shadow: 0 1px 2px rgba(0,0,0,0.08);">
        Verify Email Address &rarr;
      </a>
    </div>

    <p style="font-size: 12px; color: ${BRAND_COLORS.muted}; margin: 24px 0 0 0; text-align: center;">
      If you did not sign up for a DocuNexa account, you can safely ignore this email.
    </p>
  `, { previewText, title: subject });

  const text = `Verify your DocuNexa account

Please verify your email address to complete your registration with DocuNexa.

Verification link:
${params.verificationLink}

${params.code ? `Verification code: ${params.code}\n` : ''}
If you did not create an account with DocuNexa, you can safely ignore this message.

DocuNexa Security Team
${BRAND_ASSETS.siteUrl}`;

  return { subject, html, text };
}

/**
 * 3. Password Reset Template
 */
export function renderPasswordResetEmail(params: { code: string }) {
  const safeCode = escapeHtml(params.code);
  const subject = 'Your DocuNexa Password Reset Code';
  const previewText = `Use reset code ${params.code} to recover your DocuNexa account.`;

  const html = wrapEmailHtml(`
    <div style="text-align: center; margin-bottom: 24px;">
      <span style="display: inline-block; padding: 4px 12px; background: rgba(225, 29, 72, 0.08); color: ${BRAND_COLORS.rose}; border-radius: 9999px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
        Security Recovery
      </span>
      <h1 class="email-heading" style="margin: 16px 0 8px 0; color: ${BRAND_COLORS.ink}; font-size: 24px; font-weight: 800; letter-spacing: -0.5px;">
        Password Reset Code
      </h1>
      <p style="margin: 0; font-size: 14px; color: ${BRAND_COLORS.muted};">
        We received a request to reset your DocuNexa account password.
      </p>
    </div>

    <p style="font-size: 14px; line-height: 1.6; color: ${BRAND_COLORS.ink}; margin: 0 0 16px 0;">
      Enter the verification code below on the recovery page to set a new password:
    </p>

    <div style="background: ${BRAND_COLORS.paper}; border: 1px solid ${BRAND_COLORS.border}; border-radius: 12px; padding: 24px; text-align: center; margin: 24px 0;">
      <span style="font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: 34px; font-weight: 800; letter-spacing: 6px; color: ${BRAND_COLORS.navy};">
        ${safeCode}
      </span>
      <div style="font-size: 12px; color: ${BRAND_COLORS.muted}; margin-top: 10px;">
        Expires in <strong>10 minutes</strong> &bull; One-time use only
      </div>
    </div>

    <div style="background: rgba(225, 29, 72, 0.04); border: 1px solid rgba(225, 29, 72, 0.15); border-radius: 8px; padding: 12px 16px; margin: 24px 0 0 0;">
      <p style="margin: 0; font-size: 12px; line-height: 1.5; color: ${BRAND_COLORS.ink};">
        <strong>Security Notice:</strong> If you did not request a password reset, someone may have entered your email by mistake. Your account remains secure and no changes were made.
      </p>
    </div>
  `, { previewText, title: subject });

  const text = `Your DocuNexa Password Reset Code

We received a request to reset your DocuNexa account password.

Your verification code is:
${params.code}

This code expires in 10 minutes and can only be used once.

If you did not request a password reset, you can safely ignore this email. Your password will remain unchanged.

DocuNexa Security Team
${BRAND_ASSETS.siteUrl}`;

  return { subject, html, text };
}

/**
 * 4. Login / Security Alert Template
 */
export function renderSecurityAlertEmail(params: {
  timestamp: string;
  ipAddress: string;
  deviceInfo?: string;
  location?: string;
}) {
  const safeTimestamp = escapeHtml(params.timestamp);
  const safeIp = escapeHtml(params.ipAddress);
  const safeLocation = params.location ? escapeHtml(params.location) : undefined;
  const safeDevice = params.deviceInfo ? escapeHtml(params.deviceInfo) : undefined;
  const subject = 'Security Notice: New sign-in to your DocuNexa account';
  const previewText = `New login detected from IP ${params.ipAddress} at ${params.timestamp}`;

  const html = wrapEmailHtml(`
    <div style="text-align: center; margin-bottom: 24px;">
      <span style="display: inline-block; padding: 4px 12px; background: rgba(217, 119, 6, 0.1); color: ${BRAND_COLORS.amber}; border-radius: 9999px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
        Security Notice
      </span>
      <h1 class="email-heading" style="margin: 16px 0 8px 0; color: ${BRAND_COLORS.ink}; font-size: 24px; font-weight: 800; letter-spacing: -0.5px;">
        New Login Detected
      </h1>
      <p style="margin: 0; font-size: 14px; color: ${BRAND_COLORS.muted};">
        A new session was initiated on your DocuNexa account.
      </p>
    </div>

    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background: ${BRAND_COLORS.paper}; border: 1px solid ${BRAND_COLORS.border}; border-radius: 12px; padding: 16px; margin: 20px 0;">
      <tr>
        <td style="padding: 6px 0; font-size: 13px; color: ${BRAND_COLORS.muted}; width: 120px;">Time:</td>
        <td style="padding: 6px 0; font-size: 13px; font-weight: 600; color: ${BRAND_COLORS.ink};">${safeTimestamp}</td>
      </tr>
      <tr>
        <td style="padding: 6px 0; font-size: 13px; color: ${BRAND_COLORS.muted};">IP Address:</td>
        <td style="padding: 6px 0; font-size: 13px; font-weight: 600; font-family: monospace; color: ${BRAND_COLORS.ink};">${safeIp}</td>
      </tr>
      ${safeLocation ? `
      <tr>
        <td style="padding: 6px 0; font-size: 13px; color: ${BRAND_COLORS.muted};">Location:</td>
        <td style="padding: 6px 0; font-size: 13px; font-weight: 600; color: ${BRAND_COLORS.ink};">${safeLocation}</td>
      </tr>` : ''}
      ${safeDevice ? `
      <tr>
        <td style="padding: 6px 0; font-size: 13px; color: ${BRAND_COLORS.muted};">Device / Browser:</td>
        <td style="padding: 6px 0; font-size: 13px; color: ${BRAND_COLORS.ink};">${safeDevice}</td>
      </tr>` : ''}
    </table>

    <p style="font-size: 13px; line-height: 1.6; color: ${BRAND_COLORS.ink}; margin: 20px 0 0 0;">
      If this was you, no action is needed. If you do not recognize this login, please reset your password immediately and review active sessions:
    </p>

    <div style="text-align: center; margin: 28px 0;">
      <a href="${BRAND_ASSETS.siteUrl}/forgot-password" class="email-cta-btn" style="display: inline-block; background-color: ${BRAND_COLORS.rose}; color: #FFFFFF; text-decoration: none; padding: 12px 28px; font-size: 13px; font-weight: 700; border-radius: 8px;">
        Secure My Account &rarr;
      </a>
    </div>
  `, { previewText, title: subject });

  const text = `Security Notice: New sign-in to your DocuNexa account

A new sign-in was detected on your DocuNexa account:
- Time: ${params.timestamp}
- IP Address: ${params.ipAddress}
${params.location ? `- Location: ${params.location}\n` : ''}${params.deviceInfo ? `- Device: ${params.deviceInfo}\n` : ''}
If this was you, no further action is required.
If you did not perform this login, reset your password immediately at:
${BRAND_ASSETS.siteUrl}/forgot-password

DocuNexa Security Team
${BRAND_ASSETS.siteUrl}`;

  return { subject, html, text };
}

/**
 * 5. Payment Order Created Template
 */
export function renderPaymentOrderCreatedEmail(params: {
  orderId: string;
  planName: string;
  amount: string;
  currency: string;
  network: string;
  destinationAddress?: string;
  bybitUid?: string;
  expiresAt: string;
}) {
  const safeOrderId = escapeHtml(params.orderId);
  const safePlanName = escapeHtml(params.planName);
  const safeAmount = escapeHtml(params.amount);
  const safeCurrency = escapeHtml(params.currency);
  const safeNetwork = escapeHtml(params.network);
  const safeBybitUid = params.bybitUid ? escapeHtml(params.bybitUid) : undefined;
  const safeDest = params.destinationAddress ? escapeHtml(params.destinationAddress) : undefined;
  const safeOrderUrl = `${BRAND_ASSETS.accountUrl}?order_id=${encodeURIComponent(params.orderId)}`;
  const subject = `DocuNexa Payment Order ${params.orderId} Created`;
  const previewText = `Payment order for ${params.planName} (${params.amount} ${params.currency} on ${params.network})`;

  const html = wrapEmailHtml(`
    <div style="text-align: center; margin-bottom: 24px;">
      <span style="display: inline-block; padding: 4px 12px; background: rgba(31, 58, 95, 0.08); color: ${BRAND_COLORS.navy}; border-radius: 9999px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
        Order Initiated
      </span>
      <h1 class="email-heading" style="margin: 16px 0 8px 0; color: ${BRAND_COLORS.ink}; font-size: 24px; font-weight: 800; letter-spacing: -0.5px;">
        Payment Order Created
      </h1>
      <p style="margin: 0; font-size: 14px; color: ${BRAND_COLORS.muted};">
        Order ID: <span style="font-family: monospace; font-weight: 700; color: ${BRAND_COLORS.ink};">${safeOrderId}</span>
      </p>
    </div>

    <div style="background: ${BRAND_COLORS.paper}; border: 1px solid ${BRAND_COLORS.border}; border-radius: 12px; padding: 20px; margin: 20px 0;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: ${BRAND_COLORS.muted};">Plan:</td>
          <td style="padding: 6px 0; font-size: 13px; font-weight: 700; color: ${BRAND_COLORS.ink};">${safePlanName}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: ${BRAND_COLORS.muted};">Payable Amount:</td>
          <td style="padding: 6px 0; font-size: 16px; font-weight: 800; color: ${BRAND_COLORS.emerald}; font-family: monospace;">${safeAmount} ${safeCurrency}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: ${BRAND_COLORS.muted};">Payment Rail:</td>
          <td style="padding: 6px 0; font-size: 13px; font-weight: 600; color: ${BRAND_COLORS.ink};">${safeNetwork}</td>
        </tr>
        ${safeBybitUid ? `
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: ${BRAND_COLORS.muted};">Recipient Bybit UID:</td>
          <td style="padding: 6px 0; font-size: 14px; font-weight: 800; font-family: monospace; color: ${BRAND_COLORS.navy};">${safeBybitUid}</td>
        </tr>` : ''}
        ${safeDest ? `
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: ${BRAND_COLORS.muted}; vertical-align: top;">Recipient Address:</td>
          <td style="padding: 6px 0; font-size: 12px; font-weight: 600; font-family: monospace; word-break: break-all; color: ${BRAND_COLORS.ink};">${safeDest}</td>
        </tr>` : ''}
      </table>
    </div>

    <p style="font-size: 12px; color: ${BRAND_COLORS.muted}; line-height: 1.5; margin: 16px 0;">
      ⚠️ Please transfer the exact amount before the order window expires. Orders are verified and credited automatically once confirmed on-chain or internally on Bybit.
    </p>

    <div style="text-align: center; margin: 28px 0;">
      <a href="${safeOrderUrl}" class="email-cta-btn" style="display: inline-block; background-color: ${BRAND_COLORS.navy}; color: #FFFFFF; text-decoration: none; padding: 12px 28px; font-size: 13px; font-weight: 700; border-radius: 8px;">
        Open Checkout Page &rarr;
      </a>
    </div>
  `, { previewText, title: subject });

  const text = `DocuNexa Payment Order Created

Order ID: ${params.orderId}
Plan: ${params.planName}
Payable Amount: ${params.amount} ${params.currency}
Payment Rail: ${params.network}
${params.bybitUid ? `Recipient Bybit UID: ${params.bybitUid}\n` : ''}${params.destinationAddress ? `Destination Address: ${params.destinationAddress}\n` : ''}
Complete payment in your browser:
${BRAND_ASSETS.accountUrl}?order_id=${params.orderId}

DocuNexa Billing Team
${BRAND_ASSETS.siteUrl}`;

  return { subject, html, text };
}

/**
 * 6. Payment Confirmed Template
 */
export function renderPaymentConfirmedEmail(params: {
  orderId: string;
  planName: string;
  amount: string;
  currency: string;
  txId?: string;
  confirmedAt: string;
}) {
  const safeOrderId = escapeHtml(params.orderId);
  const safePlanName = escapeHtml(params.planName);
  const safeAmount = escapeHtml(params.amount);
  const safeCurrency = escapeHtml(params.currency);
  const safeConfirmedAt = escapeHtml(params.confirmedAt);
  const safeTxId = params.txId ? escapeHtml(params.txId) : undefined;
  const subject = `Payment Confirmed — DocuNexa ${params.planName}`;
  const previewText = `Your payment of ${params.amount} ${params.currency} has been verified and confirmed.`;

  const html = wrapEmailHtml(`
    <div style="text-align: center; margin-bottom: 24px;">
      <span style="display: inline-block; padding: 4px 12px; background: ${BRAND_COLORS.emeraldBg}; color: ${BRAND_COLORS.emerald}; border-radius: 9999px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
        Payment Received
      </span>
      <h1 class="email-heading" style="margin: 16px 0 8px 0; color: ${BRAND_COLORS.ink}; font-size: 24px; font-weight: 800; letter-spacing: -0.5px;">
        Payment Confirmed
      </h1>
      <p style="margin: 0; font-size: 14px; color: ${BRAND_COLORS.muted};">
        Your payment has been verified and your receipt is ready.
      </p>
    </div>

    <div style="background: ${BRAND_COLORS.paper}; border: 1px solid ${BRAND_COLORS.border}; border-radius: 12px; padding: 20px; margin: 20px 0;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: ${BRAND_COLORS.muted};">Order ID:</td>
          <td style="padding: 6px 0; font-size: 13px; font-weight: 700; font-family: monospace; color: ${BRAND_COLORS.ink};">${safeOrderId}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: ${BRAND_COLORS.muted};">Purchased Plan:</td>
          <td style="padding: 6px 0; font-size: 13px; font-weight: 700; color: ${BRAND_COLORS.navy};">${safePlanName}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: ${BRAND_COLORS.muted};">Amount Verified:</td>
          <td style="padding: 6px 0; font-size: 14px; font-weight: 800; color: ${BRAND_COLORS.emerald}; font-family: monospace;">${safeAmount} ${safeCurrency}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: ${BRAND_COLORS.muted};">Confirmation Date:</td>
          <td style="padding: 6px 0; font-size: 13px; color: ${BRAND_COLORS.ink};">${safeConfirmedAt}</td>
        </tr>
        ${safeTxId ? `
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: ${BRAND_COLORS.muted}; vertical-align: top;">Transaction ID:</td>
          <td style="padding: 6px 0; font-size: 11px; font-family: monospace; word-break: break-all; color: ${BRAND_COLORS.ink};">${safeTxId}</td>
        </tr>` : ''}
      </table>
    </div>

    <div style="text-align: center; margin: 28px 0;">
      <a href="${BRAND_ASSETS.accountUrl}" class="email-cta-btn" style="display: inline-block; background-color: ${BRAND_COLORS.navy}; color: #FFFFFF; text-decoration: none; padding: 12px 28px; font-size: 13px; font-weight: 700; border-radius: 8px;">
        View Account & Entitlements &rarr;
      </a>
    </div>
  `, { previewText, title: subject });

  const text = `Payment Confirmed — DocuNexa ${params.planName}

Your payment has been successfully confirmed.
- Order ID: ${params.orderId}
- Plan: ${params.planName}
- Amount: ${params.amount} ${params.currency}
- Confirmed At: ${params.confirmedAt}
${params.txId ? `- Transaction ID: ${params.txId}\n` : ''}
View your account:
${BRAND_ASSETS.accountUrl}

DocuNexa Billing Team
${BRAND_ASSETS.siteUrl}`;

  return { subject, html, text };
}

/**
 * 7. Subscription Activated Template
 */
export function renderSubscriptionActivatedEmail(params: {
  planName: string;
  durationLabel: string;
  expiresAt: string | null;
}) {
  const safePlanName = escapeHtml(params.planName);
  const safeDuration = escapeHtml(params.durationLabel);
  const safeExpires = params.expiresAt ? escapeHtml(params.expiresAt) : 'Never (Lifetime Access)';
  const subject = `DocuNexa ${params.planName} Activated — Ad-Free Access Granted`;
  const previewText = `Your ${params.planName} subscription is active with ${params.durationLabel}.`;

  const html = wrapEmailHtml(`
    <div style="text-align: center; margin-bottom: 24px;">
      <span style="display: inline-block; padding: 4px 12px; background: ${BRAND_COLORS.emeraldBg}; color: ${BRAND_COLORS.emerald}; border-radius: 9999px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
        Entitlement Active
      </span>
      <h1 class="email-heading" style="margin: 16px 0 8px 0; color: ${BRAND_COLORS.ink}; font-size: 24px; font-weight: 800; letter-spacing: -0.5px;">
        ${safePlanName} Activated
      </h1>
      <p style="margin: 0; font-size: 14px; color: ${BRAND_COLORS.muted};">
        Advertising is now disabled across your entire DocuNexa workspace.
      </p>
    </div>

    <div style="background: ${BRAND_COLORS.paper}; border: 1px solid ${BRAND_COLORS.border}; border-radius: 12px; padding: 20px; margin: 20px 0;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: ${BRAND_COLORS.muted};">Access Tier:</td>
          <td style="padding: 6px 0; font-size: 13px; font-weight: 700; color: ${BRAND_COLORS.navy};">${safePlanName}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: ${BRAND_COLORS.muted};">Duration:</td>
          <td style="padding: 6px 0; font-size: 13px; font-weight: 600; color: ${BRAND_COLORS.ink};">${safeDuration}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: ${BRAND_COLORS.muted};">Expiration Date:</td>
          <td style="padding: 6px 0; font-size: 13px; font-weight: 700; color: ${BRAND_COLORS.ink};">${safeExpires}</td>
        </tr>
      </table>
    </div>

    <div style="text-align: center; margin: 32px 0 20px 0;">
      <a href="${BRAND_ASSETS.toolsUrl}" class="email-cta-btn" style="display: inline-block; background-color: ${BRAND_COLORS.navy}; color: #FFFFFF; text-decoration: none; padding: 13px 32px; font-size: 14px; font-weight: 700; border-radius: 8px;">
        Open In-Browser Tools &rarr;
      </a>
    </div>
  `, { previewText, title: subject });

  const text = `DocuNexa ${params.planName} Activated

Your subscription has been activated:
- Access Tier: ${params.planName}
- Duration: ${params.durationLabel}
- Expiration: ${params.expiresAt ? params.expiresAt : 'Never (Lifetime Access)'}

Advertising is now disabled across all 34 PDF tools.

Explore tools:
${BRAND_ASSETS.toolsUrl}

DocuNexa Team
${BRAND_ASSETS.siteUrl}`;

  return { subject, html, text };
}

/**
 * 8. Subscription Expiration Reminder Template
 */
export function renderSubscriptionExpiryReminderEmail(params: {
  planName: string;
  daysRemaining: number;
  expirationDate: string;
}) {
  const safePlanName = escapeHtml(params.planName);
  const safeDays = escapeHtml(String(params.daysRemaining));
  const safeExpDate = escapeHtml(params.expirationDate);
  const subject = `Your DocuNexa ${params.planName} expires in ${params.daysRemaining} days`;
  const previewText = `Your subscription will end on ${params.expirationDate}. Renew manually to retain ad-free access.`;

  const html = wrapEmailHtml(`
    <div style="text-align: center; margin-bottom: 24px;">
      <span style="display: inline-block; padding: 4px 12px; background: ${BRAND_COLORS.amberBg}; color: ${BRAND_COLORS.amber}; border-radius: 9999px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
        Renewal Notice
      </span>
      <h1 class="email-heading" style="margin: 16px 0 8px 0; color: ${BRAND_COLORS.ink}; font-size: 24px; font-weight: 800; letter-spacing: -0.5px;">
        Subscription Expiring Soon
      </h1>
      <p style="margin: 0; font-size: 14px; color: ${BRAND_COLORS.muted};">
        Your ${safePlanName} access ends in <strong>${safeDays} days</strong> (${safeExpDate}).
      </p>
    </div>

    <p style="font-size: 14px; line-height: 1.6; color: ${BRAND_COLORS.ink}; margin: 0 0 16px 0;">
      DocuNexa uses non-recurring, privacy-first payments with zero automated credit card rebilling. To maintain uninterrupted ad-free tools access, you can manually renew your subscription at any time.
    </p>

    <div style="text-align: center; margin: 32px 0 20px 0;">
      <a href="${BRAND_ASSETS.siteUrl}/choose-plan" class="email-cta-btn" style="display: inline-block; background-color: ${BRAND_COLORS.navy}; color: #FFFFFF; text-decoration: none; padding: 13px 32px; font-size: 14px; font-weight: 700; border-radius: 8px;">
        Renew Subscription &rarr;
      </a>
    </div>
  `, { previewText, title: subject });

  const text = `Your DocuNexa ${params.planName} expires in ${params.daysRemaining} days

Your subscription will expire on ${params.expirationDate}.

DocuNexa never performs automatic credit card rebilling. To renew your plan without losing ad-free access, please select a renewal plan:
${BRAND_ASSETS.siteUrl}/choose-plan

DocuNexa Billing Team
${BRAND_ASSETS.siteUrl}`;

  return { subject, html, text };
}

/**
 * 9. Payment Requires Review / Ambiguous Order Template
 */
export function renderPaymentUnderReviewEmail(params: {
  orderId: string;
  planName: string;
  supportTicketUrl?: string;
}) {
  const safeOrderId = escapeHtml(params.orderId);
  const safePlanName = escapeHtml(params.planName);
  const subject = `DocuNexa Order ${params.orderId} — Payment Under Administrative Review`;
  const previewText = `Your payment order is being verified by our operations team. Funds are completely safe.`;

  const html = wrapEmailHtml(`
    <div style="text-align: center; margin-bottom: 24px;">
      <span style="display: inline-block; padding: 4px 12px; background: ${BRAND_COLORS.amberBg}; color: ${BRAND_COLORS.amber}; border-radius: 9999px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
        Under Review
      </span>
      <h1 class="email-heading" style="margin: 16px 0 8px 0; color: ${BRAND_COLORS.ink}; font-size: 24px; font-weight: 800; letter-spacing: -0.5px;">
        Payment Verification in Progress
      </h1>
      <p style="margin: 0; font-size: 14px; color: ${BRAND_COLORS.muted};">
        Order ID: <span style="font-family: monospace; font-weight: 700; color: ${BRAND_COLORS.ink};">${safeOrderId}</span>
      </p>
    </div>

    <p style="font-size: 14px; line-height: 1.6; color: ${BRAND_COLORS.ink}; margin: 0 0 16px 0;">
      We detected a payment corresponding to your order, but automated verification required manual review (for example, slight timestamp variance or concurrent deposit matching).
    </p>

    <div style="background: ${BRAND_COLORS.paper}; border: 1px solid ${BRAND_COLORS.border}; border-radius: 12px; padding: 18px; margin: 20px 0;">
      <p style="margin: 0; font-size: 13px; line-height: 1.5; color: ${BRAND_COLORS.ink};">
        <strong>Your funds are completely safe.</strong> Our operations team reviews pending orders promptly (usually within 1 to 2 hours). As soon as review is complete, your ${safePlanName} entitlement will activate immediately.
      </p>
    </div>

    <p style="font-size: 13px; color: ${BRAND_COLORS.muted}; line-height: 1.6; margin: 20px 0 0 0;">
      If you have questions or transaction receipts to share, reply directly to this email or reach us on Telegram at <a href="${BRAND_ASSETS.telegramSupportUrl}" style="color: ${BRAND_COLORS.navy}; text-decoration: underline;">@docunexa_bot</a>.
    </p>
  `, { previewText, title: subject });

  const text = `DocuNexa Order ${params.orderId} — Payment Under Administrative Review

We detected payment for your order (${params.orderId}), but automatic matching required manual review.

Your funds are completely safe. An administrator will review and associate your transaction shortly.

If you have questions, contact us at ${BRAND_ASSETS.supportEmail} or on Telegram at ${BRAND_ASSETS.telegramSupportUrl}.

DocuNexa Operations Desk
${BRAND_ASSETS.siteUrl}`;

  return { subject, html, text };
}

/**
 * 10. Customer Support Response Template
 */
export function renderSupportResponseEmail(params: {
  ticketId: string;
  customerName?: string;
  responseMessage: string;
  originalInquiry?: string;
}) {
  const safeTicketId = escapeHtml(params.ticketId);
  const safeResponseMessage = escapeHtml(params.responseMessage).replace(/\n/g, '<br/>');
  const safeOriginalInquiry = params.originalInquiry ? escapeHtml(params.originalInquiry).replace(/\n/g, '<br/>') : undefined;
  const subject = `DocuNexa Support: Response to Ticket #${params.ticketId}`;
  const previewText = `Update regarding your support request #${params.ticketId}`;

  const html = wrapEmailHtml(`
    <div style="text-align: center; margin-bottom: 24px;">
      <span style="display: inline-block; padding: 4px 12px; background: rgba(31, 58, 95, 0.08); color: ${BRAND_COLORS.navy}; border-radius: 9999px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
        Help Desk Response
      </span>
      <h1 class="email-heading" style="margin: 16px 0 8px 0; color: ${BRAND_COLORS.ink}; font-size: 24px; font-weight: 800; letter-spacing: -0.5px;">
        Support Ticket #${safeTicketId}
      </h1>
    </div>

    <div style="font-size: 14px; line-height: 1.6; color: ${BRAND_COLORS.ink}; margin: 0 0 24px 0;">
      ${safeResponseMessage}
    </div>

    ${safeOriginalInquiry ? `
    <div style="background: ${BRAND_COLORS.paper}; border-left: 3px solid ${BRAND_COLORS.navy}; padding: 12px 16px; margin: 24px 0; font-size: 13px; color: ${BRAND_COLORS.muted};">
      <strong>Your Inquiry:</strong><br/>
      ${safeOriginalInquiry}
    </div>` : ''}

    <p style="font-size: 12px; color: ${BRAND_COLORS.muted}; margin: 24px 0 0 0; border-top: 1px solid ${BRAND_COLORS.border}; padding-top: 16px;">
      You can reply directly to this email to continue the conversation with our support team.
    </p>
  `, { previewText, title: subject });

  const text = `DocuNexa Support: Ticket #${params.ticketId}

${params.responseMessage}

${params.originalInquiry ? `Your Inquiry:\n${params.originalInquiry}\n\n` : ''}You can reply directly to this email to continue the conversation.

DocuNexa Help Desk
${BRAND_ASSETS.siteUrl}`;

  return { subject, html, text };
}

/**
 * Professional HTML Email Signature
 * Optimized for Gmail, Google Workspace, Outlook, Apple Mail, and Thunderbird.
 */
export function getProfessionalEmailSignature(): string {
  return `<!-- DOCUNEXA OFFICIAL PROFESSIONAL EMAIL SIGNATURE -->
<table cellpadding="0" cellspacing="0" border="0" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 13px; line-height: 1.4; color: #1C1B19; max-width: 500px;">
  <tr>
    <td style="vertical-align: middle; padding-right: 18px; border-right: 2px solid #1F3A5F;">
      <a href="https://docunexa.pro.et" target="_blank" style="text-decoration: none;">
        <img src="https://docunexa.pro.et/images/docunexa-brandmark.png" alt="DocuNexa" width="54" height="54" style="display: block; border-radius: 12px; border: 0;" />
      </a>
    </td>
    <td style="vertical-align: middle; padding-left: 18px;">
      <div style="font-size: 15px; font-weight: 800; color: #1F3A5F; letter-spacing: -0.3px;">
        DocuNexa Support & Security
      </div>
      <div style="font-size: 11px; font-weight: 500; color: #6E6A63; margin-top: 2px;">
        Every PDF tool. One simple workspace.
      </div>
      <div style="font-size: 11px; margin-top: 6px; color: #6E6A63;">
        <a href="https://docunexa.pro.et" target="_blank" style="color: #1F3A5F; font-weight: 600; text-decoration: none;">docunexa.pro.et</a>
        &nbsp;&bull;&nbsp;
        <a href="mailto:docunexa.security@gmail.com" style="color: #6E6A63; text-decoration: none;">docunexa.security@gmail.com</a>
        &nbsp;&bull;&nbsp;
        <a href="https://t.me/docunexa_bot" target="_blank" style="color: #1F3A5F; text-decoration: none;">@docunexa_bot</a>
      </div>
    </td>
  </tr>
  <tr>
    <td colspan="2" style="padding-top: 10px;">
      <div style="font-size: 10px; color: #9CA3AF; line-height: 1.3;">
        DocuNexa provides client-side document processing: all standard PDF operations execute directly in your web browser.
      </div>
    </td>
  </tr>
</table>
<!-- END DOCUNEXA EMAIL SIGNATURE -->`;
}

