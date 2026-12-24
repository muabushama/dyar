'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Cluster,
  ComboboxField,
  EmptyState,
  ErrorState,
  Page,
  Skeleton,
  Stack,
  Surface,
  TextAreaField,
} from '@/components/ui';
import {
  addCustomerInteraction,
  getCustomerProfile,
  listAssignees,
  listCrmLookups,
  type CrmAssignee,
  type CrmCustomer,
  type CrmFollowUp,
  type CrmLead,
  type CrmLookup,
  type CrmUnit,
} from '@/lib/crm-api';
import { useDyar } from '@/lib/dyar-context';
import { AnalyticsPanel } from './crm/analytics-panel';
import { CampaignsPanel } from './crm/campaigns-panel';
import { CustomersPanel } from './crm/customers-panel';
import { FollowUpsPanel } from './crm/follow-ups-panel';
import { LeadsPanel } from './crm/leads-panel';
import { OverviewPanel } from './crm/overview-panel';
import { UnitsPanel } from './crm/units-panel';
import {
  ClassificationPill,
  CrmIcon,
  FinishingBadge,
  LifecycleBadge,
  channelIcon,
  channelLabel,
  channelOptions,
  customerLifecycleLabel,
  followUpStateLabel,
  formatArea,
  later,
  lookupLabel,
  stageLabel,
  tFor,
} from './crm/crm-ui';

type Tab = 'overview' | 'customers' | 'leads' | 'units' | 'calendar' | 'campaigns' | 'analytics' | 'profile';

