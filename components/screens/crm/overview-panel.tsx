'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, Cluster, EmptyState, ErrorState, FunnelChart, LineChart, Stack, Surface } from '@/components/ui';
import { getCrmAnalytics, getCrmOverview } from '@/lib/crm-api';
import type { Lang } from '@/lib/dyar-types';
import { ChartSkeleton, MetricCard, MetricSkeleton, PageIntro, channelLabel, later, stageLabel, tFor } from './crm-ui';

export function OverviewPanel({
  lang,
  can,
  onOpenTab,
  onOpenCustomer,
}: {
  lang: Lang;
  can: (code: string) => boolean;
  onOpenTab: (tab: 'customers' | 'leads' | 'calendar' | 'campaigns') => void;
  onOpenCustomer: (id: string) => void;
}) {
  const t = tFor(lang);
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [analytics, setAnalytics] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await getCrmOverview());
      if (can('crm.analytics.read')) {
        const today = new Date().toISOString().slice(0, 10);
        setAnalytics(await getCrmAnalytics({ from: `${today.slice(0, 4)}-01-01`, to: today, grain: 'month' }));
      } else {
        setAnalytics(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
    } finally {
      setLoading(false);
    }
  }, [can, t]);

  useEffect(() => later(() => void load()), [load]);

  const pipeline = (data?.pipeline || {}) as Record<string, number>;
  const recentCustomers = (data?.recentCustomers || []) as Array<Record<string, unknown>>;
  const newOpportunities = (data?.newOpportunities || []) as Array<Record<string, unknown>>;
  const todayFollowUps = (data?.todayFollowUps || []) as Array<Record<string, unknown>>;
  const overdueFollowUps = (data?.overdueFollowUps || []) as Array<Record<string, unknown>>;
  const upcoming = (data?.upcomingAppointments || []) as Array<Record<string, unknown>>;
  const campaigns = (data?.activeCampaigns || []) as Array<Record<string, unknown>>;
  const activity = (data?.recentActivity || []) as Array<Record<string, unknown>>;
  const pipelineTotal = Object.values(pipeline).reduce((sum, value) => sum + Number(value || 0), 0);
  const conversion =
    analytics?.leadConversionRate == null ? null : `${Math.round(Number(analytics.leadConversionRate) * 1000) / 10}%`;

  return (
    <Stack className="crm-enter">
      <PageIntro
        title={t('نظرة عامة على المبيعات', 'Sales overview')}
        description={t(
          'ملخص الأداء التنفيذي، حركة اكتساب العملاء، ومتابعات فريق المبيعات اليومية.',
          'Executive performance, customer acquisition, and daily sales follow-ups.'
        )}
        actions={
          <Cluster>
            {can('customers.create') ? (
              <Button size="sm" onClick={() => onOpenTab('customers')}>
                {t('إضافة عميل جديد', 'Add new customer')}
              </Button>
            ) : null}
            {can('leads.create') ? (
              <Button size="sm" variant="outline" onClick={() => onOpenTab('leads')}>
                {t('إضافة فرصة بيع', 'Add sales opportunity')}
              </Button>
            ) : null}
            {can('leads.follow_up') ? (
              <Button size="sm" variant="outline" onClick={() => onOpenTab('calendar')}>
                {t('جدولة متابعة', 'Schedule follow-up')}
              </Button>
            ) : null}
            {can('advertising.manage') ? (
              <Button size="sm" variant="outline" onClick={() => onOpenTab('campaigns')}>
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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-6">
            <MetricCard
              label={t('إجمالي العملاء', 'Total customers')}
              value={analytics?.uniqueCustomers == null ? '—' : String(analytics.uniqueCustomers)}
              hint={analytics ? undefined : can('crm.analytics.read') ? t('غير متاح حالياً', 'Currently unavailable') : t('يتطلب صلاحية التحليلات', 'Requires analytics permission')}
            />
            <MetricCard
              label={t('العملاء المحتملون', 'Potential customers')}
              value={analytics?.potentialCustomers == null ? '—' : String(analytics.potentialCustomers)}
            />
            <MetricCard
              label={t('العملاء الفعليون', 'Actual customers')}
              value={analytics?.actualCustomers == null ? '—' : String(analytics.actualCustomers)}
              tone="success"
            />
            <MetricCard label={t('معدل التحويل', 'Conversion rate')} value={conversion ?? '—'} />
            <MetricCard
              label={t('فرص المبيعات الجديدة', 'New sales opportunities')}
              value={String(newOpportunities.length)}
              hint={`${pipeline.visit ?? 0} ${t('معاينة', 'visits')}`}
            />
            <MetricCard
              label={t('المتابعات المتأخرة', 'Overdue follow-ups')}
              value={String(overdueFollowUps.length)}
              tone="danger"
              hint={overdueFollowUps.length ? t('يتطلب إجراء', 'Needs action') : undefined}
            />
          </div>
          <div className="grid gap-4 lg:grid-cols-12">
            <Surface className="lg:col-span-7">
              <h3 className="font-headline text-[18px] font-semibold text-on-surface">{t('اتجاه اكتساب العملاء', 'Customer acquisition trend')}</h3>
              <p className="mt-1 font-body text-body-sm text-on-surface-variant">
                {t('العملاء المسجلون خلال الفترة الحالية.', 'Customers registered during the current period.')}
              </p>
              <div className="mt-4">
                {analytics ? (
                  <LineChart
                    empty={t('لا بيانات اتجاه متاحة', 'No trend data available')}
                    points={((analytics.acquisitionTrend as Array<{ bucket: string; count: number }>) || []).map((item) => ({
                      label: item.bucket,
                      value: item.count,
                    }))}
                  />
                ) : (
                  <EmptyState message={t('اتجاه الاكتساب غير متاح بدون صلاحية التحليلات.', 'Acquisition trend is unavailable without analytics permission.')} />
                )}
              </div>
            </Surface>
            <Surface className="lg:col-span-5">
              <h3 className="font-headline text-[18px] font-semibold text-on-surface">{t('مسار التحويل البيعي', 'Sales conversion path')}</h3>
              <div className="mt-4">
                <FunnelChart
                  empty={t('لا بيانات مسار', 'No pipeline data')}
                  steps={Object.entries(pipeline).map(([status, count]) => ({
                    label: stageLabel(status, lang),
                    value: Number(count || 0),
                  }))}
                />
              </div>
            </Surface>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Surface>
              <h3 className="font-headline text-[18px] font-semibold text-on-surface">{t('ملخص فرص المبيعات', 'Sales opportunity summary')}</h3>
              <p className="mt-1 font-body text-body-sm text-on-surface-variant">
                {t('إجمالي الفرص في النطاق', 'Opportunities in scope')}: <span className="tabular-nums" dir="ltr">{pipelineTotal}</span>
              </p>
              <Stack gap="sm" className="mt-3">
                {newOpportunities.length ? (
                  newOpportunities.map((item) => (
                    <button key={String(item.id)} type="button" className="text-start font-body text-body-sm" onClick={() => onOpenTab('leads')}>
                      {String(item.code)} · {String(item.customer_name || (lang === 'ar' ? item.ar_name : item.en_name))} · {stageLabel(String(item.status || 'new'), lang)}
                    </button>
                  ))
                ) : (
                  <EmptyState message={t('لا فرص جديدة', 'No new opportunities')} />
                )}
              </Stack>
            </Surface>
            <Surface>
              <h3 className="font-headline text-[18px] font-semibold text-on-surface">{t('متابعات ومواعيد اليوم', 'Today follow-ups and appointments')}</h3>
              <Stack gap="sm" className="mt-3">
                {todayFollowUps.length ? (
                  todayFollowUps.map((item) => (
                    <button key={String(item.id)} type="button" className="text-start font-body text-body-sm" onClick={() => onOpenTab('calendar')}>
                      {String(item.follow_time || '').slice(0, 5) || String(item.follow_date).slice(0, 10)} · {String(item.customer_name || item.lead_code)}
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
              </Stack>
            </Surface>
            <Surface>
              <h3 className="font-headline text-[18px] font-semibold text-on-surface">{t('الحملات الإعلانية النشطة', 'Active advertising campaigns')}</h3>
              <Stack gap="sm" className="mt-3">
                {campaigns.length ? (
                  campaigns.map((item) => (
                    <button key={String(item.id)} type="button" className="text-start font-body text-body-sm" onClick={() => onOpenTab('campaigns')}>
                      {String(item.name)} · {String(item.platform || t('بدون منصة', 'No platform'))}
                    </button>
                  ))
                ) : (
                  <EmptyState message={t('لا حملات نشطة', 'No active campaigns')} />
                )}
              </Stack>
            </Surface>
            <Surface>
              <h3 className="font-headline text-[18px] font-semibold text-on-surface">{t('أحدث العملاء المسجلين', 'Recently registered customers')}</h3>
              <Stack gap="sm" className="mt-3">
                {recentCustomers.length ? (
                  recentCustomers.map((item) => (
                    <button key={String(item.id)} type="button" className="text-start font-body text-body-sm" onClick={() => onOpenCustomer(String(item.id))}>
                      {String(item.code)} · {String(item.full_name)}
                    </button>
                  ))
                ) : (
                  <EmptyState message={t('لا عملاء حديثون', 'No recent customers')} />
                )}
              </Stack>
            </Surface>
          </div>
          <Surface>
            <h3 className="font-headline text-[18px] font-semibold text-on-surface">{t('سجل النشاط الحديث', 'Recent activity')}</h3>
            <Stack gap="sm" className="mt-3">
              {activity.length ? (
                activity.map((item) => (
                  <p key={String(item.id)} className="font-body text-body-sm">
                    {String(item.customer_name || '')} · {channelLabel(String(item.channel || ''), lang)} · {String(item.notes || '')}
                  </p>
                ))
              ) : (
                <EmptyState message={t('لا نشاط حديث', 'No recent activity')} />
              )}
            </Stack>
          </Surface>
        </>
      )}
    </Stack>
  );
}
