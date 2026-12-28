/**
 * Open-redirect guard (PRODU-105162, Finding 3).
 *
 * Accepts only same-origin, app-relative paths that stay under the app's base
 * path. Anything else — absolute URLs, protocol-relative `//host`, backslash
 * tricks (`/\host`), `javascript:`/`data:` schemes, control characters, or
 * `..` segments that escape the base — falls back to `fallback`.
 *
 * The check resolves the candidate against a dummy origin (so browsers' URL
 * normalization is applied exactly as it would be on navigation) and compares
 * the resulting origin and pathname, instead of string-prefix matching on the
 * raw input.
 */
const DUMMY_ORIGIN = 'https://app.invalid';

export function safeRedirectPath(
  candidate: string | null | undefined,
  base: string,
  fallback: string,
): string {
  if (typeof candidate !== 'string' || candidate.length === 0 || candidate.length > 2048) {
    return fallback;
  }
  // Must look like a root-relative path; reject `//`, `/\` and control chars
  // before parsing (some of these normalize into other hosts).
  if (!candidate.startsWith('/') || candidate.startsWith('//') || candidate.startsWith('/\\')) {
    return fallback;
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(candidate)) return fallback;

  let resolved: URL;
  try {
    resolved = new URL(candidate, DUMMY_ORIGIN);
  } catch {
    return fallback;
  }
  if (resolved.origin !== DUMMY_ORIGIN) return fallback;

  const normalizedBase = base.replace(/\/$/, '');
  const path = resolved.pathname;
  if (normalizedBase && path !== normalizedBase && !path.startsWith(`${normalizedBase}/`)) {
    return fallback;
  }

  return `${path}${resolved.search}${resolved.hash}`;
}
