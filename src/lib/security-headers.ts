/**
 * Security headers for every panel response (PRODU-105162, Finding 1).
 *
 * CSP is split in two:
 *  - ENFORCED: directives that cannot break the app (framing, <base>, plugins,
 *    form targets).
 *  - REPORT_ONLY: the full target policy. Astro islands use inline bootstrap
 *    scripts, so `script-src 'self'` must be validated through reports before
 *    it is enforced. Violations are POSTed to /api/csp-report.
 */
const FRAME_HOSTS = [
  'https://www.youtube.com',
  'https://www.youtube-nocookie.com',
  'https://player.vimeo.com',
  'https://www.instagram.com',
  'https://www.tiktok.com',
];

export const CSP_ENFORCED = [
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
].join('; ');

export function cspReportOnly(base: string): string {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self'",
    `frame-src ${FRAME_HOSTS.join(' ')}`,
    "frame-ancestors 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self'",
    `report-uri ${base}/api/csp-report`,
  ].join('; ');
}

export function applySecurityHeaders(headers: Headers, base: string): void {
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  headers.set('Content-Security-Policy', CSP_ENFORCED);
  headers.set('Content-Security-Policy-Report-Only', cspReportOnly(base));
  headers.set('X-Frame-Options', 'SAMEORIGIN');
  headers.set('X-Content-Type-Options', 'nosniff');
  // Reset links carry the token in the query string: never leak it via Referer.
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  headers.set('X-Robots-Tag', 'noindex, nofollow');
}
