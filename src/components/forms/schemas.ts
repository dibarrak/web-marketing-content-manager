import { z } from 'zod';
import { SLUG_PATTERN } from '@lib/slug';
import { isValidSiteTarget } from '@lib/ad-banners';
import { isValidSitiosDestino } from '@lib/hero-banners';

const slugField = z
  .string()
  .min(1, 'Requerido')
  .max(256, 'Máximo 256 caracteres')
  .regex(SLUG_PATTERN, 'Solo minúsculas, números y guiones (sin espacios)');

const nameField = z.string().min(1, 'Requerido').max(256, 'Máximo 256 caracteres');

const couponDisplayField = z
  .string()
  .min(1, 'Requerido')
  .refine(
    (v) =>
      v === 'hidden' ||
      /^\[\d{2}\/\d{2}\/\d{4}\] - \[\d{2}\/\d{2}\/\d{4}\]$/.test(v),
    'Usa "hidden" o un rango [DD/MM/YYYY] - [DD/MM/YYYY]',
  );

const imageUrl = z.string().url('URL inválida');

// Flow 1 — Coupons. All fields required per stakeholder.
export const couponSchema = z.object({
  name: nameField,
  slug: slugField,
  'coupon-title': z.string().min(1, 'Requerido'),
  'coupon-description': z.string().min(1, 'Requerido'),
  'coupon-validity-text': z.string().min(1, 'Requerido'),
  'related-merchants': z
    // Webflow returns `alt: null` for images without alt text, so use `.nullish()`
    // (accepts null and undefined). `.optional()` would reject the null and mark
    // existing images invalid when editing.
    .array(z.object({ url: imageUrl, alt: z.string().nullish() }))
    .min(1, 'Sube al menos una imagen'),
  'coupon-display': couponDisplayField,
});
export type CouponFields = z.infer<typeof couponSchema>;

// Flow 2 — Coupon Filter Lists. All required.
export const couponFilterSchema = z.object({
  name: nameField,
  slug: slugField,
  'coupon-display': couponDisplayField,
});
export type CouponFilterFields = z.infer<typeof couponFilterSchema>;

// Flow 3 — Hero Banners. Only some required (per stakeholder).
const heroPageOption = z.enum(['Home', 'Promociones', 'Registrate Hoy', 'Amazon', 'Temu', 'Prototype', 'Longtail']);
const buttonVariant = z.enum([
  'primary',
  'secondary',
  'primary - transparent',
  'secondary - outline',
  'beat',
  'beat - primary transparent',
  'beat - secondary transparent',
]);
const cornerPosition = z.enum(['Inferior izquierda', 'Inferior derecha']);
const gradientVariant = z.enum([
  'Variante 1 - Naranja',
  'Variante 2 - Azul',
  'Variante 3 - Cian-Cobalto',
  'Variante 4 - Acero-Glacial',
  'Variante 5 - La vida no espera',
  'Variante 6 - Prime Big Deals 26',
  'Variante 7 - Azul-Cielo',
]);

// Rich-text emptiness: TipTap can emit `<p></p>` when blank. Require visible content.
const richTextRequired = z
  .string()
  .min(1, 'Requerido')
  .refine((v) => v.replace(/<[^>]*>/g, '').trim().length > 0, 'Requerido');

const heroDateRange = z
  .string()
  .min(1, 'Requerido')
  .refine(
    (v) =>
      v === 'hidden' ||
      /^\[\d{2}\/\d{2}\/\d{4}\] - \[\d{2}\/\d{2}\/\d{4}\]$/.test(v),
    'Usa "hidden" o un rango [DD/MM/YYYY] - [DD/MM/YYYY]',
  );

