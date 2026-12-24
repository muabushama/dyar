'use client';

import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { controlClass } from './control-styles';
import { DatePickerField } from './date-picker';
import { Field, useFieldError } from './field';

const HOURS = Array.from({ length: 24 }, (_, index) => String(index).padStart(2, '0'));
const MINUTES = Array.from({ length: 12 }, (_, index) => String(index * 5).padStart(2, '0'));

export function TimePickerField({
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
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const [hour, minute] = (value || '').slice(0, 5).split(':');
  const minutes = minute && !MINUTES.includes(minute) ? [...MINUTES, minute].sort() : MINUTES;

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  return (
    <Field label={label} hint={hint} error={shown} name={name} required={required} optionalLabel={optionalLabel}>
      {({ id, describedBy }) => (
        <div ref={rootRef} className="relative">
          <button
            id={id}
            type="button"
            aria-describedby={describedBy}
            className={cn(controlClass(Boolean(shown)), 'flex items-center justify-between')}
            onClick={() => setOpen((current) => !current)}
          >
            <span className={value ? '' : 'text-on-surface-variant'}>
              {value ? value.slice(0, 5) : lang === 'ar' ? 'اختر الوقت' : 'Select time'}
            </span>
            <span aria-hidden="true">🕒</span>
          </button>
          {value && !required ? (
            <button type="button" className="mt-1 font-body text-body-sm text-on-surface-variant" onClick={() => onChange('')}>
              {lang === 'ar' ? 'مسح الوقت' : 'Clear time'}
            </button>
          ) : null}
          {open ? (
            <div className="absolute z-50 mt-1 grid w-56 grid-cols-2 gap-2 rounded-md border border-outline-variant bg-surface p-3 shadow-lg">
              <div className="max-h-48 overflow-auto">
                <p className="mb-1 font-label text-label-sm text-on-surface-variant">{lang === 'ar' ? 'الساعة' : 'Hour'}</p>
                {HOURS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className={cn(
                      'block w-full rounded px-2 py-1 text-start font-body text-body-sm',
                      hour === item ? 'bg-primary text-on-primary' : 'hover:bg-surface-container'
                    )}
                    onClick={() => onChange(`${item}:${minute || '00'}`)}
                  >
                    {item}
                  </button>
                ))}
              </div>
              <div className="max-h-48 overflow-auto">
                <p className="mb-1 font-label text-label-sm text-on-surface-variant">{lang === 'ar' ? 'الدقيقة' : 'Minute'}</p>
                {minutes.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className={cn(
                      'block w-full rounded px-2 py-1 text-start font-body text-body-sm',
                      (minute || '00') === item ? 'bg-primary text-on-primary' : 'hover:bg-surface-container'
                    )}
                    onClick={() => {
                      onChange(`${hour || '09'}:${item}`);
                      setOpen(false);
                    }}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </Field>
  );
}

export function DateTimePickerField({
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
  const date = value.slice(0, 10);
  const time = value.includes('T') ? value.slice(11, 16) : '';
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <DatePickerField
        label={label}
        hint={hint}
        error={error}
        name={name}
        required={required}
        optionalLabel={optionalLabel}
        value={date}
        lang={lang}
        onChange={(nextDate) => onChange(nextDate ? `${nextDate}T${time || '09:00'}` : '')}
      />
      <TimePickerField
        label={lang === 'ar' ? 'الوقت' : 'Time'}
        required={required}
        optionalLabel={optionalLabel}
        value={time}
        lang={lang}
        onChange={(nextTime) => onChange(date ? `${date}T${nextTime || '09:00'}` : '')}
      />
    </div>
  );
}

export function MonthPickerField({
  label,
  value,
  onChange,
  lang = 'ar',
}: {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  lang?: 'ar' | 'en';
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const year = Number((value || new Date().toISOString().slice(0, 7)).slice(0, 4));
  const month = Number((value || '01').slice(5, 7));
  const months =
    lang === 'ar'
      ? ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
      : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const display = value
    ? `${months[Math.max(0, month - 1)]} ${year}`
    : lang === 'ar'
      ? 'اختر الشهر'
      : 'Select month';

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  return (
    <Field label={label}>
      {({ id }) => (
        <div ref={rootRef} className="relative">
          <button
            id={id}
            type="button"
            className={cn(controlClass(false), 'flex items-center justify-between')}
            onClick={() => setOpen((current) => !current)}
          >
            <span className={value ? '' : 'text-on-surface-variant'}>{display}</span>
            <span aria-hidden="true">📅</span>
          </button>
          {open ? (
            <div className="absolute z-50 mt-1 w-72 rounded-md border border-outline-variant bg-surface p-3 shadow-lg">
              <div className="mb-2 flex items-center justify-between">
                <button type="button" className="px-2" onClick={() => onChange(`${year - 1}-${String(month).padStart(2, '0')}`)}>
                  ‹
                </button>
                <p className="font-label text-label-md">{year}</p>
                <button type="button" className="px-2" onClick={() => onChange(`${year + 1}-${String(month).padStart(2, '0')}`)}>
                  ›
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {months.map((item, index) => {
                  const next = `${year}-${String(index + 1).padStart(2, '0')}`;
                  return (
                    <button
                      key={item}
                      type="button"
                      className={cn(
                        'rounded px-2 py-2 font-body text-body-sm',
                        value === next ? 'bg-primary text-on-primary' : 'hover:bg-surface-container'
                      )}
                      onClick={() => {
                        onChange(next);
                        setOpen(false);
                      }}
                    >
                      {item}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </Field>
  );
}
