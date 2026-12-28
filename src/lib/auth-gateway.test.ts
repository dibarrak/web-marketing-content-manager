import { describe, expect, it } from 'vitest';
import { guardAuthRequest } from './auth-gateway';

const BASE = '/web-marketing-content-manager';
const ORIGIN = 'https://example.test';

function req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Request(`${ORIGIN}${BASE}/api/auth${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe('guardAuthRequest', () => {
  it.each([
    ['POST', '/sign-up/email'],
    ['POST', '/update-user'],
    ['POST', '/request-password-reset'],
    ['POST', '/reset-password'],
    ['GET', '/verify-email'],
    ['POST', '/admin/create-user'],
    ['GET', '/admin/list-users'],
    ['POST', '/delete-user'],
    ['GET', '/sign-in/email'],
  ])('blocks %s %s with 404', async (method, path) => {
    const body = method === 'POST' ? { email: 'a@b.com', password: 'x'.repeat(12), name: 'x' } : undefined;
    const res = await guardAuthRequest(req(method, path, body), path, BASE);
    expect(res?.status).toBe(404);
  });

  it('sign-up response is identical for new and existing emails, with or without Origin', async () => {
    const bodies = await Promise.all(
      [
        req('POST', '/sign-up/email', { email: 'new@kueski.com', password: 'x'.repeat(12), name: 'n' }),
        req('POST', '/sign-up/email', { email: 'existing@kueski.com', password: 'x'.repeat(12), name: 'n' }, { Origin: ORIGIN }),
        req('POST', '/sign-up/email', { email: 'x@fldubai.com', password: 'x'.repeat(12), name: 'n' }, { 'User-Agent': 'curl/8.0' }),
      ].map(async (r) => {
        const res = await guardAuthRequest(r, '/sign-up/email', BASE);
        return `${res?.status}:${await res?.text()}`;
      }),
    );
    expect(new Set(bodies).size).toBe(1);
  });

  it.each([
    ['POST', '/sign-in/email'],
    ['POST', '/sign-out'],
    ['GET', '/get-session'],
    ['POST', '/change-password'],
    ['POST', '/sign-out/'],
  ])('allows %s %s', async (method, path) => {
    const res = await guardAuthRequest(req(method, path, method === 'POST' ? {} : undefined), path, BASE);
    expect(res).toBeNull();
  });

  it.each(['https://evil.com', '//evil.com', '/\\evil.com', 'javascript:alert(1)', `${BASE}/../../x`])(
    'rejects callbackURL %j on sign-in',
    async (cb) => {
      const r = req('POST', '/sign-in/email', { email: 'a@b.com', password: 'p', callbackURL: cb });
      expect((await guardAuthRequest(r, '/sign-in/email', BASE))?.status).toBe(400);
    },
  );

  it('rejects callbackURL in the query string', async () => {
    const r = new Request(`${ORIGIN}${BASE}/api/auth/sign-in/email?callbackURL=https://evil.com`, {
      method: 'POST',
      body: '{}',
    });
    expect((await guardAuthRequest(r, '/sign-in/email', BASE))?.status).toBe(400);
  });

  it('accepts a relative callbackURL under the base', async () => {
    const r = req('POST', '/sign-in/email', { email: 'a@b.com', password: 'p', callbackURL: `${BASE}/dashboard` });
    expect(await guardAuthRequest(r, '/sign-in/email', BASE)).toBeNull();
  });
});
