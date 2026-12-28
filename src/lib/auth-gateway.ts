/**
 * HTTP allowlist in front of Better Auth's handler (PRODU-105161 / 105162).
 *
 * Better Auth exposes ~40 endpoints (sign-up, update-user, verify-email,
 * reset-password, admin/*, …). The panel only needs four over HTTP; everything
 * else (createUser, removeUser, …) is invoked server-side via `auth.api.*`,
 * which does not go through this gateway. Unknown or unused endpoints get a
 * uniform 404 so their behavior can't be probed or abused.
 */
import { safeRedirectPath } from './safe-redirect';

export const ALLOWED_AUTH_ROUTES: Record<string, readonly string[]> = {
  '/sign-in/email': ['POST'],
  '/sign-out': ['POST'],
  '/get-session': ['GET'],
  '/change-password': ['POST'],
};

const CALLBACK_FIELDS = ['callbackURL', 'redirectTo', 'errorCallbackURL', 'newUserCallbackURL'];

const notFound = () =>
  new Response(JSON.stringify({ error: 'Not found' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json' },
  });

/**
 * @param authPath path relative to the auth mount, e.g. "/sign-in/email".
 * @returns a Response to short-circuit with, or null to let Better Auth handle it.
 */
export async function guardAuthRequest(
  request: Request,
  authPath: string,
  base: string,
): Promise<Response | null> {
  const path = authPath.replace(/\/+$/, '') || '/';
  const methods = ALLOWED_AUTH_ROUTES[path];
  if (!methods || !methods.includes(request.method.toUpperCase())) return notFound();

  // Callback/redirect parameters must be relative paths under the app base.
  const url = new URL(request.url);
  const candidates: unknown[] = CALLBACK_FIELDS.map((f) => url.searchParams.get(f));
  if (request.method.toUpperCase() === 'POST') {
    const body = (await request.clone().json().catch(() => null)) as Record<string, unknown> | null;
    if (body && typeof body === 'object') candidates.push(...CALLBACK_FIELDS.map((f) => body[f]));
  }
  for (const value of candidates) {
    if (value == null) continue;
    if (typeof value !== 'string' || safeRedirectPath(value, base, '') === '') {
      return new Response(JSON.stringify({ error: 'Invalid redirect' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }
  return null;
}
