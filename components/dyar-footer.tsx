'use client';

import React from 'react';
import { MessageCircle } from 'lucide-react';

export const PIXEL_WHATSAPP_URL = 'https://wa.me/201034029665';

export function DyarFooter() {
  return (
    <footer className="mt-auto pt-6 border-t border-outline-variant flex flex-wrap items-center justify-between gap-3">
      <p className="font-label text-label-md text-on-surface-variant tracking-wide">
        POWERED BY PIXEL 01 COMPANY
      </p>
      <a
        href={PIXEL_WHATSAPP_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-accent text-on-accent font-label text-label-md hover:opacity-90 shrink-0"
      >
        <MessageCircle className="w-4 h-4" />
        <span>Contact us</span>
      </a>
    </footer>
  );
}
