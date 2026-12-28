/**
 * POST /api/csp-report — public sink for Content-Security-Policy-Report-Only
 * violations. Logs a truncated summary to Workers observability; stores nothing.
 */
import type { APIRoute } from 'astro';

export const prerender = false;

const MAX_BYTES = 8 * 1024;

export const POST: APIRoute = async ({ request }) => {
  const raw = (await request.text().catch(() => '')).slice(0, MAX_BYTES);
  let report: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(raw);
    report = (parsed?.['csp-report'] ?? parsed) as Record<string, unknown>;
  } catch {
    /* ignore malformed reports */
  }
  console.warn('[csp-report]', {
    directive: report['violated-directive'] ?? report['effective-directive'],
    blocked: report['blocked-uri'],
    page: typeof report['document-uri'] === 'string' ? String(report['document-uri']).split('?')[0] : undefined,
  });
  return new Response(null, { status: 204 });
};
