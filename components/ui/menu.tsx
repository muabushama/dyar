'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from './button';

export function ActionMenu({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <Button
        size="sm"
        variant="ghost"
        className="h-8 w-8 min-h-8 px-0"
        aria-label={label}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
          more_vert
        </span>
      </Button>
      {open ? (
        <div
          className="absolute end-0 z-40 mt-1 min-w-52 rounded-md border border-outline-variant bg-surface py-1 shadow-lg"
          onClick={() => setOpen(false)}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}

export function ActionMenuItem({
  children,
  onClick,
  danger,
}: {
  children: ReactNode;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      className={`block w-full px-3 py-2 text-start font-body text-body-sm hover:bg-surface-container ${
        danger ? 'text-danger' : 'text-on-surface'
      }`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
