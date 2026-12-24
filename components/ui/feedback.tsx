import { cn } from '@/lib/utils';

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn('animate-pulse rounded bg-surface-container-high', className ?? 'h-4 w-full')}
    />
  );
}

export function EmptyState({ message, className }: { message: string; className?: string }) {
  return (
    <p className={cn('font-body text-body-sm text-on-surface-variant text-start py-6', className)}>{message}</p>
  );
}

export function ErrorState({ message, className }: { message: string; className?: string }) {
  return (
    <p className={cn('font-body text-body-sm text-danger text-start', className)} role="alert">
      {message}
    </p>
  );
}
