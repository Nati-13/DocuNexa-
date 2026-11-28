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
