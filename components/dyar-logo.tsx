'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { DYAR_LOGO_URL } from '@/lib/dyar-data';

interface DyarLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'hero';
}

const SIZES = {
  sm: { className: 'w-16 h-9', width: 64, height: 36 },
  md: { className: 'w-[4.5rem] h-10', width: 72, height: 40 },
  lg: { className: 'w-28 h-16', width: 112, height: 64 },
  hero: { className: 'w-72 h-40', width: 288, height: 160 },
};

export function DyarLogo({ size = 'md' }: DyarLogoProps) {
  const [failed, setFailed] = useState(false);
  const dim = SIZES[size];

  if (failed) {
    return (
      <div
        className={`${dim.className} rounded-sm bg-black text-[#C8102E] flex items-center justify-center font-headline font-bold text-title-md shrink-0 select-none`}
        aria-label="DYAR"
      >
        DYAR
      </div>
    );
  }

  return (
    <Image
      src={DYAR_LOGO_URL}
      alt="DYAR — Designed for Luxury"
      width={dim.width}
      height={dim.height}
      priority
      unoptimized
      onError={() => setFailed(true)}
      className={`${dim.className} rounded-sm object-contain bg-black shrink-0`}
    />
  );
}
