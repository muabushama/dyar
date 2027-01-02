'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

function documentDir() {
  if (typeof document === 'undefined') return 'rtl';
  return document.documentElement.getAttribute('dir') === 'ltr' ? 'ltr' : 'rtl';
}

export function Drawer({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  footerHint,
  closeLabel = 'Close',
  wide,
  compact,
  icon,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  footerHint?: ReactNode;
  closeLabel?: string;
  wide?: boolean;
  compact?: boolean;
  icon?: ReactNode;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const dir = documentDir();

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !panelRef.current) return;
    const root = panelRef.current;
    const previous = document.activeElement as HTMLElement | null;
    const items = () =>
      [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.hasAttribute('disabled'));
    items()[0]?.focus();
    return () => previous?.focus();
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="crm-workspace crm-drawer-root"
      dir={dir}
      data-wide={wide ? 'true' : 'false'}
      data-compact={compact ? 'true' : 'false'}
    >
      <button
        type="button"
        className="crm-drawer-backdrop"
        aria-label={closeLabel}
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn('crm-drawer-panel', wide ? 'crm-drawer-panel-wide' : '')}
      >
        <div className="flex items-start justify-between gap-3 border-b border-outline-variant px-6 py-4">
          <div className="flex min-w-0 items-start gap-3">
            {icon ? (
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary-container text-on-primary-container">
                {icon}
              </span>
            ) : null}
            <div className="min-w-0">
              <h2 id={titleId} className="font-headline text-[18px] font-semibold leading-7 text-on-surface">
                {title}
              </h2>
              {description ? <p className="mt-1 font-body text-body-sm text-on-surface-variant">{description}</p> : null}
            </div>
          </div>
          <button
            type="button"
            className="flex h-8 w-8 items-center justify-center rounded border border-outline-variant text-on-surface-variant hover:bg-surface-subtle"
            onClick={onClose}
            aria-label={closeLabel}
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
          </button>
        </div>
        <div className={cn('flex-1 overflow-auto px-6', compact ? 'py-4' : 'py-6')}>{children}</div>
        {footer || footerHint ? (
          <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant bg-surface-subtle px-6 py-3">
            {footerHint ? <span className="font-caption text-[12px] text-on-surface-variant">{footerHint}</span> : <span />}
            {footer ? <div className="flex flex-wrap items-center gap-2">{footer}</div> : null}
          </div>
        ) : null}
      </div>
    </div>,
    document.body
  );
}