const alternateColor = z
  .string()
  .nullish()
  .refine(
    (v) =>
      !v ||
      /^#[0-9a-fA-F]{6}$/.test(v) ||
      /^\{(?:(?:h1|h2|h3|p|all)(?:\|(?:h1|h2|h3|p|all))*),\s*#[0-9a-fA-F]{6}\}$/.test(v),
    'Formato no válido. Usa "#RRGGBB" o "{h1|h2, #RRGGBB}".',
  );

export const heroBannerSchema = z.object({
  name: nameField,
  slug: slugField,
  // Required:
  titulo: richTextRequired,
  descripcion: richTextRequired,
  'imagen-2': imageUrl,
  'fechas-despliegue': heroDateRange,
  // Multi-destination (comma-separated or `all`). Replaces the legacy `pagina-despliegue`.
  'sitios-destino': z
    .string()
    .nullish()
    .refine(isValidSitiosDestino, 'Sitio no válido. Usa los sitios de la lista o "all".'),
  // LEGACY single destination. Optional now; only used while `sitios-destino` is empty.
  'pagina-despliegue': heroPageOption.nullish(),
  // Optional. Webflow returns `null` (not `undefined`) for empty fields, so use
  // `.nullish()` (accepts both null and undefined) rather than `.optional()`.
  'imagen-cabecera': z
    .string()
    .nullish()
    .refine(
      (v) => !v || /^\{\s*\S[^,}]*,\s*(?:\d+|auto)\s*\}$/.test(v),
      'Formato inválido. Usa "{url, 150}" o "{url, auto}".',
    ),
  'texto-descripcion-auxiliar': z.string().nullish(),
  'texto-copy-auxiliar': z.string().nullish(),
  'texto-disclaimer': z.string().nullish(),
  'mostrar-boton-creacion-cuenta': z.boolean().nullish(),
  'copy-personalizado-boton-creacion-cuenta': z.string().nullish(),
  'url-personalizada-boton-creacion-cuenta': z.string().nullish(),
  'variante-boton-creacion-cuenta': buttonVariant.nullish(),
  'copy-boton-extra': z.string().nullish(),
  'url-boton-extra': z.string().nullish(),
  'variante-boton-extra': buttonVariant.nullish(),
  'color-fondo-2': z.string().nullish(),
  'color-texto-alterno': alternateColor,
  'imagen-mobile': z.string().nullish(),
  'slide-order': z.number().int().min(0).nullish(),
  'logo-de-merchant': z.string().nullish(),
  'texto-alterno-logo-merchant': z.string().nullish(),
  'variante-de-gradiente': gradientVariant.nullish(),
  // Imagen intermedia (entre textos y botones) e imagen de esquina. Tamaños en px, enteros >= 1.
  'imagen-intermedia': z.string().nullish(),
  'texto-alternativo-imagen-intermedia': z.string().nullish(),
  'ancho-maximo-imagen-intermedia': z.number().int().min(1).nullish(),
  'alto-maximo-imagen-intermedia': z.number().int().min(1).nullish(),
  'imagen-de-esquina': z.string().nullish(),
  'texto-alternativo-imagen-de-esquina': z.string().nullish(),
  'posicion-imagen-de-esquina': cornerPosition.nullish(),
  'ancho-maximo-imagen-de-esquina': z.number().int().min(1).nullish(),
  'alto-maximo-imagen-de-esquina': z.number().int().min(1).nullish(),
}).superRefine((v, ctx) => {
  if (!(v['sitios-destino'] ?? '').trim() && !v['pagina-despliegue']) {
    ctx.addIssue({ code: 'custom', path: ['sitios-destino'], message: 'Elige al menos un sitio' });
  }
});
export type HeroBannerFields = z.infer<typeof heroBannerSchema>;

