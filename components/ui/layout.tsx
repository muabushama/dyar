import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

const gaps = {
  xs: 'gap-1',
  sm: 'gap-2',
  md: 'gap-4',
  lg: 'gap-6',
  xl: 'gap-8',
} as const;

type Gap = keyof typeof gaps;

export function Page({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col gap-6 w-full min-w-0', className)} {...props} />;
}

export function Stack({
  gap = 'md',
  className,
  ...props
}: HTMLAttributes<HTMLDivElement> & { gap?: Gap }) {
  return <div className={cn('flex flex-col', gaps[gap], className)} {...props} />;
}

export function Cluster({
  gap = 'sm',
  className,
  ...props
}: HTMLAttributes<HTMLDivElement> & { gap?: Gap }) {
  return <div className={cn('flex flex-wrap items-center', gaps[gap], className)} {...props} />;
}

export function Surface({
  className,
  padding = 'md',
  ...props
}: HTMLAttributes<HTMLDivElement> & { padding?: 'sm' | 'md' | 'lg' }) {
  const pad = padding === 'sm' ? 'p-3' : padding === 'lg' ? 'p-6' : 'p-4';
  return (
    <div
      className={cn('bg-surface text-on-surface border border-outline-variant rounded-md min-w-0 max-w-full', pad, className)}
      {...props}
    />
  );
}

export function Section({
  title,
  actions,
  children,
  className,
}: {
  title?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Surface className={cn('flex flex-col gap-3', className)}>
      {title || actions ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {title ? <h2 className="font-headline text-title-md text-primary">{title}</h2> : <span />}
          {actions}
        </div>
      ) : null}
      {children}
    </Surface>
  );
}
