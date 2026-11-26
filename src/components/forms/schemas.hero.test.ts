import { describe, expect, it } from 'vitest';
import { heroBannerSchema } from './schemas';

const base = {
  name: 'Banner prueba',
  slug: 'banner-prueba',
  titulo: '<p>Hola</p>',
  descripcion: '<p>Desc</p>',
  'imagen-2': 'https://example.com/a.webp',
  'fechas-despliegue': '[01/12/2026] - [31/12/2026]',
};
const paths = (r: ReturnType<typeof heroBannerSchema.safeParse>) =>
  r.success ? [] : r.error.issues.map((i) => i.path.join('.'));

describe('heroBannerSchema destinos', () => {
  it('accepts sitios-destino only (legacy null)', () => {
    const r = heroBannerSchema.safeParse({ ...base, 'sitios-destino': 'Home, Amazon', 'pagina-despliegue': null });
    expect(paths(r)).toEqual([]);
  });
  it('accepts legacy only (sitios-destino empty)', () => {
    const r = heroBannerSchema.safeParse({ ...base, 'sitios-destino': '', 'pagina-despliegue': 'Home' });
    expect(paths(r)).toEqual([]);
  });
  it('accepts `all`', () => {
    expect(paths(heroBannerSchema.safeParse({ ...base, 'sitios-destino': 'all' }))).toEqual([]);
  });
  it('rejects when neither field has a value', () => {
    const r = heroBannerSchema.safeParse({ ...base, 'sitios-destino': '', 'pagina-despliegue': null });
    expect(paths(r)).toContain('sitios-destino');
  });
  it('rejects unknown sites', () => {
    const r = heroBannerSchema.safeParse({ ...base, 'sitios-destino': 'Foo' });
    expect(paths(r)).toContain('sitios-destino');
  });
});