// Flow 4 — Blog | Posts (Cash workspace). References are stored as Webflow item
// ids: single Reference → string, MultiReference → string[]. Reading time is
// auto-derived from the content, and the slug is auto-generated + read-only.
export const blogPostSchema = z.object({
  name: nameField,
  slug: slugField,
  // Required text/SEO:
  'post-h1': z.string().min(1, 'Requerido'),
  // Optional in the UI: auto-filled from post-h1 on submit when left blank, so
  // the (Webflow-required) field always receives a value.
  'post-title-tag': z.string().nullish(),
  'post-meta-description': z.string().min(1, 'Requerido'),
  'post-content': richTextRequired,
  // Required reference:
  'post-category': z.string().min(1, 'Requerido'),
  // Optional text:
  'post-short-description': z.string().nullish(),
  'post-last-breadcrumb': z.string().nullish(),
  'post-image': z.string().nullish(), // hosted URL
  'post-image-alt-tex': z.string().nullish(),
  'post-audio-link': z.string().nullish(),
  // Optional references (single):
  'post-subcategory': z.string().nullish(),
  'post-author-reviewer': z.string().nullish(),
  // Optional references (multi):
  'post-disclaimer': z.array(z.string()).default([]),
  'post-breadcrumbs': z.array(z.string()).default([]),
  'post-featured-reviews': z.array(z.string()).default([]),
  'post-cta': z.array(z.string()).default([]),
  // Switches:
  'post-featured': z.boolean().nullish(),
  'post-featured-category': z.boolean().nullish(),
  'post-highlighted-blog-index-2': z.boolean().nullish(),
  // Numbers:
  'post-reading-time': z.number().int().min(0).nullish(), // auto-calculated
  'post-carousel-highlighted-blog-index': z.number().int().min(0).nullish(),
  // Date + visibility option:
  'post-published-on': z.string().nullish(),
  'post-date-visbility': z.string().nullish(), // option id
});
export type BlogPostFields = z.infer<typeof blogPostSchema>;

// Flow 5 — Comercios destacados por categoría. Every field is required in
// Webflow. `name` is the Merchant ID (not a display name), and the two
// references are stored as Webflow item ids.
export const merchantTypeOption = z.enum([
  'en-linea',
  'tienda-fisica',
  'en-linea; tienda-fisica',
]);
/** Webflow Option names for `tipo-de-comercio`. Labels live in @lib/featured-merchants. */
export type MerchantType = z.infer<typeof merchantTypeOption>;

export const featuredMerchantSchema = z.object({
  name: nameField,
  slug: slugField,
  // Webflow: integer, precision 1, negatives disallowed.
  orden: z.number({ message: 'Requerido' }).int('Debe ser un número entero').min(0, 'No puede ser negativo'),
  'nombre-del-comercio': z.string().min(1, 'Requerido'),
  categoria: z.string().min(1, 'Requerido'),
  'tipo-de-comercio': merchantTypeOption,
});
export type FeaturedMerchantFields = z.infer<typeof featuredMerchantSchema>;

// Flow 6 — Automatized Ad Banners. Mirrors the `data-*` contract of the `Ad Banner`
// code component. Image/logo are stored as hosted WEBP URLs in PlainText fields
// (`image-2` / `logo-2` — Webflow reserved the original slugs). `title` holds the
// small HTML the component sanitizes (strong, br); `site-target` is a comma list.
export const automatizedAdBannerSchema = z.object({
  name: nameField,
  slug: slugField,
  // Required (Webflow): title, href, image, show-dates, site-target.
  title: richTextRequired,
  href: z.string().min(1, 'Requerido').url('URL inválida'),
  'image-2': imageUrl,
  'show-dates': couponDisplayField,
  'site-target': z
    .string()
    .min(1, 'Elige al menos un sitio')
    .refine(isValidSiteTarget, 'Sitio no válido. Usa los sitios de la lista o "all".'),
  // Optional. Webflow returns `null` for empty fields, hence `.nullish()`.
  body: z.string().nullish(),
  'image-alt': z.string().nullish(),
  'image-wide': z.boolean().nullish(),
  'logo-2': z.string().nullish(),
  'logo-alt': z.string().nullish(),
  coupon: z.string().nullish(),
  'coupon-label': z.string().nullish(),
  cta: z.string().nullish(),
  track: z.string().nullish(),
  'new-tab': z.boolean().nullish(),
  'slide-order': z.number().int().min(0).nullish(),
});
export type AutomatizedAdBannerFields = z.infer<typeof automatizedAdBannerSchema>;

export const schemas = {
  coupons: couponSchema,
  couponFilterList: couponFilterSchema,
  heroBanners: heroBannerSchema,
  blogPosts: blogPostSchema,
  featuredMerchants: featuredMerchantSchema,
  automatizedAdBanners: automatizedAdBannerSchema,
} as const;
