'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { datetimeLocalToIso } from '@/lib/business-time';
import { isAccessDenied } from '@/lib/dyar-api';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
import { z } from 'zod';
import {
  ActionMenu,
  ActionMenuItem,
  Button,
  Cluster,
  ComboboxField,
  DataTable,
  DatePickerField,
  DateTimePickerField,
  Drawer,
  FieldErrorsProvider,
  NumberField,
  Stack,
  StatusBadge,
  Surface,
  TextAreaField,
  TextField,
  TimePickerField,
  validateForm,
} from '@/components/ui';
import {
  archiveLead,
  confirmLeadContract,
  createLead,
  getLead,
  initializeLeadProject,
  listCampaigns,
  listCustomers,
  listLeads,
  listUnits,
  patchLead,
  requestLeadSurvey,
  scheduleLeadFollowUp,
  stageLead,
  type CrmAssignee,
  type CrmCampaign,
  type CrmCustomer,
  type CrmLead,
  type CrmLookup,
  type CrmUnit,
} from '@/lib/crm-api';
import { peekPage } from '@/lib/crm-cache';
import { RESOURCE_FAMILIES } from '@/lib/sync/registry';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import { optionalDate, optionalText, optionalUuid, positiveDecimal, requiredText } from '@/lib/form-schema';
import type { Lang } from '@/lib/dyar-types';
import {
  AssigneeField,
  CrmIcon,
  FormSection,
  MetricSkeleton,
  PageIntro,
  STAGE_DOT,
  STAGE_OPTIONS,
  ViewToggle,
  confirmDiscard,
  formatArea,
  later,
  ListState,
  Pager,
  assigneeName,
  campaignStatusLabel,
  lookupCombobox,
  lookupLabel,
  stageLabel,
  tFor,
  type Translate,
} from './crm-ui';

function leadCreateSchema(t: Translate) {
  return z.object({
    customerId: requiredText(t('اختر عميلاً قائماً', 'Select an existing customer')),
    location: requiredText(t('الموقع مطلوب', 'Location is required')),
    area: positiveDecimal(t('أدخل مساحة موجبة', 'Enter a positive area')),
    finishing: requiredText(t('التشطيب مطلوب', 'Finishing is required')),
    source: optionalText,
    assignedUserId: optionalUuid,
    campaignId: optionalUuid,
    unitId: optionalUuid,
    followUp: optionalDate,
    notes: optionalText,
  });
}

type DialogKind = 'detail' | 'edit' | 'stage' | 'archive' | 'prelim' | 'contract' | 'follow' | 'survey' | 'lost' | null;

const emptyForm = {
  customerId: '',
  location: '',
  area: '',
  finishing: '',
  source: '',
  assignedUserId: '',
  campaignId: '',
  unitId: '',
  followUp: '',
  notes: '',
};

