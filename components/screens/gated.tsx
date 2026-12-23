'use client';

import { EmptyState } from '@/components/ui';
import type { Lang } from '@/lib/dyar-types';

export function unavailableLabel(lang: Lang): string {
  return lang === 'ar' ? 'غير متاح' : 'Unavailable';
}

export function UnavailableNote({
  lang,
  ar,
  en,
}: {
  lang: Lang;
  ar: string;
  en: string;
}) {
  return (
    <EmptyState
      message={`${unavailableLabel(lang)} — ${lang === 'ar' ? ar : en}`}
      className="py-2"
    />
  );
}
