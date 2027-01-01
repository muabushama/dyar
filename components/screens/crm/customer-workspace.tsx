'use client';

import { useMemo, useState } from 'react';
import {
  ActionMenu,
  ActionMenuItem,
  Button,
  Cluster,
  ComboboxField,
  DatePickerField,
  Drawer,
  FieldErrorsProvider,
  NumberField,
  Stack,
  Surface,
  TextAreaField,
  TextField,
  TimePickerField,
} from '@/components/ui';
import {
  addCustomerInteraction,
  confirmLeadContract,
  createLead,
  createUnit,
  initializeLeadProject,
  patchLead,
  scheduleLeadFollowUp,
  stageLead,
  updateCustomer,
  type CrmAssignee,
  type CrmCustomer,
  type CrmFollowUp,
  type CrmLead,
  type CrmLookup,
  type CrmUnit,
} from '@/lib/crm-api';
import type { Lang } from '@/lib/dyar-types';
import {
  AssigneeField,
  ClassificationPill,
  CrmIcon,
  FinishingBadge,
  FormSection,
  LifecycleBadge,
  STAGE_OPTIONS,
  channelIcon,
  channelLabel,
  channelOptions,
  customerLifecycleLabel,
  followUpStateLabel,
  formatArea,
  lookupCombobox,
  lookupLabel,
  stageLabel,
  tFor,
} from './crm-ui';

type Profile = {
  customer: CrmCustomer;
  units: CrmUnit[];
  leads: CrmLead[];
  projects: Array<Record<string, unknown>>;
  followUps: CrmFollowUp[];
  interactions: Array<Record<string, unknown>>;
  lifecycleHistory: Array<Record<string, unknown>>;
};

type Ctx =
  | { kind: 'edit-customer' }
  | { kind: 'unit'; unitId?: string }
  | { kind: 'lead'; unitId?: string; leadId?: string }
  | { kind: 'follow'; leadId: string }
  | { kind: 'interaction'; channel?: string }
  | { kind: 'stage'; leadId: string }
  | { kind: 'prelim'; leadId: string }
  | { kind: 'contract'; leadId: string }
  | null;

function projectLeadId(project: Record<string, unknown>): string {
  return String(project.lead_id || '');
}

function projectUnitId(project: Record<string, unknown>): string {
  return String(project.unit_id || '');
}

