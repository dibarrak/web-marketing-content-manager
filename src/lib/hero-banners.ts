/**
 * Helpers for the "Automatized Hero Banners" CMS collection.
 *
 * `sitios-destino` (PlainText) is the new multi-destination field: destinations
 * separated by commas, or `all`. The Hero Banner component reads it from
 * `data-site-targets`. `pagina-despliegue` (Option, one value) is LEGACY: it is
 * only used while `sitios-destino` is empty. Remove it once every item migrated.
 */

export const HERO_BANNER_SITES = [
  'Home',
  'Promociones',
  'Registrate hoy',
  'Amazon',
  'Temu',
  'Prototype',
  'Longtail',
] as const;

export const HERO_BANNER_ALL = 'all';

const SEPARATOR = /[,;|]/;

const canonical = (value: string): string | undefined =>
  HERO_BANNER_SITES.find((s) => s.toLowerCase() === value.trim().toLowerCase());

const tokens = (raw: string | null | undefined): string[] =>
  (raw ?? '')
    .split(SEPARATOR)
    .map((t) => t.trim())
    .filter(Boolean);

/** Selected destinations in canonical casing/order. `all` collapses everything else. */
export function parseSitiosDestino(raw: string | null | undefined): string[] {
  const t = tokens(raw);
  if (t.some((x) => x === HERO_BANNER_ALL || x === '*')) return [HERO_BANNER_ALL];
  const picked = new Set(t.map(canonical).filter((s): s is NonNullable<typeof s> => !!s));
  return HERO_BANNER_SITES.filter((s) => picked.has(s));
}

export function serializeSitiosDestino(sites: readonly string[]): string {
  if (sites.includes(HERO_BANNER_ALL)) return HERO_BANNER_ALL;
  return HERO_BANNER_SITES.filter((s) => sites.includes(s)).join(', ');
}

export function isValidSitiosDestino(raw: string | null | undefined): boolean {
  const t = tokens(raw);
  return t.every((x) => x === HERO_BANNER_ALL || x === '*' || canonical(x) !== undefined);
}

/**
 * Effective destinations of an item: the new field wins; otherwise the legacy
 * single value. Mirrors the component's `matchesSiteTarget`.
 */
export function effectiveSites(sitiosDestino: unknown, paginaDespliegue: unknown): string[] {
  const multi = typeof sitiosDestino === 'string' ? parseSitiosDestino(sitiosDestino) : [];
  if (multi.length) return multi;
  const legacy = typeof paginaDespliegue === 'string' ? paginaDespliegue.trim() : '';
  return legacy ? [canonical(legacy) ?? legacy] : [];
}

export function isLegacyOnly(sitiosDestino: unknown, paginaDespliegue: unknown): boolean {
  const hasMulti = typeof sitiosDestino === 'string' && sitiosDestino.trim() !== '';
  const hasLegacy = typeof paginaDespliegue === 'string' && paginaDespliegue.trim() !== '';
  return !hasMulti && hasLegacy;
}

/** List filter: does the item show on `site`? */
export function heroMatchesSite(sitiosDestino: unknown, paginaDespliegue: unknown, site: string): boolean {
  if (!site) return true;
  const sites = effectiveSites(sitiosDestino, paginaDespliegue);
  return sites.includes(HERO_BANNER_ALL) || sites.includes(canonical(site) ?? site);
}
