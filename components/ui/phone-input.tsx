'use client';

import type { InputHTMLAttributes } from 'react';
import { TextField } from './input';

export function PhoneField({
  label,
  hint,
  error,
  name,
  required,
  value,
  onChange,
}: {
  label?: string;
  hint?: string;
  error?: string;
  name?: string;
  required?: boolean;
  value: string;
  onChange: (value: string) => void;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'id'>) {
  return (
    <TextField
      name={name}
      label={label}
      hint={hint}
      error={error}
      required={required}
      dir="ltr"
      inputMode="tel"
      autoComplete="tel"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}
