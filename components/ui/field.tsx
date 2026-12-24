'use client';

import { createContext, useContext, useId, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { errorClass, hintClass, labelClass } from './control-styles';

const FieldErrorMap = createContext<Record<string, string>>({});

export function FieldErrorsProvider({
  errors,
  children,
}: {
  errors: Record<string, string>;
  children: ReactNode;
}) {
  return <FieldErrorMap.Provider value={errors}>{children}</FieldErrorMap.Provider>;
}

export function useFieldError(name?: string): string | undefined {
  const errors = useContext(FieldErrorMap);
  if (!name) return undefined;
  return errors[name];
}

export function Field({
  label,
  hint,
  error,
  name,
  required,
  optionalLabel,
  children,
  className,
}: {
  label?: string;
  hint?: string;
  error?: string;
  name?: string;
  required?: boolean;
  optionalLabel?: string;
  children: (ids: { id: string; describedBy?: string }) => ReactNode;
  className?: string;
}) {
  const id = useId();
  const contextError = useFieldError(name);
  const shown = error ?? contextError;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint && !shown ? hintId : null, shown ? errorId : null].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('flex flex-col gap-1', className)}>
      {label ? (
        <label htmlFor={id} className={labelClass}>
          {label}
          {required ? (
            <span className="text-danger" aria-hidden="true">
              {' '}
              *
            </span>
          ) : optionalLabel ? (
            <span className="font-body text-body-sm text-on-surface-variant"> {optionalLabel}</span>
          ) : null}
        </label>
      ) : null}
      {children({ id, describedBy })}
      {hint && !shown ? (
        <p id={hintId} className={hintClass}>
          {hint}
        </p>
      ) : null}
      {shown ? (
        <p id={errorId} className={errorClass} role="alert">
          {shown}
        </p>
      ) : null}
    </div>
  );
}
