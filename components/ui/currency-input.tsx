'use client';

import { TextField } from './input';

export function CurrencyField({
  label,
  hint,
  error,
  name,
  required,
  optionalLabel,
  value,
  onChange,
}: {
  label?: string;
  hint?: string;
  error?: string;
  name?: string;
  required?: boolean;
  optionalLabel?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <TextField
      name={name}
      label={label}
      hint={hint || optionalLabel}
      error={error}
      required={required}
      dir="ltr"
      inputMode="decimal"
      value={value}
      onChange={(event) => onChange(event.target.value.replace(/[^\d.]/g, ''))}
    />
  );
}

export function NumberField({
  label,
  hint,
  error,
  name,
  required,
  optionalLabel,
  value,
  onChange,
}: {
  label?: string;
  hint?: string;
  error?: string;
  name?: string;
  required?: boolean;
  optionalLabel?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <TextField
      name={name}
      label={label}
      hint={hint || optionalLabel}
      error={error}
      required={required}
      dir="ltr"
      inputMode="decimal"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}
