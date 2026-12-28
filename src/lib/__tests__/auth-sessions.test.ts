/**
 * Integration tests against the real Better Auth config (createAuth) on an
 * in-memory database. Covers PRODU-105161 acceptance criteria for sessions.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { hashPassword } from 'better-auth/crypto';
import { createAuth } from '@lib/auth';

const ORIGIN = 'http://localhost:4321';
const PASSWORD = 'correct-horse-battery';
const env = { BETTER_AUTH_SECRET: 'test-secret-not-real-0123456789abcdef', BETTER_AUTH_URL: ORIGIN };

type Db = Record<string, Record<string, unknown>[]>;
let db: Db;
let auth: ReturnType<typeof createAuth>;

function cookiesFrom(res: Response): string {
  return res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .filter((c) => !c.endsWith('='))
    .join('; ');
}

function call(path: string, init: { method?: string; cookie?: string; body?: unknown; origin?: string | null } = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (init.cookie) headers.Cookie = init.cookie;
  if (init.origin !== null) headers.Origin = init.origin ?? ORIGIN;
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: init.method ?? (init.body !== undefined ? 'POST' : 'GET'),
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    }),
  );
}

async function getSession(cookie: string) {
  const res = await call('/get-session', { cookie });
  return res.status === 200 ? await res.json() : null;
}

async function signIn(password = PASSWORD) {
  const res = await call('/sign-in/email', { body: { email: 'editor@kueski.com', password } });
  expect(res.status).toBe(200);
  return cookiesFrom(res);
}

beforeEach(async () => {
  db = { user: [], session: [], account: [], verification: [], rateLimit: [] };
  auth = createAuth(memoryAdapter(db), env);
  const ctx = await auth.$context;
  const user = await ctx.internalAdapter.createUser({ email: 'editor@kueski.com', name: 'Editor', emailVerified: true });
  await ctx.internalAdapter.linkAccount({
    userId: user.id,
    providerId: 'credential',
    accountId: user.id,
    password: await hashPassword(PASSWORD),
  });
});

describe('registration (F2)', () => {
  it.each([null, ORIGIN])('sign-up is rejected and creates no user (Origin=%s)', async (origin) => {
    const before = db.user.length;
    const fresh = await call('/sign-up/email', { origin, body: { email: 'x@fldubai.com', password: PASSWORD, name: 'x' } });
    const existing = await call('/sign-up/email', { origin, body: { email: 'editor@kueski.com', password: PASSWORD, name: 'x' } });
    expect(fresh.status).toBeGreaterThanOrEqual(400);
    expect(db.user.length).toBe(before);
    expect(fresh.headers.getSetCookie()).toHaveLength(0);
    // Same status and body whether or not the email exists.
    expect(existing.status).toBe(fresh.status);
    expect(await existing.text()).toBe(await fresh.text());
  });

  it('login failure is identical for unknown email and wrong password', async () => {
    const unknown = await call('/sign-in/email', { body: { email: 'nobody@kueski.com', password: PASSWORD } });
    const wrong = await call('/sign-in/email', { body: { email: 'editor@kueski.com', password: 'wrong-password-123' } });
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(await unknown.text()).toBe(await wrong.text());
  });
});

describe('session invalidation (F4)', () => {
  it('does not issue the session_data cache cookie', async () => {
    const res = await call('/sign-in/email', { body: { email: 'editor@kueski.com', password: PASSWORD } });
    expect(res.headers.getSetCookie().some((c) => c.includes('session_data'))).toBe(false);
  });

  it('old cookies stop working after sign-out (incl. update-user)', async () => {
    const cookie = await signIn();
    expect(await getSession(cookie)).not.toBeNull();
    expect((await call('/sign-out', { cookie, body: {} })).status).toBe(200);
    expect(await getSession(cookie)).toBeNull();
    const upd = await call('/update-user', { cookie, body: { name: 'pwned' } });
    expect(upd.status).toBe(401);
    expect(upd.headers.getSetCookie()).toHaveLength(0);
  });

  it('old cookies stop working after server-side revocation (admin deletes session rows)', async () => {
    const cookie = await signIn();
    db.session.length = 0; // what setPasswordForUser / PATCH /api/admin/users do
    expect(await getSession(cookie)).toBeNull();
    expect((await call('/update-user', { cookie, body: { name: 'pwned' } })).status).toBe(401);
  });

  it('changing the password invalidates other sessions', async () => {
    const stolen = await signIn();
    const mine = await signIn();
    const res = await call('/change-password', {
      cookie: mine,
      body: { currentPassword: PASSWORD, newPassword: 'brand-new-password-1', revokeOtherSessions: true },
    });
    expect(res.status).toBe(200);
    expect(await getSession(stolen)).toBeNull();
    expect((await call('/update-user', { cookie: stolen, body: { name: 'pwned' } })).status).toBe(401);
  });
});
