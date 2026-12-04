/**
 * Privacy-preserving request limits for the public DocuNexa website AI support
 * endpoint. Keys are hashed by the rate-limit service; raw client IPs are not
 * persisted in the rate_limits key.
 */
export const SUPPORT_CHAT_RATE_LIMITS = {
  perMinute: 10,
  perDay: 100,
  failClosedOnUnavailable: true,
} as const;
