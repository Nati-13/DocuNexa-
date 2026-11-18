/**
 * DocuNexa — Safe Internal Redirect Sanitizer
 *
 * Protects against Open Redirect vulnerabilities (CWE-601).
 *
 * Rejection Rules:
 *  - External absolute URLs (e.g., http:, https:, ftp:, javascript:, data:, vbscript:, file:)
 *  - Protocol-relative URLs (e.g., //attacker.com, /%2f/attacker.com)
 *  - Backslashes (e.g., /\attacker.com, \attacker.com, /tools\something)
 *  - URL-encoded backslashes (%5c, %5C)
 *  - Control characters & newlines (\r, \n, null bytes, HTTP response splitting)
 *  - Malformed percent-encoding sequences (URIError)
 *  - Non-relative paths (must start with a single '/')
 *  - Unsafe internal destinations:
 *      * Auth loops: /login, /signup, /logout
 *      * Raw JSON API endpoints: /api/...
 *
 * Preservation Rules:
 *  - Legitimate relative internal paths (e.g., /tools/pdf-unit-cutter, /choose-plan)
 *  - Valid query parameters (e.g., ?range=1-5&mode=split&checkout=monthly_pro)
 *  - Valid URL fragments/hashes (e.g., #pricing, #billing)
 *
 * Fallback:
 *  - Defaults to '/account'
 */

export const SAFE_REDIRECT_FALLBACK = '/account';

export function sanitizeReturnTo(
  rawTarget: string | null | undefined,
  fallback: string = SAFE_REDIRECT_FALLBACK
): string {
  if (!rawTarget || typeof rawTarget !== 'string') {
    return fallback;
  }

  const trimmed = rawTarget.trim();
  if (!trimmed) {
    return fallback;
  }

  // 1. Reject control characters, carriage returns, newlines, and null bytes
  if (/[\x00-\x1F\x7F\r\n]/.test(trimmed)) {
    return fallback;
  }

  // 2. Reject backslashes in raw string (cross-browser normalization attacks)
  if (trimmed.includes('\\') || /%5c/i.test(trimmed)) {
    return fallback;
  }

  // 3. Must begin with a single slash '/' and NOT a double slash '//'
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return fallback;
  }

  // 4. Reject encoded slash or backslash immediately following initial slash (e.g. /%2f, /%5c)
  if (/^\/(%2f|%5c)/i.test(trimmed)) {
    return fallback;
  }

  // 5. Decode URL components safely to check for hidden evasion payloads
  let decoded: string;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    // Malformed URI percent encoding (e.g., %E0%A4%A or truncated percent)
    return fallback;
  }

  // 6. Check decoded string for backslashes, double slashes, control chars, or pseudo-protocols
  if (
    decoded.includes('\\') ||
    decoded.startsWith('//') ||
    /[\x00-\x1F\x7F\r\n]/.test(decoded) ||
    /(javascript|data|vbscript|file):/i.test(decoded)
  ) {
    return fallback;
  }

  // 7. Parse URL with dummy origin to validate RFC 3986 compliance
  try {
    const dummyOrigin = 'https://docunexa.internal';
    const parsed = new URL(trimmed, dummyOrigin);

    // Ensure origin strictly matches dummy origin (strictly relative path)
    if (parsed.origin !== dummyOrigin) {
      return fallback;
    }

    // Ensure pathname begins with '/' and not '//'
    if (!parsed.pathname.startsWith('/') || parsed.pathname.startsWith('//')) {
      return fallback;
    }

    // 8. Reject unsafe internal destinations
    const normalizedPath = parsed.pathname.toLowerCase();

    // Prevent redirect loops back to auth forms
    if (
      normalizedPath === '/login' ||
      normalizedPath === '/signup' ||
      normalizedPath === '/logout'
    ) {
      return fallback;
    }

    // Prevent redirecting users to raw JSON API endpoints
    if (normalizedPath.startsWith('/api/') || normalizedPath === '/api') {
      return fallback;
    }

    // Reconstruct sanitized relative target preserving query params and hash
    const cleanTarget = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    return cleanTarget;
  } catch {
    return fallback;
  }
}
