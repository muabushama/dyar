'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { hrefForCrmTab, hrefForModule, parseAppLocation, withView, type CrmTab } from '@/lib/nav/routes';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import { RESOURCE_FAMILIES } from '@/lib/sync/registry';
import { ErrorState, Page, Skeleton, Surface } from '@/components/ui';
import { DyarApiError } from '@/lib/dyar-api';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
import {
  getCustomerProfile,
  listAssignees,
  listCampaigns,
  listCrmLookups,
  listCustomers,
  listFollowUps,
  listLeads,
  listUnits,
  type CrmAssignee,
  type CrmCustomer,
  type CrmFollowUp,
  type CrmLead,
  type CrmLookup,
  type CrmUnit,
} from '@/lib/crm-api';
import { peekGet } from '@/lib/crm-cache';
import { useDyar } from '@/lib/dyar-context';
import { AnalyticsPanel } from './crm/analytics-panel';
import { CampaignsPanel } from './crm/campaigns-panel';
import { CustomerIntakeDrawer } from './crm/customer-intake';
import { CustomerWorkspace } from './crm/customer-workspace';
import { CustomersPanel } from './crm/customers-panel';
import { FollowUpsPanel } from './crm/follow-ups-panel';
import { LeadsPanel } from './crm/leads-panel';
import { OverviewPanel } from './crm/overview-panel';
import { UnitsPanel } from './crm/units-panel';
import { later, tFor } from './crm/crm-ui';

type Tab = CrmTab;

