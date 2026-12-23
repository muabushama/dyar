'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { z } from 'zod';
import {
  Button,
  Cluster,
  DataTable,
  Dialog,
  FieldErrorsProvider,
  Section,
  SelectField,
  Stack,
  TextAreaField,
  TextField,
  validateForm,
} from '@/components/ui';
import {
  archiveLead,
  confirmLeadContract,
  createLead,
  initializeLeadProject,
  listCampaigns,
  listCustomers,
  listLeads,
  listUnits,
  patchLead,
  requestLeadSurvey,
  scheduleLeadFollowUp,
  sendDrawingRequest,
  stageLead,
  type CrmAssignee,
  type CrmCampaign,
  type CrmCustomer,
  type CrmLead,
  type CrmLookup,
  type CrmUnit,
} from '@/lib/crm-api';
import { optionalDate, optionalText, optionalUuid, positiveDecimal, requiredText } from '@/lib/form-schema';
import type { Lang } from '@/lib/dyar-types';
import { AssigneeField, later, ListState, Pager, STAGE_OPTIONS, lookupOptions, stageLabel, tFor, type Translate } from './crm-ui';

const DRAWING_TYPES = [
  { ar: 'معماري ثنائي الأبعاد', en: 'Architectural 2D' },
  { ar: 'تصميم داخلي ثلاثي الأبعاد', en: '3D Interior Design' },
  { ar: 'إنشائي', en: 'Structural' },
  { ar: 'كهرباء', en: 'Electrical' },
  { ar: 'سباكة', en: 'Plumbing' },
];

function leadCreateSchema(t: Translate) {
  return z.object({
    fullName: requiredText(t('الاسم مطلوب', 'Name is required')),
    phone: requiredText(t('الهاتف مطلوب', 'Phone is required')),
    arLoc: requiredText(t('الموقع بالعربية مطلوب', 'Arabic location is required')),
    enLoc: requiredText(t('الموقع بالإنجليزية مطلوب', 'English location is required')),
    area: positiveDecimal(t('أدخل مساحة موجبة', 'Enter a positive area')),
    arFinish: requiredText(t('التشطيب بالعربية مطلوب', 'Arabic finishing is required')),
    enFinish: requiredText(t('التشطيب بالإنجليزية مطلوب', 'English finishing is required')),
    source: optionalText,
    customerId: optionalUuid,
    assignedUserId: optionalUuid,
    campaignId: optionalUuid,
    unitId: optionalUuid,
    followUp: optionalDate,
    notes: optionalText,
  });
}

function leadPatchSchema(t: Translate) {
  return z.object({
    arLoc: requiredText(t('الموقع بالعربية مطلوب', 'Arabic location is required')),
    enLoc: requiredText(t('الموقع بالإنجليزية مطلوب', 'English location is required')),
    area: positiveDecimal(t('أدخل مساحة موجبة', 'Enter a positive area')),
    arFinish: requiredText(t('التشطيب بالعربية مطلوب', 'Arabic finishing is required')),
    enFinish: requiredText(t('التشطيب بالإنجليزية مطلوب', 'English finishing is required')),
    assignedUserId: optionalUuid,
    campaignId: optionalUuid,
    source: optionalText,
    unitId: optionalUuid,
    followUp: optionalDate,
    notes: optionalText,
  });
}

type DialogKind = 'edit' | 'stage' | 'archive' | 'prelim' | 'contract' | 'follow' | 'survey' | 'drawings' | null;

