'use client';

import type { TextareaHTMLAttributes } from 'react';
import { controlClass } from './control-styles';
import { Field, useFieldError } from './field';

type TextAreaFieldProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> & {
  label?: string;
  hint?: string;
  error?: string;
};

export function TextAreaField({
  label,
  hint,
  error,
  name,
  required,
  className,
  rows = 4,
  ...props
}: TextAreaFieldProps) {
  const ctxError = useFieldError(name);
  const shown = error ?? ctxError;
  return (
    <Field label={label} hint={hint} error={shown} name={name} required={required}>
      {({ id, describedBy }) => (
        <textarea
          id={id}
          name={name}
          required={required}
          rows={rows}
          aria-invalid={shown ? true : undefined}
          aria-describedby={describedBy}
          className={controlClass(Boolean(shown), `min-h-24 ${className ?? ''}`)}
          {...props}
        />
      )}
    </Field>
  );
}
