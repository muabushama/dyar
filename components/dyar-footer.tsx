'use client';

import React from 'react';
import { MessageCircle } from 'lucide-react';

export const PIXEL_WHATSAPP_URL = 'https://wa.me/201034029665';

export function DyarFooter() {
  return (
    <footer className="mt-auto pt-4 border-t border-outline-variant flex items-center justify-center">
      <div className="flex items-center justify-center gap-2.5 origin-center scale-75">
        <p className="font-label text-label-md text-on-surface-variant tracking-wide whitespace-nowrap">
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
      </div>
    </footer>
  );
}
