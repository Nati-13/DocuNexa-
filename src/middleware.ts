import { type NextFetchEvent, type NextRequest } from 'next/server';
import { updateSession } from '@/lib/supabase/middleware';
import { monitorIpAccessDryRun } from '@/lib/security/ipAccessMonitor';

export async function middleware(request: NextRequest, event: NextFetchEvent) {
  const response = await updateSession(request);

  // Run optional telemetry after the response path has completed. The monitor
  // has its own fail-open handling and can never change the response.
  event.waitUntil(
    monitorIpAccessDryRun(request).catch(() => undefined),
  );

  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico, icon.svg, apple-icon.png
     * - sw.js (service worker)
     * - static images/fonts/manifests
     */
    '/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|sw.js|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|woff|woff2)$).*)',
  ],
};
