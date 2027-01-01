'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Cluster, DataTable, EmptyState, ErrorState, FunnelChart, LineChart, Stack, Surface } from '@/components/ui';
import { getCrmAnalytics, getCrmOverview, type CrmLookup } from '@/lib/crm-api';
import { isAccessDenied } from '@/lib/dyar-api';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
import { peekQueryCache } from '@/lib/query-cache';
import { RESOURCE_FAMILIES } from '@/lib/sync/registry';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import type { Lang } from '@/lib/dyar-types';
import {
  ChartSkeleton,
  CrmIcon,
  LifecycleBadge,
  MetricCard,
  MetricSkeleton,
  PageIntro,
  STAGE_DOT,
  SectionHeader,
  channelIcon,
  channelLabel,
  formatPercent,
  later,
  lookupLabel,
  stageLabel,
  tFor,
} from './crm-ui';

export function OverviewPanel({
  lang,
  visible = true,
  can,
  lookups,
  onOpenTab,
  onOpenCustomer,
}: {
  lang: Lang;
  visible?: boolean;
  can: (code: string) => boolean;
  lookups: CrmLookup[];
  onOpenTab: (tab: 'customers' | 'leads' | 'calendar' | 'campaigns') => void;
  onOpenCustomer: (id: string) => void;
}) {
  const t = tFor(lang);
  const cachedOverview = peekQueryCache<Record<string, unknown>>('/api/crm/overview');
  const [data, setData] = useState<Record<string, unknown> | null>(cachedOverview?.value ?? null);
  const [analytics, setAnalytics] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!cachedOverview);

  const loadGen = useRef(0);
  const load = useCallback(async (fresh = false) => {
    const gen = ++loadGen.current;
    const epoch = getSyncEpoch();
    if (peekQueryCache('/api/crm/overview') && !fresh) setLoading(false);
    setError(null);
    const init = fresh ? { skipCache: true } : {};
    try {
      const today = new Date().toISOString().slice(0, 10);
      const [overview, analyticsPage] = await Promise.all([
        getCrmOverview(init),
        can('crm.analytics.read')
          ? getCrmAnalytics({ from: `${today.slice(0, 4)}-01-01`, to: today, grain: 'month' }, init)
          : Promise.resolve(null),
      ]);
      if (gen !== loadGen.current || epoch !== getSyncEpoch()) return;
      setData(overview);
      setAnalytics(analyticsPage);
    } catch (err) {
      if (gen !== loadGen.current || epoch !== getSyncEpoch()) return;
      if (isAccessDenied(err)) {
        setData(null);
        setAnalytics(null);
      }
      setError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
    } finally {
      if (gen === loadGen.current && epoch === getSyncEpoch()) setLoading(false);
    }
  }, [can, t]);

  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (!visible) return;
    return later(() => void loadRef.current());
  }, [visible]);

  useResourceSync([RESOURCE_FAMILIES.overview, RESOURCE_FAMILIES.customers, RESOURCE_FAMILIES.leads], {
    visible,
    onInvalidate: ({ fresh }) => void load(fresh),
  });

  const pipeline = (data?.pipeline || {}) as Record<string, number>;
  const recentCustomers = (data?.recentCustomers || []) as Array<Record<string, unknown>>;
  const newOpportunities = (data?.newOpportunities || []) as Array<Record<string, unknown>>;
  const todayFollowUps = (data?.todayFollowUps || []) as Array<Record<string, unknown>>;
  const overdueFollowUps = (data?.overdueFollowUps || []) as Array<Record<string, unknown>>;
  const upcoming = (data?.upcomingAppointments || []) as Array<Record<string, unknown>>;
  const campaigns = ((data?.activeCampaigns || []) as Array<Record<string, unknown>>).filter((item) => item.status === 'active');
  const activity = (data?.recentActivity || []) as Array<Record<string, unknown>>;
  const unique = Number(analytics?.uniqueCustomers || 0);
  const actual = Number(analytics?.actualCustomers || 0);
  const customerRate = unique ? actual / unique : null;
  const opportunityRate = analytics?.leadConversionRate == null ? null : Number(analytics.leadConversionRate);
  const funnelSteps = ['new', 'visit', 'drawings', 'negotiation', 'contracted']
    .filter((status) => pipeline[status] != null || status === 'new')
    .map((status) => ({
      id: status,
      label: stageLabel(status, lang, true),
      value: Number(pipeline[status] || 0),
      color: {
        new: 'var(--dyar-chart-2)',
        visit: 'var(--dyar-chart-4)',
        drawings: 'var(--dyar-chart-1)',
        negotiation: 'var(--dyar-chart-5)',
        contracted: 'var(--dyar-chart-3)',
      }[status],
    }));

  return (
    <Stack gap="lg" className="crm-enter">
      <PageIntro
        title={t('نظرة عامة على المبيعات', 'Sales overview')}
        description={t(
          'ملخص الأداء التنفيذي، حركة اكتساب العملاء، ومتابعات فريق المبيعات اليومية.',
          'Executive performance, customer acquisition, and daily sales follow-ups.'
        )}
        actions={
          <Cluster>
            {can('customers.create') ? (
              <Button onClick={() => onOpenTab('customers')}>
                <CrmIcon name="person_add" />
                {t('إضافة عميل جديد', 'Add new customer')}
              </Button>
            ) : null}
            {can('leads.create') ? (
              <Button variant="outline" onClick={() => onOpenTab('leads')}>
                <CrmIcon name="trending_up" />
                {t('إضافة طلب عميل', 'Add customer request')}
              </Button>
            ) : null}
            {can('leads.follow_up') ? (
              <Button variant="outline" onClick={() => onOpenTab('calendar')}>
                <CrmIcon name="event_available" />
                {t('جدولة متابعة', 'Schedule follow-up')}
              </Button>
            ) : null}
            {can('advertising.manage') ? (
              <Button variant="outline" onClick={() => onOpenTab('campaigns')}>
                <CrmIcon name="campaign" />
                {t('إنشاء حملة إعلانية', 'Create advertising campaign')}
              </Button>
            ) : null}
          </Cluster>
        }
      />
      {loading && !data ? (
        <>
          <MetricSkeleton />
          <div className="grid gap-4 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <ChartSkeleton />
            </div>
            <div className="lg:col-span-5">
              <ChartSkeleton />
            </div>
          </div>
        </>
      ) : error && !data ? (
        <ErrorState message={error} onRetry={() => void load()} retryLabel={t('إعادة المحاولة', 'Retry')} />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <MetricCard
              label={t('إجمالي العملاء', 'Total customers')}
              icon="groups"
              iconTone="neutral"
              value={analytics?.uniqueCustomers == null ? '—' : String(analytics.uniqueCustomers)}
              hint={analytics ? t('مدى الحياة في النطاق', 'Lifetime in scope') : t('يتطلب صلاحية التحليلات', 'Requires analytics permission')}
            />
            <MetricCard
              label={t('العملاء المحتملون', 'Potential customers')}
              icon="person_search"
              iconTone="info"
              value={analytics?.potentialCustomers == null ? '—' : String(analytics.potentialCustomers)}
            />
            <MetricCard
              label={t('العملاء الفعليون', 'Actual customers')}
              icon="verified_user"
              iconTone="success"
              tone="success"
              value={analytics?.actualCustomers == null ? '—' : String(analytics.actualCustomers)}
            />
            <MetricCard
              label={t('معدل تحويل العملاء', 'Customer conversion rate')}
              icon="percent"
              iconTone="neutral"
              value={formatPercent(customerRate)}
              subvalue={
                opportunityRate == null
                  ? undefined
                  : `${t('تحويل الطلبات', 'Customer request conversion')} ${formatPercent(opportunityRate)}`
              }
            />
            <MetricCard
              label={t('طلبات العملاء الجديدة', 'New customer requests')}
              icon="work_outline"
              iconTone="warning"
              value={String(pipeline.new || newOpportunities.length || 0)}
              subvalue={`${pipeline.visit || 0} ${t('معاينة', 'visits')}`}
            />
            <MetricCard
              label={t('المتابعات المتأخرة', 'Overdue follow-ups')}
              icon="schedule"
              iconTone="danger"
              tone="danger"
              value={String(overdueFollowUps.length)}
              subvalue={overdueFollowUps.length ? t('يتطلب إجراء', 'Needs action') : undefined}
            />
          </div>
          <div className="grid gap-4 lg:grid-cols-12">
            <Surface className="lg:col-span-7" padding="lg">
              <SectionHeader
                title={t('اتجاه اكتساب العملاء', 'Customer acquisition trend')}
                description={t(
                  'العملاء المسجلون خلال الفترة الحالية. لا تُعرض سلسلة العملاء الفعليين لأن التحليلات لا توفّر سلسلة زمنية منفصلة.',
                  'Customers registered in the current period. An actual-customer series is omitted because analytics does not provide a separate time series.'
                )}
                action={
                  <span className="inline-flex items-center gap-2 font-label text-label-sm text-on-surface-variant">
                    <span className="h-2 w-2 rounded-full bg-primary" />
                    {t('عملاء جدد', 'New customers')}
                  </span>
                }
              />
              {analytics ? (
                <LineChart
                  empty={t('لا بيانات اتجاه متاحة', 'No trend data available')}
                  points={((analytics.acquisitionTrend as Array<{ bucket: string; count: number }>) || []).map((item) => ({
                    label: item.bucket.slice(0, 7),
                    value: item.count,
                  }))}
                />
              ) : (
                <EmptyState message={t('اتجاه الاكتساب غير متاح بدون صلاحية التحليلات.', 'Acquisition trend is unavailable without analytics permission.')} />
              )}
            </Surface>
            <Surface className="lg:col-span-5" padding="lg">
              <SectionHeader
                title={t('مسار التحويل البيعي', 'Sales conversion path')}
                description={t('توزيع المراحل الحالية لكل الطلبات الظاهرة، لا معدل التحويل التراكمي.', 'Current-stage share of visible customer requests, not cumulative conversion.')}
              />
              <FunnelChart
                empty={t('لا بيانات مسار', 'No pipeline data')}
                steps={funnelSteps}
                denominator={funnelSteps.reduce((sum, step) => sum + step.value, 0)}
              />
            </Surface>
          </div>
          <div className="grid gap-4 lg:grid-cols-12">
            <Surface className="lg:col-span-4" padding="lg">
              <SectionHeader
                title={t('ملخص طلبات العملاء', 'Customer request summary')}
                action={
                  <button type="button" className="font-label text-label-sm text-primary hover:underline" onClick={() => onOpenTab('leads')}>
                    {t('عرض المسار', 'View pipeline')}
                  </button>
                }
              />
              <div className="divide-y divide-outline-variant">
                {['new', 'visit', 'drawings', 'negotiation', 'contracted'].map((status) => (
                  <button
                    key={status}
                    type="button"
                    className="flex w-full items-center justify-between gap-2 py-3 text-start"
                    onClick={() => onOpenTab('leads')}
                  >
                    <span className="flex items-center gap-2 font-body text-body-md">
                      <span className={`h-2 w-2 rounded-full ${STAGE_DOT[status] || 'bg-outline'}`} />
                      {stageLabel(status, lang, true)}
                    </span>
                    <span className="font-label text-label-md tabular-nums" dir="ltr">
                      {pipeline[status] || 0} {t('طلب', 'requests')}
                    </span>
                  </button>
                ))}
              </div>
            </Surface>
            <Surface className="lg:col-span-4" padding="lg">
              <SectionHeader
                title={t('متابعات ومواعيد اليوم', 'Today follow-ups and appointments')}
                action={
                  <button type="button" className="font-label text-label-sm text-primary hover:underline" onClick={() => onOpenTab('calendar')}>
                    {t('عرض الكل', 'View all')}
                  </button>
                }
              />
              <div className="flex flex-col gap-2">
                {todayFollowUps.length ? (
                  todayFollowUps.map((item) => (
                    <button
                      key={String(item.id)}
                      type="button"
                      className="flex items-start justify-between gap-3 rounded-md border border-outline-variant bg-surface-subtle p-3 text-start"
                      onClick={() => onOpenTab('calendar')}
                    >
                      <div className="min-w-0">
                        <p className="font-label text-label-md">{String(item.customer_name || item.lead_code)}</p>
                        <p className="mt-1 font-caption text-[12px] text-on-surface-variant">
                          {t('المسؤول', 'Owner')}: {String((lang === 'ar' ? item.assigned_ar : item.assigned_en) || '—')}
                        </p>
                        <p className="mt-1 inline-flex items-center gap-1 font-body text-body-sm text-on-surface-variant">
                          <CrmIcon name={channelIcon(String(item.channel || ''))} className="text-[16px]" />
                          {channelLabel(String(item.channel || ''), lang)} · {String(item.lead_code || '')}
                        </p>
                      </div>
                      <span className="rounded-full bg-info-container px-2 py-0.5 font-mono text-[12px] text-on-info-container tabular-nums" dir="ltr">
                        {String(item.follow_time || '').slice(0, 5) || t('اليوم', 'Today')}
                      </span>
                    </button>
                  ))
                ) : (
                  <EmptyState message={t('لا متابعات اليوم', 'No follow-ups today')} />
                )}
                {upcoming.length ? (
                  <p className="font-body text-body-sm text-on-surface-variant">
                    {t('مواعيد قادمة', 'Upcoming')}: {upcoming.length}
                  </p>
                ) : null}
              </div>
            </Surface>
            <Surface className="lg:col-span-4" padding="lg">
              <SectionHeader
                title={t('الحملات الإعلانية النشطة', 'Active advertising campaigns')}
                action={
                  <button type="button" className="font-label text-label-sm text-primary hover:underline" onClick={() => onOpenTab('campaigns')}>
                    {t('عرض الكل', 'View all')}
                  </button>
                }
              />
              <div className="flex flex-col gap-2">
                {campaigns.length ? (
                  campaigns.map((item) => (
                    <button
                      key={String(item.id)}
                      type="button"
                      className="flex items-center justify-between gap-2 rounded-md border border-outline-variant p-3 text-start"
                      onClick={() => onOpenTab('campaigns')}
                    >
                      <div>
                        <p className="font-label text-label-md">{String(item.name)}</p>
                        <p className="font-body text-body-sm text-on-surface-variant">
                          {lookupLabel(lookups, 'campaign_platform', String(item.platform || ''), lang)}
                          {item.customer_count != null ? ` • ${item.customer_count} ${t('عميل', 'customers')}` : ''}
                        </p>
                      </div>
                      <span className="rounded-full bg-success-container px-2 py-0.5 font-label text-label-sm text-on-success-container">
                        {t('نشطة', 'Active')}
                      </span>
                    </button>
                  ))
                ) : (
                  <EmptyState message={t('لا حملات نشطة', 'No active campaigns')} />
                )}
              </div>
            </Surface>
          </div>
          <div className="grid gap-4 lg:grid-cols-12">
            <Surface className="lg:col-span-8" padding="sm">
              <div className="px-4 pt-4">
                <SectionHeader
                  title={t('أحدث العملاء المسجلين', 'Recently registered customers')}
                  action={
                    <button type="button" className="font-label text-label-sm text-primary hover:underline" onClick={() => onOpenTab('customers')}>
                      {t('عرض كل العملاء', 'View all customers')}
                    </button>
                  }
                />
              </div>
              <DataTable
                empty={t('لا عملاء حديثون', 'No recent customers')}
                rowKey={(row) => String(row.id)}
                rows={recentCustomers}
                columns={[
                  {
                    key: 'full_name',
                    header: t('العميل والكود', 'Customer and code'),
                    render: (row) => (
                      <button type="button" className="text-start" onClick={() => onOpenCustomer(String(row.id))}>
                        <span className="block font-medium">{String(row.full_name)}</span>
                        <span className="font-mono text-mono-sm text-on-surface-variant" dir="ltr">{String(row.code)}</span>
                      </button>
                    ),
                  },
                  { key: 'phone', header: t('رقم الهاتف', 'Phone'), numeric: true },
                  {
                    key: 'status',
                    header: t('الحالة', 'Status'),
                    render: (row) => <LifecycleBadge status={String(row.status)} lang={lang} />,
                  },
                  {
                    key: 'source',
                    header: t('مصدر الوصول', 'Acquisition source'),
                    render: (row) => lookupLabel(lookups, 'acquisition_source', row.source ? String(row.source) : null, lang),
                  },
                  {
                    key: 'assigned',
                    header: t('المسؤول', 'Owner'),
                    render: (row) => String((lang === 'ar' ? row.assigned_ar : row.assigned_en) || '—'),
                  },
                  {
                    key: 'created_at',
                    header: t('تاريخ التسجيل', 'Registered'),
                    render: (row) => String(row.created_at || '').slice(0, 10),
                  },
                ]}
              />
            </Surface>
            <Surface className="lg:col-span-4" padding="lg">
              <SectionHeader title={t('سجل النشاط الحديث', 'Recent activity')} />
              <div className="flex flex-col gap-3">
                {activity.length ? (
                  activity.map((item) => (
                    <div key={String(item.id)} className="flex gap-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-container text-on-primary-container">
                        <CrmIcon name={channelIcon(String(item.channel || ''))} className="text-[16px]" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-label text-label-md">{String(item.customer_name || '')}</p>
                          <span className="font-caption text-[12px] text-on-surface-variant tabular-nums" dir="ltr">
                            {String(item.occurred_at || '').slice(0, 10)}
                          </span>
                        </div>
                        <p className="font-caption text-[12px] text-on-surface-variant">
                          {channelLabel(String(item.channel || ''), lang)}
                        </p>
                        {item.notes ? <p className="mt-1 font-body text-body-sm text-on-surface">{String(item.notes)}</p> : null}
                      </div>
                    </div>
                  ))
                ) : (
                  <EmptyState message={t('لا نشاط حديث', 'No recent activity')} />
                )}
              </div>
            </Surface>
          </div>
        </>
      )}
    </Stack>
  );
}
