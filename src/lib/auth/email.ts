import nodemailer, { type Transporter } from 'nodemailer';
import { renderPasswordResetEmail, renderWelcomeEmail } from '@/lib/email/templates';

/**
 * Email dispatcher for DocuNexa.
 * Delivers six-character password recovery codes using dedicated Gmail SMTP.
 */

export interface SendResetEmailParams {
  to: string;
  code: string;
  transporter?: Transporter;
}

export interface SendWelcomeEmailParams {
  to: string;
  transporter?: Transporter;
  requestId?: string;
}

/**
 * Returns true if the required server-side SMTP credentials are configured.
 */
export function isSmtpConfigured(): boolean {
  // Real SMTP delivery is allowed ONLY in actual Vercel Production deployments.
  // Preview, local development, and unknown environments must fail closed.
  if (process.env.VERCEL_ENV !== 'production') {
    return false;
  }
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  return Boolean(user && pass);
}

/**
 * Helper to retrieve server-side SMTP configuration safely.
 */
export function getSmtpConfig() {
  const host = process.env.SMTP_HOST?.trim() || 'smtp.gmail.com';
  const port = parseInt(process.env.SMTP_PORT?.trim() || '465', 10);
  const secureEnv = process.env.SMTP_SECURE?.trim();
  const secure = secureEnv !== undefined ? secureEnv.toLowerCase() === 'true' || secureEnv === '1' : port === 465;
  const user = process.env.SMTP_USER?.trim() || '';
  // Gmail app passwords can include spaces (e.g. "hvez mpse tesq szrm"); strip whitespace for reliable SMTP auth
  const pass = process.env.SMTP_PASS ? process.env.SMTP_PASS.replace(/\s+/g, '') : '';
  const from = process.env.EMAIL_FROM?.trim() || (user ? `DocuNexa Security <${user}>` : 'DocuNexa Security <docunexa.security@gmail.com>');

  return { host, port, secure, user, pass, from };
}

/**
 * Sends a six-character password reset code via Gmail SMTP.
 */
export async function sendPasswordResetEmail({
  to,
  code,
  transporter: customTransporter,
}: SendResetEmailParams): Promise<{ success: boolean; error?: string }> {
  const { subject, html: htmlContent, text: textContent } = renderPasswordResetEmail({ code });

  // If a mock or custom transporter was explicitly provided (e.g. in test suites), use it directly
  if (customTransporter) {
    try {
      const { from } = getSmtpConfig();
      await customTransporter.sendMail({
        from,
        to,
        subject,
        text: textContent,
        html: htmlContent,
      });
      return { success: true };
    } catch (err: any) {
      return handleSmtpError(err);
    }
  }

  // 1. Guard against sending real SMTP emails in Vercel Preview deployments
  if (process.env.VERCEL_ENV === 'preview') {
    return {
      success: false,
      error: 'Password reset email delivery is disabled in preview deployments.',
    };
  }

  // 2. In unit test environments without mock transporter, simulate successful delivery without real SMTP
  if (process.env.NODE_ENV === 'test' && !process.env.FORCE_SMTP_TEST) {
    return { success: true };
  }

  // 3. Real SMTP delivery is permitted ONLY on Vercel Production deployments
  if (process.env.VERCEL_ENV !== 'production') {
    return {
      success: false,
      error: 'Real SMTP email delivery is permitted only on Vercel Production deployments.',
    };
  }

  // 4. Check if SMTP credentials are configured
  if (!isSmtpConfigured()) {
    return {
      success: false,
      error: 'Password reset email service is currently not configured or unavailable.',
    };
  }

  try {
    const { host, port, secure, user, pass, from } = getSmtpConfig();

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: {
        user,
        pass,
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 10000,
    });

    await transporter.sendMail({
      from,
      to,
      subject,
      text: textContent,
      html: htmlContent,
    });

    return { success: true };
  } catch (err: any) {
    return handleSmtpError(err);
  }
}

/**
 * Sends an automated customer welcome email upon successful account registration.
 * Non-critical notification: failure to deliver does not undo account registration.
 */
