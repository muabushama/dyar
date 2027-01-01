'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from '@/components/theme-provider';
import type { ThemePreference } from '@/lib/theme';
import type { Lang } from '@/lib/dyar-types';

const OPTIONS: Array<{ id: ThemePreference; icon: typeof Sun; ar: string; en: string }> = [
  { id: 'light', icon: Sun, ar: 'الوضع الفاتح', en: 'Light' },
  { id: 'dark', icon: Moon, ar: 'الوضع الداكن', en: 'Dark' },
  { id: 'system', icon: Monitor, ar: 'حسب النظام', en: 'System' },
];

export function ThemeSwitcher({ lang, compact = false }: { lang: Lang; compact?: boolean }) {
  const { preference, resolved, setPreference } = useTheme();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!open) return;
    const selected = Math.max(0, OPTIONS.findIndex((option) => option.id === preference));
    itemRefs.current[selected]?.focus();
    const onDoc = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget as Node | null;
      if (!next || !rootRef.current?.contains(next)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const root = rootRef.current;
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    root?.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
      root?.removeEventListener('focusout', onFocusOut);
    };
  }, [open, preference]);

  const label = lang === 'ar' ? 'مظهر الواجهة' : 'Appearance';
  const CurrentIcon = resolved === 'dark' ? Moon : Sun;

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md px-2 text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors duration-[var(--duration-fast)]"
      >
        <CurrentIcon className="h-4 w-4" aria-hidden="true" />
        {compact ? null : (
          <span className="hidden lg:inline font-label text-label-sm">
            {lang === 'ar' ? (preference === 'system' ? 'النظام' : preference === 'dark' ? 'داكن' : 'فاتح') : preference === 'system' ? 'System' : preference === 'dark' ? 'Dark' : 'Light'}
          </span>
        )}
      </button>
      {open ? (
        <div
          role="menu"
          className="absolute end-0 top-full z-40 mt-1.5 min-w-48 rounded-md border border-outline-variant bg-popover p-1 shadow-md"
        >
          {OPTIONS.map((option, index) => {
            const Icon = option.icon;
            const selected = preference === option.id;
            return (
              <button
                key={option.id}
                ref={(node) => {
                  itemRefs.current[index] = node;
                }}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                className={`flex w-full items-center gap-2 rounded px-2.5 py-2 text-start font-label text-label-md transition-colors duration-[var(--duration-fast)] ${
                  selected ? 'bg-surface-container text-on-surface' : 'text-on-surface hover:bg-surface-subtle'
                }`}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    itemRefs.current[(index + 1) % OPTIONS.length]?.focus();
                  }
                  if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    itemRefs.current[(index - 1 + OPTIONS.length) % OPTIONS.length]?.focus();
                  }
                  if (event.key === 'Home') {
                    event.preventDefault();
                    itemRefs.current[0]?.focus();
                  }
                  if (event.key === 'End') {
                    event.preventDefault();
                    itemRefs.current[OPTIONS.length - 1]?.focus();
                  }
                }}
                onClick={() => {
                  setPreference(option.id);
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
              >
                <Icon className="h-4 w-4 text-on-surface-variant" aria-hidden="true" />
                <span className="flex-1">{lang === 'ar' ? option.ar : option.en}</span>
                {selected ? <Check className="h-4 w-4 text-accent" aria-hidden="true" /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
