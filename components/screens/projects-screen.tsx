'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { isAccessDenied } from '@/lib/dyar-api';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
import { useRouter } from 'next/navigation';
import { hrefForProject } from '@/lib/nav/routes';
import { RESOURCE_FAMILIES } from '@/lib/sync/registry';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import { z } from 'zod';
import {
  Button,
  ComboboxField,
  Drawer,
  EmptyState,
  ErrorState,
  FieldErrorsProvider,
  Page,
  SelectField,
  Skeleton,
  Stack,
  TextField,
  validateForm,
} from '@/components/ui';
import {
  createPreliminaryProject,
  createUnit,
  listAssignees,
  listCustomers,
  listLeads,
  listUnits,
  type CrmAssignee,
  type CrmCustomer,
  type CrmLead,
  type CrmUnit,
} from '@/lib/crm-api';
import { listProjectsPage, type ProjectListItem } from '@/lib/projects-api';
import { useDyar } from '@/lib/dyar-context';
import { optionalText, requiredText } from '@/lib/form-schema';
import { ProjectStatus } from '@/lib/dyar-types';
import { AssigneeField, MetricCard, confirmDiscard, later, Pager, tFor, type Translate } from './crm/crm-ui';
import { ProjectWorkspaceScreen } from './projects/workspace';

const STATUS_LABELS: Record<ProjectStatus, { ar: string; en: string; cls: string }> = {
  onTrack: { ar: 'منتظم', en: 'On Track', cls: 'bg-success-container text-on-success-container' },
  delayed: { ar: 'متأخر', en: 'Delayed', cls: 'bg-danger-container text-on-danger-container' },
  atRisk: { ar: 'معرّض للخطر', en: 'At Risk', cls: 'bg-warning-container text-on-warning-container' },
};

function projectSchema(t: Translate) {
  return z.object({
    name: requiredText(t('اسم المشروع مطلوب', 'Project name is required')),
    customerId: requiredText(t('اختر عميلاً قائماً', 'Select an existing customer')),
    unitId: optionalText,
    leadId: optionalText,
    managerUserId: requiredText(t('مدير المشروع مطلوب', 'Project manager is required')),
  });
}

function moneyOrDash(value: string | number | null | undefined, format: (val: number | string | null | undefined) => string) {
  if (value == null || value === '') return '—';
  return format(value);
}

const emptyForm = { name: '', customerId: '', unitId: '', leadId: '', managerUserId: '' };

