'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, ErrorState, Skeleton, StatusBadge } from '@/components/ui';
import { isAccessDenied } from '@/lib/dyar-api';
import { queryCacheIdentity } from '@/lib/query-cache';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import { RESOURCE_FAMILIES } from '@/lib/sync/registry';
import type { Lang } from '@/lib/dyar-types';
import {
  approvePricingVersion,
  createQuotation,
  getPricingRequest,
  getPricingVersion,
  listPricingRequests,
  savePricingLines,
  submitPricingVersion,
} from '@/lib/quotes-api';
import { confirmDiscard, later, STATUS_LABELS, statusLabel, tFor, TechToolbar, useDebouncedSearch } from './quotes-ui';

export function QuotesPricingPanel({
  lang,
  visible,
  can,
  recordId,
  onOpen,
  drawerDirty,
  onToast,
}: {
  lang: Lang;
  visible: boolean;
  can: (code: string) => boolean;
  recordId?: string | null;
  onOpen: (id: string | null) => void;
  drawerDirty?: boolean;
  onToast?: (msg: string, tone?: 'success' | 'danger') => void;
}) {
  const t = tFor(lang);
  const { search, onSearch, q } = useDebouncedSearch();
  const [list, setList] = useState<Array<Record<string, unknown>>>([]);
  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [dirty, setDirty] = useState(false);
  const gen = useRef(0);

  const load = useCallback(
    async (fresh = false) => {
      if (!can('pricing.read')) return;
      const n = ++gen.current;
      const epoch = getSyncEpoch();
      const identity = queryCacheIdentity();
      try {
        if (recordId) {
          const next = await getPricingVersion(recordId, fresh ? { skipCache: true } : {});
          if (n !== gen.current || epoch !== getSyncEpoch() || identity !== queryCacheIdentity()) return;
          setDetail(next);
        } else {
          const page = await listPricingRequests({ q, limit: 25 }, fresh ? { skipCache: true } : {});
          if (n !== gen.current || epoch !== getSyncEpoch() || identity !== queryCacheIdentity()) return;
          setList(page.items || []);
        }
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
    [can, q, recordId]
  );

  useEffect(() => {
    if (!visible) return;
    return later(() => void load());
  }, [visible, load]);

  useResourceSync([RESOURCE_FAMILIES.quotesPricing], {
    visible,
    dirty: dirty || Boolean(drawerDirty),
    onInvalidate: ({ fresh }) => void load(fresh),
    onConflict: () =>
      onToast?.(t('تم تحديث السجل من موظف آخر. احفظ مسودتك قبل إعادة التحميل.', 'Another employee updated this record. Keep your draft, then reload to inspect the latest version.')),
  });

  if (!visible) return null;
  if (error) return <ErrorState message={error} />;
  if (loading) return <Skeleton className="h-64" />;

  const flags = (detail?.financial || {}) as Record<string, boolean>;
  const lines = ((detail?.lines || []) as Array<Record<string, string>>);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="font-headline text-headline-lg">{t('إعداد التسعير', 'Pricing workspace')}</h1>
      {!recordId ? (
        <>
          <TechToolbar search={search} onSearch={onSearch} searchLabel={t('بحث', 'Search')} />
          <div className="overflow-x-auto rounded-md border border-outline-variant bg-surface">
            <table className="min-w-full">
              <thead>
                <tr className="bg-surface-subtle">
                  <th className="px-3 py-2 text-start font-label text-label-sm">{t('الطلب', 'Request')}</th>
                  <th className="px-3 py-2 text-start font-label text-label-sm">{t('الحالة', 'Status')}</th>
                </tr>
              </thead>
              <tbody>
                {list.map((row) => (
                  <tr
                    key={String(row.id)}
                    className="cursor-pointer border-t border-outline-variant"
                    onClick={() => {
                      void getPricingRequest(String(row.id)).then((detail) => {
                        const versions = (detail.versions as Array<{ id: string }> | undefined) || [];
                        const latest = versions[versions.length - 1];
                        onOpen(latest?.id || String(row.id));
                      });
                    }}
                  >
                    <td className="px-3 py-2 font-mono text-body-sm" dir="ltr">{String(row.code)}</td>
                    <td className="px-3 py-2">
                      <StatusBadge tone={STATUS_LABELS[String(row.status || '')]?.tone || 'neutral'}>{statusLabel(row.status, lang)}</StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {can('pricing.manage') && detail?.status === 'draft' ? (
              <Button
                type="button"
                onClick={async () => {
                  const payload = Object.entries(drafts).map(([id, values]) => ({ id, ...values }));
                  try {
                    await savePricingLines(recordId, payload);
                    setDirty(false);
                    setDrafts({});
                    onToast?.(t('تم الحفظ', 'Saved'));
                    void load(true);
                  } catch (err) {
                    onToast?.(err instanceof Error ? err.message : t('تعذر الحفظ', 'Save failed'), 'danger');
                  }
                }}
              >
                {t('حفظ', 'Save')}
              </Button>
            ) : null}
            {can('pricing.manage') && detail?.status === 'draft' ? (
              <Button type="button" variant="outline" onClick={() => void submitPricingVersion(recordId).then(() => load(true))}>
                {t('إرسال للاعتماد', 'Submit')}
              </Button>
            ) : null}
            {can('pricing.approve') && detail?.status === 'pending_approval' ? (
              <Button type="button" onClick={() => void approvePricingVersion(recordId).then(() => load(true))}>
                {t('اعتماد التسعير', 'Approve pricing')}
              </Button>
            ) : null}
            {can('quotations.manage') && detail?.status === 'approved' ? (
              <Button type="button" onClick={() => void createQuotation({ pricingVersionId: recordId }).then(() => onToast?.(t('تم إنشاء العرض', 'Quotation created')))}>
                {t('إنشاء عرض سعر', 'Create quotation')}
              </Button>
            ) : null}
            <Button type="button" variant="outline" onClick={() => { if (dirty && !confirmDiscard(true, t)) return; onOpen(null); }}>
              {t('رجوع', 'Back')}
            </Button>
          </div>
          <div className="overflow-x-auto rounded-md border border-outline-variant bg-surface">
            <table className="min-w-full">
              <thead className="bg-surface-subtle">
                <tr>
                  <th className="px-2 py-2 text-start font-label text-caption">{t('البند', 'Item')}</th>
                  <th className="px-2 py-2 text-start font-label text-caption">{t('الكمية', 'Qty')}</th>
                  {flags.costs ? <th className="px-2 py-2 text-start font-label text-caption">{t('خامات', 'Material')}</th> : null}
                  {flags.costs ? <th className="px-2 py-2 text-start font-label text-caption">{t('عمالة', 'Labor')}</th> : null}
                  {flags.costs ? <th className="px-2 py-2 text-start font-label text-caption">{t('أخرى', 'Other')}</th> : null}
                  {flags.selling ? <th className="px-2 py-2 text-start font-label text-caption">{t('سعر البيع', 'Selling')}</th> : null}
                  {flags.profits ? <th className="px-2 py-2 text-start font-label text-caption">{t('الربح', 'Profit')}</th> : null}
                </tr>
              </thead>
              <tbody>
                {lines.map((line) => (
                  <tr key={String(line.id)} className="border-t border-outline-variant">
                    <td className="px-2 py-1 font-body text-body-sm">{line.description}</td>
                    <td className="px-2 py-1 font-mono text-caption" dir="ltr">{line.quantity}</td>
                    {flags.costs ? (
                      <td className="px-2 py-1">
                        <input
                          className="h-8 w-24 rounded border border-outline-variant bg-surface px-2 font-mono text-caption"
                          defaultValue={line.material_cost}
                          disabled={!flags.costsUpdate || detail?.status !== 'draft'}
                          onChange={(event) => {
                            setDirty(true);
                            setDrafts((current) => ({ ...current, [line.id]: { ...current[line.id], materialCost: event.target.value } }));
                          }}
                        />
                      </td>
                    ) : null}
                    {flags.costs ? (
                      <td className="px-2 py-1">
                        <input
                          className="h-8 w-24 rounded border border-outline-variant bg-surface px-2 font-mono text-caption"
                          defaultValue={line.labor_cost}
                          disabled={!flags.costsUpdate || detail?.status !== 'draft'}
                          onChange={(event) => {
                            setDirty(true);
                            setDrafts((current) => ({ ...current, [line.id]: { ...current[line.id], laborCost: event.target.value } }));
                          }}
                        />
                      </td>
                    ) : null}
                    {flags.costs ? (
                      <td className="px-2 py-1">
                        <input
                          className="h-8 w-24 rounded border border-outline-variant bg-surface px-2 font-mono text-caption"
                          defaultValue={line.other_cost}
                          disabled={!flags.costsUpdate || detail?.status !== 'draft'}
                          onChange={(event) => {
                            setDirty(true);
                            setDrafts((current) => ({ ...current, [line.id]: { ...current[line.id], otherCost: event.target.value } }));
                          }}
                        />
                      </td>
                    ) : null}
                    {flags.selling ? (
                      <td className="px-2 py-1">
                        <input
                          className="h-8 w-24 rounded border border-outline-variant bg-surface px-2 font-mono text-caption"
                          defaultValue={line.selling_unit_price}
                          disabled={!flags.sellingUpdate || detail?.status !== 'draft'}
                          onChange={(event) => {
                            setDirty(true);
                            setDrafts((current) => ({ ...current, [line.id]: { ...current[line.id], sellingUnitPrice: event.target.value } }));
                          }}
                        />
                      </td>
                    ) : null}
                    {flags.profits ? <td className="px-2 py-1 font-mono text-caption" dir="ltr">{line.estimated_profit}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!flags.costs && !flags.selling ? (
            <p className="font-body text-body-sm text-on-surface-variant">{t('العرض مقيد الصلاحية. التكاليف وأسعار البيع مخفية.', 'Restricted view. Costs and selling prices are hidden.')}</p>
          ) : null}
        </>
      )}
    </div>
  );
}
