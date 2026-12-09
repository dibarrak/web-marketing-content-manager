import { zodResolver } from '@hookform/resolvers/zod';
import {
  HERO_BANNER_ALL,
  HERO_BANNER_SITES,
  parseSitiosDestino,
  serializeSitiosDestino,
} from '@lib/hero-banners';
import { slugify } from '@lib/slug';
import { useEffect, useRef } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { MultiSelectField } from './fields/MultiSelectField';
import AlternateColorField from './fields/AlternateColorField';
import { ColorField } from './fields/ColorField';
import CouponDisplayField from './fields/CouponDisplayField';
import fieldStyles from './fields/fields.module.scss';
import HeaderImageField from './fields/HeaderImageField';
import RichTextField from './fields/RichTextField';
import { SelectField } from './fields/SelectField';
import SingleImageField from './fields/SingleImageField';
import { SwitchField } from './fields/SwitchField';
import { TextField } from './fields/TextField';
import styles from './form.module.scss';
import FormErrorSummary from './FormErrorSummary';
import { heroBannerSchema, type HeroBannerFields } from './schemas';

interface Props {
  collectionId: string;
  defaultValues?: Partial<HeroBannerFields>;
  onSubmit: (data: HeroBannerFields) => Promise<void> | void;
  onCancel?: () => void;
  submitting?: boolean;
  isEditing?: boolean;
}

const PAGE_OPTIONS = ['Home', 'Promociones', 'Registrate Hoy', 'Amazon', 'Temu', 'Prototype', 'Longtail'] as const;
const SITE_OPTIONS = [
  ...HERO_BANNER_SITES.map((v) => ({ value: v, label: v })),
  { value: HERO_BANNER_ALL, label: 'Todos los sitios' },
] as const;

/** "Todos los sitios" excludes the individual sites and vice versa. */
function nextSelection(prev: string[], next: string[]): string[] {
  const hadAll = prev.includes(HERO_BANNER_ALL);
  const hasAll = next.includes(HERO_BANNER_ALL);
  if (hasAll && !hadAll) return [HERO_BANNER_ALL];
  if (hasAll && hadAll && next.length > 1) return next.filter((s) => s !== HERO_BANNER_ALL);
  return next;
}

const BUTTON_VARIANTS = [
  'primary',
  'secondary',
  'primary - transparent',
  'secondary - outline',
  'beat',
  'beat - primary transparent',
  'beat - secondary transparent',
] as const;
const GRADIENT_VARIANTS = [
  'Variante 1 - Naranja',
  'Variante 2 - Azul',
  'Variante 3 - Cian-Cobalto',
  'Variante 4 - Acero-Glacial',
  'Variante 5 - La vida no espera',
  'Variante 6 - Prime Big Deals 26',
  'Variante 7 - Azul-Cielo',
] as const;

const EMPTY: HeroBannerFields = {
  name: '',
  slug: '',
  titulo: '',
  descripcion: '',
  'imagen-2': '',
  'fechas-despliegue': '',
  'sitios-destino': '',
  'pagina-despliegue': null,
  'imagen-cabecera': '',
  'texto-descripcion-auxiliar': '',
  'texto-copy-auxiliar': '',
  'texto-disclaimer': '',
  'mostrar-boton-creacion-cuenta': false,
  'copy-personalizado-boton-creacion-cuenta': '',
  'url-personalizada-boton-creacion-cuenta': '',
  'variante-boton-creacion-cuenta': undefined,
  'copy-boton-extra': '',
  'url-boton-extra': '',
  'variante-boton-extra': undefined,
  'color-fondo-2': '',
  'color-texto-alterno': '',
  'imagen-mobile': '',
  'slide-order': undefined,
  'logo-de-merchant': '',
  'texto-alterno-logo-merchant': '',
  'variante-de-gradiente': undefined,
  'imagen-intermedia': '',
  'texto-alternativo-imagen-intermedia': '',
  'ancho-maximo-imagen-intermedia': undefined,
  'alto-maximo-imagen-intermedia': undefined,
  'imagen-de-esquina': '',
  'texto-alternativo-imagen-de-esquina': '',
  'posicion-imagen-de-esquina': undefined,
  'ancho-maximo-imagen-de-esquina': undefined,
  'alto-maximo-imagen-de-esquina': undefined,
};