export async function sendWelcomeEmail({
  to,
  transporter: customTransporter,
  requestId,
}: SendWelcomeEmailParams): Promise<{ success: boolean; error?: string }> {
  const { subject, html: htmlContent, text: textContent } = renderWelcomeEmail({ email: to });

  // Custom mock transporter for testing
  if (customTransporter) {
    try {
      const { from } = getSmtpConfig();
      await customTransporter.sendMail({
        from,
        to,
        subject,
        text: textContent,
        html: htmlContent,
      });
      return { success: true };
    } catch (err: any) {
      return handleSmtpError(err);
    }
  }

  // 1. Guard against sending real SMTP emails in Vercel Preview deployments
  if (process.env.VERCEL_ENV === 'preview') {
    return {
      success: false,
      error: 'Welcome email delivery is disabled in preview deployments.',
    };
  }

  // 2. In unit test environments without mock transporter, simulate successful delivery without real SMTP
  if (process.env.NODE_ENV === 'test' && !process.env.FORCE_SMTP_TEST) {
    return { success: true };
  }

  // 3. Real SMTP delivery is permitted ONLY on Vercel Production deployments
  if (process.env.VERCEL_ENV !== 'production') {
    return {
      success: false,
      error: 'Real SMTP email delivery is permitted only on Vercel Production deployments.',
    };
  }

  // 4. Check if SMTP credentials are configured
  if (!isSmtpConfigured()) {
    return {
      success: false,
      error: 'SMTP service is currently not configured or unavailable.',
    };
  }

  try {
    const { host, port, secure, user, pass, from } = getSmtpConfig();

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: {
        user,
        pass,
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 10000,
    });

    await transporter.sendMail({
      from,
      to,
      subject,
      text: textContent,
      html: htmlContent,
    });

    return { success: true };
  } catch (err: any) {
    return handleSmtpError(err);
  }
}

/**
 * Handles SMTP delivery errors safely without logging sensitive passwords, codes, or private account details.
 */
function handleSmtpError(err: any): { success: boolean; error: string } {
  const errCode = (err?.code || '').toString().toUpperCase();
  const responseCode = err?.responseCode;
  const msg = (err?.message || '').toLowerCase();

  let safeMessage = 'Failed to deliver recovery email.';

  if (
    errCode === 'EAUTH' ||
    responseCode === 535 ||
    msg.includes('invalid login') ||
    msg.includes('badcredentials') ||
    msg.includes('username and password not accepted')
  ) {
    console.error('[SMTP Provider Diagnostic] code=AUTH_FAILED, reason=SMTP authentication rejected');
    safeMessage = 'Email service authentication failed.';
  } else if (
    ['ECONNECTION', 'ETIMEDOUT', 'ENOTFOUND', 'ECONNREFUSED', 'ESOCKET'].includes(errCode) ||
    msg.includes('timeout') ||
    msg.includes('connect')
  ) {
    console.error(`[SMTP Provider Diagnostic] code=${errCode || 'NETWORK_ERROR'}, reason=Connection failure`);
    safeMessage = 'Network error communicating with email service.';
  } else if (
    responseCode === 550 ||
    responseCode === 553 ||
    responseCode === 554 ||
    msg.includes('rejected') ||
    msg.includes('mailbox unavailable')
  ) {
    console.error(`[SMTP Provider Diagnostic] code=DELIVERY_REJECTED, status=${responseCode || 'REJECTED'}`);
    safeMessage = 'Recipient or message delivery was rejected by the mail server.';
  } else {
    console.error(`[SMTP Provider Diagnostic] code=${errCode || 'DELIVERY_ERROR'}, status=${responseCode || 'ERROR'}`);
    safeMessage = 'Failed to deliver recovery email.';
  }

  return { success: false, error: safeMessage };
}


/**
 * Verification codes may be sent in Production, or in the explicitly
 * enabled Preview branch used for authenticated QA. Password reset and
 * welcome-email dispatch retain their existing Production-only gates.
 */
export function isEmailVerificationSmtpAllowed(): boolean {
  if (process.env.VERCEL_ENV === 'production') return true;
  return (
    process.env.VERCEL_ENV === 'preview' &&
    process.env.DOCUNEXA_PREVIEW_EMAIL_VERIFICATION_ENABLED === 'true'
  );
}

/**
 * Sends a branded eight-character email ownership code using the existing
 * Gmail SMTP account. The From address is aligned to the authenticated SMTP
 * username instead of allowing a mismatched custom sender.
 */