export function CrmShell() {
  const { lang, session, showToast, retryApi, setActiveModule } = useDyar();
  const t = tFor(lang);
  const can = useCallback((code: string) => Boolean(session?.isRoot || session?.permissions.includes(code)), [session]);
  const [tab, setTab] = useState<Tab>('overview');
  const [q, setQ] = useState('');
  const [lookups, setLookups] = useState<CrmLookup[]>([]);
  const [assignees, setAssignees] = useState<CrmAssignee[]>([]);
  const [assigneesLoading, setAssigneesLoading] = useState(false);
  const [assigneesError, setAssigneesError] = useState<string | null>(null);
  const [managers, setManagers] = useState<CrmAssignee[]>([]);
  const [campaignManagers, setCampaignManagers] = useState<CrmAssignee[]>([]);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profile, setProfile] = useState<{
    customer: CrmCustomer;
    units: CrmUnit[];
    leads: CrmLead[];
    projects: Array<Record<string, unknown>>;
    followUps: CrmFollowUp[];
    interactions: Array<Record<string, unknown>>;
    lifecycleHistory: Array<Record<string, unknown>>;
  } | null>(null);
  const [interactionNote, setInteractionNote] = useState('');
  const [interactionChannel, setInteractionChannel] = useState('call');
  const [presetCustomerId, setPresetCustomerId] = useState<string | undefined>();

  const canAssign = can('leads.update');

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
        if (canAssign) {
          setAssigneesLoading(true);
          setAssigneesError(null);
          void listAssignees('', 'sales')
            .then((data) => setAssignees(data.items))
            .catch((err: unknown) => {
              setAssignees([]);
              setAssigneesError(err instanceof Error ? err.message : 'assignees');
            })
            .finally(() => setAssigneesLoading(false));
        }
        if (can('projects.create') || can('leads.update')) {
          void listAssignees('', 'project_manager')
            .then((data) => setManagers(data.items))
            .catch(() => setManagers([]));
        }
        if (can('advertising.manage') || can('advertising.read')) {
          void listAssignees('', 'campaign_manager')
            .then((data) => setCampaignManagers(data.items))
            .catch(() => setCampaignManagers([]));
        }
      }),
    [can, canAssign]
  );

  const openProfile = async (id: string) => {
    setProfileId(id);
    setTab('profile');
    setProfileLoading(true);
    try {
      setProfile(await getCustomerProfile(id));
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('تعذر فتح الملف', 'Unable to open profile'));
    } finally {
      setProfileLoading(false);
    }
  };

  const tabs: Array<{ id: Tab; ar: string; en: string; show: boolean }> = [
    { id: 'overview', ar: 'نظرة عامة', en: 'Overview', show: can('customers.read') || can('leads.read') },
    { id: 'customers', ar: 'العملاء', en: 'Customers', show: can('customers.read') },
    { id: 'leads', ar: 'فرص المبيعات', en: 'Sales opportunities', show: can('leads.read') },
    { id: 'units', ar: 'الوحدات', en: 'Units', show: can('customers.read') },
    { id: 'calendar', ar: 'المتابعات والمواعيد', en: 'Follow-ups and appointments', show: can('leads.follow_up') },
    { id: 'campaigns', ar: 'الحملات الإعلانية', en: 'Advertising campaigns', show: can('advertising.read') },
    { id: 'analytics', ar: 'التقارير والتحليلات', en: 'Reports and analytics', show: can('crm.analytics.read') },
  ];

  if (!can('customers.read') && !can('leads.read')) {
    return <ErrorState message={t('ليست لديك صلاحية عرض إدارة العملاء.', 'You do not have permission to view CRM.')} />;
  }

  return (
    <Page className="crm-workspace crm-page crm-enter">
      {tab !== 'profile' ? (
        <>
          <div className="crm-tabs" role="tablist">
            {tabs
              .filter((item) => item.show)
              .map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  className="crm-tab"
                  onClick={() => {
                    setPresetCustomerId(undefined);
                    setTab(item.id);
                  }}
                >
                  {lang === 'ar' ? item.ar : item.en}
                </button>
              ))}
          </div>
        </>
      ) : null}

      {tab === 'overview' && (
        <OverviewPanel
          lang={lang}
          can={can}
          lookups={lookups}
          onOpenTab={(next) => setTab(next)}
          onOpenCustomer={(id) => void openProfile(id)}
        />
      )}

      {tab === 'customers' && (
        <CustomersPanel
          lang={lang}
          q={q}
          can={can}
          lookups={lookups}
          assignees={canAssign ? assignees : []}
          assigneesLoading={canAssign ? assigneesLoading : false}
          assigneesError={canAssign ? assigneesError : null}
          onToast={showToast}
          onOpenProfile={(id) => void openProfile(id)}
          onQuery={setQ}
        />
      )}

      {tab === 'leads' && (
        <LeadsPanel
          lang={lang}
          q={q}
          can={can}
          lookups={lookups}
          assignees={canAssign ? assignees : []}
          assigneesLoading={canAssign ? assigneesLoading : false}
          assigneesError={canAssign ? assigneesError : null}
          managers={managers}
          onToast={showToast}
          onProjectsChanged={retryApi}
          onOpenProject={() => setActiveModule('projects')}
          presetCustomerId={presetCustomerId}
        />
      )}

      {tab === 'units' && (
        <UnitsPanel lang={lang} q={q} can={can} lookups={lookups} onToast={showToast} presetCustomerId={presetCustomerId} />
      )}

      {tab === 'calendar' && (
        <FollowUpsPanel lang={lang} can={can} onToast={showToast} presetCustomerId={presetCustomerId} />
      )}

      {tab === 'campaigns' && (
        <CampaignsPanel
          lang={lang}
          q={q}
          can={can}
          lookups={lookups}
          assignees={campaignManagers}
          onToast={showToast}
          onOpenCustomer={(id) => void openProfile(id)}
        />
      )}

      {tab === 'analytics' && <AnalyticsPanel lang={lang} can={can} lookups={lookups} />}

      {tab === 'profile' && profileLoading && (
        <div className="grid gap-4 lg:grid-cols-12">
          <Surface className="lg:col-span-4">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="mt-3 h-4 w-32" />
            <Skeleton className="mt-6 h-24 w-full" />
          </Surface>
          <Surface className="lg:col-span-8">
            <Skeleton className="h-6 w-40" />
            <Skeleton className="mt-4 h-40 w-full" />
          </Surface>
        </div>
      )}

      {tab === 'profile' && !profileLoading && profile && (
        <Stack className="crm-enter">
          <div className="flex flex-wrap items-center justify-between gap-2 font-body text-body-sm text-on-surface-variant">
            <div className="flex items-center gap-2">
              <button type="button" className="inline-flex items-center gap-1 text-primary" onClick={() => setTab('customers')}>
                <CrmIcon name="arrow_forward" className="text-[16px]" />
                {t('العملاء', 'Customers')}
              </button>
              <span>/</span>
              <span>{profile.customer.fullName}</span>
            </div>
            <span className="font-caption text-[12px] tabular-nums" dir="ltr">
              {profile.customer.createdAt?.slice(0, 10)}
            </span>
          </div>
          <Surface padding="lg">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 items-start gap-4">
                <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-primary-container font-headline text-[18px] font-bold text-on-primary-container">
                  {profile.customer.fullName.split(/\s+/).slice(0, 2).map((part) => part[0]).join('')}
                </span>
                <div className="min-w-0">
                  <h2 className="font-headline text-[24px] font-bold leading-8 text-on-surface">{profile.customer.fullName}</h2>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="font-mono text-mono-sm text-on-surface-variant" dir="ltr">{profile.customer.code}</span>
                    <LifecycleBadge status={profile.customer.status} lang={lang} />
                    <ClassificationPill>
                      {lookupLabel(lookups, 'customer_classification', profile.customer.customerType, lang)}
                    </ClassificationPill>
                  </div>
                  <p className="mt-2 inline-flex items-center gap-1 font-body text-body-sm text-on-surface-variant">
                    <CrmIcon name="badge" className="text-[16px]" />
                    {(lang === 'ar' ? profile.customer.assignedArName : profile.customer.assignedEnName) || '—'}
                  </p>
                  <p className="mt-1 inline-flex items-center gap-1 font-body text-body-sm text-on-surface-variant">
                    <CrmIcon name="campaign" className="text-[16px]" />
                    {lookupLabel(lookups, 'acquisition_source', profile.customer.source, lang)}
                    {profile.customer.campaignName ? ` · ${profile.customer.campaignName}` : ''}
                  </p>
                </div>
              </div>
            <Cluster>
              <Button size="sm" variant="outline" onClick={() => setTab('customers')}>
                {t('العودة للعملاء', 'Back to customers')}
              </Button>
              {can('leads.create') ? (
                <Button
                  size="sm"
                  onClick={() => {
                    setPresetCustomerId(profile.customer.id);
                    setTab('leads');
                  }}
                >
                  {t('إضافة فرصة بيع', 'Add sales opportunity')}
                </Button>
              ) : null}
              {can('customers.update') ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setPresetCustomerId(profile.customer.id);
                    setTab('units');
                  }}
                >
                  {t('إضافة وحدة', 'Add unit')}
                </Button>
              ) : null}
              {can('leads.follow_up') ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setPresetCustomerId(profile.customer.id);
                    setTab('calendar');
                  }}
                >
                  {t('جدولة متابعة', 'Schedule follow-up')}
                </Button>
              ) : null}
            </Cluster>
            </div>
          </Surface>
          <div className="grid gap-4 lg:grid-cols-12">
            <div className="flex flex-col gap-4 lg:col-span-4">
              <Surface>
                <h3 className="border-b border-outline-variant pb-2 font-headline text-[15px] font-semibold">
                  {t('بيانات التواصل', 'Contact information')}
                </h3>
                <div className="mt-3 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-label text-label-sm text-on-surface-variant">{t('الهاتف', 'Phone')}</span>
                    <span className="font-body text-body-sm tabular-nums" dir="ltr">{profile.customer.phone}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-label text-label-sm text-on-surface-variant">{t('البريد', 'Email')}</span>
                    <span className="font-body text-body-sm">{profile.customer.email || '—'}</span>
                  </div>
                  {(profile.customer.extraPhones || []).map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-2">
                      <span className="font-label text-label-sm text-on-surface-variant">{item.label || t('هاتف إضافي', 'Extra phone')}</span>
                      <span className="font-body text-body-sm tabular-nums" dir="ltr">{item.phone}</span>
                    </div>
                  ))}
                </div>
              </Surface>
              <Surface>
                <h3 className="border-b border-outline-variant pb-2 font-headline text-[15px] font-semibold">
                  {t('مصدر الوصول والحملة', 'Acquisition and campaign')}
                </h3>
                <p className="mt-3 font-body text-body-sm">
                  {t('المصدر', 'Source')}: {lookupLabel(lookups, 'acquisition_source', profile.customer.source, lang)}
                </p>
                {profile.customer.campaignName ? (
                  <div className="mt-3 rounded-md border border-outline-variant bg-surface-subtle p-3">
                    <p className="font-label text-label-md">{profile.customer.campaignName}</p>
                    <p className="font-caption text-[12px] text-on-surface-variant">{profile.customer.campaignCode || t('حملة إعلانية', 'Advertising campaign')}</p>
                  </div>
                ) : (
                  <p className="mt-2 font-body text-body-sm text-on-surface-variant">{t('لا حملة مرتبطة', 'No linked campaign')}</p>
                )}
              </Surface>
              <Surface>
                <h3 className="font-headline text-[15px] font-semibold">{t('المتابعات والمواعيد', 'Follow-ups and appointments')}</h3>
                {profile.followUps.length ? (
                  <div className="mt-2 divide-y divide-outline-variant">
                  {profile.followUps.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-2 py-2">
                      <span className="inline-flex items-center gap-2 font-body text-body-sm">
                        <CrmIcon name={channelIcon(item.channel)} className="text-[16px]" />
                        {item.follow_date.slice(0, 10)} · {item.lead_code}
                      </span>
                      <span className="rounded-full bg-surface-container px-2 py-0.5 font-label text-label-sm">
                        {followUpStateLabel(item.state || item.status, lang)}
                      </span>
                    </div>
                  ))}
                  </div>
                ) : (
                  <EmptyState message={t('لا متابعات', 'No follow-ups')} />
                )}
              </Surface>
            </div>
            <div className="flex flex-col gap-4 lg:col-span-8">
              <Surface>
                <h3 className="font-headline text-[15px] font-semibold">
                  {t('الوحدات العقارية المرتبطة', 'Related property units')} ({profile.units.length})
                </h3>
                {profile.units.length ? (
                  <div className="mt-2 overflow-hidden rounded-md border border-outline-variant">
                    {profile.units.map((unit) => (
                      <div key={unit.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant px-4 py-3 first:border-t-0 hover:bg-surface-subtle">
                        <div>
                          <p className="font-label text-label-md">{unit.address}</p>
                          <p className="font-body text-body-sm text-on-surface-variant">
                            {lookupLabel(lookups, 'unit_type', unit.unit_type, lang)} · {formatArea(unit.area_m2, lang)}
                          </p>
                        </div>
                        <FinishingBadge
                          code={unit.finishing_status}
                          label={lookupLabel(lookups, 'finishing_condition', unit.finishing_status, lang)}
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState message={t('لا وحدات', 'No units')} />
                )}
              </Surface>
              <div className="grid gap-4 md:grid-cols-2">
              <Surface>
                <h3 className="font-headline text-[15px] font-semibold">
                  {t('فرص المبيعات', 'Sales opportunities')} ({profile.leads.length})
                </h3>
                {profile.leads.length ? (
                  <div className="mt-2 overflow-hidden rounded-md border border-outline-variant">
                    {profile.leads.map((lead) => (
                      <div key={lead.id} className="border-t border-outline-variant px-3 py-2 first:border-t-0">
                        <p className="font-mono text-mono-sm text-on-surface-variant" dir="ltr">{lead.code}</p>
                        <p className="font-body text-body-sm">{stageLabel(lead.status, lang, true)}</p>
                        {lead.preliminary_project_code || lead.converted_project_code ? (
                          <p className="font-caption text-[12px] text-on-surface-variant">
                            {lead.converted_project_code || lead.preliminary_project_code}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState message={t('لا فرص بيع', 'No sales opportunities')} />
                )}
              </Surface>
              <Surface>
                <h3 className="font-headline text-[15px] font-semibold">
                  {t('المشاريع المرتبطة', 'Related projects')} ({profile.projects.length})
                </h3>
                {profile.projects.length ? (
                  profile.projects.map((project) => (
                    <p key={String(project.id)} className="mt-2 font-body text-body-sm">
                      <span className="font-mono text-mono-sm" dir="ltr">{String(project.code)}</span>
                      {' · '}
                      {lang === 'ar' ? String(project.ar_name) : String(project.en_name)}
                    </p>
                  ))
                ) : (
                  <EmptyState message={t('لا مشاريع', 'No projects')} />
                )}
              </Surface>
              </div>
              <Surface>
                <h3 className="border-b border-outline-variant pb-2 font-headline text-[15px] font-semibold">
                  {t('سجل التفاعلات والنشاط', 'Interaction and activity history')}
                </h3>
                {profile.interactions.length ? (
                  profile.interactions.map((item) => (
                    <div key={String(item.id)} className="mt-3 flex gap-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-container text-on-primary-container">
                        <CrmIcon name={channelIcon(String(item.channel || ''))} className="text-[16px]" />
                      </span>
                      <div>
                        <p className="font-label text-label-sm">{channelLabel(String(item.channel || ''), lang)}</p>
                        <p className="font-body text-body-sm">{String(item.notes || '')}</p>
                      </div>
                    </div>
                  ))
                ) : (
                  <EmptyState message={t('لا تفاعلات', 'No interactions')} />
                )}
                {can('interactions.create') && profileId ? (
                  <form
                    className="mt-3 flex flex-col gap-2"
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
                    <ComboboxField
                      label={t('طريقة التواصل', 'Communication method')}
                      value={interactionChannel}
                      onChange={setInteractionChannel}
                      options={channelOptions(lang)}
                      placeholder={t('اختر الطريقة', 'Select method')}
                      searchPlaceholder={t('بحث', 'Search')}
                      emptyText={t('لا نتائج', 'No matches')}
                    />
                    <TextAreaField required rows={2} label={t('ملاحظة', 'Note')} value={interactionNote} onChange={(event) => setInteractionNote(event.target.value)} />
                    <Button type="submit" size="sm">
                      {t('إضافة تفاعل', 'Add interaction')}
                    </Button>
                  </form>
                ) : null}
              </Surface>
              <Surface>
                <h3 className="font-headline text-[15px] font-semibold">{t('سجل دورة الحياة', 'Lifecycle history')}</h3>
                {profile.lifecycleHistory.length ? (
                  profile.lifecycleHistory.map((item) => (
                    <p key={String(item.id)} className="mt-2 font-body text-body-sm">
                      {customerLifecycleLabel(String(item.old_status || ''), lang)} → {customerLifecycleLabel(String(item.new_status), lang)} ·{' '}
                      {String(item.occurred_at || '').slice(0, 10)}
                    </p>
                  ))
                ) : (
                  <EmptyState message={t('لا سجل بعد', 'No history yet')} />
                )}
              </Surface>
            </div>
          </div>
        </Stack>
      )}
    </Page>
  );
}