const CORNER_POSITIONS = ['Inferior izquierda', 'Inferior derecha'] as const;
const toOptionalInt = (v: unknown) => (v === '' || v == null ? undefined : Number(v));

export default function HeroBannerForm({
  collectionId,
  defaultValues,
  onSubmit,
  onCancel,
  submitting,
  isEditing,
}: Props) {
  const editMode = useRef(!!isEditing);

  const {
    register,
    control,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<HeroBannerFields>({
    resolver: zodResolver(heroBannerSchema),
    defaultValues: { ...EMPTY, ...defaultValues },
    mode: 'onBlur',
    shouldFocusError: false,
  });

  const nameValue = watch('name');
  const slugValue = watch('slug');
  const legacyValue = watch('pagina-despliegue');
  useEffect(() => {
    if (editMode.current) return;
    setValue('slug', slugify(nameValue ?? ''), { shouldValidate: true });
  }, [nameValue, setValue]);

  return (
    <form className={styles.form} onSubmit={handleSubmit(onSubmit)} noValidate>
      <FormErrorSummary errors={errors} />
      <fieldset className={styles.fieldset}>
        <legend>Identificación</legend>
        <div className={styles.grid}>
          <TextField label="Name" required {...register('name')} error={errors.name?.message} />
          <div className={fieldStyles.field}>
            <span className={fieldStyles.label}>Slug</span>
            <div className={fieldStyles.slugPreview}>{slugValue || '—'}</div>
            <small className={fieldStyles.help}>
              {editMode.current
                ? 'El slug original se conserva al editar para no romper URLs existentes.'
                : 'Se genera automáticamente desde Name.'}
            </small>
          </div>
        </div>
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend>Contenido principal</legend>
        <Controller
          control={control}
          name="titulo"
          render={({ field }) => (
            <RichTextField
              label="Título"
              required
              compact
              value={field.value ?? ''}
              onChange={field.onChange}
              error={errors.titulo?.message}
              help="Usa el botón ↵ br para insertar un salto de línea."
            />
          )}
        />
        <Controller
          control={control}
          name="descripcion"
          render={({ field }) => (
            <RichTextField
              label="Descripción"
              required
              compact
              value={field.value ?? ''}
              onChange={field.onChange}
              error={errors.descripcion?.message}
              help="Usa el botón ↵ br para insertar un salto de línea."
            />
          )}
        />
        <div className={styles.grid}>
          <Controller
            control={control}
            name="sitios-destino"
            render={({ field }) => (
              <MultiSelectField
                label="Sitios destino"
                required={!legacyValue}
                options={SITE_OPTIONS}
                value={parseSitiosDestino(field.value)}
                onChange={(next) =>
                  field.onChange(serializeSitiosDestino(nextSelection(parseSitiosDestino(field.value), next)))
                }
                error={errors['sitios-destino']?.message}
                help={
                  legacyValue
                    ? `Este banner usa el destino legacy "${legacyValue}". Al elegir sitios aquí, el legacy deja de aplicarse.`
                    : 'Puedes elegir varios para reutilizar el banner en más de un sitio.'
                }
              />
            )}
          />
          <Controller
            control={control}
            name="fechas-despliegue"
            render={({ field }) => (
              <CouponDisplayField
                label="Fechas despliegue"
                required
                value={field.value ?? ''}
                onChange={field.onChange}
                error={errors['fechas-despliegue']?.message}
              />
            )}
          />
        </div>
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend>Imágenes</legend>
        <Controller
          control={control}
          name="imagen-2"
          render={({ field }) => (
            <SingleImageField
              label="Imagen (principal)"
              collectionId={collectionId}
              required
              value={field.value ?? ''}
              onChange={field.onChange}
              maxDimension={1920}
              error={errors['imagen-2']?.message as string | undefined}
            />
          )}
        />
        <Controller
          control={control}
          name="imagen-mobile"
          render={({ field }) => (
            <SingleImageField
              label="Imagen mobile"
              collectionId={collectionId}
              value={field.value ?? ''}
              onChange={field.onChange}
              maxDimension={1200}
            />
          )}
        />
        <Controller
          control={control}
          name="imagen-cabecera"
          render={({ field }) => (
            <HeaderImageField
              label="Imagen cabecera"
              collectionId={collectionId}
              value={field.value ?? ''}
              onChange={field.onChange}
              error={errors['imagen-cabecera']?.message}
              help="Sube la imagen y define un ancho máximo en px o déjalo en automático."
            />
          )}
        />
        <Controller
          control={control}
          name="logo-de-merchant"
          render={({ field }) => (
            <SingleImageField
              label="Logo de merchant"
              collectionId={collectionId}
              value={field.value ?? ''}
              onChange={field.onChange}
              maxDimension={400}
            />
          )}
        />
        <TextField
          label="Texto alterno logo merchant"
          {...register('texto-alterno-logo-merchant')}
          error={errors['texto-alterno-logo-merchant']?.message}
        />
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend>Imagen intermedia</legend>
        <Controller
          control={control}
          name="imagen-intermedia"
          render={({ field }) => (
            <SingleImageField
              fitPreview
              label="Imagen intermedia"
              collectionId={collectionId}
              value={field.value ?? ''}
              onChange={field.onChange}
              maxDimension={1200}
              help="Se muestra entre los textos y los botones. Vacío = no se muestra."
            />
          )}
        />
        <TextField
          label="Texto alternativo"
          {...register('texto-alternativo-imagen-intermedia')}
          error={errors['texto-alternativo-imagen-intermedia']?.message}
          help="Vacío = imagen decorativa."
        />
        <div className={styles.grid}>
          <TextField
            label="Ancho máximo (px)"
            type="number"
            min={1}
            step={1}
            {...register('ancho-maximo-imagen-intermedia', { setValueAs: toOptionalInt })}
            error={errors['ancho-maximo-imagen-intermedia']?.message}
            help="Vacío = el alto conserva la proporción."
          />
          <TextField
            label="Alto máximo (px)"
            type="number"
            min={1}
            step={1}
            {...register('alto-maximo-imagen-intermedia', { setValueAs: toOptionalInt })}
            error={errors['alto-maximo-imagen-intermedia']?.message}
            help="Vacío = el ancho conserva la proporción."
          />
        </div>
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend>Imagen de esquina</legend>
        <Controller
          control={control}
          name="imagen-de-esquina"
          render={({ field }) => (
            <SingleImageField
              fitPreview
              label="Imagen de esquina"
              collectionId={collectionId}
              value={field.value ?? ''}
              onChange={field.onChange}
              maxDimension={800}
              help="Esquina inferior del slide, fuera del texto y los botones. Vacío = no se muestra."
            />
          )}
        />
        <TextField
          label="Texto alternativo"
          {...register('texto-alternativo-imagen-de-esquina')}
          error={errors['texto-alternativo-imagen-de-esquina']?.message}
          help="Vacío = imagen decorativa."
        />
        <div className={styles.grid}>
          <Controller
            control={control}
            name="posicion-imagen-de-esquina"
            render={({ field }) => (
              <SelectField
                label="Posición"
                options={CORNER_POSITIONS}
                placeholder="—"
                value={field.value ?? ''}
                onChange={(e) => field.onChange(e.target.value || null)}
                help="Vacío = esquina inferior derecha."
              />
            )}
          />
          <TextField
            label="Ancho máximo (px)"
            type="number"
            min={1}
            step={1}
            {...register('ancho-maximo-imagen-de-esquina', { setValueAs: toOptionalInt })}
            error={errors['ancho-maximo-imagen-de-esquina']?.message}
            help="Vacío = el alto conserva la proporción."
          />
          <TextField
            label="Alto máximo (px)"
            type="number"
            min={1}
            step={1}
            {...register('alto-maximo-imagen-de-esquina', { setValueAs: toOptionalInt })}
            error={errors['alto-maximo-imagen-de-esquina']?.message}
            help="Vacío = el ancho conserva la proporción."
          />
        </div>
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend>Textos enriquecidos</legend>
        <Controller
          control={control}
          name="texto-descripcion-auxiliar"
          render={({ field }) => (
            <RichTextField
              label="Texto descripción auxiliar"
              value={field.value ?? ''}
              onChange={field.onChange}
            />
          )}
        />
        <Controller
          control={control}
          name="texto-copy-auxiliar"
          render={({ field }) => (
            <RichTextField
              label="Texto copy auxiliar"
              value={field.value ?? ''}
              onChange={field.onChange}
            />
          )}
        />
        <Controller
          control={control}
          name="texto-disclaimer"
          render={({ field }) => (
            <RichTextField
              label="Texto disclaimer"
              value={field.value ?? ''}
              onChange={field.onChange}
            />
          )}
        />
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend>Botón creación de cuenta</legend>
        <Controller
          control={control}
          name="mostrar-boton-creacion-cuenta"
          render={({ field }) => (
            <SwitchField
              label="Mostrar botón creación cuenta"
              checked={!!field.value}
              onChange={(e) => field.onChange(e.target.checked)}
            />
          )}
        />
        <div className={styles.grid}>
          <TextField
            label="Copy personalizado"
            {...register('copy-personalizado-boton-creacion-cuenta')}
          />
          <TextField
            label="URL personalizada"
            {...register('url-personalizada-boton-creacion-cuenta')}
          />
          <Controller
            control={control}
            name="variante-boton-creacion-cuenta"
            render={({ field }) => (
              <SelectField
                label="Variante"
                options={BUTTON_VARIANTS}
                placeholder="—"
                value={field.value ?? ''}
                onChange={(e) => field.onChange(e.target.value || null)}
              />
            )}
          />
        </div>
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend>Botón extra</legend>
        <div className={styles.grid}>
          <TextField label="Copy botón extra" {...register('copy-boton-extra')} />
          <TextField label="URL botón extra" {...register('url-boton-extra')} />
          <Controller
            control={control}
            name="variante-boton-extra"
            render={({ field }) => (
              <SelectField
                label="Variante"
                options={BUTTON_VARIANTS}
                placeholder="—"
                value={field.value ?? ''}
                onChange={(e) => field.onChange(e.target.value || null)}
              />
            )}
          />
        </div>
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend>Estilo</legend>
        <div className={styles.grid}>
          <Controller
            control={control}
            name="color-fondo-2"
            render={({ field }) => (
              <ColorField
                label="Color fondo"
                value={field.value ?? ''}
                onChange={(e) => field.onChange(e.target.value)}
              />
            )}
          />
          <Controller
            control={control}
            name="color-texto-alterno"
            render={({ field }) => (
              <AlternateColorField
                label="Color texto alterno"
                value={field.value ?? ''}
                onChange={field.onChange}
                error={errors['color-texto-alterno']?.message}
                help="Aplica a todos los textos o solo a elementos específicos (h1, h2, h3, p, all)."
              />
            )}
          />
          <Controller
            control={control}
            name="variante-de-gradiente"
            render={({ field }) => (
              <SelectField
                label="Variante de gradiente"
                options={GRADIENT_VARIANTS}
                placeholder="—"
                value={field.value ?? ''}
                onChange={(e) => field.onChange(e.target.value || null)}
              />
            )}
          />
          <TextField
            label="Slide order"
            type="number"
            min={0}
            step={1}
            {...register('slide-order', {
              setValueAs: (v) => (v === '' || v == null ? undefined : Number(v)),
            })}
            error={errors['slide-order']?.message}
          />
        </div>
      </fieldset>

      <div className={styles.actions}>
        {onCancel && (
          <button type="button" className={styles.secondary} onClick={onCancel}>
            Cancelar
          </button>
        )}
        <button type="submit" className={styles.primary} disabled={submitting}>
          {submitting ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </form>
  );
}
