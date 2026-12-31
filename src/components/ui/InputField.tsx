import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { FieldError, fieldA11yProps, fieldClassName } from '../FieldError';

interface FieldProps {
  label: string;
  helper?: string;
  error?: string;
  id?: string;
  children?: ReactNode;
}

/** Caller-supplied id wins; otherwise a stable generated one so the label,
 * helper text and error message can all be wired to the field. */
function useFieldId(id?: string): string {
  const generated = useId().replace(/:/g, '');
  return id ?? `kaio-field-${generated}`;
}

function FieldShell({ label, helper, error, id, children }: FieldProps & { id: string }) {
  return (
    <div>
      <label htmlFor={id} className="kfield-label">{label}</label>
      {children}
      {helper && !error && <p id={`${id}-helper`} className="kfield-helper">{helper}</p>}
      <FieldError fieldId={id}>{error}</FieldError>
    </div>
  );
}

/**
 * aria-invalid / aria-describedby for the field element: error state from
 * fieldA11yProps, merged with any helper-text id and any aria-describedby
 * the caller passed in (which is preserved, not overwritten).
 */
function fieldAriaProps(
  id: string,
  helper: string | undefined,
  error: string | undefined,
  callerDescribedBy: string | undefined,
  callerInvalid: InputHTMLAttributes<HTMLInputElement>['aria-invalid'],
) {
  const describedBy = [helper && !error ? `${id}-helper` : undefined, callerDescribedBy]
    .filter(Boolean)
    .join(' ') || undefined;
  const a11y = fieldA11yProps(id, error, { describedBy });
  return {
    'aria-invalid': a11y['aria-invalid'] ?? callerInvalid,
    'aria-describedby': a11y['aria-describedby'],
  };
}

export function InputField({
  label,
  helper,
  error,
  id: idProp,
  className = '',
  'aria-describedby': callerDescribedBy,
  'aria-invalid': callerInvalid,
  ...rest
}: FieldProps & Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> & { id?: string }) {
  const id = useFieldId(idProp);
  return (
    <FieldShell label={label} helper={helper} error={error} id={id}>
      <input
        id={id}
        className={fieldClassName(`kinput ${className}`, error)}
        {...fieldAriaProps(id, helper, error, callerDescribedBy, callerInvalid)}
        {...rest}
      />
    </FieldShell>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

export function SelectField({
  label,
  helper,
  error,
  id: idProp,
  options,
  className = '',
  'aria-describedby': callerDescribedBy,
  'aria-invalid': callerInvalid,
  ...rest
}: FieldProps & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> & { id?: string; options: SelectOption[] }) {
  const id = useFieldId(idProp);
  return (
    <FieldShell label={label} helper={helper} error={error} id={id}>
      <select
        id={id}
        className={fieldClassName(`kselect ${className}`, error)}
        {...fieldAriaProps(id, helper, error, callerDescribedBy, callerInvalid)}
        {...rest}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </FieldShell>
  );
}

export function TextareaField({
  label,
  helper,
  error,
  id: idProp,
  className = '',
  'aria-describedby': callerDescribedBy,
  'aria-invalid': callerInvalid,
  ...rest
}: FieldProps & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> & { id?: string }) {
  const id = useFieldId(idProp);
  return (
    <FieldShell label={label} helper={helper} error={error} id={id}>
      <textarea
        id={id}
        className={fieldClassName(`kinput ${className}`, error)}
        {...fieldAriaProps(id, helper, error, callerDescribedBy, callerInvalid)}
        {...rest}
      />
    </FieldShell>
  );
}
