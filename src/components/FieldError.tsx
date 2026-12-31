/**
 * Field-error pattern — one consistent way to show a validation error
 * under a form field, wired for screen readers:
 *
 *   import { FieldError, fieldA11yProps, invalidFieldStyle } from './FieldError';
 *
 *   const [error, setError] = useState<string | null>(null);
 *   ...
 *   <label htmlFor="venue-name" className="kfield-label">Venue name</label>
 *   <input
 *     id="venue-name"
 *     className="kinput"
 *     style={invalidFieldStyle(error)}
 *     {...fieldA11yProps('venue-name', error)}
 *   />
 *   <FieldError fieldId="venue-name">{error}</FieldError>
 *
 * What that gives you:
 * - `aria-invalid="true"` on the field while it has an error;
 * - `aria-describedby` pointing at the error message (merged with any
 *   helper-text id you pass in), so the error is read out with the field;
 * - a danger-coloured border + soft ring (`--kaio-red` /
 *   `--kaio-danger-bg`) via invalidFieldStyle, or the `kinput-error`
 *   class via fieldClassName if you prefer class-based styling;
 * - the message itself in the existing `.kfield-error` style, announced
 *   with role="alert" when it appears (pass announce={false} if a form
 *   summary already announces errors, to avoid double announcements).
 *
 * FieldError renders nothing when the message is empty, so it can sit
 * unconditionally under the field. Clear the error as the user fixes
 * the field (on change or blur) so aria-invalid doesn't linger.
 *
 * Note: src/components/ui/InputField.tsx (InputField / SelectField /
 * TextareaField) already wires these helpers with a useId-generated
 * field id — prefer it over hand-rolling label + input markup. The
 * `kinput-error` / aria-invalid border styles live in src/index.css,
 * restated at winning specificity in src/components/design.css.
 */
/* eslint-disable react-refresh/only-export-components -- the a11y helpers ship with the component by design, like motion.tsx */
import type { CSSProperties, ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';

/** Anything falsy means "no error". */
export type FieldErrorValue = string | null | undefined | false;

/** The id FieldError renders for a field, e.g. 'venue-name' -> 'venue-name-error'. */
export function fieldErrorId(fieldId: string): string {
  return `${fieldId}-error`;
}

export interface FieldA11yProps {
  'aria-invalid': true | undefined;
  'aria-describedby': string | undefined;
}

/**
 * Props to spread onto the field element. `describedBy` is an existing
 * helper-text id to keep alongside the error id.
 */
export function fieldA11yProps(
  fieldId: string,
  error: FieldErrorValue,
  options: { describedBy?: string } = {},
): FieldA11yProps {
  const ids = [options.describedBy, error ? fieldErrorId(fieldId) : undefined]
    .filter(Boolean)
    .join(' ');
  return {
    'aria-invalid': error ? true : undefined,
    'aria-describedby': ids || undefined,
  };
}

/**
 * Invalid border/ring using existing tokens, or undefined when valid.
 * Merge after any existing style: style={{ ...base, ...invalidFieldStyle(error) }}
 */
export function invalidFieldStyle(error: FieldErrorValue): CSSProperties | undefined {
  if (!error) return undefined;
  return {
    borderColor: 'var(--kaio-red)',
    boxShadow: '0 0 0 3px var(--kaio-danger-bg)',
  };
}

/** Append the `kinput-error` class while the field is invalid. */
export function fieldClassName(baseClassName: string, error: FieldErrorValue): string {
  return error ? `${baseClassName} kinput-error` : baseClassName;
}

export interface FieldErrorProps {
  /** Field id the error belongs to; the message id is derived from it. */
  fieldId?: string;
  /** Explicit message id, if not deriving from fieldId. */
  id?: string;
  /** Announce via role="alert" when the message appears. Default true. */
  announce?: boolean;
  className?: string;
  children?: ReactNode;
}

export function FieldError({
  fieldId,
  id,
  announce = true,
  className = '',
  children,
}: FieldErrorProps) {
  if (!children) return null;
  return (
    <p
      id={id ?? (fieldId ? fieldErrorId(fieldId) : undefined)}
      role={announce ? 'alert' : undefined}
      className={`kfield-error flex items-start gap-1.5 ${className}`}
    >
      <AlertCircle size={14} aria-hidden style={{ flexShrink: 0, marginTop: 1 }} />
      <span>{children}</span>
    </p>
  );
}

export default FieldError;
