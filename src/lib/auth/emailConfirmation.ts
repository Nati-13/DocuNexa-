const DEFAULT_SITE_URL = 'https://docunexa.pro.et';

function getVercelPreviewOrigin(value: string | undefined): string | null {
  if (!value) return null;

  try {
    const candidate = value.trim();
    const url = new URL(candidate.includes('://') ? candidate : `https://${candidate}`);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      !url.hostname.toLowerCase().endsWith('.vercel.app')
    ) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

export function getAuthConfirmationRedirectUrl(req: Request): string {
  const isVercelPreview = process.env.VERCEL_ENV === 'preview';
  const allowedOrigins = new Set<string>();
  let targetOrigin = DEFAULT_SITE_URL;

  if (isVercelPreview) {
    // Preview Auth uses the Staging Supabase project. Never send its confirmation
    // code to the Production custom domain, which is connected to another Auth project.
    // Prefer Vercel's stable branch alias so a user can finish verification
    // even if a new immutable deployment is created after the email is sent.
    const previewOrigins = [
      getVercelPreviewOrigin(process.env.VERCEL_BRANCH_URL),
      getVercelPreviewOrigin(process.env.VERCEL_URL),
    ].filter((origin): origin is string => Boolean(origin));

    if (previewOrigins.length === 0) {
      throw new Error('A valid Vercel Preview URL is required for email confirmation.');
    }

    previewOrigins.forEach((origin) => allowedOrigins.add(origin));
    targetOrigin = previewOrigins[0];
  } else {
    const configuredSiteUrl =
      process.env.NEXT_PUBLIC_SITE_URL ||
      process.env.NEXT_PUBLIC_APP_URL ||
      DEFAULT_SITE_URL;

    try {
      const configuredUrl = new URL(configuredSiteUrl);
      if (configuredUrl.protocol === 'https:') {
        allowedOrigins.add(configuredUrl.origin);
      }
    } catch {
      // Invalid configured URL falls back to the canonical DocuNexa origin.
    }
    allowedOrigins.add(DEFAULT_SITE_URL);

    if (process.env.NODE_ENV !== 'production') {
      allowedOrigins.add('http://localhost:3000');
      allowedOrigins.add('http://127.0.0.1:3000');
    }
  }

  const requestOrigin = req.headers.get('origin');
  if (requestOrigin) {
    try {
      const parsedOrigin = new URL(requestOrigin).origin;
      if (allowedOrigins.has(parsedOrigin) && !isVercelPreview) {
        targetOrigin = parsedOrigin;
      }
    } catch {
      // Ignore malformed Origin headers and use the safe environment origin.
    }
  }

  const callbackUrl = new URL('/auth/callback', targetOrigin);
  callbackUrl.searchParams.set('next', '/login?confirmed=true');
  return callbackUrl.toString();
}