export function LeadsPanel({
  lang,
  q,
  visible = true,
  can,
  lookups,
  assignees,
  assigneesLoading,
  assigneesError,
  managers,
  onToast,
  onProjectsChanged,
  onOpenProject,
  presetCustomerId,
  viewMode,
  onViewMode,
}: {
  lang: Lang;
  q: string;
  visible?: boolean;
  can: (code: string) => boolean;
  lookups: CrmLookup[];
  assignees: CrmAssignee[];
  assigneesLoading?: boolean;
  assigneesError?: string | null;
  managers: CrmAssignee[];
  onToast: (msg: string) => void;
  onProjectsChanged: () => void;
  onOpenProject?: (code: string) => void;
  presetCustomerId?: string;
  viewMode?: 'kanban' | 'table';
  onViewMode?: (view: 'kanban' | 'table') => void;
}) {
  const t = tFor(lang);
  const optional = t('اختياري', 'Optional');
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const initialLeads = peekPage<CrmLead>('/api/crm/leads', { q, limit: 25, offset: 0 });
  const [loading, setLoading] = useState(!initialLeads);
  const [rows, setRows] = useState<CrmLead[]>(initialLeads?.value.items ?? []);
  const [pipeline, setPipeline] = useState<CrmLead[]>(peekPage<CrmLead>('/api/crm/leads', { q, limit: 100, offset: 0 })?.value.items ?? []);
  const [collapsedEmpty, setCollapsedEmpty] = useState<Record<string, boolean>>({});
  const [total, setTotal] = useState(initialLeads?.value.total ?? 0);
  const [statusFilter, setStatusFilter] = useState('');
  const [customers, setCustomers] = useState<CrmCustomer[]>([]);
  const [campaigns, setCampaigns] = useState<CrmCampaign[]>([]);
  const [units, setUnits] = useState<CrmUnit[]>([]);
  const [form, setForm] = useState({ ...emptyForm, customerId: presetCustomerId || '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(Boolean(presetCustomerId));
  const [active, setActive] = useState<CrmLead | null>(null);
  const [kind, setKind] = useState<DialogKind>(null);
  const [detail, setDetail] = useState<(CrmLead & { history?: unknown[]; followUps?: unknown[] }) | null>(null);
  const [managerUserId, setManagerUserId] = useState('');
  const [stageStatus, setStageStatus] = useState('visit');
  const [lostReason, setLostReason] = useState('');
  const [followDate, setFollowDate] = useState('');
  const [followNote, setFollowNote] = useState('');
  const [followTime, setFollowTime] = useState('');
  const [followChannel, setFollowChannel] = useState('call');
  const [surveyAt, setSurveyAt] = useState('');
  const [surveyNotes, setSurveyNotes] = useState('');
  const [confirmAck, setConfirmAck] = useState(false);
  const [viewState, setViewState] = useState<'kanban' | 'table'>('kanban');
  const view = viewMode || viewState;
  const setView = (next: 'kanban' | 'table') => {
    setViewState(next);
    onViewMode?.(next);
  };
  const [edit, setEdit] = useState({ location: '', area: '', finishing: '', assignedUserId: '', campaignId: '', source: '', unitId: '', followUp: '' });
  const limit = 25;
  const sources = lookupCombobox(lookups, 'acquisition_source', lang);

  const [queryKey, setQueryKey] = useState(q);
  if (queryKey !== q) {
    setQueryKey(q);
    setOffset(0);
  }

  const loadGen = useRef(0);
  const load = useCallback(async (fresh = false) => {
    const gen = ++loadGen.current;
    const epoch = getSyncEpoch();
    const params = { q, limit, offset, status: statusFilter || undefined };
    const cached = fresh ? undefined : peekPage<CrmLead>('/api/crm/leads', params);
    if (cached) {
      setRows(cached.value.items);
      setTotal(cached.value.total);
      setLoading(false);
    }
    setError(null);
    const init = fresh ? { skipCache: true } : {};
    try {
      const [page, board] = await Promise.all([
        listLeads(params, init),
        listLeads({ q, limit: 100, offset: 0 }, init),
      ]);
      if (gen !== loadGen.current || epoch !== getSyncEpoch()) return;
      setRows(page.items);
      setTotal(page.total);
      setPipeline(board.items);
    } catch (err) {
      if (gen !== loadGen.current || epoch !== getSyncEpoch()) return;
      if (isAccessDenied(err)) {
        setRows([]);
        setTotal(0);
        setPipeline([]);
      }
      setError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
    } finally {
      if (gen === loadGen.current && epoch === getSyncEpoch()) setLoading(false);
    }
  }, [offset, q, statusFilter, t]);

  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (!visible) return;
    return later(() => void loadRef.current());
  }, [visible, offset, q, statusFilter]);

  useResourceSync([RESOURCE_FAMILIES.leads], {
    visible,
    dirty: kind === 'edit' || createOpen,
    onInvalidate: ({ fresh }) => void load(fresh),
    onConflict: () => onToast(t('تم تحديث السجل من موظف آخر. احفظ مسودتك قبل إعادة التحميل.', 'Another employee updated this record. Keep your draft, then reload to inspect the latest version.')),
  });

  const searchCustomers = useCallback((query: string) => {
    void listCustomers({ q: query, limit: 25 }).then((page) => setCustomers(page.items)).catch(() => setCustomers([]));
  }, []);
  const searchCampaigns = useCallback(
    (query: string) => {
      if (!can('advertising.read')) return;
      void listCampaigns({ q: query, limit: 25 }).then((page) => setCampaigns(page.items)).catch(() => setCampaigns([]));
    },
    [can]
  );

  useEffect(
    () => {
      if (!visible) return;
      return later(() => {
        searchCustomers('');
        searchCampaigns('');
      });
    },
    [searchCustomers, searchCampaigns, visible]
  );

  useEffect(
    () =>
      later(() => {
        if (!form.customerId) {
          setUnits([]);
          return;
        }
        void listUnits({ customerId: form.customerId, limit: 50 }).then((page) => setUnits(page.items)).catch(() => setUnits([]));
      }),
    [form.customerId]
  );

  const open = async (lead: CrmLead, next: DialogKind) => {
    setActive(lead);
    setKind(next);
    setErrors({});
    setManagerUserId('');
    setConfirmAck(false);
    setStageStatus(lead.status === 'contracted' || lead.status === 'lost' ? 'new' : lead.status);
    setLostReason('');
    setFollowDate(lead.follow_up?.slice(0, 10) || '');
    setFollowNote('');
    setFollowTime('');
    setSurveyAt('');
    setSurveyNotes('');
    setEdit({
      location: lang === 'ar' ? lead.ar_loc : lead.en_loc,
      area: String(lead.area ?? ''),
      finishing: lang === 'ar' ? lead.ar_finish : lead.en_finish,
      assignedUserId: lead.assigned_user_id || '',
      campaignId: lead.campaign_id || '',
      source: lead.source || '',
      unitId: lead.unit_id || '',
      followUp: lead.follow_up?.slice(0, 10) || '',
    });
    if (next === 'detail') {
      try {
        setDetail(await getLead(lead.id));
      } catch {
        setDetail(lead);
      }
    }
  };

  const close = () => {
    setKind(null);
    setActive(null);
    setDetail(null);
  };

  const applyLead = (lead: CrmLead) => {
    setRows((current) => {
      const index = current.findIndex((item) => item.id === lead.id || item.code === lead.code);
      if (index < 0) return current;
      const next = [...current];
      next[index] = { ...next[index], ...lead };
      return next;
    });
    setPipeline((current) => {
      const index = current.findIndex((item) => item.id === lead.id || item.code === lead.code);
      if (index < 0) return [lead, ...current];
      const next = [...current];
      next[index] = { ...next[index], ...lead };
      return next;
    });
  };

  const submitCreate = async () => {
    const parsed = validateForm(leadCreateSchema(t), form);
    if (parsed.errors) {
      setErrors(parsed.errors);
      return;
    }
    if (parsed.data.source === 'campaign' && !parsed.data.campaignId) {
      setErrors({ campaignId: t('الحملة الإعلانية مطلوبة', 'Advertising campaign is required') });
      return;
    }
    setBusy(true);
    try {
      const created = await createLead({
        customerId: parsed.data.customerId,
        arLoc: parsed.data.location,
        enLoc: parsed.data.location,
        area: parsed.data.area,
        arFinish: parsed.data.finishing,
        enFinish: parsed.data.finishing,
        source: parsed.data.source,
        assignedUserId: parsed.data.assignedUserId,
        campaignId: parsed.data.source === 'campaign' ? parsed.data.campaignId : null,
        unitId: parsed.data.unitId,
        followUp: parsed.data.followUp,
        notes: parsed.data.notes,
      });
      onToast(t('تم تسجيل طلب العميل', 'Customer request saved'));
      setCreateOpen(false);
      setForm({ ...emptyForm, customerId: presetCustomerId || '' });
      applyLead(created);
      await load(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('تعذر الحفظ', 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  const runAction = async () => {
    if (!active || !kind) return;
    setBusy(true);
    try {
      if (kind === 'edit') {
        applyLead(
          await patchLead(active.id, {
            arLoc: edit.location,
            enLoc: edit.location,
            area: edit.area,
            arFinish: edit.finishing,
            enFinish: edit.finishing,
            assignedUserId: edit.assignedUserId || null,
            campaignId: edit.campaignId || null,
            source: edit.source || null,
            unitId: edit.unitId || null,
            followUp: edit.followUp || undefined,
          })
        );
        onToast(t('تم تحديث طلب العميل', 'Customer request updated'));
      } else if (kind === 'stage') {
        applyLead(await stageLead(active.id, { status: stageStatus }));
        onToast(t('تم تحديث المرحلة', 'Stage updated'));
      } else if (kind === 'lost') {
        if (!lostReason.trim()) {
          setErrors({ lostReason: t('سبب عدم التعاقد مطلوب', 'A reason is required') });
          setBusy(false);
          return;
        }
        applyLead(await stageLead(active.id, { status: 'lost', lostReason: lostReason.trim() }));
        onToast(t('تم إغلاق الطلب دون تعاقد', 'Customer request closed without a contract'));
      } else if (kind === 'archive') {
        await archiveLead(active.id);
        setRows((current) => current.filter((item) => item.id !== active.id && item.code !== active.code));
        setPipeline((current) => current.filter((item) => item.id !== active.id && item.code !== active.code));
        onToast(t('تمت أرشفة طلب العميل', 'Customer request archived'));
      } else if (kind === 'prelim') {
        if (!managerUserId) {
          setErrors({ managerUserId: t('مدير المشروع مطلوب', 'Project manager is required') });
          setBusy(false);
          return;
        }
        await initializeLeadProject(active.id, managerUserId);
        onToast(t('تم إنشاء مشروع تمهيدي', 'Preliminary project created'));
        onProjectsChanged();
      } else if (kind === 'contract') {
        if (!active.customer_id || !active.preliminary_project_id || !confirmAck) {
          setErrors({ form: t('اربط عميلاً وأنشئ مشروعاً تمهيدياً ثم أكّد التعاقد.', 'Link a customer, create a preliminary project, then confirm the contract.') });
          setBusy(false);
          return;
        }
        await confirmLeadContract(active.id);
        onToast(t('تم تأكيد التعاقد', 'Contract confirmed'));
        onProjectsChanged();
      } else if (kind === 'follow') {
        if (!followDate || !followNote.trim()) {
          setErrors({ date: t('التاريخ والملاحظة مطلوبان', 'Date and note are required') });
          setBusy(false);
          return;
        }
        applyLead(
          await scheduleLeadFollowUp(active.id, {
            date: followDate,
            note: followNote.trim(),
            time: followTime || undefined,
            channel: followChannel,
          })
        );
        onToast(t('تم جدولة المتابعة', 'Follow-up scheduled'));
      } else if (kind === 'survey') {
        if (!active.preliminary_project_id && !active.converted_project_id) {
          setErrors({ form: t('أنشئ مشروعاً تمهيدياً قبل طلب المعاينة', 'Create a preliminary project before requesting a survey') });
          setBusy(false);
          return;
        }
        if (!surveyAt) {
          setErrors({ scheduledAt: t('موعد المعاينة مطلوب', 'Survey time is required') });
          setBusy(false);
          return;
        }
        await requestLeadSurvey(active.id, { scheduledAt: datetimeLocalToIso(surveyAt), notes: surveyNotes || undefined });
        onToast(t('تم طلب المعاينة', 'Survey requested'));
      }
      close();
      await load(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('تعذر التنفيذ', 'Action failed'));
    } finally {
      setBusy(false);
    }
  };

  const actionsFor = (row: CrmLead) => (
    <ActionMenu label={t('إجراءات', 'Actions')}>
      <ActionMenuItem onClick={() => void open(row, 'detail')}>{t('عرض طلب العميل', 'Open customer request')}</ActionMenuItem>
      {can('leads.update') ? <ActionMenuItem onClick={() => void open(row, 'edit')}>{t('تعديل طلب العميل', 'Edit customer request')}</ActionMenuItem> : null}
      {can('leads.update') && row.status !== 'contracted' && row.status !== 'lost' ? (
        <ActionMenuItem onClick={() => void open(row, 'stage')}>{t('تغيير مرحلة الطلب', 'Change request stage')}</ActionMenuItem>
      ) : null}
      {can('leads.follow_up') ? <ActionMenuItem onClick={() => void open(row, 'follow')}>{t('جدولة متابعة', 'Schedule follow-up')}</ActionMenuItem> : null}
      {can('leads.update') ? <ActionMenuItem onClick={() => void open(row, 'survey')}>{t('طلب معاينة', 'Request survey')}</ActionMenuItem> : null}
      {can('projects.create') && row.status !== 'contracted' && !row.preliminary_project_id && !row.converted_project_id ? (
        <ActionMenuItem onClick={() => void open(row, 'prelim')}>{t('إنشاء مشروع تمهيدي', 'Create preliminary project')}</ActionMenuItem>
      ) : null}
      {(row.preliminary_project_code || row.converted_project_code) && onOpenProject ? (
        <ActionMenuItem onClick={() => onOpenProject(row.converted_project_code || row.preliminary_project_code || '')}>
          {t('عرض المشروع المرتبط', 'View related project')}
        </ActionMenuItem>
      ) : null}
      {can('leads.convert') && row.status !== 'contracted' ? (
        <ActionMenuItem onClick={() => void open(row, 'contract')}>{t('تأكيد التعاقد', 'Confirm contract')}</ActionMenuItem>
      ) : null}
      {can('leads.update') && row.status !== 'contracted' && row.status !== 'lost' ? (
        <ActionMenuItem onClick={() => void open(row, 'lost')}>{t('إغلاق الطلب دون تعاقد', 'Close customer request without contract')}</ActionMenuItem>
      ) : null}
      {can('leads.archive') ? <ActionMenuItem danger onClick={() => void open(row, 'archive')}>{t('أرشفة طلب العميل', 'Archive customer request')}</ActionMenuItem> : null}
    </ActionMenu>
  );

  return (
    <Stack>
      <PageIntro
        title={t('طلبات العملاء', 'Customer requests')}
        count={`${total} ${t('طلب', 'customer requests')}`}
        description={t(
          'متابعة مراحل طلبات التشطيب والإنشاءات من الطلب الأولي حتى تأكيد التعاقد والمشروع التمهيدي.',
          'Track finishing and construction requests from first inquiry through contract confirmation and the preliminary project.'
        )}
        actions={
          <Cluster>
            <ViewToggle
              value={view}
              onChange={(id) => setView(id as 'kanban' | 'table')}
              options={[
                { id: 'kanban', label: t('لوحة المراحل', 'Pipeline board'), icon: 'view_kanban' },
                { id: 'table', label: t('عرض الجدول', 'Table view'), icon: 'table_rows' },
              ]}
            />
            {can('leads.create') ? (
              <Button
                onClick={() => {
                  setForm({ ...emptyForm, customerId: presetCustomerId || '' });
                  setCreateOpen(true);
                }}
              >
                <CrmIcon name="add" />
                {t('إضافة طلب عميل', 'Add customer request')}
              </Button>
            ) : null}
          </Cluster>
        }
      />

      {kind === 'detail' && active ? (
        <Surface>
          <div className="flex flex-wrap items-center gap-2 font-body text-body-sm text-on-surface-variant">
            <button type="button" className="text-primary" onClick={close}>
              {t('طلبات العملاء', 'Customer requests')}
            </button>
            <span>/</span>
            <span>{active.code}</span>
          </div>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-headline text-[24px] font-bold text-on-surface">
                {lang === 'ar' ? active.ar_name : active.en_name}
              </h2>
              <p className="mt-1 font-body text-body-sm text-on-surface-variant">
                {active.code} · {stageLabel(active.status, lang)}
              </p>
            </div>
            <Cluster>
              <Button size="sm" variant="outline" onClick={close}>
                {t('العودة', 'Back')}
              </Button>
              {can('leads.follow_up') ? <Button size="sm" onClick={() => void open(active, 'follow')}>{t('جدولة متابعة', 'Schedule follow-up')}</Button> : null}
              {can('projects.create') && !active.preliminary_project_id && !active.converted_project_id ? (
                <Button size="sm" variant="outline" onClick={() => void open(active, 'prelim')}>
                  {t('إنشاء مشروع تمهيدي', 'Create preliminary project')}
                </Button>
              ) : null}
            </Cluster>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <p className="font-body text-body-sm">{t('الموقع', 'Location')}: {lang === 'ar' ? active.ar_loc : active.en_loc}</p>
            <p className="font-body text-body-sm">{t('المساحة', 'Area')}: {formatArea(active.area, lang)}</p>
            <p className="font-body text-body-sm">{t('الخدمة', 'Service')}: {lang === 'ar' ? active.ar_finish : active.en_finish}</p>
            <p className="font-body text-body-sm">{t('المصدر', 'Source')}: {lookupLabel(lookups, 'acquisition_source', active.source, lang)}</p>
            <p className="font-body text-body-sm">{t('المسؤول', 'Owner')}: {assigneeName(assignees, active.assigned_user_id, lang)}</p>
            <p className="font-body text-body-sm">
              {t('المشروع', 'Project')}: {active.converted_project_code || active.preliminary_project_code || '—'}
            </p>
          </div>
          <h3 className="mt-4 font-headline text-[15px] font-semibold">{t('السجل', 'Timeline')}</h3>
          {(detail?.history || []).length ? (
            (detail?.history || []).map((item, index) => {
              const row = item as Record<string, unknown>;
              return (
                <p key={index} className="mt-2 font-body text-body-sm">
                  {stageLabel(String(row.old_status || ''), lang)} → {stageLabel(String(row.new_status || ''), lang)} · {String(row.changed_at || row.occurred_at || '').slice(0, 10)}
                </p>
              );
            })
          ) : (
            <p className="mt-2 font-body text-body-sm text-on-surface-variant">{t('لا سجل بعد', 'No history yet')}</p>
          )}
        </Surface>
      ) : (
        <>
        {view === 'kanban' ? (
          loading && !pipeline.length ? (
            <MetricSkeleton count={5} />
          ) : (
          <section aria-label={t('لوحة مراحل طلبات العملاء', 'Customer request pipeline')} className="crm-kanban">
            {STAGE_OPTIONS.filter((stage) => stage.value !== 'lost').map((stage) => {
              const items = pipeline.filter((item) => item.status === stage.value);
              const emptyCollapsed = items.length === 0 && collapsedEmpty[stage.value] !== false;
              return (
                <div key={stage.value} className="crm-kanban-col">
                  <header className="flex items-center justify-between gap-2 px-1">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${STAGE_DOT[stage.value] || 'bg-outline'}`} />
                      <h2 className="truncate font-headline text-title-md font-semibold text-on-surface">{lang === 'ar' ? stage.shortAr : stage.shortEn}</h2>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="rounded-full border border-outline-variant bg-surface px-2 py-0.5 font-label text-label-sm text-on-surface-variant tabular-nums">
                        {items.length}
                      </span>
                      {items.length === 0 ? (
                        <button
                          type="button"
                          className="font-label text-label-sm text-info underline"
                          onClick={() => setCollapsedEmpty((current) => ({ ...current, [stage.value]: emptyCollapsed ? false : true }))}
                        >
                          {emptyCollapsed ? t('عرض', 'Show') : t('طي', 'Hide')}
                        </button>
                      ) : null}
                    </div>
                  </header>
                  {emptyCollapsed ? null : items.length ? items.map((item) => (
                    <article key={item.id} className="crm-card flex flex-col gap-2">
                      <div className="flex items-start justify-between gap-2">
                        <button type="button" className="min-w-0 text-start" onClick={() => void open(item, 'detail')}>
                          <p className="font-label text-label-md font-semibold text-on-surface">
                            {(lang === 'ar' ? item.ar_finish : item.en_finish) || item.code}
                          </p>
                        </button>
                        {actionsFor(item)}
                      </div>
                      <p className="font-body text-body-sm text-on-surface">{lang === 'ar' ? item.ar_name : item.en_name}</p>
                      <p className="font-body text-body-sm text-on-surface-variant">
                        {(lang === 'ar' ? item.ar_loc : item.en_loc) || '—'}
                        {item.area ? ` · ${formatArea(item.area, lang)}` : ''}
                      </p>
                      {item.preliminary_project_code || item.converted_project_code ? (
                        <span className={`w-fit rounded px-2 py-0.5 font-label text-[12px] ${item.converted_project_code ? 'bg-success-container text-on-success-container' : 'bg-warning-container text-on-warning-container'}`}>
                          {item.converted_project_code
                            ? `${t('تم التعاقد', 'Contracted')} · ${item.converted_project_code}`
                            : `${t('مشروع تمهيدي', 'Preliminary project')}: ${item.preliminary_project_code}`}
                        </span>
                      ) : null}
                      <div className="flex items-center justify-between border-t border-outline-variant pt-2 font-body text-body-sm text-on-surface-variant">
                        <span>{assigneeName(assignees, item.assigned_user_id, lang)}</span>
                        <span className="font-mono text-mono-sm tabular-nums" dir="ltr">
                          {item.follow_up ? item.follow_up.slice(0, 10) : item.code}
                        </span>
                      </div>
                    </article>
                  )) : (
                    <p className="rounded-md border border-dashed border-outline-variant px-3 py-6 text-center font-body text-body-sm text-on-surface-variant">
                      {t('لا طلبات في هذه المرحلة', 'No customer requests in this stage')}
                    </p>
                  )}
                </div>
              );
            })}
          </section>
          )
        ) : (
          <>
          <div className="crm-toolbar">
            <ComboboxField
              label={t('المرحلة', 'Stage')}
              value={statusFilter}
              onChange={(value) => {
                setStatusFilter(value);
                setOffset(0);
              }}
              options={STAGE_OPTIONS.map((item) => ({ value: item.value, label: lang === 'ar' ? item.ar : item.en }))}
              placeholder={t('كل المراحل', 'All stages')}
              searchPlaceholder={t('بحث', 'Search')}
              emptyText={t('لا نتائج', 'No matches')}
            />
          </div>
          <ListState loading={loading} error={error} empty={!rows.length} emptyText={t('لا طلبات عملاء', 'No customer requests')} onRetry={() => void load()} retryLabel={t('إعادة المحاولة', 'Retry')}>
            <DataTable
              empty={t('لا طلبات عملاء', 'No customer requests')}
              rowKey={(row) => row.id}
              rows={rows}
              columns={[
                { key: 'name', header: t('العميل', 'Customer'), render: (row) => (
                  <button type="button" className="text-start" onClick={() => void open(row, 'detail')}>
                    <span className="block">{lang === 'ar' ? row.ar_name : row.en_name}</span>
                    <span className="font-mono text-mono-sm text-on-surface-variant" dir="ltr">{row.code}</span>
                  </button>
                ) },
                { key: 'unit', header: t('الوحدة العقارية', 'Property unit'), render: (row) => (lang === 'ar' ? row.ar_loc : row.en_loc) || '—' },
                { key: 'service', header: t('الخدمة المطلوبة', 'Requested service'), render: (row) => (lang === 'ar' ? row.ar_finish : row.en_finish) },
                {
                  key: 'status',
                  header: t('المرحلة الحالية', 'Current stage'),
                  render: (row) => <StatusBadge>{stageLabel(row.status, lang)}</StatusBadge>,
                },
                { key: 'owner', header: t('المسؤول', 'Owner'), render: (row) => assigneeName(assignees, row.assigned_user_id, lang) },
                { key: 'follow', header: t('المتابعة القادمة', 'Next follow-up'), render: (row) => row.follow_up?.slice(0, 10) || '—' },
                {
                  key: 'project',
                  header: t('المشروع المرتبط', 'Related project'),
                  render: (row) => row.converted_project_code || row.preliminary_project_code || '—',
                },
                { key: 'actions', header: t('إجراءات', 'Actions'), render: actionsFor },
              ]}
            />
          </ListState>
          <Pager total={total} limit={limit} offset={offset} onOffset={setOffset} t={t} />
          </>
        )}
        </>
      )}

      <Drawer
        open={createOpen}
        onClose={() => {
          if (!confirmDiscard(JSON.stringify(form) !== JSON.stringify({ ...emptyForm, customerId: presetCustomerId || '' }), t)) return;
          setCreateOpen(false);
        }}
        wide
        icon={<CrmIcon name="add" />}
        title={t('إضافة طلب عميل', 'Add customer request')}
        closeLabel={t('إغلاق', 'Close')}
        footerHint={t('الحقول المطلوبة معلّمة بنجمة. يُحفظ الطلب على عميل قائم دون اختراع عميل جديد.', 'Required fields are marked with an asterisk. The customer request is saved on an existing customer without creating a new one.')}
        footer={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button disabled={busy} onClick={() => void submitCreate()}>
              {busy ? t('جاري الحفظ...', 'Saving...') : t('حفظ', 'Save')}
            </Button>
          </>
        }
      >
        <FieldErrorsProvider errors={errors}>
          <FormSection title={t('بيانات طلب العميل', 'Customer request details')}>
          <div className="grid gap-4 md:grid-cols-2">
            <ComboboxField
              name="customerId"
              required
              label={t('العميل', 'Customer')}
              value={form.customerId}
              onChange={(value) => setForm({ ...form, customerId: value, unitId: '' })}
              options={customers.map((item) => ({ value: item.id, label: `${item.code} — ${item.fullName}`, hint: item.phone }))}
              placeholder={t('ابحث عن عميل قائم', 'Search for an existing customer')}
              searchPlaceholder={t('بحث', 'Search')}
              emptyText={t('لا نتائج', 'No matches')}
              onSearch={searchCustomers}
            />
            <ComboboxField
              name="unitId"
              label={t('الوحدة', 'Unit')}
              optionalLabel={optional}
              value={form.unitId}
              onChange={(value) => setForm({ ...form, unitId: value })}
              options={units.map((item) => ({ value: item.id, label: `${item.unit_type} — ${item.address}` }))}
              placeholder={t('وحدات هذا العميل', 'Units for this customer')}
              searchPlaceholder={t('بحث', 'Search')}
              emptyText={t('لا وحدات لهذا العميل', 'No units for this customer')}
            />
            <TextField name="location" required label={t('الموقع', 'Location')} value={form.location} onChange={(event) => setForm({ ...form, location: event.target.value })} />
            <NumberField name="area" required label={t('المساحة م²', 'Area m²')} value={form.area} onChange={(value) => setForm({ ...form, area: value })} />
            <TextField name="finishing" required label={t('الخدمة / التشطيب المطلوب', 'Requested service / finishing')} value={form.finishing} onChange={(event) => setForm({ ...form, finishing: event.target.value })} />
            <ComboboxField
              name="source"
              label={t('مصدر الطلب', 'Request source')}
              optionalLabel={optional}
              value={form.source}
              onChange={(value) => setForm({ ...form, source: value, campaignId: value === 'campaign' ? form.campaignId : '' })}
              options={sources}
              placeholder={t('اختر المصدر', 'Select source')}
              searchPlaceholder={t('بحث', 'Search')}
              emptyText={t('لا نتائج', 'No matches')}
            />
            {form.source === 'campaign' ? (
              <ComboboxField
                name="campaignId"
                required
                label={t('الحملة الإعلانية', 'Advertising campaign')}
                value={form.campaignId}
                onChange={(value) => setForm({ ...form, campaignId: value })}
                options={campaigns.map((item) => ({
                  value: item.id,
                  label: item.name,
                  badge: campaignStatusLabel(item.status, lang),
                  hint: lookupLabel(lookups, 'campaign_platform', item.platform, lang),
                }))}
                placeholder={t('ابحث عن الحملة', 'Search campaigns')}
                searchPlaceholder={t('بحث', 'Search')}
                emptyText={t('لا حملات', 'No campaigns')}
                onSearch={searchCampaigns}
              />
            ) : null}
            {can('leads.update') ? (
              <AssigneeField
                name="assignedUserId"
                label={t('موظف المبيعات المسؤول', 'Assigned sales employee')}
                value={form.assignedUserId}
                onChange={(value) => setForm({ ...form, assignedUserId: value })}
                assignees={assignees}
                loading={assigneesLoading}
                error={assigneesError}
                lang={lang}
              />
            ) : null}
            <DatePickerField lang={lang} label={t('متابعة أولى', 'First follow-up')} optionalLabel={optional} value={form.followUp} onChange={(value) => setForm({ ...form, followUp: value })} />
            <div className="md:col-span-2">
              <TextAreaField name="notes" rows={3} label={t('ملاحظات', 'Notes')} hint={optional} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
            </div>
          </div>
          </FormSection>
        </FieldErrorsProvider>
      </Drawer>

      <Drawer
        open={Boolean(kind && active && kind !== 'detail')}
        onClose={close}
        wide
        title={
          kind === 'detail'
            ? t('تفاصيل الطلب', 'Customer request details')
            : kind === 'edit'
              ? t('تعديل طلب العميل', 'Edit customer request')
              : kind === 'stage'
                ? t('تغيير مرحلة الطلب', 'Change request stage')
                : kind === 'prelim'
                  ? t('إنشاء مشروع تمهيدي', 'Create preliminary project')
                  : kind === 'contract'
                    ? t('تأكيد التعاقد', 'Confirm contract')
                    : kind === 'follow'
                      ? t('جدولة متابعة', 'Schedule follow-up')
                      : kind === 'survey'
                        ? t('طلب معاينة', 'Request survey')
                        : kind === 'lost'
                          ? t('إغلاق الطلب دون تعاقد', 'Close without contract')
                          : t('أرشفة طلب العميل', 'Archive customer request')
        }
        closeLabel={t('إغلاق', 'Close')}
        footer={
          kind === 'detail' ? (
            <Button variant="outline" onClick={close}>
              {t('إغلاق', 'Close')}
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={close}>
                {t('إلغاء', 'Cancel')}
              </Button>
              <Button disabled={busy} onClick={() => void runAction()}>
                {busy ? t('جاري الحفظ...', 'Saving...') : t('حفظ', 'Save')}
              </Button>
            </>
          )
        }
      >
        {active && kind === 'detail' ? (
          <Stack>
            <p className="font-body text-body-md">
              {active.code} · {lang === 'ar' ? active.ar_name : active.en_name}
            </p>
            <p className="font-body text-body-sm">{stageLabel(active.status, lang)}</p>
            <p className="font-body text-body-sm">
              {t('المشروع', 'Project')}: {active.converted_project_code || active.preliminary_project_code || '—'}
            </p>
            <h3 className="font-label text-label-md">{t('السجل', 'Timeline')}</h3>
            {(detail?.history || []).length ? (
              (detail?.history || []).map((item, index) => {
                const row = item as Record<string, unknown>;
                return (
                  <p key={index} className="font-body text-body-sm">
                    {String(row.old_status || '—')} → {stageLabel(String(row.new_status || ''), lang)} · {String(row.changed_at || row.occurred_at || '').slice(0, 10)}
                  </p>
                );
              })
            ) : (
              <p className="font-body text-body-sm text-on-surface-variant">{t('لا سجل بعد', 'No history yet')}</p>
            )}
            <Cluster>
              {can('leads.follow_up') ? <Button size="sm" onClick={() => void open(active, 'follow')}>{t('جدولة متابعة', 'Schedule follow-up')}</Button> : null}
              {can('projects.create') && !active.preliminary_project_id && !active.converted_project_id ? (
                <Button size="sm" variant="outline" onClick={() => void open(active, 'prelim')}>
                  {t('إنشاء مشروع تمهيدي', 'Create preliminary project')}
                </Button>
              ) : null}
            </Cluster>
          </Stack>
        ) : null}
        {active && kind === 'edit' ? (
          <div className="grid gap-4 md:grid-cols-2">
            <TextField label={t('الموقع', 'Location')} value={edit.location} onChange={(event) => setEdit({ ...edit, location: event.target.value })} />
            <NumberField label={t('المساحة م²', 'Area m²')} value={edit.area} onChange={(value) => setEdit({ ...edit, area: value })} />
            <TextField label={t('التشطيب', 'Finishing')} value={edit.finishing} onChange={(event) => setEdit({ ...edit, finishing: event.target.value })} />
            <AssigneeField name="assignedUserId" label={t('موظف المبيعات المسؤول', 'Assigned sales employee')} value={edit.assignedUserId} onChange={(value) => setEdit({ ...edit, assignedUserId: value })} assignees={assignees} loading={assigneesLoading} error={assigneesError} lang={lang} />
            <DatePickerField lang={lang} label={t('المتابعة', 'Follow-up')} value={edit.followUp} onChange={(value) => setEdit({ ...edit, followUp: value })} />
          </div>
        ) : null}
        {active && kind === 'stage' ? (
          <ComboboxField
            label={t('المرحلة', 'Stage')}
            value={stageStatus}
            onChange={setStageStatus}
            options={STAGE_OPTIONS.filter((item) => item.value !== 'contracted' && item.value !== 'lost').map((item) => ({
              value: item.value,
              label: lang === 'ar' ? item.ar : item.en,
            }))}
            placeholder={t('اختر المرحلة', 'Select stage')}
            searchPlaceholder={t('بحث', 'Search')}
            emptyText={t('لا نتائج', 'No matches')}
          />
        ) : null}
        {active && kind === 'lost' ? (
          <TextAreaField required label={t('سبب عدم التعاقد', 'Reason for not contracting')} error={errors.lostReason} value={lostReason} onChange={(event) => setLostReason(event.target.value)} />
        ) : null}
        {active && kind === 'archive' ? (
          <p className="font-body text-body-md">
            {t('سيتم أرشفة', 'This will archive')} {active.code}. {t('لن يُحذف السجل.', 'The record is not deleted.')}
          </p>
        ) : null}
        {active && kind === 'prelim' ? (
          <Stack>
            <p className="font-body text-body-sm text-on-surface-variant">
              {t(
                'المشروع التمهيدي مخصص للمعاينة والرسومات وعروض الأسعار. لا يطلب قيمة عقد أو تكلفة أو ربحاً.',
                'A preliminary project is for surveys, drawings, and quotations. It does not ask for contract value, cost, or profit.'
              )}
            </p>
            <AssigneeField
              name="managerUserId"
              required
              label={t('مدير المشروع', 'Project manager')}
              value={managerUserId}
              onChange={setManagerUserId}
              assignees={managers}
              lang={lang}
            />
          </Stack>
        ) : null}
        {active && kind === 'contract' ? (
          <Stack>
            <p className="font-body text-body-sm">
              {t('العميل', 'Customer')}: {active.customer_code || ''} {lang === 'ar' ? active.ar_name : active.en_name}
            </p>
            <p className="font-body text-body-sm">
              {t('المشروع التمهيدي', 'Preliminary project')}: {active.preliminary_project_code || t('غير مُنشأ', 'Missing')}
            </p>
            <label className="flex items-start gap-2 font-body text-body-sm">
              <input type="checkbox" checked={confirmAck} onChange={(event) => setConfirmAck(event.target.checked)} />
              {t('أؤكد اكتمال بيانات التعاقد.', 'I confirm the contract details are complete.')}
            </label>
            {errors.form ? <p className="font-body text-body-sm text-danger">{errors.form}</p> : null}
          </Stack>
        ) : null}
        {active && kind === 'follow' ? (
          <Stack>
            <DatePickerField lang={lang} required label={t('التاريخ', 'Date')} value={followDate} onChange={setFollowDate} />
            <TimePickerField lang={lang} label={t('الوقت', 'Time')} optionalLabel={optional} value={followTime} onChange={setFollowTime} />
            <ComboboxField
              label={t('طريقة التواصل', 'Communication method')}
              value={followChannel}
              onChange={setFollowChannel}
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
            <TextAreaField required rows={3} label={t('ملاحظة', 'Note')} value={followNote} onChange={(event) => setFollowNote(event.target.value)} />
          </Stack>
        ) : null}
        {active && kind === 'survey' ? (
          <Stack>
            <DateTimePickerField lang={lang} name="scheduledAt" required label={t('موعد المعاينة', 'Survey time')} error={errors.scheduledAt} value={surveyAt} onChange={setSurveyAt} />
            <TextAreaField rows={3} label={t('ملاحظات', 'Notes')} value={surveyNotes} onChange={(event) => setSurveyNotes(event.target.value)} />
            {errors.form ? <p className="font-body text-body-sm text-danger">{errors.form}</p> : null}
          </Stack>
        ) : null}
      </Drawer>
    </Stack>
  );
}
