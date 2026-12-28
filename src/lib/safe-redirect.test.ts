import { describe, expect, it } from 'vitest';
import { safeRedirectPath } from './safe-redirect';

const BASE = '/web-marketing-content-manager';
const FALLBACK = `${BASE}/dashboard`;
const check = (v: string | null | undefined) => safeRedirectPath(v, BASE, FALLBACK);

describe('safeRedirectPath', () => {
  it('accepts paths under the base', () => {
    expect(check(`${BASE}/collections/abc?x=1#top`)).toBe(`${BASE}/collections/abc?x=1#top`);
    expect(check(BASE)).toBe(BASE);
  });

  it('accepts any root-relative path when base is empty (local dev)', () => {
    expect(safeRedirectPath('/dashboard', '', '/dashboard')).toBe('/dashboard');
    expect(safeRedirectPath('//evil.com', '', '/dashboard')).toBe('/dashboard');
  });

  it.each([
    null,
    undefined,
    '',
    'https://evil.com',
    'http://evil.com/web-marketing-content-manager/x',
    '//evil.com',
    '///evil.com',
    '/\\evil.com',
    '\\\\evil.com',
    '/\t/evil.com',
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    ' javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'evil.com',
    `${BASE}/../../evil`,
    `${BASE}/%2e%2e/%2e%2e/evil`,
    `${BASE}evil/x`,
    '/other-app/x',
    `/${'a'.repeat(3000)}`,
  ])('rejects %j', (v) => {
    expect(check(v)).toBe(FALLBACK);
  });

  it('normalizes dot segments that stay inside the base', () => {
    expect(check(`${BASE}/a/../dashboard`)).toBe(`${BASE}/dashboard`);
  });
});
