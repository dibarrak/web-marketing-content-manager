import type { APIRoute } from 'astro';
import { getAuth } from '@lib/auth';
import { guardAuthRequest } from '@lib/auth-gateway';

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
const AUTH_PREFIX = `${BASE}/api/auth`;

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const handle: APIRoute = async ({ request, locals }) => {
  const env = locals.runtime.env;

  if (!env?.DB || !env?.BETTER_AUTH_SECRET) {
    console.error('[auth] missing binding', { db: !!env?.DB, secret: !!env?.BETTER_AUTH_SECRET });
    return json({ error: 'Service unavailable' }, 503);
  }

  const url = new URL(request.url);
  const authPath = url.pathname.startsWith(AUTH_PREFIX)
    ? url.pathname.slice(AUTH_PREFIX.length)
    : url.pathname.replace(/^\/api\/auth/, '');

  const blocked = await guardAuthRequest(request, authPath, BASE);
  if (blocked) {
    if (blocked.status !== 404 || request.method !== 'GET') {
      // Structured log for alerting on probing (sign-up attempts, etc.).
      console.warn('[auth] blocked', {
        path: authPath,
        method: request.method,
        status: blocked.status,
        ip: request.headers.get('cf-connecting-ip'),
        ua: request.headers.get('user-agent'),
      });
    }
    return blocked;
  }

  let req = request;
  if (BASE && url.pathname.startsWith(BASE)) {
    url.pathname = url.pathname.slice(BASE.length) || '/';
    req = new Request(url.toString(), request);
  }

  try {
    const auth = getAuth(env);
    const res = await auth.handler(req);
    if (authPath === '/sign-in/email' && (res.status === 401 || res.status === 429)) {
      console.warn('[auth] sign-in rejected', {
        status: res.status,
        ip: request.headers.get('cf-connecting-ip'),
        ua: request.headers.get('user-agent'),
      });
    }
    return res;
  } catch (err) {
    // Never leak internals to the client.
    console.error('[auth]', err);
    return json({ error: 'Internal error' }, 500);
  }
};

export const GET = handle;
export const POST = handle;
