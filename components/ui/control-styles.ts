import { cn } from '@/lib/utils';

export const controlText = 'font-body text-body-md text-on-surface text-start';

export function controlClass(invalid?: boolean, className?: string) {
  return cn(
    'w-full min-h-[var(--control-height-md)] px-3 py-2 rounded border bg-surface-container-low',
    'placeholder:text-on-surface-variant',
    invalid
      ? 'border-danger aria-invalid:border-danger'
      : 'border-outline-variant focus-visible:border-outline',
    'disabled:opacity-60 disabled:cursor-not-allowed',
    controlText,
    className
  );
}

export const labelClass = 'font-label text-label-sm text-on-surface';
export const hintClass = 'font-body text-body-sm text-on-surface-variant';
export const errorClass = 'font-body text-body-sm text-danger';
