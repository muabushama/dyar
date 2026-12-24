import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from './button';

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn('crm-skeleton animate-pulse rounded bg-surface-container-high', className ?? 'h-4 w-full')}
    />
  );
}

export function EmptyState({
  message,
  className,
  action,
}: {
  message: string;
  className?: string;
  action?: ReactNode;
}) {
  return (
    <div className={cn('flex flex-col items-start gap-3 py-8', className)}>
      <p className="font-body text-body-sm text-on-surface-variant text-start">{message}</p>
      {action}
    </div>
  );
}

export function ErrorState({
  message,
  className,
  onRetry,
  retryLabel,
}: {
  message: string;
  className?: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div className={cn('flex flex-col items-start gap-3', className)} role="alert">
      <p className="font-body text-body-sm text-danger text-start">{message}</p>
      {onRetry ? (
        <Button size="sm" variant="outline" onClick={onRetry}>
          {retryLabel || 'Retry'}
        </Button>
      ) : null}
    </div>
  );
}
