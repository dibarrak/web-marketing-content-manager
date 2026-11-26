import { describe, expect, it } from 'vitest';
import {
  effectiveSites,
  heroMatchesSite,
  isLegacyOnly,
  isValidSitiosDestino,
  parseSitiosDestino,
  serializeSitiosDestino,
} from './hero-banners';

describe('hero-banners sitios-destino', () => {
  it('parses and serializes in canonical order', () => {
    expect(parseSitiosDestino('amazon, Home')).toEqual(['Home', 'Amazon']);
    expect(serializeSitiosDestino(['Amazon', 'Home'])).toBe('Home, Amazon');
    expect(parseSitiosDestino('Home, all')).toEqual(['all']);
  });
  it('validates tokens', () => {
    expect(isValidSitiosDestino('Home, Temu')).toBe(true);
    expect(isValidSitiosDestino('Foo')).toBe(false);
    expect(isValidSitiosDestino('')).toBe(true);
  });
  it('new field wins over legacy', () => {
    expect(effectiveSites('Home, Amazon', 'Longtail')).toEqual(['Home', 'Amazon']);
    expect(effectiveSites('', 'Longtail')).toEqual(['Longtail']);
    expect(effectiveSites(null, null)).toEqual([]);
  });
  it('filters by site using both fields', () => {
    expect(heroMatchesSite('Home, Amazon', null, 'Amazon')).toBe(true);
    expect(heroMatchesSite('', 'Home', 'Home')).toBe(true);
    expect(heroMatchesSite('Home', 'Amazon', 'Amazon')).toBe(false);
    expect(heroMatchesSite('all', null, 'Temu')).toBe(true);
  });
  it('detects legacy-only items', () => {
    expect(isLegacyOnly('', 'Home')).toBe(true);
    expect(isLegacyOnly('Home', 'Home')).toBe(false);
  });
});