export async function sendEmailVerificationCode({
  to,
  code,
  transporter: customTransporter,
}: {
  to: string;
  code: string;
  transporter?: Transporter;
}): Promise<{ success: boolean; error?: string }> {
  if (!/^(?=.*[A-Z])(?=.*[2-9])[A-HJ-NP-Z2-9]{8}$/.test(code)) {
    return { success: false, error: 'Invalid email verification code.' };
  }

  const subject = 'Your DocuNexa email verification code';
  const text = [
    'DOCUNEXA — EMAIL VERIFICATION',
    '',
    'Use this code to verify your email address:',
    code,
    '',
    'To copy it, select the code in this message. On a phone, tap and hold the code, then choose Copy.',
    'The code expires in 10 minutes and can only be used once.',
    'If you did not create a DocuNexa account, you can ignore this message.',
    '',
    'DocuNexa Security',
    'docunexa.security@gmail.com',
  ].join('\n');

  // No remote images, tracking pixels, promotional content, or verification URL.
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>DocuNexa email verification</title></head>
<body style="margin:0;padding:32px 12px;background:#f4f5f7;color:#1c1b19;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:14px;">
    <tr><td style="height:6px;background:#1f3a5f;border-radius:14px 14px 0 0;font-size:0;line-height:0;">&nbsp;</td></tr>
    <tr><td style="padding:34px 30px 30px;">
      <p style="margin:0 0 20px;color:#1f3a5f;font-size:18px;font-weight:800;letter-spacing:-.3px;">DocuNexa</p>
      <p style="margin:0 0 9px;color:#6e6a63;font-size:11px;font-weight:700;letter-spacing:1px;">ACCOUNT SECURITY</p>
      <h1 style="margin:0 0 12px;color:#1c1b19;font-size:25px;line-height:1.25;">Verify your email address</h1>
      <p style="margin:0 0 24px;color:#4b5563;font-size:14px;line-height:1.65;">Enter this code on the DocuNexa verification screen to finish creating your account.</p>
      <div style="margin:0 0 10px;padding:20px 12px;background:#f8f7f3;border:1px solid #e5e7eb;border-radius:10px;text-align:center;">
        <span style="color:#1f3a5f;font-family:Consolas,'Courier New',monospace;font-size:30px;line-height:1.3;font-weight:800;letter-spacing:5px;user-select:all;-webkit-user-select:all;">${code}</span>
      </div>
      <p style="margin:0 0 22px;color:#6e6a63;font-size:12px;line-height:1.6;">To copy: select the code above. On a phone, tap and hold it, then choose <strong>Copy</strong>.</p>
      <p style="margin:0 0 8px;color:#6e6a63;font-size:12px;line-height:1.6;">This code expires in <strong>10 minutes</strong> and can be used once.</p>
      <p style="margin:18px 0 0;color:#8a8781;font-size:12px;line-height:1.6;">Didn't request this? You can safely ignore this email.</p>
    </td></tr>
    <tr><td style="padding:15px 30px;border-top:1px solid #e5e7eb;color:#8a8781;font-size:11px;line-height:1.5;">DocuNexa Security · docunexa.security@gmail.com</td></tr>
  </table>
</body></html>`;

  if (customTransporter) {
    try {
      const { user } = getSmtpConfig();
      await customTransporter.sendMail({
        from: user ? `DocuNexa Security <${user}>` : 'DocuNexa Security <docunexa.security@gmail.com>',
        to,
        subject,
        text,
        html,
      });
      return { success: true };
    } catch (error: any) {
      return handleSmtpError(error);
    }
  }

  if (process.env.NODE_ENV === 'test' && !process.env.FORCE_SMTP_TEST) {
    return { success: true };
  }

  if (!isEmailVerificationSmtpAllowed()) {
    return { success: false, error: 'Email verification delivery is disabled in this deployment environment.' };
  }

  try {
    const { host, port, secure, user, pass } = getSmtpConfig();
    if (!user || !pass) {
      return { success: false, error: 'Email verification email service is not configured.' };
    }
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 10000,
    });
    await transporter.sendMail({
      from: `DocuNexa Security <${user}>`,
      to,
      subject,
      text,
      html,
    });
    return { success: true };
  } catch (error: any) {
    return handleSmtpError(error);
  }
}
