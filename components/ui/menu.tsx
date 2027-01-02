'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './button';

const MENU_WIDTH = 240;
const MENU_MAX_HEIGHT = 360;

function placeMenu(rect: DOMRect) {
  const pad = 8;
  const width = MENU_WIDTH;
  const maxHeight = Math.min(MENU_MAX_HEIGHT, window.innerHeight - pad * 2);
  let left = rect.right - width;
  if (left < pad) left = rect.left;
  if (left + width > window.innerWidth - pad) left = Math.max(pad, window.innerWidth - pad - width);
  let top = rect.bottom + 4;
  if (top + 160 > window.innerHeight - pad) {
    top = Math.max(pad, rect.top - maxHeight - 4);
  }
  return { top, left, width, maxHeight };
}

export function ActionMenu({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [box, setBox] = useState({ top: 0, left: 0, width: MENU_WIDTH, maxHeight: MENU_MAX_HEIGHT });
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = rootRef.current?.getBoundingClientRect();
      if (!rect) return;
      setBox(placeMenu(rect));
    };
    place();
    const onDoc = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <Button
        size="sm"
        variant="ghost"
        className="h-8 w-8 min-h-8 px-0"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
          more_vert
        </span>
      </Button>
      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              dir={document.documentElement.getAttribute('dir') === 'ltr' ? 'ltr' : 'rtl'}
              className="crm-workspace fixed z-[80] min-w-52 overflow-y-auto rounded-md border border-outline-variant bg-popover py-1 shadow-lg"
              style={{ top: box.top, left: box.left, width: box.width, maxHeight: box.maxHeight }}
              onClick={() => setOpen(false)}
            >
              {children}
            </div>,
            document.body
          )
        : null}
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
      role="menuitem"
      className={`block w-full px-3 py-2 text-start font-body text-body-sm hover:bg-surface-container ${
        danger ? 'text-danger' : 'text-on-surface'
      }`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
