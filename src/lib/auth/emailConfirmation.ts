const DEFAULT_SITE_URL = 'https://docunexa.pro.et';

function getConfiguredPreviewOrigin(value: string | undefined): string | null {
  if (!value) return null;

  try {
    const url = new URL(value.trim());
    const hostname = url.hostname.toLowerCase();
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      url.pathname !== '/' ||
      url.search ||
      url.hash ||
      hostname === 'docunexa.pro.et' ||
      !hostname.endsWith('.docunexa.pro.et')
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
    // Vercel SSO protection covers vercel.app Preview hosts. Confirmation
    // links must use a separately configured public Staging custom domain so
    // mailbox recipients do not get sent to a Vercel sign-in interstitial.
    // Never send a Staging confirmation code to the Production apex domain.
    const previewOrigin = getConfiguredPreviewOrigin(process.env.DOCUNEXA_PREVIEW_SITE_URL);
    if (!previewOrigin) {
      throw new Error(
        'A public Staging custom domain must be configured in DOCUNEXA_PREVIEW_SITE_URL before sending confirmation emails.',
      );
    }

    allowedOrigins.add(previewOrigin);
    targetOrigin = previewOrigin;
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
