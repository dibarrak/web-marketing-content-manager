import { describe, expect, it } from 'vitest';
import { applySecurityHeaders, CSP_ENFORCED, cspReportOnly } from './security-headers';

describe('applySecurityHeaders', () => {
  const h = new Headers();
  applySecurityHeaders(h, '/web-marketing-content-manager');

  it('sends HSTS for one year incl. subdomains', () => {
    expect(h.get('Strict-Transport-Security')).toBe('max-age=31536000; includeSubDomains');
  });

  it('enforces a baseline CSP and reports the full policy', () => {
    expect(h.get('Content-Security-Policy')).toBe(CSP_ENFORCED);
    expect(CSP_ENFORCED).toContain("frame-ancestors 'self'");
    expect(CSP_ENFORCED).toContain("object-src 'none'");
    const ro = h.get('Content-Security-Policy-Report-Only')!;
    expect(ro).toContain("default-src 'self'");
    expect(ro).toContain("script-src 'self'");
    expect(ro).toContain('report-uri /web-marketing-content-manager/api/csp-report');
  });

  it('sets framing, sniffing and referrer protections', () => {
    expect(h.get('X-Frame-Options')).toBe('SAMEORIGIN');
    expect(h.get('X-Content-Type-Options')).toBe('nosniff');
    expect(h.get('Referrer-Policy')).toBe('no-referrer');
  });

  it('report-uri works with an empty base (local dev)', () => {
    expect(cspReportOnly('')).toContain('report-uri /api/csp-report');
  });
});
