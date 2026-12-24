'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { controlClass } from './control-styles';
import { Field, useFieldError } from './field';

function pad(value: number) {
  return String(value).padStart(2, '0');
}

function toIso(year: number, month: number, day: number) {
  return `${year}-${pad(month + 1)}-${pad(day)}`;
}

export function DatePickerField({
  label,
  hint,
  error,
  name,
  required,
  optionalLabel,
  value,
  onChange,
  lang = 'ar',
}: {
  label?: string;
  hint?: string;
  error?: string;
  name?: string;
  required?: boolean;
  optionalLabel?: string;
  value: string;
  onChange: (value: string) => void;
  lang?: 'ar' | 'en';
}) {
  const ctxError = useFieldError(name);
  const shown = error ?? ctxError;
  const selected = value ? new Date(`${value}T00:00:00`) : null;
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(() => selected || new Date());
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const weekStart = lang === 'ar' ? 6 : 0;
  const blanks = (firstDay - weekStart + 7) % 7;
  const labels =
    lang === 'ar' ? ['س', 'ح', 'ن', 'ث', 'ر', 'خ', 'ج'] : ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  const ordered = [...labels.slice(weekStart), ...labels.slice(0, weekStart)];
  const monthLabel = cursor.toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', { month: 'long', year: 'numeric' });

  const cells = useMemo(() => {
    const items: Array<number | null> = Array.from({ length: blanks }, () => null);
    for (let day = 1; day <= daysInMonth; day += 1) items.push(day);
    return items;
  }, [blanks, daysInMonth]);

  return (
    <Field label={label} hint={hint} error={shown} name={name} required={required} optionalLabel={optionalLabel}>
      {({ id, describedBy }) => (
        <div ref={rootRef} className="relative">
          <button
            id={id}
            type="button"
            aria-describedby={describedBy}
            className={cn(controlClass(Boolean(shown)), 'flex items-center justify-between')}
            onClick={() => {
              setCursor(selected || new Date());
              setOpen((current) => !current);
            }}
          >
            <span className={value ? '' : 'text-on-surface-variant'}>{value || (lang === 'ar' ? 'اختر التاريخ' : 'Select date')}</span>
            <span aria-hidden="true">📅</span>
          </button>
          {value && !required ? (
            <button
              type="button"
              className="mt-1 font-body text-body-sm text-on-surface-variant"
              onClick={() => onChange('')}
            >
              {lang === 'ar' ? 'مسح التاريخ' : 'Clear date'}
            </button>
          ) : null}
          {open ? (
            <div className="absolute z-50 mt-1 w-72 rounded-md border border-outline-variant bg-surface p-3 shadow-lg">
              <div className="mb-2 flex items-center justify-between">
                <button type="button" className="px-2" onClick={() => setCursor(new Date(year, month - 1, 1))}>
                  ‹
                </button>
                <p className="font-label text-label-md">{monthLabel}</p>
                <button type="button" className="px-2" onClick={() => setCursor(new Date(year, month + 1, 1))}>
                  ›
                </button>
              </div>
              <div className="grid grid-cols-7 gap-1 text-center font-label text-label-sm text-on-surface-variant">
                {ordered.map((item) => (
                  <span key={item}>{item}</span>
                ))}
              </div>
              <div className="mt-1 grid grid-cols-7 gap-1">
                {cells.map((day, index) =>
                  day ? (
                    <button
                      key={`${year}-${month}-${day}`}
                      type="button"
                      className={cn(
                        'h-8 rounded font-body text-body-sm',
                        value === toIso(year, month, day) ? 'bg-primary text-on-primary' : 'hover:bg-surface-container'
                      )}
                      onClick={() => {
                        onChange(toIso(year, month, day));
                        setOpen(false);
                      }}
                    >
                      {day}
                    </button>
                  ) : (
                    <span key={`blank-${index}`} />
                  )
                )}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </Field>
  );
}
