'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { DYAR_LOGO_URL } from '@/lib/dyar-data';

interface DyarLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'hero';
}

const SIZES = {
  sm: { className: 'w-9 h-9', px: 36 },
  md: { className: 'w-10 h-10', px: 40 },
  lg: { className: 'w-12 h-12', px: 48 },
  hero: { className: 'w-36 h-36', px: 144 },
};

export function DyarLogo({ size = 'md' }: DyarLogoProps) {
  const [failed, setFailed] = useState(false);
  const dim = SIZES[size];

  if (failed) {
    return (
      <div
        className={`${dim.className} rounded-sm bg-white text-[#C8102E] flex items-center justify-center font-headline font-bold text-title-md border border-outline/40 shrink-0 select-none`}
        aria-label="DYAR"
      >
        D
      </div>
    );
  }

  return (
    <Image
      src={DYAR_LOGO_URL}
      alt="DYAR — Designed for Luxury"
      width={dim.px}
      height={dim.px}
      priority
      unoptimized
      onError={() => setFailed(true)}
      className={`${dim.className} rounded-sm object-contain bg-white shrink-0`}
    />
  );
}
