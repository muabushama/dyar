'use client';

import type { ButtonHTMLAttributes } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonStyles = cva(
  'inline-flex items-center justify-center gap-2 rounded font-label text-label-md transition-colors duration-[var(--duration-fast)] disabled:bg-surface-container disabled:text-on-surface-variant disabled:opacity-70 disabled:cursor-not-allowed',
  {
    variants: {
      variant: {
        primary: 'bg-accent text-on-accent hover:bg-accent-hover',
        secondary: 'bg-surface-container text-on-surface hover:bg-surface-container-high',
        accent: 'bg-accent text-on-accent hover:bg-accent-hover',
        outline: 'border border-outline bg-surface text-on-surface hover:bg-surface-subtle',
        ghost: 'bg-transparent text-on-surface-variant hover:bg-surface-container hover:text-on-surface',
        danger: 'bg-danger text-on-danger hover:opacity-90',
      },
      size: {
        sm: 'min-h-[var(--control-height-sm)] px-3 text-label-sm',
        md: 'min-h-[var(--control-height-md)] px-4',
        lg: 'min-h-[var(--control-height-lg)] px-5 text-label-lg',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  }
);

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonStyles>;

export function Button({ className, variant, size, type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={cn(buttonStyles({ variant, size }), className)} {...props} />;
}