export function ProjectsScreen({
  initialCreateOpen = false,
  onClearCreateFlag,
  recordId = null,
  view = null,
}: {
  initialCreateOpen?: boolean;
  onClearCreateFlag?: () => void;
  recordId?: string | null;
  view?: string | null;
}) {
  const { lang, session, fmtCurrency, fmtDate, fmtNum, showToast, retryApi } = useDyar();
  const router = useRouter();
  const t = tFor(lang);
  const can = useCallback((code: string) => Boolean(session?.permissions.includes(code)), [session]);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [commercial, setCommercial] = useState('');
  const [bucket, setBucket] = useState('');
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<ProjectListItem[]>([]);
  const [totals, setTotals] = useState({ total: 0, active: 0, delayed: 0, completed: 0, contractValue: null as string | null });
  const [total, setTotal] = useState(0);
  const [assignees, setAssignees] = useState<CrmAssignee[]>([]);
  const [customers, setCustomers] = useState<CrmCustomer[]>([]);
  const [units, setUnits] = useState<CrmUnit[]>([]);
  const [leads, setLeads] = useState<CrmLead[]>([]);
  const [manualOpen, setManualOpen] = useState(false);
  const open = initialCreateOpen || manualOpen;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [inlineUnit, setInlineUnit] = useState(false);
  const [unitAddress, setUnitAddress] = useState('');
  const [unitType, setUnitType] = useState('');
  const limit = 25;
  const dirty = JSON.stringify(form) !== JSON.stringify(emptyForm);

  const loadGen = useRef(0);
  const load = useCallback(async (fresh = false) => {
    const gen = ++loadGen.current;
    const epoch = getSyncEpoch();
    if (!can('projects.read')) {
      setRows([]);
      setTotal(0);
      setError(t('ليست لديك صلاحية عرض المشاريع.', 'You do not have permission to view projects.'));
      setLoading(false);
      return;
    }
    if (!fresh) setLoading(true);
    setError(null);
    try {
      const page = await listProjectsPage(
        { q, limit, offset, status: status || undefined, commercialStatus: commercial || undefined, bucket: bucket || undefined },
        fresh ? { skipCache: true } : {}
      );
      if (gen !== loadGen.current || epoch !== getSyncEpoch()) return;
      setRows(page.items);
      setTotal(page.total);
      if (page.totals) setTotals({ ...page.totals, contractValue: page.totals.contractValue ?? null });
    } catch (err) {
      if (gen !== loadGen.current || epoch !== getSyncEpoch()) return;
      if (isAccessDenied(err) || !can('projects.read')) {
        setRows([]);
        setTotal(0);
      }
      setError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
    } finally {
      if (gen === loadGen.current && epoch === getSyncEpoch()) setLoading(false);
    }
  }, [bucket, can, commercial, offset, q, status, t]);

  useEffect(() => later(() => void load()), [load]);

  useResourceSync([RESOURCE_FAMILIES.projects], {
    visible: true,
    dirty: open,
    onInvalidate: ({ fresh }) => void load(fresh),
    onConflict: () => showToast?.(t('تم تحديث السجل من موظف آخر. احفظ مسودتك قبل إعادة التحميل.', 'Another employee updated this record. Keep your draft, then reload to inspect the latest version.')),
  });

  useEffect(() => {
    const stop = later(() => {
      if (can('projects.create') || can('leads.update')) {
        void listAssignees('', 'project_manager')
          .then((data) => setAssignees(data.items))
          .catch(() => setAssignees([]));
      }
    });
    return stop;
  }, [can]);

  const searchCustomers = (query: string) => {
    void listCustomers({ q: query, limit: 25 }).then((page) => setCustomers(page.items)).catch(() => setCustomers([]));
  };

  useEffect(() => later(() => searchCustomers('')), []);

  useEffect(
    () =>
      later(() => {
        if (!form.customerId) {
          setUnits([]);
          setLeads([]);
          return;
        }
        void listUnits({ customerId: form.customerId, limit: 50 }).then((page) => setUnits(page.items)).catch(() => setUnits([]));
        void listLeads({ customerId: form.customerId, limit: 50 }).then((page) => setLeads(page.items)).catch(() => setLeads([]));
      }),
    [form.customerId]
  );

  const closeModal = () => {
    if (!confirmDiscard(dirty && open, t)) return;
    setManualOpen(false);
    setForm(emptyForm);
    onClearCreateFlag?.();
  };

  const handleCreate = async () => {
    const parsed = validateForm(projectSchema(t), form);
    if (parsed.errors) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await createPreliminaryProject({
        name: parsed.data.name,
        arName: parsed.data.name,
        enName: parsed.data.name,
        customerId: parsed.data.customerId,
        unitId: parsed.data.unitId || null,
        leadId: parsed.data.leadId || null,
        managerUserId: parsed.data.managerUserId,
      });
      showToast(t('تم إنشاء مشروع تمهيدي للمعاينة والرسومات وعرض السعر.', 'Preliminary project created for surveys, drawings, and quotations.'));
      setForm(emptyForm);
      setManualOpen(false);
      onClearCreateFlag?.();
      retryApi();
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('تعذر الحفظ', 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  if (recordId) {
    return (
      <Page className="pm-workspace">
        <ProjectWorkspaceScreen recordId={recordId} view={view} />
      </Page>
    );
  }

  return (
    <Page className="pm-workspace">
      <section className="flex flex-wrap items-center justify-between gap-4">
        <Stack gap="sm">
          <h1 className="font-headline text-headline-lg text-on-surface">{t('جميع المشاريع (محفظة التنفيذ)', 'All projects (execution portfolio)')}</h1>
          <p className="font-body text-body-sm text-on-surface-variant">
            {t(
              'المشروع التمهيدي يُنشأ لعميل ووحدة قائمتين. التعاقد يتم فقط بعد تأكيد العقد.',
              'A preliminary project is created for an existing customer and unit. Contracting happens only after contract confirmation.'
            )}
          </p>
        </Stack>
        {can('projects.create') ? (
          <Button onClick={() => setManualOpen(true)}>{t('إنشاء مشروع تمهيدي', 'Create preliminary project')}</Button>
        ) : null}
      </section>

      <section className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <MetricCard label={t('الإجمالي', 'Total')} value={String(totals.total)} />
        <MetricCard label={t('نشطة', 'Active')} value={String(totals.active)} />
        <MetricCard label={t('متأخرة', 'Delayed')} value={String(totals.delayed)} tone="danger" />
        <MetricCard label={t('مكتملة', 'Completed')} value={String(totals.completed)} tone="success" />
      </section>

      <section className="flex flex-wrap items-center gap-2 rounded-md border border-outline-variant bg-surface p-3">
        <TextField
          value={q}
          onChange={(event) => {
            setQ(event.target.value);
            setOffset(0);
          }}
          placeholder={t('بحث باسم المشروع أو الكود...', 'Search by project name or code...')}
          aria-label={t('بحث', 'Search')}
        />
        <SelectField
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setOffset(0);
          }}
          aria-label={t('الحالة', 'Status')}
          options={[
            { value: '', label: t('كل الحالات', 'All statuses') },
            { value: 'onTrack', label: t('منتظم', 'On track') },
            { value: 'delayed', label: t('متأخر', 'Delayed') },
            { value: 'atRisk', label: t('معرّض للخطر', 'At risk') },
          ]}
        />
        <SelectField
          value={commercial}
          onChange={(event) => {
            setCommercial(event.target.value);
            setOffset(0);
          }}
          aria-label={t('الحالة التجارية', 'Commercial status')}
          options={[
            { value: '', label: t('كل الحالات التجارية', 'All commercial statuses') },
            { value: 'preliminary', label: t('تمهيدي', 'Preliminary') },
            { value: 'contracted', label: t('متعاقد', 'Contracted') },
          ]}
        />
        <SelectField
          value={bucket}
          onChange={(event) => {
            setBucket(event.target.value);
            setOffset(0);
          }}
          aria-label={t('المحفظة', 'Portfolio')}
          options={[
            { value: '', label: t('كل المشاريع', 'All projects') },
            { value: 'active', label: t('نشطة', 'Active') },
            { value: 'delayed', label: t('متأخرة', 'Delayed') },
            { value: 'completed', label: t('مكتملة', 'Completed') },
          ]}
        />
      </section>

      {loading ? (
        <Skeleton className="h-64" />
      ) : error ? (
        <ErrorState message={error} />
      ) : !rows.length ? (
        <EmptyState message={t('لا مشاريع في النطاق', 'No projects in scope')} />
      ) : (
        <section className="overflow-hidden rounded-md border border-outline-variant bg-surface">
          <div className="pm-table-wrap">
            <table className="pm-table">
              <thead>
                <tr>
                  <th>{t('الكود والمشروع', 'Code and project')}</th>
                  <th>{t('العميل', 'Customer')}</th>
                  <th>{t('مدير المشروع', 'Project manager')}</th>
                  <th>{t('المرحلة الحالية', 'Current stage')}</th>
                  <th>{t('التقدم', 'Progress')}</th>
                  <th>{t('التسليم', 'Deadline')}</th>
                  <th>{t('القيمة التعاقدية', 'Contract value')}</th>
                  <th>{t('الحالة', 'Status')}</th>
                  <th>{t('إجراء', 'Action')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((project) => {
                  const statusMeta = STATUS_LABELS[project.status] || STATUS_LABELS.onTrack;
                  const key = String(project.uid || project.id);
                  return (
                    <tr key={key}>
                      <td>
                        <div className="flex flex-col">
                          <span className="font-mono text-label-sm font-bold text-accent pm-num" dir="ltr">
                            {project.code}
                          </span>
                          <span className="font-body text-body-sm font-semibold">{lang === 'ar' ? project.ar_name : project.en_name}</span>
                        </div>
                      </td>
                      <td className="font-body text-body-sm">{lang === 'ar' ? project.ar_client : project.en_client}</td>
                      <td className="font-body text-body-sm">{lang === 'ar' ? project.ar_pm : project.en_pm}</td>
                      <td className="font-body text-body-sm">{lang === 'ar' ? project.current_stage_ar || '—' : project.current_stage_en || '—'}</td>
                      <td className="pm-num" dir="ltr">
                        {fmtNum(Number(project.completion || 0))}%
                      </td>
                      <td className="pm-num" dir="ltr">
                        {project.deadline ? fmtDate(String(project.deadline).slice(0, 10)) : '—'}
                      </td>
                      <td className="pm-num font-semibold" dir="ltr">
                        {moneyOrDash(project.contract, fmtCurrency)}
                      </td>
                      <td>
                        <span className={`rounded-full px-2 py-0.5 font-label text-caption ${statusMeta.cls}`}>
                          {lang === 'ar' ? statusMeta.ar : statusMeta.en}
                        </span>
                      </td>
                      <td>
                        <Button size="sm" variant="outline" onClick={() => router.push(hrefForProject(key))}>
                          {t('فتح', 'Open')}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pager total={total} limit={limit} offset={offset} onOffset={setOffset} t={t} />
        </section>
      )}

      <Drawer
        open={open}
        onClose={closeModal}
        wide
        title={t('إنشاء مشروع تمهيدي', 'Create preliminary project')}
        description={t(
          'اختر عميلاً ووحدة وطلب عميل عند الحاجة. لا تُطلب قيمة العقد أو التكلفة أو الربح في هذه المرحلة.',
          'Select an existing customer, unit, and customer request when relevant. Contract value, cost, and profit are not requested at this stage.'
        )}
        closeLabel={t('إغلاق', 'Close')}
        footer={
          <>
            <Button variant="outline" onClick={closeModal}>
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button disabled={busy} onClick={() => void handleCreate()}>
              {busy ? t('جاري الحفظ...', 'Saving...') : t('حفظ المشروع التمهيدي', 'Save preliminary project')}
            </Button>
          </>
        }
      >
        <FieldErrorsProvider errors={errors}>
          <div className="grid gap-4 md:grid-cols-2">
            <TextField name="name" required label={t('اسم المشروع', 'Project name')} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            <AssigneeField
              name="managerUserId"
              required
              label={t('مدير المشروع', 'Project manager')}
              value={form.managerUserId}
              onChange={(value) => setForm({ ...form, managerUserId: value })}
              assignees={assignees}
              lang={lang}
            />
            <ComboboxField
              name="customerId"
              required
              label={t('العميل', 'Customer')}
              value={form.customerId}
              onChange={(value) => {
                const customer = customers.find((item) => item.id === value);
                setForm({
                  ...form,
                  customerId: value,
                  unitId: '',
                  leadId: '',
                  name: form.name || customer?.fullName || '',
                });
              }}
              options={customers.map((item) => ({ value: item.id, label: `${item.code} — ${item.fullName}`, hint: item.phone }))}
              placeholder={t('ابحث عن عميل قائم', 'Search for an existing customer')}
              searchPlaceholder={t('بحث', 'Search')}
              emptyText={t('لا نتائج', 'No matches')}
              onSearch={searchCustomers}
            />
            <ComboboxField
              name="unitId"
              label={t('الوحدة', 'Unit')}
              optionalLabel={t('اختياري', 'Optional')}
              value={form.unitId}
              onChange={(value) => setForm({ ...form, unitId: value })}
              options={units.map((item) => ({ value: item.id, label: `${item.unit_type} — ${item.address}` }))}
              placeholder={t('وحدات هذا العميل', 'Units for this customer')}
              searchPlaceholder={t('بحث', 'Search')}
              emptyText={t('لا وحدات لهذا العميل', 'No units for this customer')}
            />
            {can('customers.update') && form.customerId ? (
              <Button size="sm" variant="outline" onClick={() => setInlineUnit(true)}>
                {t('إضافة وحدة', 'Add unit')}
              </Button>
            ) : null}
            <ComboboxField
              name="leadId"
              label={t('طلب العميل', 'Customer request')}
              optionalLabel={t('اختياري', 'Optional')}
              value={form.leadId}
              onChange={(value) => {
                const lead = leads.find((item) => item.id === value);
                setForm({
                  ...form,
                  leadId: value,
                  unitId: lead?.unit_id || form.unitId,
                });
              }}
              options={leads
                .filter((item) => !item.preliminary_project_id && !item.converted_project_id)
                .map((item) => ({ value: item.id, label: `${item.code} — ${lang === 'ar' ? item.ar_finish : item.en_finish}` }))}
              placeholder={t('طلبات هذا العميل', 'Customer requests for this customer')}
              searchPlaceholder={t('بحث', 'Search')}
              emptyText={t('لا طلبات متاحة', 'No available customer requests')}
            />
          </div>
        </FieldErrorsProvider>
      </Drawer>

      <Drawer
        open={inlineUnit}
        onClose={() => setInlineUnit(false)}
        title={t('إضافة وحدة', 'Add unit')}
        closeLabel={t('إغلاق', 'Close')}
        footer={
          <>
            <Button variant="outline" onClick={() => setInlineUnit(false)}>
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button
              onClick={() =>
                void createUnit({ customerId: form.customerId, address: unitAddress, unitType })
                  .then((created) => {
                    setUnits((current) => [created, ...current]);
                    setForm((current) => ({ ...current, unitId: created.id }));
                    setInlineUnit(false);
                    setUnitAddress('');
                    setUnitType('');
                    showToast(t('تم حفظ الوحدة', 'Unit saved'));
                  })
                  .catch((err: Error) => showToast(err.message))
              }
            >
              {t('حفظ الوحدة', 'Save unit')}
            </Button>
          </>
        }
      >
        <Stack>
          <TextField required label={t('العنوان', 'Address')} value={unitAddress} onChange={(event) => setUnitAddress(event.target.value)} />
          <TextField required label={t('نوع الوحدة', 'Unit type')} value={unitType} onChange={(event) => setUnitType(event.target.value)} />
        </Stack>
      </Drawer>

    </Page>
  );
}
