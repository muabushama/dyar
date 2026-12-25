'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Button, StatusBadge } from '@/components/ui';
import { fetchAuthorizedBlob } from '@/lib/dyar-api';
import type { Lang } from '@/lib/dyar-types';
import type { TechTab } from '@/lib/nav/routes';
import { confirmDiscard, CrmIcon, MetricCard, PageIntro, later, tFor } from '@/components/screens/crm/crm-ui';
import { statusTone } from '@/lib/tech-labels';

export { confirmDiscard, CrmIcon, MetricCard, PageIntro, later, tFor };

export function useDebouncedSearch(ms = 300) {
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setQ(search), ms);
    return () => window.clearTimeout(timer);
  }, [ms, search]);
  return { search, onSearch: setSearch, q };
}

export const TECH_TABS: Array<{ id: TechTab; ar: string; en: string }> = [
  { id: 'overview', ar: 'نظرة عامة', en: 'Overview' },
  { id: 'workspaces', ar: 'ملفات العمل', en: 'Technical Workspaces' },
  { id: 'surveys', ar: 'المعاينات', en: 'Site Surveys' },
  { id: 'drawings', ar: 'الرسومات والتصميمات', en: 'Drawings & Designs' },
  { id: 'requirements', ar: 'متطلبات العملاء', en: 'Customer Requirements' },
  { id: 'boq', ar: 'حصر الكميات والمقايسات', en: 'Quantity Takeoff & BOQ' },
];

export function TechStatus({ code, label }: { code?: string | null; label: string }) {
  return <StatusBadge tone={statusTone(code)}>{label}</StatusBadge>;
}

export function TechToolbar({
  search,
  onSearch,
  searchLabel,
  actions,
}: {
  search: string;
  onSearch: (value: string) => void;
  searchLabel: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <label className="relative min-w-[220px] flex-1 max-w-sm">
        <span className="material-symbols-outlined pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-[18px] text-on-surface-variant">
          search
        </span>
        <input
          type="search"
          value={search}
          onChange={(event) => onSearch(event.target.value)}
          placeholder={searchLabel}
          className="h-10 w-full rounded border border-outline-variant bg-surface-subtle pe-3 ps-10 font-body text-body-sm text-on-surface"
        />
      </label>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function TechPager({
  lang,
  total,
  limit,
  offset,
  onPage,
}: {
  lang: Lang;
  total: number;
  limit: number;
  offset: number;
  onPage: (offset: number) => void;
}) {
  if (total <= limit) return null;
  const page = Math.floor(offset / limit) + 1;
  const pages = Math.max(1, Math.ceil(total / limit));
  const t = tFor(lang);
  return (
    <div className="flex items-center justify-end gap-2">
      <Button size="sm" variant="outline" disabled={offset <= 0} onClick={() => onPage(Math.max(0, offset - limit))}>
        {t('السابق', 'Previous')}
      </Button>
      <span className="font-caption text-caption text-on-surface-variant tabular-nums" dir="ltr">
        {page} / {pages}
      </span>
      <Button size="sm" variant="outline" disabled={offset + limit >= total} onClick={() => onPage(offset + limit)}>
        {t('التالي', 'Next')}
      </Button>
    </div>
  );
}

export function TechFilePreview({ fileId, mime, name }: { fileId: string; mime?: string | null; name?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    void fetchAuthorizedBlob(`/api/tech/files/${encodeURIComponent(fileId)}`)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [fileId]);
  const image = Boolean(mime?.startsWith('image/'));
  if (error) return <p className="font-caption text-caption text-on-surface-variant">{name || fileId}</p>;
  if (!url) return <div className="h-48 animate-pulse rounded-md bg-surface-subtle" />;
  if (image) return <img src={url} alt={name || ''} className="max-h-[420px] w-full rounded-md border border-outline-variant object-contain bg-surface-subtle" />;
  return (
    <iframe title={name || 'document'} src={url} className="h-[420px] w-full rounded-md border border-outline-variant bg-surface" />
  );
}

export function BackLink({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" className="inline-flex items-center gap-1 font-label text-label-sm text-primary" onClick={onClick}>
      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
        arrow_back
      </span>
      {children}
    </button>
  );
}
