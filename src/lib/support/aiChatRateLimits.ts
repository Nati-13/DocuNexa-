/**
 * Persistent, privacy-preserving request limits for the public DocuNexa website
 * AI support endpoint. The shared API guard hashes the trusted client IP and
 * stores only the resulting key in the rate_limits table.
 */
export const SUPPORT_CHAT_RATE_LIMITS = {
  perMinute: 10,
  perDay: 100,
  failClosedOnUnavailable: true,
} as const;
