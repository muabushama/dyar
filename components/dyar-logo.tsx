'use client';

import React, { useState } from 'react';
import Image from 'next/image';

interface DyarLogoProps {
  size?: 'sm' | 'md' | 'lg';
}

const SIZES = {
  sm: { className: 'w-9 h-9', px: 36 },
  md: { className: 'w-10 h-10', px: 40 },
  lg: { className: 'w-12 h-12', px: 48 },
};

export function DyarLogo({ size = 'md' }: DyarLogoProps) {
  const [failed, setFailed] = useState(false);
  const dim = SIZES[size];

  if (failed) {
    return (
      <div
        className={`${dim.className} rounded bg-accent text-on-accent flex items-center justify-center font-headline font-bold text-title-md border border-outline/40 shrink-0 select-none`}
        aria-label="DYAR"
      >
        D
      </div>
    );
  }

  return (
    <Image
      src="/dyar-logo.jpg"
      alt="DYAR"
      width={dim.px}
      height={dim.px}
      priority
      onError={() => setFailed(true)}
      className={`${dim.className} rounded object-cover border border-sidebar-border shrink-0 bg-sidebar`}
    />
  );
}
