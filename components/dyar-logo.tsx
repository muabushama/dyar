'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { DYAR_LOGO_URL } from '@/lib/dyar-data';

interface DyarLogoProps {
  size?: 'sm' | 'md';
}

export function DyarLogo({ size = 'md' }: DyarLogoProps) {
  const [failed, setFailed] = useState(false);
  const dim = size === 'sm' ? 'w-9 h-9' : 'w-10 h-10';
  const px = size === 'sm' ? 36 : 40;

  if (failed) {
    return (
      <div
        className={`${dim} rounded bg-accent text-on-accent flex items-center justify-center font-headline font-bold text-title-md border border-outline/40 shrink-0 select-none`}
        aria-label="DYAR Logo"
      >
        D
      </div>
    );
  }

  return (
    <Image
      src={DYAR_LOGO_URL}
      alt="DYAR Logo"
      width={px}
      height={px}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${dim} rounded object-cover border border-outline/40 shrink-0 bg-secondary`}
    />
  );
}
