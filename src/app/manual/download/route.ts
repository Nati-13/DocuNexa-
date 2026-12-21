import { renderStandaloneManualHtml } from '@/lib/manual/manualContent';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export function GET(): Response {
  const html = renderStandaloneManualHtml();
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Disposition': 'attachment; filename="DocuNexa-User-Manual.html"',
      'Cache-Control': 'no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
