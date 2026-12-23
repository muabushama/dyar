'use client';

import type { SelectHTMLAttributes } from 'react';
import { controlClass } from './control-styles';
import { Field, useFieldError } from './field';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

type SelectFieldProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> & {
  label?: string;
  hint?: string;
  error?: string;
  options: SelectOption[];
  placeholder?: string;
};

export function SelectField({
  label,
  hint,
  error,
  name,
  required,
  className,
  options,
  placeholder,
  ...props
}: SelectFieldProps) {
  const ctxError = useFieldError(name);
  const shown = error ?? ctxError;
  return (
    <Field label={label} hint={hint} error={shown} name={name} required={required}>
      {({ id, describedBy }) => (
        <select
          id={id}
          name={name}
          required={required}
          aria-invalid={shown ? true : undefined}
          aria-describedby={describedBy}
          className={controlClass(Boolean(shown), className)}
          {...props}
        >
          {placeholder ? (
            <option value="" disabled={required}>
              {placeholder}
            </option>
          ) : null}
          {options.map((option) => (
            <option key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}