export function CustomerWorkspace({
  lang,
  can,
  lookups,
  assignees,
  assigneesLoading,
  assigneesError,
  managers,
  profile,
  highlightedId,
  onBack,
  onToast,
  onRefresh,
  onOpenProject,
}: {
  lang: Lang;
  can: (code: string) => boolean;
  lookups: CrmLookup[];
  assignees: CrmAssignee[];
  assigneesLoading?: boolean;
  assigneesError?: string | null;
  managers: CrmAssignee[];
  profile: Profile;
  highlightedId?: string | null;
  onBack: () => void;
  onToast: (msg: string) => void;
  onRefresh: () => Promise<void> | void;
  onOpenProject: () => void;
}) {
  const t = tFor(lang);
  const optional = t('اختياري', 'Optional');
  const { customer } = profile;
  const [ctx, setCtx] = useState<Ctx>(null);
  const [busy, setBusy] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [unitForm, setUnitForm] = useState({ unitType: '', address: '', areaName: '', areaM2: '', finishingStatus: '', notes: '' });
  const [leadForm, setLeadForm] = useState({ unitId: '', location: '', area: '', finishing: '', source: '', assignedUserId: '', notes: '' });
  const [followForm, setFollowForm] = useState({ date: '', time: '', channel: 'call', notes: '' });
  const [interaction, setInteraction] = useState({ channel: 'call', notes: '' });
  const [stageStatus, setStageStatus] = useState('visit');
  const [managerUserId, setManagerUserId] = useState('');
  const [confirmAck, setConfirmAck] = useState(false);
  const [editCustomer, setEditCustomer] = useState({
    fullName: customer.fullName,
    phone: customer.phone,
    email: customer.email || '',
    notes: customer.notes || '',
  });

  const unitTypes = lookupCombobox(lookups, 'unit_type', lang);
  const finishing = lookupCombobox(lookups, 'finishing_condition', lang);
  const sources = lookupCombobox(lookups, 'acquisition_source', lang);

  const today = new Date().toISOString().slice(0, 10);
  const overdueFollowUps = profile.followUps.filter((item) => item.follow_date.slice(0, 10) < today && item.status !== 'completed' && item.status !== 'cancelled');
  const upcomingFollowUps = profile.followUps.filter((item) => item.follow_date.slice(0, 10) >= today && item.status !== 'completed' && item.status !== 'cancelled');
  const prelimProjects = profile.projects.filter((item) => item.commercial_status === 'preliminary');
  const contractedProjects = profile.projects.filter((item) => item.commercial_status === 'contracted');

  const grouped = useMemo(() => {
    const byUnit = profile.units.map((unit) => {
      const leads = profile.leads.filter((lead) => lead.unit_id === unit.id);
      return {
        unit,
        leads: leads.map((lead) => ({
          lead,
          projects: profile.projects.filter((project) => projectLeadId(project) === lead.id),
          followUps: profile.followUps.filter((item) => item.lead_id === lead.id),
        })),
      };
    });
    const linkedLeadIds = new Set(profile.leads.filter((lead) => lead.unit_id).map((lead) => lead.id));
    const unlinkedLeads = profile.leads
      .filter((lead) => !lead.unit_id)
      .map((lead) => ({
        lead,
        projects: profile.projects.filter((project) => projectLeadId(project) === lead.id),
        followUps: profile.followUps.filter((item) => item.lead_id === lead.id),
      }));
    const unlinkedProjects = profile.projects.filter((project) => {
      const leadId = projectLeadId(project);
      const unitId = projectUnitId(project);
      if (leadId && (linkedLeadIds.has(leadId) || unlinkedLeads.some((item) => item.lead.id === leadId))) return false;
      if (unitId && profile.units.some((unit) => unit.id === unitId)) return false;
      return true;
    });
    return { byUnit, unlinkedLeads, unlinkedProjects };
  }, [profile]);

  const manyUnits = profile.units.length > 4;

  const closeCtx = () => {
    setCtx(null);
    setBusy(false);
    setConfirmAck(false);
  };

  const run = async (work: () => Promise<void>, ok: string) => {
    setBusy(true);
    try {
      await work();
      onToast(ok);
      closeCtx();
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('تعذر التنفيذ', 'Action failed'));
    } finally {
      setBusy(false);
    }
  };

  const leadById = (id: string) => profile.leads.find((item) => item.id === id);

  const opportunityBlock = (item: { lead: CrmLead; projects: Array<Record<string, unknown>>; followUps: CrmFollowUp[] }) => {
    const { lead } = item;
    const linked = item.projects[0];
    return (
      <div
        key={lead.id}
        id={`crm-lead-${lead.id}`}
        className={`border-t border-outline-variant px-3 py-3 ${highlightedId === lead.id ? 'bg-primary-container/40' : ''}`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="font-mono text-mono-sm text-on-surface-variant" dir="ltr">{lead.code}</p>
            <p className="font-label text-label-md">{stageLabel(lead.status, lang)}</p>
            <p className="font-body text-body-sm text-on-surface-variant">
              {(lang === 'ar' ? lead.ar_loc : lead.en_loc) || '—'}
              {lead.area ? ` · ${formatArea(lead.area, lang)}` : ''}
            </p>
          </div>
          <ActionMenu label={t('إجراءات الطلب', 'Customer request actions')}>
            <ActionMenuItem onClick={() => setCtx({ kind: 'lead', leadId: lead.id, unitId: lead.unit_id || undefined })}>
              {t('عرض التفاصيل', 'View details')}
            </ActionMenuItem>
            {can('leads.update') ? (
              <ActionMenuItem onClick={() => {
                setLeadForm({
                  unitId: lead.unit_id || '',
                  location: lead.ar_loc || lead.en_loc || '',
                  area: lead.area || '',
                  finishing: lead.ar_finish || lead.en_finish || '',
                  source: lead.source || '',
                  assignedUserId: lead.assigned_user_id || '',
                  notes: '',
                });
                setCtx({ kind: 'lead', leadId: lead.id, unitId: lead.unit_id || undefined });
              }}>
                {t('تعديل الطلب', 'Edit request')}
              </ActionMenuItem>
            ) : null}
            {can('leads.follow_up') ? (
              <ActionMenuItem onClick={() => setCtx({ kind: 'follow', leadId: lead.id })}>{t('جدولة متابعة', 'Schedule follow-up')}</ActionMenuItem>
            ) : null}
            {can('leads.update') && lead.status !== 'contracted' && lead.status !== 'lost' ? (
              <ActionMenuItem onClick={() => { setStageStatus(lead.status); setCtx({ kind: 'stage', leadId: lead.id }); }}>
                {t('تغيير المرحلة', 'Change stage')}
              </ActionMenuItem>
            ) : null}
            {can('projects.create') && lead.status !== 'contracted' && !lead.preliminary_project_id && !lead.converted_project_id ? (
              <ActionMenuItem onClick={() => setCtx({ kind: 'prelim', leadId: lead.id })}>{t('إنشاء مشروع تمهيدي', 'Create preliminary project')}</ActionMenuItem>
            ) : null}
            {(lead.preliminary_project_code || lead.converted_project_code) ? (
              <ActionMenuItem onClick={onOpenProject}>{t('عرض المشروع المرتبط', 'View related project')}</ActionMenuItem>
            ) : null}
            {can('leads.convert') && lead.status !== 'contracted' && Boolean(lead.preliminary_project_id) ? (
              <ActionMenuItem onClick={() => setCtx({ kind: 'contract', leadId: lead.id })}>{t('تأكيد التعاقد', 'Confirm contract')}</ActionMenuItem>
            ) : null}
          </ActionMenu>
        </div>
        {linked ? (
          <p className="mt-2 font-caption text-[12px] text-on-surface-variant">
            {linked.commercial_status === 'contracted' ? t('مشروع متعاقد', 'Contracted project') : t('مشروع تمهيدي', 'Preliminary project')}
            {' · '}
            <span className="font-mono" dir="ltr">{String(linked.code)}</span>
            {' · '}
            {lang === 'ar' ? String(linked.ar_name) : String(linked.en_name)}
          </p>
        ) : null}
        {item.followUps.length ? (
          <ul className="mt-2 space-y-1">
            {item.followUps.map((follow) => (
              <li key={follow.id} className="flex items-center justify-between gap-2 font-body text-body-sm">
                <span className="inline-flex items-center gap-1">
                  <CrmIcon name={channelIcon(follow.channel)} className="text-[16px]" />
                  {follow.follow_date.slice(0, 10)}
                  {follow.follow_time ? ` · ${follow.follow_time}` : ''}
                </span>
                <span>{followUpStateLabel(follow.state || follow.status, lang)}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    );
  };

  return (
    <Stack className="crm-enter">
      <div className="flex flex-wrap items-center justify-between gap-2 font-body text-body-sm text-on-surface-variant">
        <div className="flex items-center gap-2">
          <button type="button" className="inline-flex items-center gap-1 text-primary" onClick={onBack}>
            <CrmIcon name="arrow_forward" className="text-[16px]" />
            {t('العملاء', 'Customers')}
          </button>
          <span>/</span>
          <span>{customer.fullName}</span>
        </div>
        <span className="font-caption text-[12px] tabular-nums" dir="ltr">{customer.createdAt?.slice(0, 10)}</span>
      </div>

      <Surface padding="lg">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-4">
            <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-primary-container font-headline text-[18px] font-bold text-on-primary-container">
              {customer.fullName.split(/\s+/).slice(0, 2).map((part) => part[0]).join('')}
            </span>
            <div className="min-w-0">
              <h2 className="font-headline text-[24px] font-bold leading-8 text-on-surface">{customer.fullName}</h2>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="font-mono text-mono-sm text-on-surface-variant" dir="ltr">{customer.code}</span>
                <LifecycleBadge status={customer.status} lang={lang} />
                <ClassificationPill>{lookupLabel(lookups, 'customer_classification', customer.customerType, lang)}</ClassificationPill>
              </div>
              <p className="mt-2 inline-flex items-center gap-1 font-body text-body-sm text-on-surface-variant">
                <CrmIcon name="badge" className="text-[16px]" />
                {(lang === 'ar' ? customer.assignedArName : customer.assignedEnName) || '—'}
              </p>
              <p className="mt-1 inline-flex items-center gap-1 font-body text-body-sm text-on-surface-variant">
                <CrmIcon name="campaign" className="text-[16px]" />
                {lookupLabel(lookups, 'acquisition_source', customer.source, lang)}
                {customer.campaignName ? ` · ${customer.campaignName}` : ''}
              </p>
              <p className="mt-1 font-body text-body-sm tabular-nums" dir="ltr">{customer.phone}</p>
              {customer.email ? <p className="font-body text-body-sm">{customer.email}</p> : null}
            </div>
          </div>
          <Cluster>
            {can('customers.update') ? (
              <Button size="sm" variant="outline" onClick={() => { setEditCustomer({ fullName: customer.fullName, phone: customer.phone, email: customer.email || '', notes: customer.notes || '' }); setCtx({ kind: 'edit-customer' }); }}>
                {t('تعديل بيانات العميل', 'Edit customer')}
              </Button>
            ) : null}
            {can('leads.create') ? (
              <Button size="sm" onClick={() => { setLeadForm({ unitId: profile.units[0]?.id || '', location: profile.units[0]?.area_name || profile.units[0]?.address || '', area: profile.units[0]?.area_m2 || '', finishing: profile.units[0]?.finishing_status || '', source: '', assignedUserId: customer.assignedUserId || '', notes: '' }); setCtx({ kind: 'lead', unitId: profile.units[0]?.id }); }}>
                {t('إضافة طلب جديد', 'Add new request')}
              </Button>
            ) : null}
            {can('customers.update') ? (
              <Button size="sm" variant="outline" onClick={() => { setUnitForm({ unitType: '', address: '', areaName: '', areaM2: '', finishingStatus: '', notes: '' }); setCtx({ kind: 'unit' }); }}>
                {t('إضافة وحدة', 'Add unit')}
              </Button>
            ) : null}
            <ActionMenu label={t('المزيد', 'More')}>
              {can('leads.follow_up') && profile.leads[0] ? (
                <ActionMenuItem onClick={() => setCtx({ kind: 'follow', leadId: profile.leads[0].id })}>{t('جدولة متابعة', 'Schedule follow-up')}</ActionMenuItem>
              ) : null}
              {can('interactions.create') ? (
                <ActionMenuItem onClick={() => { setInteraction({ channel: 'call', notes: '' }); setComposerOpen(true); setCtx({ kind: 'interaction', channel: 'call' }); }}>
                  {t('تسجيل تفاعل', 'Log interaction')}
                </ActionMenuItem>
              ) : null}
            </ActionMenu>
          </Cluster>
        </div>
      </Surface>

      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <article className="crm-metric"><p className="font-label text-label-sm text-on-surface-variant">{t('الوحدات', 'Units')}</p><p className="font-headline text-[22px] font-bold tabular-nums">{profile.units.length}</p></article>
        <article className="crm-metric"><p className="font-label text-label-sm text-on-surface-variant">{t('طلبات العملاء', 'Customer requests')}</p><p className="font-headline text-[22px] font-bold tabular-nums">{profile.leads.length}</p></article>
        <article className="crm-metric"><p className="font-label text-label-sm text-on-surface-variant">{t('مشاريع تمهيدية', 'Preliminary')}</p><p className="font-headline text-[22px] font-bold tabular-nums">{prelimProjects.length}</p></article>
        <article className="crm-metric"><p className="font-label text-label-sm text-on-surface-variant">{t('مشاريع متعاقدة', 'Contracted')}</p><p className="font-headline text-[22px] font-bold tabular-nums">{contractedProjects.length}</p></article>
        <article className="crm-metric"><p className="font-label text-label-sm text-on-surface-variant">{t('متابعات قادمة', 'Upcoming')}</p><p className="font-headline text-[22px] font-bold tabular-nums">{upcomingFollowUps.length}</p></article>
        <article className="crm-metric"><p className="font-label text-label-sm text-on-surface-variant">{t('متابعات متأخرة', 'Overdue')}</p><p className="font-headline text-[22px] font-bold tabular-nums text-danger">{overdueFollowUps.length}</p></article>
      </div>

      <Surface>
        <h3 className="font-headline text-[15px] font-semibold">{t('الوحدات والطلبات المرتبطة', 'Related units and requests')}</h3>
        {grouped.byUnit.length ? (
          grouped.byUnit.map(({ unit, leads }) => {
            const open = manyUnits ? expanded[unit.id] === true : expanded[unit.id] !== false;
            return (
              <section key={unit.id} className="mt-3 overflow-hidden rounded-md border border-outline-variant">
                <button
                  type="button"
                  className="flex w-full flex-wrap items-center justify-between gap-2 bg-surface-subtle px-4 py-3 text-start"
                  onClick={() => setExpanded({ ...expanded, [unit.id]: !open })}
                >
                  <div>
                    <p className="font-label text-label-md">{unit.address}</p>
                    <p className="font-body text-body-sm text-on-surface-variant">
                      {lookupLabel(lookups, 'unit_type', unit.unit_type, lang)}
                      {unit.area_name ? ` · ${unit.area_name}` : ''}
                      {' · '}
                      {formatArea(unit.area_m2, lang)}
                      {' · '}
                      {t('طلبات', 'requests')} {leads.length}
                      {' · '}
                      {t('مشاريع', 'projects')} {profile.projects.filter((project) => projectUnitId(project) === unit.id).length}
                    </p>
                  </div>
                  <FinishingBadge code={unit.finishing_status} label={lookupLabel(lookups, 'finishing_condition', unit.finishing_status, lang)} />
                </button>
                {open ? (
                  <div>
                    <div className="flex flex-wrap gap-2 px-4 py-2">
                      {can('leads.create') ? (
                        <Button size="sm" variant="outline" onClick={() => {
                          setLeadForm({ unitId: unit.id, location: unit.area_name || unit.address, area: unit.area_m2 || '', finishing: unit.finishing_status || '', source: '', assignedUserId: customer.assignedUserId || '', notes: '' });
                          setCtx({ kind: 'lead', unitId: unit.id });
                        }}>
                          {t('إضافة طلب لهذه الوحدة', 'Add request for this unit')}
                        </Button>
                      ) : null}
                    </div>
                    {leads.length ? leads.map(opportunityBlock) : (
                      <p className="px-4 py-3 font-body text-body-sm text-on-surface-variant">{t('لا طلبات مرتبطة بهذه الوحدة', 'No customer requests linked to this unit')}</p>
                    )}
                  </div>
                ) : null}
              </section>
            );
          })
        ) : (
          <p className="mt-3 font-body text-body-sm text-on-surface-variant">{t('لا وحدات مرتبطة', 'No related units')}</p>
        )}
        {grouped.unlinkedLeads.length ? (
          <section className="mt-4 overflow-hidden rounded-md border border-dashed border-outline-variant">
            <header className="bg-surface-subtle px-4 py-2 font-label text-label-md">
              {t('طلبات غير مرتبطة بوحدة', 'Requests not linked to a unit')}
            </header>
            {grouped.unlinkedLeads.map(opportunityBlock)}
          </section>
        ) : null}
        {grouped.unlinkedProjects.length ? (
          <section className="mt-4 px-1">
            <h4 className="font-label text-label-md">{t('مشاريع غير مرتبطة بوحدة أو طلب ظاهر', 'Projects not linked to a visible unit or customer request')}</h4>
            {grouped.unlinkedProjects.map((project) => (
              <p key={String(project.id)} className="mt-1 font-body text-body-sm">
                <span className="font-mono" dir="ltr">{String(project.code)}</span>
                {' · '}
                {lang === 'ar' ? String(project.ar_name) : String(project.en_name)}
              </p>
            ))}
          </section>
        ) : null}
      </Surface>

      <div className="grid gap-4 lg:grid-cols-12">
        <Surface className="lg:col-span-5">
          <h3 className="border-b border-outline-variant pb-2 font-headline text-[15px] font-semibold">{t('متابعات العميل', 'Customer follow-ups')}</h3>
          {profile.followUps.length ? (
            profile.followUps.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-2 border-b border-outline-variant py-2 last:border-b-0">
                <span className="inline-flex items-center gap-2 font-body text-body-sm">
                  <CrmIcon name={channelIcon(item.channel)} className="text-[16px]" />
                  {item.follow_date.slice(0, 10)} · {item.lead_code}
                </span>
                <span className="rounded-full bg-surface-container px-2 py-0.5 font-label text-label-sm">{followUpStateLabel(item.state || item.status, lang)}</span>
              </div>
            ))
          ) : (
            <p className="mt-3 font-body text-body-sm text-on-surface-variant">{t('لا متابعات', 'No follow-ups')}</p>
          )}
        </Surface>
        <Surface className="lg:col-span-7">
          <div className="flex items-center justify-between gap-2 border-b border-outline-variant pb-2">
            <h3 className="font-headline text-[15px] font-semibold">{t('سجل التفاعلات', 'Interaction history')}</h3>
            {can('interactions.create') ? (
              <Cluster>
                {(['call', 'visit', 'email'] as const).map((channel) => (
                  <Button key={channel} size="sm" variant="outline" onClick={() => { setInteraction({ channel, notes: '' }); setComposerOpen(true); }}>
                    {channelLabel(channel, lang)}
                  </Button>
                ))}
              </Cluster>
            ) : null}
          </div>
          {composerOpen && can('interactions.create') ? (
            <form
              className="mt-3 flex flex-col gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (!interaction.notes.trim()) return;
                void run(
                  () => addCustomerInteraction({ customerId: customer.id, channel: interaction.channel, notes: interaction.notes.trim() }).then(() => undefined),
                  t('تم تسجيل التفاعل', 'Interaction logged')
                ).then(() => {
                  setComposerOpen(false);
                  setInteraction({ channel: 'call', notes: '' });
                });
              }}
            >
              <ComboboxField
                label={t('طريقة التواصل', 'Communication method')}
                value={interaction.channel}
                onChange={(value) => setInteraction({ ...interaction, channel: value })}
                options={channelOptions(lang)}
                placeholder={t('اختر الطريقة', 'Select method')}
                searchPlaceholder={t('بحث', 'Search')}
                emptyText={t('لا نتائج', 'No matches')}
              />
              <TextAreaField required rows={2} label={t('ملاحظة', 'Note')} value={interaction.notes} onChange={(event) => setInteraction({ ...interaction, notes: event.target.value })} />
              <Cluster>
                <Button type="submit" size="sm" disabled={busy}>{t('حفظ التفاعل', 'Save interaction')}</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setComposerOpen(false)}>{t('إلغاء', 'Cancel')}</Button>
              </Cluster>
            </form>
          ) : null}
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
            <p className="mt-3 font-body text-body-sm text-on-surface-variant">{t('لا تفاعلات', 'No interactions')}</p>
          )}
        </Surface>
      </div>

      <Surface>
        <h3 className="font-headline text-[15px] font-semibold">{t('سجل دورة الحياة', 'Lifecycle history')}</h3>
        {profile.lifecycleHistory.length ? (
          profile.lifecycleHistory.map((item) => (
            <p key={String(item.id)} className="mt-2 font-body text-body-sm">
              {customerLifecycleLabel(String(item.old_status || ''), lang)} → {customerLifecycleLabel(String(item.new_status), lang)} · {String(item.occurred_at || '').slice(0, 10)}
            </p>
          ))
        ) : (
          <p className="mt-2 font-body text-body-sm text-on-surface-variant">{t('لا سجل بعد', 'No history yet')}</p>
        )}
      </Surface>

      <Drawer
        open={ctx?.kind === 'edit-customer'}
        onClose={closeCtx}
        title={t('تعديل بيانات العميل', 'Edit customer')}
        closeLabel={t('إغلاق', 'Close')}
        footer={
          <Cluster>
            <Button variant="outline" onClick={closeCtx}>{t('إلغاء', 'Cancel')}</Button>
            <Button disabled={busy} onClick={() => void run(() => updateCustomer(customer.id, editCustomer).then(() => undefined), t('تم تحديث العميل', 'Customer updated'))}>
              {t('حفظ', 'Save')}
            </Button>
          </Cluster>
        }
      >
        <FormSection title={t('بيانات العميل', 'Customer details')}>
          <TextField required label={t('الاسم الكامل', 'Full name')} value={editCustomer.fullName} onChange={(event) => setEditCustomer({ ...editCustomer, fullName: event.target.value })} />
          <TextField required label={t('الهاتف', 'Phone')} value={editCustomer.phone} onChange={(event) => setEditCustomer({ ...editCustomer, phone: event.target.value })} />
          <TextField label={t('البريد', 'Email')} hint={optional} value={editCustomer.email} onChange={(event) => setEditCustomer({ ...editCustomer, email: event.target.value })} />
          <TextAreaField label={t('ملاحظات', 'Notes')} hint={optional} rows={3} value={editCustomer.notes} onChange={(event) => setEditCustomer({ ...editCustomer, notes: event.target.value })} />
        </FormSection>
      </Drawer>

      <Drawer
        open={ctx?.kind === 'unit'}
        onClose={closeCtx}
        title={t('إضافة وحدة', 'Add unit')}
        closeLabel={t('إغلاق', 'Close')}
        footer={
          <Cluster>
            <Button variant="outline" onClick={closeCtx}>{t('إلغاء', 'Cancel')}</Button>
            <Button disabled={busy} onClick={() => void run(() => createUnit({
              customerId: customer.id,
              unitType: unitForm.unitType,
              address: unitForm.address,
              areaName: unitForm.areaName || undefined,
              areaM2: unitForm.areaM2 || undefined,
              finishingStatus: unitForm.finishingStatus || undefined,
              surveyNotes: unitForm.notes || undefined,
            }).then(() => undefined), t('تم حفظ الوحدة', 'Unit saved'))}>
              {t('حفظ', 'Save')}
            </Button>
          </Cluster>
        }
      >
        <FormSection title={t('وحدة مرتبطة بالعميل الحالي', 'Unit for the current customer')}>
          <TextField label={t('العميل', 'Customer')} value={customer.fullName} disabled />
          <ComboboxField required label={t('نوع الوحدة', 'Unit type')} value={unitForm.unitType} onChange={(value) => setUnitForm({ ...unitForm, unitType: value })} options={unitTypes} placeholder={t('اختر النوع', 'Select type')} searchPlaceholder={t('بحث', 'Search')} emptyText={t('لا نتائج', 'No matches')} />
          <TextField required label={t('العنوان', 'Address')} value={unitForm.address} onChange={(event) => setUnitForm({ ...unitForm, address: event.target.value })} />
          <TextField label={t('المنطقة', 'Location')} hint={optional} value={unitForm.areaName} onChange={(event) => setUnitForm({ ...unitForm, areaName: event.target.value })} />
          <NumberField label={t('المساحة', 'Area')} optionalLabel={optional} value={unitForm.areaM2} onChange={(value) => setUnitForm({ ...unitForm, areaM2: value })} />
          <ComboboxField label={t('التشطيب', 'Finishing')} optionalLabel={optional} value={unitForm.finishingStatus} onChange={(value) => setUnitForm({ ...unitForm, finishingStatus: value })} options={finishing} placeholder={t('اختر الحالة', 'Select condition')} searchPlaceholder={t('بحث', 'Search')} emptyText={t('لا نتائج', 'No matches')} />
          <TextAreaField label={t('ملاحظات', 'Notes')} hint={optional} rows={2} value={unitForm.notes} onChange={(event) => setUnitForm({ ...unitForm, notes: event.target.value })} />
        </FormSection>
      </Drawer>

      <Drawer
        open={ctx?.kind === 'lead'}
        onClose={closeCtx}
        wide
        title={ctx && 'leadId' in ctx && ctx.leadId ? t('طلب العميل', 'Customer request') : t('إضافة طلب', 'Add request')}
        closeLabel={t('إغلاق', 'Close')}
        footer={
          <Cluster>
            <Button variant="outline" onClick={closeCtx}>{t('إلغاء', 'Cancel')}</Button>
            <Button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  if (ctx && 'leadId' in ctx && ctx.leadId) {
                    await patchLead(ctx.leadId, {
                      arLoc: leadForm.location,
                      enLoc: leadForm.location,
                      area: leadForm.area,
                      arFinish: leadForm.finishing,
                      enFinish: leadForm.finishing,
                      assignedUserId: leadForm.assignedUserId || null,
                      unitId: leadForm.unitId || null,
                    });
                  } else {
                    await createLead({
                      customerId: customer.id,
                      unitId: leadForm.unitId || undefined,
                      arLoc: leadForm.location,
                      enLoc: leadForm.location,
                      area: leadForm.area,
                      arFinish: leadForm.finishing,
                      enFinish: leadForm.finishing,
                      source: leadForm.source || undefined,
                      assignedUserId: leadForm.assignedUserId || undefined,
                      notes: leadForm.notes || undefined,
                    });
                  }
                }, t('تم حفظ الطلب', 'Request saved'))
              }
            >
              {t('حفظ', 'Save')}
            </Button>
          </Cluster>
        }
      >
        <FieldErrorsProvider errors={{}}>
          <FormSection title={t('طلب مرتبط بالعميل الحالي', 'Request for the current customer')}>
            <TextField label={t('العميل', 'Customer')} value={customer.fullName} disabled />
            <ComboboxField
              label={t('الوحدة', 'Unit')}
              value={leadForm.unitId}
              onChange={(value) => {
                const unit = profile.units.find((item) => item.id === value);
                setLeadForm({
                  ...leadForm,
                  unitId: value,
                  location: unit?.area_name || unit?.address || leadForm.location,
                  area: unit?.area_m2 || leadForm.area,
                  finishing: unit?.finishing_status || leadForm.finishing,
                });
              }}
              options={profile.units.map((item) => ({ value: item.id, label: item.address }))}
              placeholder={t('اختر الوحدة', 'Select unit')}
              searchPlaceholder={t('بحث', 'Search')}
              emptyText={t('لا وحدات', 'No units')}
            />
            <TextField required label={t('الموقع', 'Location')} value={leadForm.location} onChange={(event) => setLeadForm({ ...leadForm, location: event.target.value })} />
            <NumberField required label={t('المساحة', 'Area')} value={leadForm.area} onChange={(value) => setLeadForm({ ...leadForm, area: value })} />
            <ComboboxField required label={t('التشطيب', 'Finishing')} value={leadForm.finishing} onChange={(value) => setLeadForm({ ...leadForm, finishing: value })} options={finishing} placeholder={t('اختر الحالة', 'Select condition')} searchPlaceholder={t('بحث', 'Search')} emptyText={t('لا نتائج', 'No matches')} />
            <ComboboxField label={t('مصدر الطلب', 'Request source')} optionalLabel={optional} value={leadForm.source} onChange={(value) => setLeadForm({ ...leadForm, source: value })} options={sources} placeholder={t('اختياري', 'Optional')} searchPlaceholder={t('بحث', 'Search')} emptyText={t('لا نتائج', 'No matches')} />
            <AssigneeField name="leadAssigned" label={t('المسؤول', 'Responsible employee')} value={leadForm.assignedUserId} onChange={(value) => setLeadForm({ ...leadForm, assignedUserId: value })} assignees={assignees} lang={lang} loading={assigneesLoading} error={assigneesError} />
            <TextAreaField label={t('ملاحظات', 'Notes')} hint={optional} rows={3} value={leadForm.notes} onChange={(event) => setLeadForm({ ...leadForm, notes: event.target.value })} />
          </FormSection>
        </FieldErrorsProvider>
      </Drawer>

      <Drawer
        open={ctx?.kind === 'follow'}
        onClose={closeCtx}
        title={t('جدولة متابعة', 'Schedule follow-up')}
        closeLabel={t('إغلاق', 'Close')}
        footer={
          <Cluster>
            <Button variant="outline" onClick={closeCtx}>{t('إلغاء', 'Cancel')}</Button>
            <Button
              disabled={busy || !followForm.date || !followForm.notes.trim()}
              onClick={() => {
                if (ctx?.kind !== 'follow') return;
                void run(
                  () => scheduleLeadFollowUp(ctx.leadId, { date: followForm.date, note: followForm.notes.trim(), time: followForm.time || undefined, channel: followForm.channel }).then(() => undefined),
                  t('تم جدولة المتابعة', 'Follow-up scheduled')
                );
              }}
            >
              {t('حفظ', 'Save')}
            </Button>
          </Cluster>
        }
      >
        <FormSection title={t('متابعة للعميل الحالي', 'Follow-up for the current customer')}>
          <TextField label={t('العميل', 'Customer')} value={customer.fullName} disabled />
          <TextField label={t('طلب العميل', 'Customer request')} value={ctx?.kind === 'follow' ? leadById(ctx.leadId)?.code || '' : ''} disabled />
          <DatePickerField label={t('التاريخ', 'Date')} value={followForm.date} onChange={(value) => setFollowForm({ ...followForm, date: value })} />
          <TimePickerField label={t('الوقت', 'Time')} optionalLabel={optional} value={followForm.time} onChange={(value) => setFollowForm({ ...followForm, time: value })} />
          <ComboboxField label={t('طريقة التواصل', 'Communication method')} value={followForm.channel} onChange={(value) => setFollowForm({ ...followForm, channel: value })} options={channelOptions(lang)} placeholder={t('اختر الطريقة', 'Select method')} searchPlaceholder={t('بحث', 'Search')} emptyText={t('لا نتائج', 'No matches')} />
          <TextAreaField required label={t('ملاحظة', 'Note')} rows={3} value={followForm.notes} onChange={(event) => setFollowForm({ ...followForm, notes: event.target.value })} />
        </FormSection>
      </Drawer>

      <Drawer
        open={ctx?.kind === 'stage'}
        onClose={closeCtx}
        title={t('تغيير المرحلة', 'Change stage')}
        closeLabel={t('إغلاق', 'Close')}
        footer={
          <Button disabled={busy} onClick={() => ctx?.kind === 'stage' && void run(() => stageLead(ctx.leadId, { status: stageStatus }).then(() => undefined), t('تم تحديث المرحلة', 'Stage updated'))}>
            {t('حفظ', 'Save')}
          </Button>
        }
      >
        <ComboboxField
          label={t('المرحلة', 'Stage')}
          value={stageStatus}
          onChange={setStageStatus}
          options={STAGE_OPTIONS.filter((item) => item.value !== 'contracted').map((item) => ({ value: item.value, label: lang === 'ar' ? item.ar : item.en }))}
          placeholder={t('اختر المرحلة', 'Select stage')}
          searchPlaceholder={t('بحث', 'Search')}
          emptyText={t('لا نتائج', 'No matches')}
        />
      </Drawer>

      <Drawer
        open={ctx?.kind === 'prelim'}
        onClose={closeCtx}
        title={t('إنشاء مشروع تمهيدي', 'Create preliminary project')}
        closeLabel={t('إغلاق', 'Close')}
        footer={
          <Cluster>
            <Button variant="outline" onClick={closeCtx}>{t('إلغاء', 'Cancel')}</Button>
            <Button
              disabled={busy || !managerUserId}
              onClick={() => ctx?.kind === 'prelim' && void run(() => initializeLeadProject(ctx.leadId, managerUserId).then(() => undefined), t('تم إنشاء مشروع تمهيدي', 'Preliminary project created'))}
            >
              {t('إنشاء المشروع التمهيدي', 'Create preliminary project')}
            </Button>
          </Cluster>
        }
      >
        <FormSection title={t('بيانات تُنقل تلقائياً من طلب العميل', 'Values copied from the customer request')}>
          <TextField label={t('العميل', 'Customer')} value={customer.fullName} disabled />
          <TextField label={t('الوحدة', 'Unit')} value={profile.units.find((item) => item.id === (ctx?.kind === 'prelim' ? leadById(ctx.leadId)?.unit_id : ''))?.address || '—'} disabled />
          <TextField label={t('طلب العميل', 'Customer request')} value={ctx?.kind === 'prelim' ? leadById(ctx.leadId)?.code || '' : ''} disabled />
          <p className="font-body text-body-sm text-on-surface-variant">
            {t('لا يُطلب عقد أو تكلفة أو تقدم تنفيذ في هذه الخطوة. تأكيد التعاقد إجراء مستقل.', 'Contract value, cost, and execution progress are not requested here. Contract confirmation is a separate action.')}
          </p>
          <AssigneeField name="managerUserId" label={t('مدير المشروع', 'Project manager')} value={managerUserId} onChange={setManagerUserId} assignees={managers} lang={lang} required />
        </FormSection>
      </Drawer>

      <Drawer
        open={ctx?.kind === 'contract'}
        onClose={closeCtx}
        title={t('تأكيد التعاقد', 'Confirm contract')}
        closeLabel={t('إغلاق', 'Close')}
        footer={
          <Button
            disabled={busy || !confirmAck}
            onClick={() => ctx?.kind === 'contract' && void run(() => confirmLeadContract(ctx.leadId).then(() => undefined), t('تم تأكيد التعاقد', 'Contract confirmed'))}
          >
            {t('تأكيد التعاقد', 'Confirm contract')}
          </Button>
        }
      >
        <p className="font-body text-body-sm">
          {t('هذا الإجراء هو التحويل التجاري المعتمد. لا يُنشئ مشروعاً تمهيدياً جديداً.', 'This is the authoritative commercial conversion. It does not create a new preliminary project.')}
        </p>
        <label className="mt-3 flex items-center gap-2 font-body text-body-sm">
          <input type="checkbox" checked={confirmAck} onChange={(event) => setConfirmAck(event.target.checked)} />
          {t('أؤكد وجود مشروع تمهيدي مرتبط وأريد تأكيد التعاقد', 'I confirm a linked preliminary project exists and I want to confirm the contract')}
        </label>
      </Drawer>
    </Stack>
  );
}
