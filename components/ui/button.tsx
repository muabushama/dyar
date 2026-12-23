'use client';

import type { ButtonHTMLAttributes } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonStyles = cva(
  'inline-flex items-center justify-center gap-2 rounded font-label text-label-md transition-opacity duration-[var(--duration-fast)] disabled:opacity-60 disabled:cursor-not-allowed',
  {
    variants: {
      variant: {
        primary: 'bg-primary text-on-primary hover:opacity-90',
        secondary: 'bg-secondary text-on-secondary hover:opacity-90',
        accent: 'bg-accent text-on-accent hover:opacity-90',
        outline: 'border border-outline-variant bg-surface text-on-surface hover:bg-surface-container',
        ghost: 'bg-transparent text-on-surface-variant hover:bg-surface-container',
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
