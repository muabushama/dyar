'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, ErrorState, Skeleton } from '@/components/ui';
import { isAccessDenied } from '@/lib/dyar-api';
import { peekQueryCache, queryCacheIdentity } from '@/lib/query-cache';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import { RESOURCE_FAMILIES } from '@/lib/sync/registry';
import type { Lang } from '@/lib/dyar-types';
import type { QuotesTab } from '@/lib/nav/routes';
import { createPricingRequest, getQuotesOverview } from '@/lib/quotes-api';
import { CrmIcon, MetricCard, PageIntro, later, tFor } from './quotes-ui';

export function QuotesOverviewPanel({
  lang,
  visible,
  can,
  onOpenTab,
  drawerDirty,
  onToast,
}: {
  lang: Lang;
  visible: boolean;
  can: (code: string) => boolean;
  onOpenTab: (tab: QuotesTab, recordId?: string | null) => void;
  drawerDirty?: boolean;
  onToast?: (msg: string, tone?: 'success' | 'danger') => void;
}) {
  const t = tFor(lang);
  const cached = peekQueryCache<Record<string, unknown>>('/api/quotes/overview');
  const [data, setData] = useState<Record<string, unknown> | null>(cached?.value ?? null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!cached);
  const gen = useRef(0);

  const load = useCallback(
    async (fresh = false) => {
      if (!can('quotations.read')) return;
      const n = ++gen.current;
      const epoch = getSyncEpoch();
      const identity = queryCacheIdentity();
      setError(null);
      try {
        const next = await getQuotesOverview(fresh ? { skipCache: true } : {});
        if (n !== gen.current || epoch !== getSyncEpoch() || identity !== queryCacheIdentity()) return;
        setData(next);
      } catch (err) {
        if (n !== gen.current) return;
        if (isAccessDenied(err)) setError(t('غير مصرح', 'Forbidden'));
        else setError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
      } finally {
        if (n === gen.current) setLoading(false);
      }
    },
    // Language changes must not refetch business data.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- omit t
    [can]
  );

  useEffect(() => {
    if (!visible) return;
    return later(() => void load());
  }, [visible, load]);

  useResourceSync([RESOURCE_FAMILIES.quotesOverview], {
    visible,
    dirty: Boolean(drawerDirty),
    onInvalidate: ({ fresh }) => void load(fresh),
    onConflict: () =>
      onToast?.(t('تم تحديث السجل من موظف آخر. احفظ مسودتك قبل إعادة التحميل.', 'Another employee updated this record. Keep your draft, then reload to inspect the latest version.')),
  });

  if (!visible) return null;
  if (error) return <ErrorState message={error} />;
  if (loading && !data) return <Skeleton className="h-64" />;

  const kpis = (data?.kpis || {}) as Record<string, string>;
  const financial = (data?.financial || {}) as Record<string, boolean>;
  const incoming = (data?.incoming || []) as Array<Record<string, string>>;
  const actions = (data?.actions || []) as Array<Record<string, string>>;
  const activity = (data?.activity || []) as Array<Record<string, string>>;
  const latestIncoming = incoming[0];

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-wrap items-center justify-between gap-4">
        <PageIntro
          title={t('عروض الأسعار والعقود', 'Quotations & Contracts')}
          description={t(
            'متابعة طلبات التسعير الواردة من المكتب الفني، إعداد عروض الأسعار، وإبرام العقود والملاحق.',
            'Track pricing requests from Technical Office, quotations, contracts, and addenda.'
          )}
        />
        <div className="flex flex-wrap items-center gap-2">
          {financial.selling ? (
            <span className="rounded-full bg-success-container px-2 py-1 font-label text-caption text-on-success-container">
              {t('صلاحية مالية مفعلة', 'Financial access enabled')}
            </span>
          ) : (
            <span className="rounded-full bg-surface-muted px-2 py-1 font-label text-caption text-on-surface-variant">
              {t('بدون صلاحية مالية', 'No financial access')}
            </span>
          )}
          <Button type="button" onClick={() => onOpenTab('quotations')} className="h-10">
            <CrmIcon name="request_quote" className="text-[18px]" />
            {t('عرض سعر جديد', 'New quotation')}
          </Button>
          <Button type="button" variant="outline" onClick={() => onOpenTab('contracts')} className="h-10">
            {t('تجهيز عقد', 'Prepare contract')}
          </Button>
          <Button type="button" variant="outline" onClick={() => onOpenTab('addenda')} className="h-10">
            {t('ملحق عقد', 'Addendum')}
          </Button>
        </div>
      </section>

      {latestIncoming ? (
        <section className="quotes-banner" aria-label={t('مقايسات معتمدة واردة من المكتب الفني', 'Incoming approved BOQs')}>
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-info-container text-on-info-container">
              <CrmIcon name="assignment" className="text-[20px]" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-info px-2 py-0.5 font-label text-caption text-white">{t('وارد من المكتب الفني', 'From Technical Office')}</span>
                <span className="font-label text-label-md font-semibold">
                  {t('مقايسة معتمدة فنياً', 'Approved BOQ')}{' '}
                  <span className="font-mono" dir="ltr">
                    {latestIncoming.boq_code}
                  </span>
                </span>
              </div>
              <p className="font-body text-body-sm text-on-surface-variant">
                {latestIncoming.customer_name} · {latestIncoming.project_code}
              </p>
            </div>
          </div>
          {latestIncoming.request_id ? (
            <Button type="button" onClick={() => onOpenTab('requests', latestIncoming.request_id)}>
              {t('مراجعة الطلب', 'Review request')}
            </Button>
          ) : can('pricing.manage') ? (
            <Button
              type="button"
              onClick={async () => {
                try {
                  const created = (await createPricingRequest({ boqVersionId: String(latestIncoming.id) })) as { id?: string };
                  onToast?.(t('تم إنشاء طلب التسعير', 'Pricing request created'));
                  onOpenTab('requests', created.id || null);
                } catch (error) {
                  onToast?.(error instanceof Error ? error.message : t('تعذر الإنشاء', 'Unable to create'), 'danger');
                }
              }}
            >
              {t('إنشاء طلب تسعير', 'Create pricing request')}
            </Button>
          ) : null}
        </section>
      ) : null}

      <section className="quotes-kpis">
        <button type="button" className="text-start" onClick={() => onOpenTab('requests')}>
          <MetricCard label={t('طلبات بانتظار الإجراء', 'Pending requests')} value={kpis.pending_requests || '0'} tone="danger" />
        </button>
        <button type="button" className="text-start" onClick={() => onOpenTab('quotations')}>
          <MetricCard label={t('عروض بانتظار الاعتماد', 'Pending quotation approval')} value={kpis.pricing_pending || '0'} iconTone="warning" />
        </button>
        <button type="button" className="text-start" onClick={() => onOpenTab('quotations')}>
          <MetricCard label={t('مرسلة للعملاء', 'Sent')} value={kpis.quotes_sent || '0'} iconTone="info" />
        </button>
        <button type="button" className="text-start" onClick={() => onOpenTab('quotations')}>
          <MetricCard label={t('عروض مقبولة', 'Accepted')} value={kpis.quotes_accepted || '0'} tone="success" />
        </button>
        <button type="button" className="text-start" onClick={() => onOpenTab('contracts')}>
          <MetricCard label={t('عقود بانتظار التأكيد', 'Contracts awaiting confirmation')} value={kpis.contracts_awaiting || '0'} />
        </button>
        {financial.selling ? (
          <button type="button" className="text-start" onClick={() => onOpenTab('quotations')}>
            <MetricCard label={t('قيمة العروض النشطة', 'Active quotation value')} value={kpis.selling_active || '0'} />
          </button>
        ) : (
          <div className="rounded-md border border-outline-variant bg-surface p-4 font-caption text-caption text-on-surface-variant">
            {t('قيمة العروض مخفية — لا توجد صلاحية أسعار البيع', 'Selling totals hidden — selling permission required')}
          </div>
        )}
      </section>

      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <article className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-4">
          <header className="flex items-center justify-between border-b border-outline-variant pb-2">
            <h2 className="font-headline text-headline-sm">{t('تحتاج إلى إجراء', 'Needs action')}</h2>
            <button type="button" className="font-label text-label-sm text-primary" onClick={() => onOpenTab('requests')}>
              {t('عرض الكل', 'View all')}
            </button>
          </header>
          {actions.length === 0 ? (
            <p className="font-body text-body-sm text-on-surface-variant">{t('لا توجد عناصر معلّقة', 'Nothing pending')}</p>
          ) : (
            actions.map((row) => (
              <div key={String(row.id)} className="flex items-center justify-between gap-2 rounded border border-outline-variant bg-surface-subtle p-3">
                <div>
                  <div className="font-mono text-caption font-semibold" dir="ltr">
                    {row.code}
                  </div>
                  <div className="font-body text-body-sm">{row.customer_name}</div>
                </div>
                <Button size="sm" onClick={() => onOpenTab('requests', String(row.id))}>
                  {t('فتح', 'Open')}
                </Button>
              </div>
            ))
          )}
        </article>
        <article className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-4">
          <header className="border-b border-outline-variant pb-2">
            <h2 className="font-headline text-headline-sm">{t('مقايسات واردة', 'Incoming BOQs')}</h2>
          </header>
          {incoming.map((row) => (
            <div key={String(row.id || row.boq_code)} className="rounded border border-outline-variant bg-surface-subtle p-3">
              <div className="font-mono text-caption" dir="ltr">
                {row.boq_code} · {row.project_code}
              </div>
              <div className="font-body text-body-sm">{row.customer_name}</div>
            </div>
          ))}
        </article>
        <article className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-4">
          <header className="border-b border-outline-variant pb-2">
            <h2 className="font-headline text-headline-sm">{t('النشاط التجاري الأخير', 'Recent commercial activity')}</h2>
          </header>
          {activity.map((row, index) => (
            <div key={`${row.created_at}-${index}`} className="flex items-start gap-2">
              <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-info" />
              <div>
                <p className="font-body text-body-sm">
                  {row.event_type} · {row.code}
                </p>
                <p className="font-caption text-caption text-on-surface-variant">{row.created_at}</p>
              </div>
            </div>
          ))}
        </article>
      </section>
    </div>
  );
}
