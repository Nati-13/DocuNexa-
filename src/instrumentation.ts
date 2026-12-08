import type { Instrumentation } from 'next';

const ALLOWED_ROUTE_TYPES = ['render', 'route', 'action', 'middleware'] as const;
const ALLOWED_ROUTER_KINDS = ['App Router', 'Pages Router'] as const;
const ALLOWED_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;

/**
 * Persist uncaught Next.js request failures to the Admin error tracker.
 *
 * Deliberately stores route templates and allowlisted metadata only. Concrete
 * request paths, query strings, headers, cookies, raw exception messages,
 * request bodies, and document contents are not copied into monitoring data.
 */
export const onRequestError: Instrumentation.onRequestError = async (
  error,
  request,
  context,
) => {
  // The Admin Supabase client and error fingerprint helper use Node-only APIs.
  // Edge-runtime failures remain available in the platform runtime logs.
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;

  const routeType = (ALLOWED_ROUTE_TYPES as readonly string[]).includes(context.routeType)
    ? context.routeType
    : 'unknown';
  const routerKind = (ALLOWED_ROUTER_KINDS as readonly string[]).includes(context.routerKind)
    ? context.routerKind
    : 'unknown';
  const method = (ALLOWED_METHODS as readonly string[]).includes(request.method.toUpperCase())
    ? request.method.toUpperCase()
    : 'UNKNOWN';
  const route = typeof context.routePath === 'string' && context.routePath.startsWith('/')
    ? context.routePath.slice(0, 240)
    : '/unknown-server-route';
  const digest =
    typeof error === 'object' &&
    error !== null &&
    'digest' in error &&
    typeof error.digest === 'string'
      ? error.digest.slice(0, 80)
      : undefined;

  try {
    const { recordSystemError } = await import('@/lib/monitoring/errorTracker');
    await recordSystemError({
      source: 'server',
      severity: 'critical',
      code: 'NEXT_SERVER_REQUEST_ERROR',
      message: `Unhandled server exception in ${routeType}.`,
      route,
      details: {
        routerKind,
        routeType,
        method,
        digest,
      },
    });
  } catch {
    // Monitoring must not cause a second failure while Next.js handles the first.
    console.error('[DocuNexa instrumentation] Unable to persist server error event.');
  }
};
