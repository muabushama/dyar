'use client';

import { AnimatePresence, motion } from 'motion/react';
import { cn } from '@/lib/utils';

export type ToastTone = 'info' | 'success' | 'warning' | 'danger';

const toneClass: Record<ToastTone, string> = {
  info: 'bg-info-container text-on-info-container',
  success: 'bg-success-container text-on-success-container',
  warning: 'bg-warning-container text-on-warning-container',
  danger: 'bg-danger text-on-danger',
};

export function Toast({
  message,
  tone = 'info',
  onDismiss,
}: {
  message: string;
  tone?: ToastTone;
  onDismiss?: () => void;
}) {
  return (
    <motion.div
      role="status"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 12 }}
      transition={{ duration: 0.16 }}
      className={cn(
        'fixed bottom-6 end-6 z-[70] px-4 py-3 rounded-md shadow-lg',
        'flex items-center gap-2.5 font-label text-label-md max-w-sm',
        toneClass[tone]
      )}
    >
      <span>{message}</span>
      {onDismiss ? (
        <button type="button" className="ms-2 opacity-80 hover:opacity-100" onClick={onDismiss} aria-label="Dismiss">
          ×
        </button>
      ) : null}
    </motion.div>
  );
}

export function ToastViewport({
  message,
  tone = 'info',
  onDismiss,
}: {
  message: string | null;
  tone?: ToastTone;
  onDismiss?: () => void;
}) {
  return (
    <AnimatePresence>
      {message ? <Toast key={message} message={message} tone={tone} onDismiss={onDismiss} /> : null}
    </AnimatePresence>
  );
}
