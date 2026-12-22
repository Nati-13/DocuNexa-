import crypto from 'node:crypto';
import { createAdminSupabaseClient } from '@/lib/supabase/server';

export type SystemErrorSource = 'client' | 'api' | 'server' | 'database';
export type SystemErrorSeverity = 'warning' | 'error' | 'critical';

function redactDiagnosticText(value: string): string {
  return value
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[redacted-email]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]')
    .replace(/\b(?:sb_secret_|sk_live_|sk_test_)[A-Za-z0-9_-]{8,}/g, '[redacted-secret]')
    .replace(/\beyJ[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[redacted-token]')
    .replace(/(password|secret|api[_-]?key|access[_-]?token)\s*[:=]\s*[^\s,;]+/gi, '$1=[redacted]')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .slice(0, 1000);
}

export function sanitizeRoute(value?: string | null): string | null {
  if (!value || typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return null;
  try {
    const pathname = new URL(value, 'https://docunexa.invalid').pathname;
    const safeSegments = pathname.split('/').map((segment) => {
      if (!segment) return segment;

      let decoded: string;
      try {
        decoded = decodeURIComponent(segment);
      } catch {
        return '[redacted]';
      }

      const containsEmail = /^[^@\s/]+@[^@\s/]+\.[^@\s/]+$/i.test(decoded);
      const containsUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(decoded);
      const containsLongNumericId = /^\d{5,}$/.test(decoded);
      const containsCredential = /^(?:sb_(?:secret|service_role)_|sk_(?:live|test)_|eyJ[A-Za-z0-9_-]{12,}\.)/i.test(decoded);
      const containsOpaqueIdentifier = /^[a-f0-9]{24,}$/i.test(decoded) || /^[A-Za-z0-9_-]{48,}$/.test(decoded);

      // Client-reported paths may contain emails, account/order IDs, or bearer-like
      // identifiers. Keep useful static route names, but never persist obvious IDs.
      if (
        containsEmail ||
        containsUuid ||
        containsLongNumericId ||
        containsCredential ||
        containsOpaqueIdentifier ||
        decoded.length > 80
      ) {
        return '[redacted]';
      }

      return segment;
    });

    return safeSegments.join('/').slice(0, 240);
  } catch {
    return null;
  }
}

export async function recordSystemError(input: {
  source: SystemErrorSource;
  severity?: SystemErrorSeverity;
  code: string;
  message: string;
  route?: string | null;
  requestId?: string | null;
  userId?: string | null;
  details?: Record<string, unknown>;
}): Promise<void> {
  try {
    const code = /^[A-Z0-9_]{3,80}$/.test(input.code) ? input.code : 'UNCLASSIFIED_ERROR';
    const message = redactDiagnosticText(input.message || 'Unspecified application error');
    const route = sanitizeRoute(input.route);
    const fingerprint = crypto
      .createHash('sha256')
      .update([input.source, code, route || '', message].join('|'))
      .digest('hex');
    const details = input.details && typeof input.details === 'object'
      ? JSON.parse(JSON.stringify(input.details, (_key, value) => (
          typeof value === 'string' ? redactDiagnosticText(value).slice(0, 200) : value
        )))
      : {};

    const admin = createAdminSupabaseClient() as any;
    const { error } = await admin.rpc('record_system_error_event', {
      p_fingerprint: fingerprint,
      p_source: input.source,
      p_severity: input.severity || 'error',
      p_error_code: code,
      p_message: message,
      p_route: route,
      p_request_id: input.requestId?.slice(0, 100) || null,
      p_environment: process.env.VERCEL_ENV || process.env.NODE_ENV || 'unknown',
      p_deployment_id: process.env.VERCEL_DEPLOYMENT_ID || null,
      p_user_id: input.userId || null,
      p_details: details,
    });
    if (error) {
      // Keep the fallback diagnostic free of request bodies, tokens, and document contents.
      console.error('[DocuNexa error tracker] persistence failed:', error.code || 'DB_WRITE_FAILED');
    }
  } catch {
    // Error tracking must never turn an application failure into a second failure.
    console.error('[DocuNexa error tracker] unavailable');
  }
}
