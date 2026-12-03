import { describe, expect, it } from 'vitest';
import { rangoFor, RANGO_BUCKETS } from './rango';

describe('rangoFor', () => {
  it('maps each letter to its three-letter bucket', () => {
    expect(rangoFor('Amie')).toBe('A-C');
    expect(rangoFor('Cashback')).toBe('A-C');
    expect(rangoFor('Didochi')).toBe('D-F');
    expect(rangoFor('Fluchos')).toBe('D-F');
    expect(rangoFor('Guess')).toBe('G-I');
    expect(rangoFor('Innova')).toBe('G-I');
    expect(rangoFor('Kids Rayon')).toBe('J-L');
    expect(rangoFor('Maraja Studio')).toBe('M-O');
    expect(rangoFor('Origen')).toBe('M-O');
    expect(rangoFor('Paper Pals')).toBe('P-R');
    expect(rangoFor('Shure Shop')).toBe('S-U');
    expect(rangoFor('Valdo MX')).toBe('V-Z');
  });

  it('puts the last five letters in V-Z, not a ninth bucket', () => {
    for (const name of ['Valdo', 'Weare', 'Xiaomi', 'Yves', 'Zara']) {
      expect(rangoFor(name)).toBe('V-Z');
    }
    expect(RANGO_BUCKETS).toHaveLength(8);
  });

  it('is case-insensitive', () => {
    expect(rangoFor('REYWELT BOOTS')).toBe('P-R');
    expect(rangoFor('piso')).toBe('P-R');
  });

  it('folds accents and ñ onto the base letter', () => {
    // How the existing data files them — "Ópticas" belongs with O, not in 0-9.
    expect(rangoFor('Ópticas Devlyn')).toBe('M-O');
    expect(rangoFor('Álvarez')).toBe('A-C');
    expect(rangoFor('Ñam')).toBe('M-O');
  });

  it('files digit- and symbol-initial names in 0-9', () => {
    // Every one of the 32 items that carry 0-9 in production starts this way.
    expect(rangoFor('1Fit')).toBe('0-9');
    expect(rangoFor('100%Pure')).toBe('0-9');
    expect(rangoFor('3/4 De Cielo')).toBe('0-9');
    expect(rangoFor('+Kota')).toBe('0-9');
  });

  it('ignores leading whitespace rather than treating it as a symbol', () => {
    expect(rangoFor('  Amie ')).toBe('A-C');
  });

  it('returns null for a blank name instead of guessing a bucket', () => {
    expect(rangoFor('')).toBeNull();
    expect(rangoFor('   ')).toBeNull();
    expect(rangoFor(null)).toBeNull();
    expect(rangoFor(undefined)).toBeNull();
  });
});
