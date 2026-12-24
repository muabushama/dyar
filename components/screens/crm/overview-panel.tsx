'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, Cluster, ErrorState, Skeleton, Stack, Surface } from '@/components/ui';
import { getCrmOverview } from '@/lib/crm-api';
import type { Lang } from '@/lib/dyar-types';
import { PageIntro, later, stageLabel, tFor } from './crm-ui';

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
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await getCrmOverview());
    } catch (err) {
      setError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => later(() => void load()), [load]);

  const pipeline = (data?.pipeline || {}) as Record<string, number>;
  const recentCustomers = (data?.recentCustomers || []) as Array<Record<string, unknown>>;
  const newOpportunities = (data?.newOpportunities || []) as Array<Record<string, unknown>>;
  const todayFollowUps = (data?.todayFollowUps || []) as Array<Record<string, unknown>>;
  const overdueFollowUps = (data?.overdueFollowUps || []) as Array<Record<string, unknown>>;
  const upcoming = (data?.upcomingAppointments || []) as Array<Record<string, unknown>>;
  const campaigns = (data?.activeCampaigns || []) as Array<Record<string, unknown>>;
  const activity = (data?.recentActivity || []) as Array<Record<string, unknown>>;

  return (
    <Stack>
      <PageIntro
        title={t('نظرة عامة', 'Overview')}
        description={t(
          'ما يحتاج انتباه الفريق اليوم: عملاء جدد، فرص، متابعات، وحملات نشطة.',
          'What the team needs to handle today: new customers, opportunities, follow-ups, and active campaigns.'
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
      {loading ? (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <Surface key={index} padding="sm">
              <Skeleton className="h-3 w-20 mb-2" />
              <Skeleton className="h-7 w-12" />
            </Surface>
          ))}
        </div>
      ) : error ? (
        <ErrorState message={error} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {[
              [t('متابعات اليوم', 'Today follow-ups'), todayFollowUps.length],
              [t('متابعات متأخرة', 'Overdue follow-ups'), overdueFollowUps.length],
              [t('مواعيد قادمة', 'Upcoming appointments'), upcoming.length],
              [t('فرص جديدة', 'New opportunities'), newOpportunities.length],
            ].map(([label, value]) => (
              <Surface key={String(label)} padding="sm">
                <p className="font-label text-label-sm text-on-surface-variant">{String(label)}</p>
                <p className="font-headline text-title-md text-primary">{String(value)}</p>
              </Surface>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Surface>
              <h3 className="font-headline text-title-md text-primary">{t('عملاء حديثون', 'Recent customers')}</h3>
              <Stack gap="sm" className="mt-3">
                {recentCustomers.map((item) => (
                  <button key={String(item.id)} type="button" className="text-start" onClick={() => onOpenCustomer(String(item.id))}>
                    {String(item.code)} · {String(item.full_name)}
                  </button>
                ))}
              </Stack>
            </Surface>
            <Surface>
              <h3 className="font-headline text-title-md text-primary">{t('فرص مبيعات جديدة', 'New sales opportunities')}</h3>
              <Stack gap="sm" className="mt-3">
                {newOpportunities.map((item) => (
                  <p key={String(item.id)}>
                    {String(item.code)} · {String(item.customer_name || (lang === 'ar' ? item.ar_name : item.en_name))}
                  </p>
                ))}
              </Stack>
            </Surface>
            <Surface>
              <h3 className="font-headline text-title-md text-primary">{t('متابعات اليوم', 'Today follow-ups')}</h3>
              <Stack gap="sm" className="mt-3">
                {todayFollowUps.map((item) => (
                  <p key={String(item.id)}>
                    {String(item.follow_date).slice(0, 10)} · {String(item.customer_name || item.lead_code)}
                  </p>
                ))}
              </Stack>
            </Surface>
            <Surface>
              <h3 className="font-headline text-title-md text-primary">{t('متابعات متأخرة', 'Overdue follow-ups')}</h3>
              <Stack gap="sm" className="mt-3">
                {overdueFollowUps.map((item) => (
                  <p key={String(item.id)}>
                    {String(item.follow_date).slice(0, 10)} · {String(item.customer_name || item.lead_code)}
                  </p>
                ))}
              </Stack>
            </Surface>
            <Surface>
              <h3 className="font-headline text-title-md text-primary">{t('ملخص مسار المبيعات', 'Sales pipeline summary')}</h3>
              <Stack gap="sm" className="mt-3">
                {Object.entries(pipeline).map(([status, count]) => (
                  <p key={status}>
                    {stageLabel(status, lang)}: {count}
                  </p>
                ))}
              </Stack>
            </Surface>
            <Surface>
              <h3 className="font-headline text-title-md text-primary">{t('حملات نشطة', 'Active campaigns')}</h3>
              <Stack gap="sm" className="mt-3">
                {campaigns.map((item) => (
                  <p key={String(item.id)}>
                    {String(item.name)} · {String(item.platform || '')}
                  </p>
                ))}
              </Stack>
            </Surface>
          </div>
          <Surface>
            <h3 className="font-headline text-title-md text-primary">{t('النشاط الأخير', 'Recent activity')}</h3>
            <Stack gap="sm" className="mt-3">
              {activity.map((item) => (
                <p key={String(item.id)}>
                  {String(item.customer_name || '')} · {String(item.channel)} · {String(item.notes || '')}
                </p>
              ))}
            </Stack>
          </Surface>
        </>
      )}
    </Stack>
  );
}
