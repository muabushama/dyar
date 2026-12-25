'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, ErrorState, Skeleton, StatusBadge } from '@/components/ui';
import { isAccessDenied } from '@/lib/dyar-api';
import { peekQueryCache, queryCacheIdentity } from '@/lib/query-cache';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import { RESOURCE_FAMILIES } from '@/lib/sync/registry';
import type { Lang } from '@/lib/dyar-types';
import type { QuotesTab } from '@/lib/nav/routes';
import { createPricingRequest, getQuotesOverview } from '@/lib/quotes-api';
import { CrmIcon, STATUS_LABELS, activityLabel, egpDisplay, later, quotesDate, statusLabel, tFor } from './quotes-ui';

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
  const today = quotesDate(new Date().toISOString(), lang);

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-headline text-headline-lg text-on-surface">{t('عروض الأسعار والعقود', 'Quotations & Contracts')}</h1>
            <span className="rounded-full bg-surface-muted px-2 py-0.5 font-mono text-caption text-on-surface-variant" dir="ltr">{today}</span>
            {financial.selling ? (
              <span className="rounded-full bg-success-container px-2 py-0.5 font-label text-caption text-on-success-container">
                {t('صلاحية مالية مفعلة', 'Financial access enabled')}
              </span>
            ) : (
              <span className="rounded-full bg-surface-muted px-2 py-0.5 font-label text-caption text-on-surface-variant">
                {t('بدون صلاحية مالية', 'No financial access')}
              </span>
            )}
          </div>
          <p className="font-body text-body-md text-on-surface-variant">
            {t(
              'متابعة طلبات التسعير الواردة من المكتب الفني، إعداد عروض الأسعار، وإبرام العقود والملاحق.',
              'Track pricing requests from Technical Office, quotations, contracts, and addenda.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" onClick={() => onOpenTab('quotations')} className="h-10">
            <CrmIcon name="request_quote" className="text-[18px]" />
            {t('عرض سعر جديد', 'New quotation')}
          </Button>
          <Button type="button" variant="outline" onClick={() => onOpenTab('contracts')} className="h-10">
            <CrmIcon name="description" className="text-[18px]" />
            {t('تجهيز عقد', 'Prepare contract')}
          </Button>
          <Button type="button" variant="outline" onClick={() => onOpenTab('addenda')} className="h-10">
            <CrmIcon name="post_add" className="text-[18px]" />
            {t('ملحق عقد', 'Addendum')}
          </Button>
        </div>
      </section>

      {latestIncoming ? (
        <section className="quotes-banner" aria-label={t('مقايسات معتمدة واردة من المكتب الفني', 'Incoming approved BOQs')}>
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-info-container text-on-info-container">
              <CrmIcon name="move_to_inbox" className="text-[20px]" />
            </div>
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-info px-2 py-0.5 font-label text-caption text-white">{t('وارد من المكتب الفني', 'From Technical Office')}</span>
                <span className="font-label text-label-md font-semibold">
                  {t('مقايسة معتمدة فنياً:', 'Approved BOQ:')}{' '}
                  <span className="font-mono" dir="ltr">{latestIncoming.boq_code}{latestIncoming.boq_revision ? ` (V${latestIncoming.boq_revision})` : ''}</span>
                  {' '}{t('للمشروع', 'for project')}{' '}
                  <span className="font-mono" dir="ltr">{latestIncoming.project_code}</span>
                  {latestIncoming.request_code ? (
                    <>
                      {' ← '}{t('طلب التسعير', 'pricing request')}{' '}
                      <span className="font-mono" dir="ltr">{latestIncoming.request_code}</span>
                    </>
                  ) : null}
                </span>
              </div>
              <span className="font-body text-body-sm text-on-surface-variant">
                {t('العميل:', 'Customer:')} <strong className="text-on-surface">{latestIncoming.customer_name || '—'}</strong>
                {' · '}
                {t('الاعتماد الفني لا يعني الموافقة التجارية', 'Technical approval is not commercial approval')}
              </span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {latestIncoming.request_id ? (
              <Button type="button" variant="outline" className="h-9" onClick={() => onOpenTab('requests', latestIncoming.request_id)}>
                {t('مراجعة الطلب', 'Review request')}
              </Button>
            ) : can('pricing.manage') ? (
              <Button
                type="button"
                className="h-9"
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
                {t('تعيين أخصائي تسعير', 'Assign pricing specialist')}
              </Button>
            ) : null}
          </div>
        </section>
      ) : null}

      <section aria-label={t('مؤشرات الأداء التجارية', 'Commercial KPIs')} className="quotes-kpis">
        <button type="button" className="rounded-md border border-outline-variant bg-surface p-6 text-start hover:border-primary" onClick={() => onOpenTab('requests')}>
          <div className="flex items-center justify-between">
            <span className="font-label text-label-sm text-on-surface-variant">{t('طلبات بانتظار الإجراء', 'Pending requests')}</span>
            <CrmIcon name="pending_actions" className="text-[18px] text-danger" />
          </div>
          <span className="quotes-metric text-danger" dir="ltr">{kpis.pending_requests || '0'}</span>
        </button>
        <button type="button" className="rounded-md border border-outline-variant bg-surface p-6 text-start hover:border-primary" onClick={() => onOpenTab('quotations')}>
          <div className="flex items-center justify-between">
            <span className="font-label text-label-sm text-on-surface-variant">{t('عروض بانتظار الاعتماد', 'Pending quotation approval')}</span>
            <CrmIcon name="approval" className="text-[18px] text-warning" />
          </div>
          <span className="quotes-metric text-warning" dir="ltr">{kpis.pricing_pending || '0'}</span>
        </button>
        <button type="button" className="rounded-md border border-outline-variant bg-surface p-6 text-start hover:border-primary" onClick={() => onOpenTab('quotations')}>
          <div className="flex items-center justify-between">
            <span className="font-label text-label-sm text-on-surface-variant">{t('مرسلة للعملاء', 'Sent')}</span>
            <CrmIcon name="send" className="text-[18px] text-info" />
          </div>
          <span className="quotes-metric text-info" dir="ltr">{kpis.quotes_sent || '0'}</span>
        </button>
        <button type="button" className="rounded-md border border-outline-variant bg-surface p-6 text-start hover:border-primary" onClick={() => onOpenTab('quotations')}>
          <div className="flex items-center justify-between">
            <span className="font-label text-label-sm text-on-surface-variant">{t('عروض مقبولة', 'Accepted')}</span>
            <CrmIcon name="check_circle" className="text-[18px] text-success" />
          </div>
          <span className="quotes-metric text-success" dir="ltr">{kpis.quotes_accepted || '0'}</span>
          <span className="font-caption text-caption text-on-surface-variant">{t('جاهزة لإعداد العقد', 'Ready for contract')}</span>
        </button>
        <button type="button" className="rounded-md border border-outline-variant bg-surface p-6 text-start hover:border-primary" onClick={() => onOpenTab('contracts')}>
          <div className="flex items-center justify-between">
            <span className="font-label text-label-sm text-on-surface-variant">{t('عقود بانتظار التأكيد', 'Contracts awaiting confirmation')}</span>
            <CrmIcon name="gavel" className="text-[18px] text-primary" />
          </div>
          <span className="quotes-metric text-primary" dir="ltr">{kpis.contracts_awaiting || '0'}</span>
        </button>
        {financial.selling ? (
          <button type="button" className="rounded-md border border-outline-variant bg-surface p-6 text-start hover:border-primary" onClick={() => onOpenTab('quotations')}>
            <div className="flex items-center justify-between">
              <span className="font-label text-label-sm text-on-surface-variant">{t('قيمة العروض النشطة', 'Active quotation value')}</span>
              <CrmIcon name="payments" className="text-[18px] text-on-surface-variant" />
            </div>
            <span className="quotes-metric font-headline text-headline-md" dir="ltr">{egpDisplay(kpis.selling_active, lang)}</span>
            <span className="font-caption text-caption text-on-surface-variant">{t('بيانات مالية مصرح بها', 'Authorized financial data')}</span>
          </button>
        ) : (
          <div className="rounded-md border border-outline-variant bg-surface p-6">
            <div className="flex items-center justify-between">
              <span className="font-label text-label-sm text-on-surface-variant">{t('قيمة العروض النشطة', 'Active quotation value')}</span>
              <CrmIcon name="lock" className="text-[18px]" />
            </div>
            <p className="mt-2 font-caption text-caption">{t('غير مصرح', 'Unauthorized')}</p>
          </div>
        )}
      </section>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <article className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-6">
          <header className="flex items-center justify-between border-b border-outline-variant pb-2">
            <div className="flex items-center gap-2">
              <CrmIcon name="priority_high" className="text-[20px] text-primary" />
              <h2 className="font-headline text-headline-sm">{t('تحتاج إلى إجراء', 'Needs action')}</h2>
            </div>
            <button type="button" className="font-label text-label-sm text-primary" onClick={() => onOpenTab('requests')}>
              {t('عرض الكل', 'View all')}
            </button>
          </header>
          {actions.length === 0 ? (
            <p className="font-body text-body-sm text-on-surface-variant">{t('لا توجد عناصر معلّقة', 'Nothing pending')}</p>
          ) : (
            actions.map((row) => (
              <div key={String(row.id)} className="flex items-center justify-between gap-2 rounded border border-outline-variant bg-surface-subtle p-3">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-1">
                    <span className="font-mono text-caption font-semibold" dir="ltr">{row.code}</span>
                    <StatusBadge tone={STATUS_LABELS[String(row.status || '')]?.tone || 'neutral'}>{statusLabel(row.status, lang)}</StatusBadge>
                  </div>
                  <span className="font-body text-body-sm">
                    {row.customer_name} — <span className="font-mono" dir="ltr">{row.boq_code}</span>
                  </span>
                  {row.due_on ? (
                    <span className="font-caption text-caption text-on-surface-variant">
                      {t('الاستحقاق:', 'Due:')} <span className="font-mono" dir="ltr">{quotesDate(row.due_on, lang)}</span>
                    </span>
                  ) : null}
                </div>
                <Button size="sm" className="h-8 shrink-0" onClick={() => onOpenTab('requests', String(row.id))}>
                  {String(row.status) === 'pending' ? t('بدء التسعير', 'Start pricing') : t('مراجعة', 'Review')}
                </Button>
              </div>
            ))
          )}
        </article>

        <div className="flex flex-col gap-6">
          <article className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-6">
            <header className="flex items-center justify-between border-b border-outline-variant pb-2">
              <h2 className="font-headline text-headline-sm">{t('مقايسات واردة', 'Incoming BOQs')}</h2>
            </header>
            {incoming.length === 0 ? (
              <p className="font-body text-body-sm text-on-surface-variant">{t('لا مقايسات واردة', 'No incoming BOQs')}</p>
            ) : (
              incoming.map((row) => (
                <div key={String(row.id || row.boq_code)} className="flex items-center justify-between rounded border border-outline-variant bg-surface-subtle p-3">
                  <div className="flex flex-col gap-1">
                    <span className="font-label text-label-md">
                      <span className="font-mono font-bold text-primary" dir="ltr">{row.boq_code}</span>
                      {' — '}
                      {row.customer_name}
                    </span>
                    <span className="font-caption text-caption text-on-surface-variant">
                      <span className="font-mono" dir="ltr">{row.project_code}</span>
                      {row.request_code ? <> · <span className="font-mono" dir="ltr">{row.request_code}</span></> : null}
                    </span>
                  </div>
                  {row.request_id ? (
                    <Button size="sm" variant="outline" className="h-8" onClick={() => onOpenTab('requests', row.request_id)}>
                      {t('متابعة', 'Follow up')}
                    </Button>
                  ) : null}
                </div>
              ))
            )}
          </article>
        </div>

        <article className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-6">
          <header className="flex items-center justify-between border-b border-outline-variant pb-2">
            <h2 className="font-headline text-headline-sm">{t('النشاط التجاري الأخير', 'Recent commercial activity')}</h2>
            <span className="font-caption text-caption text-on-surface-variant">{t('اليوم', 'Today')}</span>
          </header>
          {activity.length === 0 ? (
            <p className="font-body text-body-sm text-on-surface-variant">{t('لا نشاط حديث', 'No recent activity')}</p>
          ) : (
            activity.map((row, index) => (
              <div key={`${row.created_at}-${index}`} className="flex items-start gap-2">
                <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-info" />
                <div className="flex flex-col gap-1">
                  <p className="font-body text-body-sm">
                    {activityLabel(String(row.event_type || '').split(/[·•]/)[0], lang)}{' '}
                    <span className="font-mono font-semibold" dir="ltr">{row.code}</span>
                    {row.notes && !String(row.notes).match(/\d{4}-\d{2}-\d{2}/) ? <> — {row.notes}</> : null}
                  </p>
                  <p className="font-caption text-caption text-on-surface-variant">
                    {quotesDate(row.created_at || row.occurred_at, lang)}
                    {row.actor ? ` · ${row.actor}` : ''}
                  </p>
                </div>
              </div>
            ))
          )}
        </article>
      </section>
    </div>
  );
}
