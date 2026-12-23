'use client';

import type { InputHTMLAttributes } from 'react';
import { controlClass } from './control-styles';
import { Field, useFieldError } from './field';

type TextFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> & {
  label?: string;
  hint?: string;
  error?: string;
};

export function TextField({ label, hint, error, name, required, className, dir, ...props }: TextFieldProps) {
  const ctxError = useFieldError(name);
  const shown = error ?? ctxError;
  return (
    <Field label={label} hint={hint} error={shown} name={name} required={required}>
      {({ id, describedBy }) => (
        <input
          id={id}
          name={name}
          required={required}
          dir={dir}
          aria-invalid={shown ? true : undefined}
          aria-describedby={describedBy}
          className={controlClass(Boolean(shown), className)}
          {...props}
        />
      )}
    </Field>
  );
}