export function LeadsPanel({
  lang,
  q,
  can,
  lookups,
  assignees,
  onToast,
  onProjectsChanged,
}: {
  lang: Lang;
  q: string;
  can: (code: string) => boolean;
  lookups: CrmLookup[];
  assignees: CrmAssignee[];
  onToast: (msg: string) => void;
  onProjectsChanged: () => void;
}) {
  const t = tFor(lang);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<CrmLead[]>([]);
  const [total, setTotal] = useState(0);
  const [customers, setCustomers] = useState<CrmCustomer[]>([]);
  const [campaigns, setCampaigns] = useState<CrmCampaign[]>([]);
  const [units, setUnits] = useState<CrmUnit[]>([]);
  const [form, setForm] = useState({
    fullName: '',
    phone: '',
    arLoc: '',
    enLoc: '',
    area: '',
    arFinish: '',
    enFinish: '',
    source: '',
    customerId: '',
    assignedUserId: '',
    campaignId: '',
    unitId: '',
    followUp: '',
    notes: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState<CrmLead | null>(null);
  const [kind, setKind] = useState<DialogKind>(null);
  const [managerUserId, setManagerUserId] = useState('');
  const [stageStatus, setStageStatus] = useState('visit');
  const [lostReason, setLostReason] = useState('');
  const [followDate, setFollowDate] = useState('');
  const [followNote, setFollowNote] = useState('');
  const [surveyAt, setSurveyAt] = useState('');
  const [surveyNotes, setSurveyNotes] = useState('');
  const [drawingTypes, setDrawingTypes] = useState<string[]>([]);
  const [confirmAck, setConfirmAck] = useState(false);
  const [edit, setEdit] = useState({
    arLoc: '',
    enLoc: '',
    area: '',
    arFinish: '',
    enFinish: '',
    assignedUserId: '',
    campaignId: '',
    source: '',
    unitId: '',
    followUp: '',
    notes: '',
  });
  const limit = 25;
  const sources = lookupOptions(lookups, 'acquisition_source', lang);

  const [queryKey, setQueryKey] = useState(q);
  if (queryKey !== q) {
    setQueryKey(q);
    setOffset(0);
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const page = await listLeads({ q, limit, offset });
      setRows(page.items);
      setTotal(page.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
    } finally {
      setLoading(false);
    }
  }, [offset, q, t]);

  useEffect(() => later(() => void load()), [load]);

  useEffect(
    () =>
      later(() => {
        void Promise.all([
          listCustomers({ limit: 100 }).then((page) => setCustomers(page.items)).catch(() => setCustomers([])),
          can('advertising.read')
            ? listCampaigns({ limit: 100 }).then((page) => setCampaigns(page.items)).catch(() => setCampaigns([]))
            : Promise.resolve(),
          listUnits({ limit: 100 }).then((page) => setUnits(page.items)).catch(() => setUnits([])),
        ]);
      }),
    [can]
  );

  const open = (lead: CrmLead, next: DialogKind) => {
    setActive(lead);
    setKind(next);
    setErrors({});
    setManagerUserId('');
    setConfirmAck(false);
    setStageStatus(lead.status === 'contracted' || lead.status === 'lost' ? 'new' : lead.status);
    setLostReason('');
    setFollowDate(lead.follow_up?.slice(0, 10) || '');
    setFollowNote('');
    setSurveyAt('');
    setSurveyNotes('');
    setDrawingTypes([]);
    setEdit({
      arLoc: lead.ar_loc,
      enLoc: lead.en_loc,
      area: String(lead.area ?? ''),
      arFinish: lead.ar_finish,
      enFinish: lead.en_finish,
      assignedUserId: lead.assigned_user_id || '',
      campaignId: lead.campaign_id || '',
      source: lead.source || '',
      unitId: lead.unit_id || '',
      followUp: lead.follow_up?.slice(0, 10) || '',
      notes: '',
    });
  };

  const close = () => {
    setKind(null);
    setActive(null);
  };

  const submitCreate = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = validateForm(leadCreateSchema(t), form);
    if (parsed.errors) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await createLead(parsed.data);
      onToast(t('تم تسجيل الاستفسار', 'Inquiry saved'));
      setForm({
        fullName: '',
        phone: '',
        arLoc: '',
        enLoc: '',
        area: '',
        arFinish: '',
        enFinish: '',
        source: form.source,
        customerId: '',
        assignedUserId: '',
        campaignId: '',
        unitId: '',
        followUp: '',
        notes: '',
      });
      await load();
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
        const parsed = validateForm(leadPatchSchema(t), edit);
        if (parsed.errors) {
          setErrors(parsed.errors);
          setBusy(false);
          return;
        }
        await patchLead(active.id, parsed.data);
        onToast(t('تم تحديث الاستفسار', 'Lead updated'));
      } else if (kind === 'stage') {
        if (stageStatus === 'lost' && !lostReason.trim()) {
          setErrors({ lostReason: t('سبب الضياع مطلوب', 'Lost reason is required') });
          setBusy(false);
          return;
        }
        await stageLead(active.id, {
          status: stageStatus,
          lostReason: stageStatus === 'lost' ? lostReason.trim() : undefined,
        });
        onToast(t('تم تحديث المرحلة', 'Stage updated'));
      } else if (kind === 'archive') {
        await archiveLead(active.id);
        onToast(t('تمت أرشفة الاستفسار', 'Lead archived'));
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
          setErrors({
            form: t('اربط عميلاً، أنشئ مشروعاً تمهيدياً، ثم أكّد التحويل.', 'Link a customer, initialize a project, then confirm conversion.'),
          });
          setBusy(false);
          return;
        }
        await confirmLeadContract(active.id);
        onToast(t('تم تأكيد العقد', 'Contract confirmed'));
        onProjectsChanged();
      } else if (kind === 'follow') {
        const parsed = validateForm(
          z.object({
            date: requiredText(t('التاريخ مطلوب', 'Date is required')),
            note: requiredText(t('الملاحظة مطلوبة', 'Note is required')),
          }),
          { date: followDate, note: followNote }
        );
        if (parsed.errors) {
          setErrors(parsed.errors);
          setBusy(false);
          return;
        }
        await scheduleLeadFollowUp(active.id, parsed.data);
        onToast(t('تم جدولة المتابعة', 'Follow-up scheduled'));
      } else if (kind === 'survey') {
        if (!active.preliminary_project_id && !active.converted_project_id) {
          setErrors({ form: t('أنشئ مشروعاً تمهيدياً قبل المعاينة', 'Initialize a preliminary project before a survey') });
          setBusy(false);
          return;
        }
        if (!surveyAt) {
          setErrors({ scheduledAt: t('موعد المعاينة مطلوب', 'Survey time is required') });
          setBusy(false);
          return;
        }
        await requestLeadSurvey(active.id, { scheduledAt: new Date(surveyAt).toISOString(), notes: surveyNotes || undefined });
        onToast(t('تم طلب المعاينة', 'Survey requested'));
      } else if (kind === 'drawings') {
        if (!drawingTypes.length) {
          setErrors({ types: t('اختر نوع رسم واحد على الأقل', 'Pick at least one drawing type') });
          setBusy(false);
          return;
        }
        await sendDrawingRequest(active.code, drawingTypes);
        onToast(t('تم إرسال طلب الرسومات', 'Drawing request sent'));
      }
      close();
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('تعذر التنفيذ', 'Action failed'));
    } finally {
      setBusy(false);
    }
  };

  const dialogTitle =
    kind === 'edit'
      ? t('تعديل الاستفسار', 'Edit inquiry')
      : kind === 'stage'
        ? t('تغيير المرحلة', 'Change stage')
        : kind === 'archive'
          ? t('أرشفة الاستفسار', 'Archive inquiry')
          : kind === 'prelim'
            ? t('مشروع تمهيدي', 'Preliminary project')
            : kind === 'contract'
              ? t('تأكيد العقد', 'Confirm contract')
              : kind === 'follow'
                ? t('متابعة جديدة', 'Schedule follow-up')
                : kind === 'survey'
                  ? t('طلب معاينة', 'Request survey')
                  : kind === 'drawings'
                    ? t('طلب رسومات', 'Drawing request')
                    : '';

  return (
    <div className="grid min-w-0 lg:grid-cols-[minmax(0,1fr)_22rem] gap-4">
      <Section title={t('الاستفسارات', 'Leads')}>
        <ListState loading={loading} error={error} empty={!rows.length} emptyText={t('لا استفسارات', 'No leads')}>
          <DataTable
            empty={t('لا استفسارات', 'No leads')}
            rowKey={(row) => row.id}
            rows={rows}
            columns={[
              { key: 'code', header: t('الكود', 'Code') },
              {
                key: 'name',
                header: t('العميل', 'Name'),
                render: (row) => (lang === 'ar' ? row.ar_name : row.en_name),
              },
              {
                key: 'status',
                header: t('المرحلة', 'Stage'),
                render: (row) => stageLabel(row.status, lang),
              },
              {
                key: 'project',
                header: t('المشروع', 'Project'),
                render: (row) =>
                  row.converted_project_code ||
                  row.preliminary_project_code ||
                  (row.converted_project_id
                    ? t('متعاقد', 'Contracted')
                    : row.preliminary_project_id
                      ? t('تمهيدي', 'Preliminary')
                      : '—'),
              },
              {
                key: 'actions',
                header: t('إجراءات', 'Actions'),
                render: (row) => (
                  <Cluster>
                    {can('leads.update') ? (
                      <Button size="sm" variant="outline" onClick={() => open(row, 'edit')}>
                        {t('تعديل', 'Edit')}
                      </Button>
                    ) : null}
                    {can('leads.update') && row.status !== 'contracted' ? (
                      <Button size="sm" variant="ghost" onClick={() => open(row, 'stage')}>
                        {t('مرحلة', 'Stage')}
                      </Button>
                    ) : null}
                    {can('leads.follow_up') ? (
                      <Button size="sm" variant="ghost" onClick={() => open(row, 'follow')}>
                        {t('متابعة', 'Follow-up')}
                      </Button>
                    ) : null}
                    {can('projects.create') && row.status !== 'contracted' ? (
                      <Button size="sm" variant="outline" onClick={() => open(row, 'prelim')}>
                        {t('تمهيدي', 'Prelim.')}
                      </Button>
                    ) : null}
                    {can('leads.convert') && row.status !== 'contracted' ? (
                      <Button size="sm" onClick={() => open(row, 'contract')}>
                        {t('عقد', 'Contract')}
                      </Button>
                    ) : null}
                    {can('leads.archive') ? (
                      <Button size="sm" variant="ghost" onClick={() => open(row, 'archive')}>
                        {t('أرشفة', 'Archive')}
                      </Button>
                    ) : null}
                  </Cluster>
                ),
              },
            ]}
          />
        </ListState>
        <Pager total={total} limit={limit} offset={offset} onOffset={setOffset} t={t} />
      </Section>

      {can('leads.create') ? (
        <Section title={t('استفسار جديد', 'New inquiry')}>
          <FieldErrorsProvider errors={errors}>
            <form className="flex flex-col gap-3" onSubmit={(event) => void submitCreate(event)} noValidate>
              <TextField
                name="fullName"
                required
                label={t('الاسم', 'Name')}
                value={form.fullName}
                onChange={(event) => setForm({ ...form, fullName: event.target.value })}
              />
              <TextField
                name="phone"
                required
                dir="ltr"
                label={t('الهاتف', 'Phone')}
                value={form.phone}
                onChange={(event) => setForm({ ...form, phone: event.target.value })}
              />
              <TextField
                name="arLoc"
                required
                label={t('الموقع (عربي)', 'Location (Arabic)')}
                value={form.arLoc}
                onChange={(event) => setForm({ ...form, arLoc: event.target.value })}
              />
              <TextField
                name="enLoc"
                required
                label={t('الموقع (إنجليزي)', 'Location (English)')}
                value={form.enLoc}
                onChange={(event) => setForm({ ...form, enLoc: event.target.value })}
              />
              <TextField
                name="area"
                required
                dir="ltr"
                label={t('المساحة م²', 'Area m²')}
                hint={t('أدخل المساحة الفعلية. لا توجد قيمة افتراضية.', 'Enter the measured area. There is no default.')}
                value={form.area}
                onChange={(event) => setForm({ ...form, area: event.target.value })}
              />
              <TextField
                name="arFinish"
                required
                label={t('التشطيب (عربي)', 'Finishing (Arabic)')}
                value={form.arFinish}
                onChange={(event) => setForm({ ...form, arFinish: event.target.value })}
              />
              <TextField
                name="enFinish"
                required
                label={t('التشطيب (إنجليزي)', 'Finishing (English)')}
                value={form.enFinish}
                onChange={(event) => setForm({ ...form, enFinish: event.target.value })}
              />
              {sources.length ? (
                <SelectField
                  name="source"
                  label={t('المصدر', 'Source')}
                  value={form.source}
                  options={sources}
                  placeholder={t('اختياري', 'Optional')}
                  onChange={(event) => setForm({ ...form, source: event.target.value })}
                />
              ) : null}
              <SelectField
                name="customerId"
                label={t('عميل قائم', 'Existing customer')}
                value={form.customerId}
                placeholder={t('إنشاء عميل من الاسم والهاتف', 'Create from name and phone')}
                options={customers.map((item) => ({ value: item.id, label: `${item.code} — ${item.fullName}` }))}
                onChange={(event) => setForm({ ...form, customerId: event.target.value })}
              />
              {can('leads.update') ? (
                <AssigneeField
                  name="assignedUserId"
                  label={t('المسؤول', 'Assignee')}
                  value={form.assignedUserId}
                  onChange={(value) => setForm({ ...form, assignedUserId: value })}
                  assignees={assignees}
                  lang={lang}
                />
              ) : null}
              {campaigns.length ? (
                <SelectField
                  name="campaignId"
                  label={t('الحملة', 'Campaign')}
                  value={form.campaignId}
                  placeholder={t('اختياري', 'Optional')}
                  options={campaigns.map((item) => ({ value: item.id, label: `${item.code} — ${item.name}` }))}
                  onChange={(event) => setForm({ ...form, campaignId: event.target.value })}
                />
              ) : null}
              {units.length ? (
                <SelectField
                  name="unitId"
                  label={t('الوحدة', 'Unit')}
                  value={form.unitId}
                  placeholder={t('اختياري', 'Optional')}
                  options={units.map((item) => ({
                    value: item.id,
                    label: `${item.customer_code || item.customer_id} — ${item.unit_type}`,
                  }))}
                  onChange={(event) => setForm({ ...form, unitId: event.target.value })}
                />
              ) : null}
              <TextField
                name="followUp"
                type="date"
                label={t('متابعة أولى', 'First follow-up')}
                value={form.followUp}
                onChange={(event) => setForm({ ...form, followUp: event.target.value })}
              />
              <TextAreaField
                name="notes"
                rows={3}
                label={t('ملاحظات', 'Notes')}
                value={form.notes}
                onChange={(event) => setForm({ ...form, notes: event.target.value })}
              />
              <Button type="submit" disabled={busy}>
                {t('حفظ', 'Save')}
              </Button>
            </form>
          </FieldErrorsProvider>
        </Section>
      ) : null}

      <Dialog
        open={Boolean(kind && active)}
        onClose={close}
        title={dialogTitle}
        closeLabel={t('إغلاق', 'Close')}
        footer={
          <>
            <Button variant="outline" onClick={close}>
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button disabled={busy} onClick={() => void runAction()}>
              {kind === 'contract' ? t('تأكيد التحويل التجاري', 'Confirm commercial conversion') : t('حفظ', 'Save')}
            </Button>
          </>
        }
      >
        {active && kind === 'edit' ? (
          <FieldErrorsProvider errors={errors}>
            <Stack>
              <TextField name="arLoc" required label={t('الموقع (عربي)', 'Location (Arabic)')} value={edit.arLoc} onChange={(event) => setEdit({ ...edit, arLoc: event.target.value })} />
              <TextField name="enLoc" required label={t('الموقع (إنجليزي)', 'Location (English)')} value={edit.enLoc} onChange={(event) => setEdit({ ...edit, enLoc: event.target.value })} />
              <TextField name="area" required dir="ltr" label={t('المساحة م²', 'Area m²')} value={edit.area} onChange={(event) => setEdit({ ...edit, area: event.target.value })} />
              <TextField name="arFinish" required label={t('التشطيب (عربي)', 'Finishing (Arabic)')} value={edit.arFinish} onChange={(event) => setEdit({ ...edit, arFinish: event.target.value })} />
              <TextField name="enFinish" required label={t('التشطيب (إنجليزي)', 'Finishing (English)')} value={edit.enFinish} onChange={(event) => setEdit({ ...edit, enFinish: event.target.value })} />
              <AssigneeField name="assignedUserId" label={t('المسؤول', 'Assignee')} value={edit.assignedUserId} onChange={(value) => setEdit({ ...edit, assignedUserId: value })} assignees={assignees} lang={lang} />
              <SelectField name="campaignId" label={t('الحملة', 'Campaign')} value={edit.campaignId} placeholder={t('اختياري', 'Optional')} options={campaigns.map((item) => ({ value: item.id, label: item.name }))} onChange={(event) => setEdit({ ...edit, campaignId: event.target.value })} />
              <TextField name="followUp" type="date" label={t('متابعة', 'Follow-up')} value={edit.followUp} onChange={(event) => setEdit({ ...edit, followUp: event.target.value })} />
            </Stack>
          </FieldErrorsProvider>
        ) : null}

        {active && kind === 'stage' ? (
          <Stack>
            <SelectField
              label={t('المرحلة', 'Stage')}
              value={stageStatus}
              options={STAGE_OPTIONS.filter((item) => item.value !== 'contracted').map((item) => ({
                value: item.value,
                label: lang === 'ar' ? item.ar : item.en,
              }))}
              onChange={(event) => setStageStatus(event.target.value)}
            />
            {stageStatus === 'lost' ? (
              <TextAreaField
                required
                label={t('سبب الضياع', 'Lost reason')}
                error={errors.lostReason}
                value={lostReason}
                onChange={(event) => setLostReason(event.target.value)}
              />
            ) : null}
            <p className="font-body text-body-sm text-on-surface-variant">
              {t('التعاقد يتم فقط عبر تأكيد العقد، وليس من تغيير المرحلة.', 'Contracted status is only written by confirm-contract, not stage.')}
            </p>
          </Stack>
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
                'ينشئ مشروعاً تمهيدياً للمعاينة والرسومات. لا يحوّل العميل ولا يكتب عقداً.',
                'Creates a preliminary project for surveys and drawings. It does not convert the customer or confirm a contract.'
              )}
            </p>
            <p className="font-body text-body-sm">
              {lang === 'ar' ? active.ar_name : active.en_name} · {active.code}
            </p>
            <AssigneeField
              name="managerUserId"
              required
              label={t('مدير المشروع', 'Project manager')}
              value={managerUserId}
              onChange={setManagerUserId}
              assignees={assignees}
              lang={lang}
              hint={t('الأسماء تُؤخذ من حساب المستخدم المختار.', 'Names come from the selected user account.')}
            />
            {errors.managerUserId ? <p className="font-body text-body-sm text-danger">{errors.managerUserId}</p> : null}
          </Stack>
        ) : null}

        {active && kind === 'contract' ? (
          <Stack>
            <p className="font-body text-body-sm text-on-surface-variant">
              {t(
                'هذا الإجراء يكتب حدث التحويل ويضبط حالة العميل إلى فعلي. لا يمكن التراجع.',
                'This writes the conversion event and sets the customer to actual. It cannot be undone.'
              )}
            </p>
            <p className="font-body text-body-sm">
              {t('العميل', 'Customer')}:{' '}
              {active.customer_id
                ? `${active.customer_code ? `${active.customer_code} — ` : ''}${lang === 'ar' ? active.ar_name : active.en_name}`
                : t('غير مربوط', 'Not linked')}
            </p>
            <p className="font-body text-body-sm">
              {t('المشروع التمهيدي', 'Preliminary project')}:{' '}
              {active.preliminary_project_code || active.preliminary_project_id || t('غير مُنشأ', 'Missing')}
            </p>
            {!active.customer_id || !active.preliminary_project_id ? (
              <p className="font-body text-body-sm text-danger">
                {t('اربط عميلاً وأنشئ مشروعاً تمهيدياً أولاً.', 'Link a customer and initialize a preliminary project first.')}
              </p>
            ) : (
              <label className="flex items-start gap-2 font-body text-body-sm">
                <input type="checkbox" checked={confirmAck} onChange={(event) => setConfirmAck(event.target.checked)} />
                {t('أؤكد أن بيانات العقد مكتملة وأريد تسجيل التحويل التجاري.', 'I confirm the contract fields are complete and I want to record the commercial conversion.')}
              </label>
            )}
            {errors.form ? <p className="font-body text-body-sm text-danger">{errors.form}</p> : null}
          </Stack>
        ) : null}

        {active && kind === 'follow' ? (
          <Stack>
            <TextField name="date" type="date" required label={t('التاريخ', 'Date')} error={errors.date} value={followDate} onChange={(event) => setFollowDate(event.target.value)} />
            <TextAreaField name="note" required rows={3} label={t('ملاحظة', 'Note')} error={errors.note} value={followNote} onChange={(event) => setFollowNote(event.target.value)} />
          </Stack>
        ) : null}

        {active && kind === 'survey' ? (
          <Stack>
            <TextField name="scheduledAt" type="datetime-local" required label={t('موعد المعاينة', 'Survey time')} error={errors.scheduledAt} value={surveyAt} onChange={(event) => setSurveyAt(event.target.value)} />
            <TextAreaField rows={3} label={t('ملاحظات', 'Notes')} value={surveyNotes} onChange={(event) => setSurveyNotes(event.target.value)} />
            {errors.form ? <p className="font-body text-body-sm text-danger">{errors.form}</p> : null}
          </Stack>
        ) : null}

        {active && kind === 'drawings' ? (
          <Stack>
            {DRAWING_TYPES.map((item) => {
              const label = lang === 'ar' ? item.ar : item.en;
              return (
                <label key={item.en} className="flex items-center gap-2 font-body text-body-sm">
                  <input
                    type="checkbox"
                    checked={drawingTypes.includes(item.en)}
                    onChange={(event) =>
                      setDrawingTypes((current) =>
                        event.target.checked ? [...current, item.en] : current.filter((value) => value !== item.en)
                      )
                    }
                  />
                  {label}
                </label>
              );
            })}
            {errors.types ? <p className="font-body text-body-sm text-danger">{errors.types}</p> : null}
            <Button size="sm" variant="ghost" onClick={() => open(active, 'survey')}>
              {t('طلب معاينة بدلاً من ذلك', 'Request a survey instead')}
            </Button>
          </Stack>
        ) : null}

        {active && (kind === 'edit' || kind === 'prelim') ? (
          <Cluster>
            {can('drawings.upload') ? (
              <Button size="sm" variant="ghost" onClick={() => setKind('drawings')}>
                {t('رسومات', 'Drawings')}
              </Button>
            ) : null}
            {can('leads.update') ? (
              <Button size="sm" variant="ghost" onClick={() => setKind('survey')}>
                {t('معاينة', 'Survey')}
              </Button>
            ) : null}
          </Cluster>
        ) : null}
      </Dialog>
    </div>
  );
}
