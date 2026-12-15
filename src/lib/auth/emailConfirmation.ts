const DEFAULT_SITE_URL = 'https://docunexa.pro.et';

export function getAuthConfirmationRedirectUrl(req: Request): string {
  const configuredSiteUrl =
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    DEFAULT_SITE_URL;

  const allowedOrigins = new Set<string>();

  try {
    allowedOrigins.add(new URL(configuredSiteUrl).origin);
  } catch {
    // Invalid configured URL falls back to the known canonical DocuNexa origin.
  }
  allowedOrigins.add(DEFAULT_SITE_URL);

  if (process.env.NODE_ENV !== 'production') {
    allowedOrigins.add('http://localhost:3000');
    allowedOrigins.add('http://127.0.0.1:3000');
  }

  const requestOrigin = req.headers.get('origin');
  let targetOrigin = DEFAULT_SITE_URL;

  if (requestOrigin) {
    try {
      const parsedOrigin = new URL(requestOrigin).origin;
      if (allowedOrigins.has(parsedOrigin)) {
        targetOrigin = parsedOrigin;
      }
    } catch {
      // Ignore malformed Origin headers and use the canonical site origin.
    }
  } else {
    try {
      targetOrigin = new URL(configuredSiteUrl).origin;
    } catch {
      targetOrigin = DEFAULT_SITE_URL;
    }
  }

  const callbackUrl = new URL('/auth/callback', targetOrigin);
  callbackUrl.searchParams.set('next', '/login?confirmed=true');
  return callbackUrl.toString();
}
