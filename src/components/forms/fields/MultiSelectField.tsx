import { useRef, useState } from 'react';
import styles from './fields.module.scss';
import { useOutsideClose } from './useOutsideClose';

interface Option {
  value: string;
  label: string;
}

interface Props {
  label: string;
  options: readonly Option[] | readonly string[];
  value: string[];
  onChange: (next: string[]) => void;
  required?: boolean;
  error?: string;
  help?: string;
  placeholder?: string;
}

/**
 * Multi-select dropdown. Same contract as `CheckboxGroupField` (string[] in,
 * string[] out), so callers keep their own selection logic. The menu stays
 * open while toggling options and closes on outside click or Escape.
 */
export function MultiSelectField({
  label,
  options,
  value,
  onChange,
  required,
  error,
  help,
  placeholder = 'Selecciona uno o más…',
}: Props) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  useOutsideClose(wrapRef, () => setOpen(false));

  const norm: Option[] = options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o));
  const labelOf = (v: string) => norm.find((o) => o.value === v)?.label ?? v;
  const toggle = (v: string) =>
    onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);

  return (
    <div className={styles.field} ref={wrapRef}>
      <span className={styles.label}>
        {label} {required && <em className={styles.req}>*</em>}
      </span>
      <div className={styles.combo}>
        <button
          type="button"
          className={`${styles.input} ${styles.multiTrigger}`}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-invalid={!!error}
          onClick={() => setOpen((o) => !o)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
          }}
        >
          {value.length === 0 ? (
            <span className={styles.multiPlaceholder}>{placeholder}</span>
          ) : (
            <span className={styles.chips}>
              {value.map((v) => (
                <span key={v} className={styles.chip}>
                  {labelOf(v)}
                </span>
              ))}
            </span>
          )}
          <span aria-hidden className={styles.multiCaret}>▾</span>
        </button>
        {open && (
          <div className={styles.comboMenu} role="listbox" aria-multiselectable="true">
            <ul className={styles.comboList}>
              {norm.map((o) => (
                <li key={o.value}>
                  <label className={styles.multiOption}>
                    <input
                      type="checkbox"
                      checked={value.includes(o.value)}
                      onChange={() => toggle(o.value)}
                    />
                    {o.label}
                  </label>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {help && !error && <small className={styles.help}>{help}</small>}
      {error && <small className={styles.error}>{error}</small>}
    </div>
  );
}
