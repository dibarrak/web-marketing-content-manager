/**
 * "Rango" — the A–Z bucket a merchant falls into, used by the alphabetical
 * index on the public merchant listings (the a-c / d-f / … chips).
 *
 * The buckets and their exact spelling are not a choice made here: they were
 * reverse-engineered from the collection itself, where 5,289 items already
 * carry a value. Three letters per bucket, five in the last one, uppercase
 * with a hyphen, plus a `0-9` bucket for anything that does not start with a
 * letter. Verified against production (Dec 2026): this function reproduces
 * 5,281 of those 5,289 values. The 8 it disagrees with are hand-entered
 * mistakes (e.g. "Latyce" filed under S-U, "Nous Beauty" under A-C), not a
 * convention this misses.
 */

/** PlainText field slug on the Merchants collection. */
export const RANGO_FIELD = 'rango-6';

/** The eight letter buckets, in order, each covering three letters but V-Z. */
export const RANGO_BUCKETS = ['A-C', 'D-F', 'G-I', 'J-L', 'M-O', 'P-R', 'S-U', 'V-Z'] as const;

/** Bucket for names that start with a digit or a symbol ("1Fit", "+Kota"). */
export const RANGO_NUMERIC = '0-9';

export type Rango = (typeof RANGO_BUCKETS)[number] | typeof RANGO_NUMERIC;

/**
 * Bucket for a merchant name, or `null` when the name is blank.
 *
 * Only the first character counts, with accents folded first so "Óptica"
 * lands in M-O and "Ñam" in M-O — matching how the existing data is filed.
 */
export function rangoFor(name: string | null | undefined): Rango | null {
  const trimmed = (name ?? '').trim();
  if (trimmed === '') return null;

  const first = trimmed
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .charAt(0)
    .toUpperCase();

  if (first < 'A' || first > 'Z') return RANGO_NUMERIC;

  // 'A'..'Z' → 0..25, three letters per bucket; V-Z absorbs the remainder.
  const index = Math.min(Math.floor((first.charCodeAt(0) - 65) / 3), RANGO_BUCKETS.length - 1);
  return RANGO_BUCKETS[index];
}
