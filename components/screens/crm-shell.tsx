'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Cluster,
  EmptyState,
  ErrorState,
  Page,
  Skeleton,
  Section,
  Stack,
  Surface,
  TextAreaField,
  TextField,
} from '@/components/ui';
import {
  addCustomerInteraction,
  getCrmAnalytics,
  getCustomer,
  listAssignees,
  listCrmLookups,
  listLeads,
  listUnits,
  listCustomerInteractions,
  type CrmAssignee,
  type CrmCustomer,
  type CrmLead,
  type CrmLookup,
  type CrmUnit,
} from '@/lib/crm-api';
import { useDyar } from '@/lib/dyar-context';
import { CampaignsPanel } from './crm/campaigns-panel';
import { CustomersPanel } from './crm/customers-panel';
import { FollowUpsPanel } from './crm/follow-ups-panel';
import { LeadsPanel } from './crm/leads-panel';
import { UnitsPanel } from './crm/units-panel';
import { customerLifecycleLabel, later, stageLabel, tFor } from './crm/crm-ui';

type Tab = 'dashboard' | 'customers' | 'leads' | 'units' | 'calendar' | 'campaigns' | 'analytics' | 'profile';

export function CrmShell() {
  const { lang, session, showToast, retryApi } = useDyar();
  const t = tFor(lang);
  const can = useCallback((code: string) => Boolean(session?.permissions.includes(code)), [session]);
  const [tab, setTab] = useState<Tab>('dashboard');
  const [q, setQ] = useState('');
  const [lookups, setLookups] = useState<CrmLookup[]>([]);
  const [assignees, setAssignees] = useState<CrmAssignee[]>([]);
  const [metrics, setMetrics] = useState<Record<string, unknown> | null>(null);
  const [metricsError, setMetricsError] = useState<string | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profile, setProfile] = useState<{
    customer: CrmCustomer;
    units: CrmUnit[];
    leads: CrmLead[];
    interactions: Array<Record<string, unknown>>;
  } | null>(null);
  const [interactionNote, setInteractionNote] = useState('');
  const [interactionChannel, setInteractionChannel] = useState('call');

  const canAssign = can('leads.update');
  const visibleAssignees = canAssign ? assignees : [];

  useEffect(
    () =>
      later(() => {
        if (!can('customers.read')) return;
        void listCrmLookups()
          .then((data) => setLookups(data.items))
          .catch(() => setLookups([]));
      }),
    [can]
  );

  useEffect(
    () =>
      later(() => {
        if (!canAssign) return;
        void listAssignees()
          .then((data) => setAssignees(data.items))
          .catch(() => setAssignees([]));
      }),
    [canAssign]
  );

  useEffect(() => {
    if (!(can('crm.analytics.read') && (tab === 'dashboard' || tab === 'analytics'))) return;
    let cancelled = false;
    const stop = later(() => {
      setMetricsLoading(true);
      void getCrmAnalytics()
        .then((data) => {
          if (!cancelled) {
            setMetrics(data);
            setMetricsError(null);
          }
        })
        .catch((err) => {
          if (!cancelled) setMetricsError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
        })
        .finally(() => {
          if (!cancelled) setMetricsLoading(false);
        });
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, [can, t, tab]);

  const openProfile = async (id: string) => {
    setProfileId(id);
    setTab('profile');
    setProfileLoading(true);
    try {
      const [customer, units, relatedLeads, interactions] = await Promise.all([
        getCustomer(id),
        listUnits({ customerId: id, limit: 100 }),
        listLeads({ customerId: id, limit: 100 }),
        can('interactions.read')
          ? listCustomerInteractions(id)
          : Promise.resolve({ items: [] as Array<Record<string, unknown>> }),
      ]);
      setProfile({ customer, units: units.items, leads: relatedLeads.items, interactions: interactions.items });
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('تعذر فتح الملف', 'Unable to open profile'));
    } finally {
      setProfileLoading(false);
    }
  };

  const tabs: Array<{ id: Tab; ar: string; en: string; show: boolean }> = [
    { id: 'dashboard', ar: 'لوحة CRM', en: 'CRM dashboard', show: can('crm.analytics.read') || can('customers.read') },
    { id: 'customers', ar: 'العملاء', en: 'Customers', show: can('customers.read') },
    { id: 'leads', ar: 'الاستفسارات', en: 'Leads', show: can('leads.read') },
    { id: 'units', ar: 'الوحدات', en: 'Units', show: can('customers.read') },
    { id: 'calendar', ar: 'المتابعات', en: 'Follow-ups', show: can('leads.follow_up') },
    { id: 'campaigns', ar: 'الحملات', en: 'Campaigns', show: can('advertising.read') },
    { id: 'analytics', ar: 'التحليلات', en: 'Analytics', show: can('crm.analytics.read') },
  ];

  const kpi = useMemo(() => metrics || {}, [metrics]);

  if (!can('customers.read') && !can('leads.read')) {
    return <ErrorState message={t('ليست لديك صلاحية عرض إدارة العملاء.', 'You do not have permission to view CRM.')} />;
  }

  return (
    <Page>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Stack gap="sm">
          <h1 className="font-headline text-headline-lg text-primary">{t('المبيعات وإدارة العملاء', 'Sales & CRM')}</h1>
          <p className="font-body text-body-sm text-on-surface-variant">
            {t(
              'بيانات حية من /api/crm. المشروع التمهيدي لا يحوّل العميل. العقد يُؤكَّد بحقول مكتملة فقط.',
              'Live /api/crm data. A preliminary project does not convert the customer. Contract confirm requires completed fields.'
            )}
          </p>
        </Stack>
        <TextField
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder={t('بحث بالاسم أو الهاتف', 'Search name or phone')}
          aria-label={t('بحث', 'Search')}
        />
      </div>
      <Cluster>
        {tabs
          .filter((item) => item.show)
          .map((item) => (
            <Button
              key={item.id}
              size="sm"
              variant={tab === item.id ? 'primary' : 'outline'}
              onClick={() => setTab(item.id)}
            >
              {lang === 'ar' ? item.ar : item.en}
            </Button>
          ))}
      </Cluster>

      {(tab === 'dashboard' || tab === 'analytics') && (
        <section className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {metricsLoading ? (
            Array.from({ length: 8 }, (_, index) => (
              <Surface key={index} padding="sm">
                <Skeleton className="h-3 w-20 mb-2" />
                <Skeleton className="h-7 w-12" />
              </Surface>
            ))
          ) : metricsError ? (
            <ErrorState message={metricsError} />
          ) : (
            [
              [t('عملاء فريدون', 'Unique customers'), kpi.uniqueCustomers],
              [t('محتملون', 'Potential'), kpi.potentialCustomers],
              [t('فعليون', 'Actual'), kpi.actualCustomers],
              [t('غير محولين', 'Not converted'), kpi.notConvertedCustomers],
              [t('استفسارات الفترة', 'Cohort leads'), kpi.totalLeadsInCohort],
              [t('محولون في نفس المجموعة', 'Converted in cohort'), kpi.convertedLeadsInCohort],
              [t('تحويلات الفترة', 'Period conversions'), kpi.periodConversions],
              [t('عملاء عائدون', 'Returning'), kpi.returningCustomers],
              [t('استفسارات متكررة', 'Repeat inquiries'), kpi.repeatInquiries],
              [t('عقود متكررة', 'Repeat contracts'), kpi.repeatContracts],
              [t('متابعات متأخرة', 'Overdue follow-ups'), kpi.followUpsOverdue],
              [
                t('معدل التحويل', 'Conversion rate'),
                kpi.leadConversionRate == null ? '—' : `${Math.round(Number(kpi.leadConversionRate) * 1000) / 10}%`,
              ],
            ].map(([label, value]) => (
              <Surface key={String(label)} padding="sm">
                <p className="font-label text-label-sm text-on-surface-variant">{String(label)}</p>
                <p className="font-headline text-title-md text-primary">{value == null || value === '' ? '—' : String(value)}</p>
              </Surface>
            ))
          )}
        </section>
      )}

      {tab === 'customers' && (
        <CustomersPanel
          lang={lang}
          q={q}
          can={can}
          lookups={lookups}
          assignees={visibleAssignees}
          onToast={showToast}
          onOpenProfile={(id) => void openProfile(id)}
        />
      )}

      {tab === 'leads' && (
        <LeadsPanel
          lang={lang}
          q={q}
          can={can}
          lookups={lookups}
          assignees={visibleAssignees}
          onToast={showToast}
          onProjectsChanged={retryApi}
        />
      )}

      {tab === 'units' && <UnitsPanel lang={lang} q={q} can={can} lookups={lookups} onToast={showToast} />}

      {tab === 'calendar' && <FollowUpsPanel lang={lang} can={can} onToast={showToast} />}

      {tab === 'campaigns' && (
        <CampaignsPanel lang={lang} q={q} can={can} lookups={lookups} assignees={visibleAssignees} onToast={showToast} />
      )}

      {tab === 'profile' && profileLoading && (
        <Section title={t('ملف العميل', 'Customer profile')}>
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-4 w-32" />
          <div className="grid md:grid-cols-3 gap-3">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        </Section>
      )}

      {tab === 'profile' && !profileLoading && profile && (
        <Section title={`${profile.customer.fullName} · ${profile.customer.code}`}>
          <p className="font-body text-body-sm text-on-surface-variant">
            {t('دورة الحياة', 'Lifecycle')}: {customerLifecycleLabel(profile.customer.status, lang)} · {t('التصنيف', 'Classification')}:{' '}
            {profile.customer.customerType || '—'}
          </p>
          <p className="font-body text-body-sm dir-ltr">{profile.customer.phone}</p>
          <div className="grid md:grid-cols-3 gap-3 text-body-sm">
            <Stack gap="sm">
              <h3 className="font-label text-label-md">{t('الوحدات', 'Units')}</h3>
              {profile.units.length ? (
                profile.units.map((unit) => (
                  <p key={unit.id}>
                    {unit.unit_type} — {unit.address}
                    {unit.area_m2 ? ` · ${unit.area_m2} m²` : ''}
                  </p>
                ))
              ) : (
                <EmptyState message={t('لا وحدات', 'No units')} />
              )}
            </Stack>
            <Stack gap="sm">
              <h3 className="font-label text-label-md">{t('الاستفسارات', 'Leads')}</h3>
              {profile.leads.length ? (
                profile.leads.map((lead) => (
                  <p key={lead.id}>
                    {lead.code} · {stageLabel(lead.status, lang)}
                    {lead.preliminary_project_id ? ` · ${t('تمهيدي', 'preliminary')}` : ''}
                  </p>
                ))
              ) : (
                <EmptyState message={t('لا استفسارات', 'No leads')} />
              )}
            </Stack>
            <Stack gap="sm">
              <h3 className="font-label text-label-md">{t('التفاعلات', 'Interactions')}</h3>
              {profile.interactions.length ? (
                profile.interactions.map((item) => (
                  <p key={String(item.id)}>
                    {String(item.channel)} · {String(item.notes || '')}
                  </p>
                ))
              ) : (
                <EmptyState message={t('لا تفاعلات', 'No interactions')} />
              )}
              {can('interactions.create') && profileId ? (
                <form
                  className="flex flex-col gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!interactionNote.trim()) return;
                    void addCustomerInteraction({
                      customerId: profileId,
                      channel: interactionChannel,
                      notes: interactionNote.trim(),
                    })
                      .then(() => {
                        showToast(t('تم تسجيل التفاعل', 'Interaction logged'));
                        setInteractionNote('');
                        void openProfile(profileId);
                      })
                      .catch((err: Error) => showToast(err.message));
                  }}
                >
                  <TextField
                    label={t('قناة', 'Channel')}
                    value={interactionChannel}
                    onChange={(event) => setInteractionChannel(event.target.value)}
                  />
                  <TextAreaField
                    required
                    rows={2}
                    label={t('ملاحظة', 'Note')}
                    value={interactionNote}
                    onChange={(event) => setInteractionNote(event.target.value)}
                  />
                  <Button type="submit" size="sm">
                    {t('إضافة تفاعل', 'Add interaction')}
                  </Button>
                </form>
              ) : null}
            </Stack>
          </div>
        </Section>
      )}
    </Page>
  );
}
