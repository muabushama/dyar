import { cn } from '@/lib/utils';

export function StatusBadge({
  children,
  tone = 'neutral',
}: {
  children: string;
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info';
}) {
  const tones = {
    neutral: 'bg-surface-container text-on-surface',
    success: 'bg-success-container text-on-success-container',
    warning: 'bg-warning-container text-on-warning-container',
    danger: 'bg-danger-container text-on-danger-container',
    info: 'bg-info-container text-on-info-container',
  } as const;
  return <span className={cn('inline-flex rounded px-2 py-0.5 font-label text-label-sm', tones[tone])}>{children}</span>;
}