export function CrmShell() {
  const { lang, session, showToast } = useDyar();
  const pathname = usePathname() || '/crm';
  const searchParams = useSearchParams();
  const router = useRouter();
  const location = parseAppLocation(pathname, searchParams.toString());
  const t = tFor(lang);
  const can = useCallback((code: string) => Boolean(session?.isRoot || session?.permissions.includes(code)), [session]);
  const tab = location.crmTab;
  const setTab = (next: Tab, recordId?: string | null) => {
    const href = hrefForCrmTab(next, recordId);
    const view = next === 'leads' || next === 'calendar' ? location.view : null;
    router.push(view ? withView(href, view) : href);
  };
  const [visited, setVisited] = useState<Set<Tab>>(() => new Set(['overview']));
  const [q, setQ] = useState('');
  const [lookups, setLookups] = useState<CrmLookup[]>(() => peekGet<{ items: CrmLookup[] }>('/api/crm/lookups')?.value.items ?? []);
  const [assignees, setAssignees] = useState<CrmAssignee[]>([]);
  const [assigneesLoading, setAssigneesLoading] = useState(false);
  const [assigneesError, setAssigneesError] = useState<string | null>(null);
  const [managers, setManagers] = useState<CrmAssignee[]>([]);
  const [campaignManagers, setCampaignManagers] = useState<CrmAssignee[]>([]);
  const profileId = tab === 'profile' ? location.recordId : null;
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
  const [profileUnavailable, setProfileUnavailable] = useState<number | null>(null);
  const profileGen = useRef(0);
  const [presetCustomerId, setPresetCustomerId] = useState<string | undefined>();
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [highlightLeadId, setHighlightLeadId] = useState<string | null>(null);

  const canAssign = can('leads.update');

  if (!visited.has(tab)) {
    const next = new Set(visited);
    next.add(tab);
    setVisited(next);
  }

  useEffect(
    () =>
      later(() => {
        if (!can('customers.read')) return;
        void listCrmLookups()
          .then((data) => setLookups(data.items))
          .catch(() => setLookups((current) => current));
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

  const loadProfile = useCallback(
    async (id: string, fresh = false) => {
      const gen = ++profileGen.current;
      const epoch = getSyncEpoch();
      setProfile((current) => (current?.customer.id === id ? current : null));
      setProfileUnavailable(null);
      const cached = fresh
        ? undefined
        : peekGet<NonNullable<typeof profile>>(`/api/crm/customers/${encodeURIComponent(id)}/profile`);
      if (cached && cached.value.customer.id === id) {
        setProfile(cached.value);
        setProfileLoading(false);
      } else {
        setProfile((current) => {
          if (current?.customer.id === id) return current;
          return null;
        });
      }
      try {
        const next = await getCustomerProfile(id, fresh ? { skipCache: true } : {});
        if (gen !== profileGen.current || epoch !== getSyncEpoch()) return;
        setProfile(next);
        setProfileUnavailable(null);
      } catch (err) {
        if (gen !== profileGen.current || epoch !== getSyncEpoch()) return;
        const status = err instanceof DyarApiError ? err.status : 0;
        if (status === 401 || status === 403 || status === 404) {
          setProfile(null);
          setProfileUnavailable(status || 403);
        }
        showToast(err instanceof Error ? err.message : t('تعذر فتح الملف', 'Unable to open profile'));
      } finally {
        if (gen === profileGen.current && epoch === getSyncEpoch()) setProfileLoading(false);
      }
    },
    [showToast, t]
  );

  const openProfile = (id: string) => {
    if (location.crmTab === 'profile' && location.recordId === id) {
      void loadProfile(id, true);
      return;
    }
    router.push(hrefForCrmTab('profile', id));
  };

  useEffect(() => {
    if (tab !== 'profile' || !profileId) {
      profileGen.current += 1;
      return;
    }
    const id = profileId;
    return later(() => void loadProfile(id));
  }, [tab, profileId, loadProfile]);

  useResourceSync([RESOURCE_FAMILIES.customers, RESOURCE_FAMILIES.leads, RESOURCE_FAMILIES.units, RESOURCE_FAMILIES.followUps], {
    visible: tab === 'profile' && Boolean(profileId),
    onInvalidate: ({ fresh }) => {
      if (profileId) void loadProfile(profileId, fresh);
    },
  });

  const prefetchTab = (id: Tab) => {
    const run = (job: Promise<unknown>) => {
      void job.catch(() => undefined);
    };
    if (id === 'customers' && can('customers.read')) run(listCustomers({ limit: 25, offset: 0 }));
    if (id === 'leads' && can('leads.read')) run(listLeads({ limit: 25, offset: 0 }));
    if (id === 'units' && can('customers.read')) run(listUnits({ limit: 25, offset: 0 }));
    if (id === 'calendar' && can('leads.follow_up')) run(listFollowUps({ limit: 25, offset: 0 }));
    if (id === 'campaigns' && can('advertising.read')) run(listCampaigns({ limit: 25, offset: 0 }));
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

  const show = (id: Tab) => visited.has(id) || tab === id;
  const permitted = (id: Tab) => Boolean(tabs.find((item) => item.id === id)?.show);

  return (
    <Page className="crm-workspace crm-page crm-enter">
      {tab !== 'profile' ? (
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
                onMouseEnter={() => prefetchTab(item.id)}
                onFocus={() => prefetchTab(item.id)}
                onClick={() => {
                  setPresetCustomerId(undefined);
                  setTab(item.id);
                }}
              >
                {lang === 'ar' ? item.ar : item.en}
              </button>
            ))}
        </div>
      ) : null}

      {show('overview') && permitted('overview') ? (
        <div hidden={tab !== 'overview'} className={tab === 'overview' ? 'crm-enter' : undefined}>
          <OverviewPanel
            lang={lang}
            visible={tab === 'overview'}
            can={can}
            lookups={lookups}
            onOpenTab={(next) => setTab(next)}
            onOpenCustomer={(id) => void openProfile(id)}
          />
        </div>
      ) : null}

      {show('customers') && permitted('customers') ? (
        <div hidden={tab !== 'customers'} className={tab === 'customers' ? 'crm-enter' : undefined}>
          <CustomersPanel
            lang={lang}
            q={q}
            visible={tab === 'customers'}
            can={can}
            lookups={lookups}
            assignees={canAssign ? assignees : []}
            assigneesLoading={canAssign ? assigneesLoading : false}
            assigneesError={canAssign ? assigneesError : null}
            onToast={showToast}
            onOpenProfile={(id) => void openProfile(id)}
            onQuery={setQ}
            onStartIntake={can('customers.create') ? () => setIntakeOpen(true) : undefined}
          />
        </div>
      ) : null}

      {show('leads') && permitted('leads') ? (
        <div hidden={tab !== 'leads'} className={tab === 'leads' ? 'crm-enter' : undefined}>
          <LeadsPanel
            lang={lang}
            q={q}
            visible={tab === 'leads'}
            can={can}
            lookups={lookups}
            assignees={canAssign ? assignees : []}
            assigneesLoading={canAssign ? assigneesLoading : false}
            assigneesError={canAssign ? assigneesError : null}
            managers={managers}
            onToast={showToast}
            onProjectsChanged={() => {
              if (profileId) void openProfile(profileId);
            }}
            onOpenProject={() => router.push(hrefForModule('projects'))}
            presetCustomerId={presetCustomerId}
            viewMode={location.view === 'table' ? 'table' : 'kanban'}
            onViewMode={(next) => router.replace(withView(hrefForCrmTab('leads'), next))}
          />
        </div>
      ) : null}

      {show('units') && permitted('units') ? (
        <div hidden={tab !== 'units'} className={tab === 'units' ? 'crm-enter' : undefined}>
          <UnitsPanel lang={lang} q={q} visible={tab === 'units'} can={can} lookups={lookups} onToast={showToast} presetCustomerId={presetCustomerId} />
        </div>
      ) : null}

      {show('calendar') && permitted('calendar') ? (
        <div hidden={tab !== 'calendar'} className={tab === 'calendar' ? 'crm-enter' : undefined}>
          <FollowUpsPanel
            lang={lang}
            visible={tab === 'calendar'}
            can={can}
            onToast={showToast}
            presetCustomerId={presetCustomerId}
            viewMode={location.view === 'calendar' ? 'calendar' : 'agenda'}
            onViewMode={(next) => router.replace(withView(hrefForCrmTab('calendar'), next))}
          />
        </div>
      ) : null}

      {show('campaigns') && permitted('campaigns') ? (
        <div hidden={tab !== 'campaigns'} className={tab === 'campaigns' ? 'crm-enter' : undefined}>
          <CampaignsPanel
            lang={lang}
            q={q}
            visible={tab === 'campaigns'}
            can={can}
            lookups={lookups}
            assignees={campaignManagers}
            onToast={showToast}
            onOpenCustomer={(id) => void openProfile(id)}
            detailId={tab === 'campaigns' ? location.recordId : null}
            onDetailId={(id) => router.push(hrefForCrmTab('campaigns', id))}
          />
        </div>
      ) : null}

      {show('analytics') && permitted('analytics') ? (
        <div hidden={tab !== 'analytics'} className={tab === 'analytics' ? 'crm-enter' : undefined}>
          <AnalyticsPanel lang={lang} visible={tab === 'analytics'} can={can} lookups={lookups} />
        </div>
      ) : null}

      {tab === 'profile' && profileUnavailable ? (
        <ErrorState
          message={
            profileUnavailable === 403
              ? t('ليست لديك صلاحية عرض هذا العميل.', 'You do not have permission to view this customer.')
              : t('هذا العميل غير موجود.', 'This customer is not available.')
          }
        />
      ) : null}

      {tab === 'profile' && profileLoading && !profile && !profileUnavailable ? (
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
      ) : null}

      {tab === 'profile' && profile ? (
        <CustomerWorkspace
          lang={lang}
          can={can}
          lookups={lookups}
          assignees={canAssign ? assignees : []}
          assigneesLoading={canAssign ? assigneesLoading : false}
          assigneesError={canAssign ? assigneesError : null}
          managers={managers}
          profile={profile}
          highlightedId={highlightLeadId}
          onBack={() => setTab('customers')}
          onToast={showToast}
          onRefresh={() => (profileId ? void loadProfile(profileId, true) : undefined)}
          onOpenProject={() => router.push(hrefForModule('projects'))}
        />
      ) : null}

      <CustomerIntakeDrawer
        open={intakeOpen}
        lang={lang}
        can={can}
        lookups={lookups}
        assignees={canAssign ? assignees : []}
        assigneesLoading={canAssign ? assigneesLoading : false}
        assigneesError={canAssign ? assigneesError : null}
        onClose={() => setIntakeOpen(false)}
        onToast={showToast}
        onComplete={(id) => {
          setHighlightLeadId(null);
          void openProfile(id);
        }}
      />
    </Page>
  );
}
