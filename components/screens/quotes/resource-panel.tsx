'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, ErrorState, Skeleton, StatusBadge } from '@/components/ui';
import { isAccessDenied } from '@/lib/dyar-api';
import { peekQueryCache, queryCacheIdentity } from '@/lib/query-cache';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import type { Lang } from '@/lib/dyar-types';
import { fetchPage, type PageResult } from '@/lib/module-api';
import { dyarRequest } from '@/lib/dyar-api';
import { STATUS_LABELS, confirmDiscard, later, statusLabel, tFor, TechPager, TechToolbar, useDebouncedSearch } from './quotes-ui';

export function QuotesResourcePanel({
  lang,
  visible,
  family,
  path,
  canRead,
  titleAr,
  titleEn,
  recordId,
  onOpen,
  drawerDirty,
  onToast,
  columns,
  detail,
  actions,
  statusFilters,
}: {
  lang: Lang;
  visible: boolean;
  family: string;
  path: string;
  canRead: boolean;
  titleAr: string;
  titleEn: string;
  recordId?: string | null;
  onOpen: (id: string | null) => void;
  drawerDirty?: boolean;
  onToast?: (msg: string, tone?: 'success' | 'danger') => void;
  columns: Array<{ key: string; ar: string; en: string }>;
  detail?: (row: Record<string, unknown> | null) => ReactNode;
  actions?: ReactNode;
  statusFilters?: Array<{ value: string; ar: string; en: string }>;
}) {
  const t = tFor(lang);
  const { search, onSearch, q } = useDebouncedSearch();
  const [status, setStatus] = useState('');
  const [offset, setOffset] = useState(0);
  const cached = peekQueryCache<PageResult<Record<string, unknown>>>(`${path}?`);
  const [page, setPage] = useState<PageResult<Record<string, unknown>> | null>(cached?.value ?? null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!cached);
  const [detailRow, setDetailRow] = useState<Record<string, unknown> | null>(null);
  const gen = useRef(0);
  const detailGen = useRef(0);

  const load = useCallback(
    async (fresh = false) => {
      if (!canRead) return;
      const n = ++gen.current;
      const epoch = getSyncEpoch();
      const identity = queryCacheIdentity();
      try {
        const next = await fetchPage<Record<string, unknown>>(path, { q, limit: 25, offset, status: status || undefined }, fresh ? { skipCache: true } : {});
        if (n !== gen.current || epoch !== getSyncEpoch() || identity !== queryCacheIdentity()) return;
        setPage(next);
        setError(null);
      } catch (err) {
        if (n !== gen.current) return;
        setError(isAccessDenied(err) ? t('غير مصرح', 'Forbidden') : err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
      } finally {
        if (n === gen.current) setLoading(false);
      }
    },
    // Language changes must not refetch business data.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- omit t
    [canRead, path, q, offset, status]
  );

  useEffect(() => {
    if (!visible) return;
    return later(() => void load());
  }, [visible, load]);

  useResourceSync([family], {
    visible,
    dirty: Boolean(drawerDirty),
    onInvalidate: ({ fresh }) => void load(fresh),
    onConflict: () =>
      onToast?.(t('تم تحديث السجل من موظف آخر. احفظ مسودتك قبل إعادة التحميل.', 'Another employee updated this record. Keep your draft, then reload to inspect the latest version.')),
  });

  useEffect(() => {
    if (!recordId) return;
    const n = ++detailGen.current;
    const requested = recordId;
    void dyarRequest<Record<string, unknown>>(`${path}/${encodeURIComponent(recordId)}`, { skipCache: true })
      .then((row) => {
        if (n !== detailGen.current || requested !== recordId) return;
        setDetailRow(row);
      })
      .catch(() => {
        if (n !== detailGen.current) return;
        setDetailRow(null);
      });
  }, [path, recordId]);

  if (!visible) return null;
  if (error) return <ErrorState message={error} />;
  if (loading && !page) return <Skeleton className="h-64" />;

  if (recordId) {
    return (
      <div className="flex flex-col gap-4">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            if (!confirmDiscard(Boolean(drawerDirty), t)) return;
            onOpen(null);
          }}
        >
          {t('رجوع للقائمة', 'Back to list')}
        </Button>
        {detail ? detail(detailRow && String(detailRow.id) === recordId ? detailRow : null) : <Skeleton className="h-64" />}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-headline text-headline-lg text-on-surface">{t(titleAr, titleEn)}</h1>
        {actions}
      </div>
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-outline-variant bg-surface p-4">
        <div className="flex flex-wrap items-center gap-1">
          {(statusFilters || []).map((filter) => (
            <button
              key={filter.value || 'all'}
              type="button"
              data-active={status === filter.value}
              className="quotes-chip"
              onClick={() => {
                setStatus(filter.value);
                setOffset(0);
              }}
            >
              {t(filter.ar, filter.en)}
            </button>
          ))}
        </div>
        <TechToolbar search={search} onSearch={onSearch} searchLabel={t('بحث', 'Search')} />
      </section>
      <div className="overflow-x-auto rounded-md border border-outline-variant bg-surface">
        <table className="quotes-table">
          <thead>
            <tr>
              {columns.map((col) => (
                <th key={col.key}>{t(col.ar, col.en)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(page?.items || []).map((row) => (
              <tr
                key={String(row.id)}
                className="cursor-pointer"
                onClick={() => {
                  if (!confirmDiscard(Boolean(drawerDirty), t)) return;
                  onOpen(String(row.id));
                }}
              >
                {columns.map((col) => (
                  <td key={col.key} className={col.key === 'code' || col.key === 'quote_code' ? 'font-mono' : 'font-body text-body-sm'}>
                    {col.key === 'status' || col.key === 'priority' ? (
                      <StatusBadge tone={STATUS_LABELS[String(row[col.key] || '')]?.tone || 'neutral'}>{statusLabel(row[col.key], lang)}</StatusBadge>
                    ) : (
                      String(row[col.key] ?? '—')
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <TechPager lang={lang} total={page?.total || 0} limit={page?.limit || 25} offset={offset} onPage={setOffset} />
    </div>
  );
}
