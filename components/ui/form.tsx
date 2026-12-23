'use client';

import { useState, type ReactNode } from 'react';
import type { z } from 'zod';
import { cn } from '@/lib/utils';
import { FieldErrorsProvider } from './field';

export function zodFieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join('.') || 'form';
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

export function validateForm<T>(
  schema: z.ZodType<T>,
  values: unknown
): { data: T; errors: null } | { data: null; errors: Record<string, string> } {
  const result = schema.safeParse(values);
  if (result.success) return { data: result.data, errors: null };
  return { data: null, errors: zodFieldErrors(result.error) };
}

export function DyarForm<T>({
  schema,
  onSubmit,
  className,
  children,
}: {
  schema: z.ZodType<T>;
  onSubmit: (data: T) => void | Promise<void>;
  className?: string;
  children: ReactNode;
}) {
  const [errors, setErrors] = useState<Record<string, string>>({});

  return (
    <form
      className={cn('flex flex-col gap-4', className)}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const raw = Object.fromEntries(new FormData(form).entries());
        const parsed = validateForm(schema, raw);
        if (parsed.errors) {
          setErrors(parsed.errors);
          return;
        }
        setErrors({});
        void onSubmit(parsed.data);
      }}
    >
      <FieldErrorsProvider errors={errors}>{children}</FieldErrorsProvider>
    </form>
  );
}
