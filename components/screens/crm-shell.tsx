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
  TextField,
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
import { customerLifecycleLabel, later, stageLabel, tFor } from './crm/crm-ui';

type Tab = 'overview' | 'customers' | 'leads' | 'units' | 'calendar' | 'campaigns' | 'analytics' | 'profile';

export function CrmShell() {
  const { lang, session, showToast, retryApi, setActiveModule } = useDyar();
  const t = tFor(lang);
  const can = useCallback((code: string) => Boolean(session?.permissions.includes(code)), [session]);
  const [tab, setTab] = useState<Tab>('overview');
  const [q, setQ] = useState('');
  const [lookups, setLookups] = useState<CrmLookup[]>([]);
  const [assignees, setAssignees] = useState<CrmAssignee[]>([]);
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
          void listAssignees('', 'sales')
            .then((data) => setAssignees(data.items))
            .catch(() => setAssignees([]));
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
    <Page>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Stack gap="sm">
          <h1 className="font-headline text-headline-lg text-primary">{t('المبيعات وإدارة العملاء', 'Sales and customer management')}</h1>
          <p className="font-body text-body-sm text-on-surface-variant">
            {t(
              'إدارة العملاء وفرص المبيعات والمتابعات والحملات من مكان واحد.',
              'Manage customers, sales opportunities, follow-ups, and campaigns in one place.'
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
              onClick={() => {
                setPresetCustomerId(undefined);
                setTab(item.id);
              }}
            >
              {lang === 'ar' ? item.ar : item.en}
            </Button>
          ))}
      </Cluster>

      {tab === 'overview' && (
        <OverviewPanel
          lang={lang}
          can={can}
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
          assignees={canAssign ? assignees : []}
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
        <Surface>
          <Skeleton className="h-6 w-48" />
          <Skeleton className="mt-2 h-4 w-32" />
        </Surface>
      )}

      {tab === 'profile' && !profileLoading && profile && (
        <Stack>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-headline text-title-lg text-primary">
                {profile.customer.fullName} · {profile.customer.code}
              </h2>
              <p className="font-body text-body-sm text-on-surface-variant">
                {t('دورة الحياة', 'Lifecycle')}: {customerLifecycleLabel(profile.customer.status, lang)} · {t('التصنيف', 'Classification')}:{' '}
                {profile.customer.customerType || '—'}
              </p>
            </div>
            <Cluster>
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
              {can('projects.create') ? (
                <Button size="sm" variant="outline" onClick={() => setActiveModule('projects')}>
                  {t('إنشاء مشروع', 'Create project')}
                </Button>
              ) : null}
            </Cluster>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <Surface>
              <h3 className="font-headline text-title-md text-primary">{t('بيانات العميل', 'Customer information')}</h3>
              <p className="mt-2 font-body text-body-sm dir-ltr">{profile.customer.phone}</p>
              <p className="font-body text-body-sm">{profile.customer.email || '—'}</p>
              {(profile.customer.extraPhones || []).map((item) => (
                <p key={item.id} className="font-body text-body-sm dir-ltr">
                  {item.phone}
                </p>
              ))}
              <p className="mt-2 font-body text-body-sm">{profile.customer.notes || '—'}</p>
            </Surface>
            <Surface>
              <h3 className="font-headline text-title-md text-primary">{t('مصدر الوصول', 'Acquisition')}</h3>
              <p className="mt-2 font-body text-body-sm">
                {t('المصدر', 'Source')}: {profile.customer.source || '—'}
              </p>
              <p className="font-body text-body-sm">
                {t('الحملة', 'Campaign')}: {profile.customer.campaignName || '—'}
              </p>
              <p className="font-body text-body-sm">
                {t('موظف المبيعات', 'Sales employee')}:{' '}
                {(lang === 'ar' ? profile.customer.assignedArName : profile.customer.assignedEnName) || '—'}
              </p>
            </Surface>
            <Surface>
              <h3 className="font-headline text-title-md text-primary">{t('الوحدات', 'Units')}</h3>
              {profile.units.length ? (
                profile.units.map((unit) => (
                  <p key={unit.id} className="mt-2 font-body text-body-sm">
                    {unit.unit_type} — {unit.address}
                  </p>
                ))
              ) : (
                <EmptyState message={t('لا وحدات', 'No units')} />
              )}
            </Surface>
            <Surface>
              <h3 className="font-headline text-title-md text-primary">{t('فرص المبيعات', 'Sales opportunities')}</h3>
              {profile.leads.length ? (
                profile.leads.map((lead) => (
                  <p key={lead.id} className="mt-2 font-body text-body-sm">
                    {lead.code} · {stageLabel(lead.status, lang)}
                    {lead.preliminary_project_code ? ` · ${lead.preliminary_project_code}` : ''}
                    {lead.converted_project_code ? ` · ${lead.converted_project_code}` : ''}
                  </p>
                ))
              ) : (
                <EmptyState message={t('لا فرص بيع', 'No sales opportunities')} />
              )}
            </Surface>
            <Surface>
              <h3 className="font-headline text-title-md text-primary">{t('المشاريع', 'Projects')}</h3>
              {profile.projects.length ? (
                profile.projects.map((project) => (
                  <p key={String(project.id)} className="mt-2 font-body text-body-sm">
                    {String(project.code)} · {lang === 'ar' ? String(project.ar_name) : String(project.en_name)} ·{' '}
                    {String(project.commercial_status || '')}
                  </p>
                ))
              ) : (
                <EmptyState message={t('لا مشاريع', 'No projects')} />
              )}
            </Surface>
            <Surface>
              <h3 className="font-headline text-title-md text-primary">{t('المتابعات', 'Follow-ups')}</h3>
              {profile.followUps.length ? (
                profile.followUps.map((item) => (
                  <p key={item.id} className="mt-2 font-body text-body-sm">
                    {item.follow_date.slice(0, 10)} · {item.lead_code} · {item.status}
                  </p>
                ))
              ) : (
                <EmptyState message={t('لا متابعات', 'No follow-ups')} />
              )}
            </Surface>
            <Surface>
              <h3 className="font-headline text-title-md text-primary">{t('سجل التفاعل', 'Interaction history')}</h3>
              {profile.interactions.length ? (
                profile.interactions.map((item) => (
                  <p key={String(item.id)} className="mt-2 font-body text-body-sm">
                    {String(item.channel)} · {String(item.notes || '')}
                  </p>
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
                    options={[
                      { value: 'call', label: t('مكالمة', 'Call') },
                      { value: 'visit', label: t('زيارة', 'Visit') },
                      { value: 'whatsapp', label: t('واتساب', 'WhatsApp') },
                      { value: 'email', label: t('بريد', 'Email') },
                    ]}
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
              <h3 className="font-headline text-title-md text-primary">{t('سجل دورة الحياة', 'Lifecycle history')}</h3>
              {profile.lifecycleHistory.length ? (
                profile.lifecycleHistory.map((item) => (
                  <p key={String(item.id)} className="mt-2 font-body text-body-sm">
                    {String(item.old_status || '—')} → {String(item.new_status)} · {String(item.occurred_at || '').slice(0, 10)}
                  </p>
                ))
              ) : (
                <EmptyState message={t('لا سجل بعد', 'No history yet')} />
              )}
            </Surface>
          </div>
        </Stack>
      )}
    </Page>
  );
}
