'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  clearLabel,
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
  clearLabel?: string;
}) {
  const ctxError = useFieldError(name);
  const shown = error ?? ctxError;
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [box, setBox] = useState({ top: 0, left: 0, width: 0 });
  const selected = options.find((item) => item.value === value);

  useEffect(() => {
    if (!onSearch) return;
    const handle = window.setTimeout(() => onSearch(query), 250);
    return () => window.clearTimeout(handle);
  }, [onSearch, query]);

  useEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = rootRef.current?.getBoundingClientRect();
      if (!rect) return;
      setBox({ top: rect.bottom + 4, left: rect.left, width: rect.width });
    };
    place();
    const onDoc = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !listRef.current?.contains(target)) setOpen(false);
    };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    document.addEventListener('mousedown', onDoc);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      document.removeEventListener('mousedown', onDoc);
    };
  }, [open]);

  const filtered = useMemo(() => {
    if (onSearch) return options;
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter(
      (item) =>
        item.label.toLowerCase().includes(needle) ||
        (item.hint || '').toLowerCase().includes(needle)
    );
  }, [onSearch, options, query]);

  const choose = (next: string) => {
    onChange(next);
    setOpen(false);
    setQuery('');
  };

  return (
    <Field label={label} hint={hint} error={shown} name={name} required={required} optionalLabel={optionalLabel}>
      {({ id, describedBy }) => (
        <div ref={rootRef} className="relative">
          <button
            id={id}
            type="button"
            name={name}
            disabled={disabled}
            role="combobox"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls={listId}
            aria-invalid={shown ? true : undefined}
            aria-describedby={describedBy}
            className={cn(controlClass(Boolean(shown)), 'flex items-center justify-between gap-2 text-start')}
            onClick={() => setOpen((current) => !current)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                setOpen(true);
              }
            }}
          >
            <span className={selected ? 'text-on-surface' : 'text-on-surface-variant'}>
              {selected ? selected.label : placeholder || ''}
            </span>
            <span aria-hidden="true" className="text-on-surface-variant">
              ▾
            </span>
          </button>
          {open && typeof document !== 'undefined'
            ? createPortal(
                <div
                  ref={listRef}
                  className="crm-workspace fixed z-[80] rounded-md border border-outline-variant bg-surface shadow-lg"
                  style={{ top: box.top, left: box.left, width: box.width }}
                >
                  <input
                    value={query}
                    onChange={(event) => {
                      setQuery(event.target.value);
                      setActive(0);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') setOpen(false);
                      if (event.key === 'ArrowDown') {
                        event.preventDefault();
                        setActive((current) => Math.min(filtered.length - 1, current + 1));
                      }
                      if (event.key === 'ArrowUp') {
                        event.preventDefault();
                        setActive((current) => Math.max(0, current - 1));
                      }
                      if (event.key === 'Enter' && filtered[active] && !filtered[active].disabled) {
                        event.preventDefault();
                        choose(filtered[active].value);
                      }
                    }}
                    placeholder={searchPlaceholder}
                    className={cn(controlClass(false), 'rounded-b-none border-0 border-b')}
                    autoFocus
                  />
                  <ul id={listId} role="listbox" className="max-h-56 overflow-auto py-1">
                    {loading ? (
                      <li className="px-3 py-2 font-body text-body-sm text-on-surface-variant">{emptyText || searchPlaceholder}</li>
                    ) : null}
                    {!loading && !filtered.length ? (
                      <li className="px-3 py-2 font-body text-body-sm text-on-surface-variant">{emptyText}</li>
                    ) : null}
                    {filtered.map((item, index) => (
                      <li key={item.value}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={item.value === value}
                          disabled={item.disabled}
                          className={cn(
                            'flex w-full flex-col items-start px-3 py-2 text-start hover:bg-surface-container',
                            item.value === value || index === active ? 'bg-surface-container' : ''
                          )}
                          onMouseEnter={() => setActive(index)}
                          onClick={() => choose(item.value)}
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
                      onClick={() => choose('')}
                    >
                      {clearLabel || placeholder}
                    </button>
                  ) : null}
                </div>,
                document.body
              )
            : null}
        </div>
      )}
    </Field>
  );
}
