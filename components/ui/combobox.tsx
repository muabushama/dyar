'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { controlClass } from './control-styles';
import { Field, useFieldError } from './field';

export interface ComboboxOption {
  value: string;
  label: string;
  hint?: string;
  disabled?: boolean;
}

export function ComboboxField({
  label,
  hint,
  error,
  name,
  required,
  optionalLabel,
  value,
  onChange,
  options,
  placeholder,
  searchPlaceholder,
  emptyText,
  disabled,
  onSearch,
  loading,
}: {
  label?: string;
  hint?: string;
  error?: string;
  name?: string;
  required?: boolean;
  optionalLabel?: string;
  value: string;
  onChange: (value: string) => void;
  options: ComboboxOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  onSearch?: (query: string) => void;
  loading?: boolean;
}) {
  const ctxError = useFieldError(name);
  const shown = error ?? ctxError;
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const selected = options.find((item) => item.value === value);

  useEffect(() => {
    if (!onSearch) return;
    const handle = window.setTimeout(() => onSearch(query), 250);
    return () => window.clearTimeout(handle);
  }, [onSearch, query]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const filtered = useMemo(() => {
    if (onSearch) return options;
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter(
      (item) =>
        item.label.toLowerCase().includes(needle) ||
        (item.hint || '').toLowerCase().includes(needle) ||
        item.value.toLowerCase().includes(needle)
    );
  }, [onSearch, options, query]);

  return (
    <Field label={label} hint={hint} error={shown} name={name} required={required} optionalLabel={optionalLabel}>
      {({ id, describedBy }) => (
        <div ref={rootRef} className="relative">
          <button
            id={id}
            type="button"
            name={name}
            disabled={disabled}
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls={listId}
            aria-invalid={shown ? true : undefined}
            aria-describedby={describedBy}
            className={cn(controlClass(Boolean(shown)), 'flex items-center justify-between gap-2 text-start')}
            onClick={() => setOpen((current) => !current)}
          >
            <span className={selected ? 'text-on-surface' : 'text-on-surface-variant'}>
              {selected ? selected.label : placeholder || ''}
            </span>
            <span aria-hidden="true" className="text-on-surface-variant">
              ▾
            </span>
          </button>
          {open ? (
            <div className="absolute z-50 mt-1 w-full rounded-md border border-outline-variant bg-surface shadow-lg">
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={searchPlaceholder}
                className={cn(controlClass(false), 'rounded-b-none border-0 border-b')}
                autoFocus
              />
              <ul id={listId} role="listbox" className="max-h-56 overflow-auto py-1">
                {loading ? (
                  <li className="px-3 py-2 font-body text-body-sm text-on-surface-variant">{searchPlaceholder}</li>
                ) : null}
                {!loading && !filtered.length ? (
                  <li className="px-3 py-2 font-body text-body-sm text-on-surface-variant">{emptyText}</li>
                ) : null}
                {filtered.map((item) => (
                  <li key={item.value}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={item.value === value}
                      disabled={item.disabled}
                      className={cn(
                        'flex w-full flex-col items-start px-3 py-2 text-start hover:bg-surface-container',
                        item.value === value ? 'bg-surface-container' : ''
                      )}
                      onClick={() => {
                        onChange(item.value);
                        setOpen(false);
                        setQuery('');
                      }}
                    >
                      <span className="font-body text-body-sm text-on-surface">{item.label}</span>
                      {item.hint ? (
                        <span className="font-body text-body-sm text-on-surface-variant">{item.hint}</span>
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>
              {value ? (
                <button
                  type="button"
                  className="w-full border-t border-outline-variant px-3 py-2 text-start font-body text-body-sm text-on-surface-variant"
                  onClick={() => {
                    onChange('');
                    setOpen(false);
                    setQuery('');
                  }}
                >
                  {placeholder}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </Field>
  );
}
