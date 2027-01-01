'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { isAccessDenied } from '@/lib/dyar-api';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
import { useRouter } from 'next/navigation';
import { hrefForProject, isUuid } from '@/lib/nav/routes';
import { RESOURCE_FAMILIES } from '@/lib/sync/registry';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import { z } from 'zod';
import {
  Button,
  Cluster,
  ComboboxField,
  Dialog,
  Drawer,
  EmptyState,
  ErrorState,
  FieldErrorsProvider,
  Page,
  Skeleton,
  Stack,
  Surface,
  TextField,
  validateForm,
} from '@/components/ui';
import {
  createPreliminaryProject,
  createUnit,
  listAssignees,
  listCustomers,
  listLeads,
  listProjects,
  listUnits,
  type CrmAssignee,
  type CrmCustomer,
  type CrmLead,
  type CrmProject,
  type CrmUnit,
} from '@/lib/crm-api';
import { useDyar } from '@/lib/dyar-context';
import { optionalText, requiredText } from '@/lib/form-schema';
import { ProjectStatus } from '@/lib/dyar-types';
import { AssigneeField, confirmDiscard, later, Pager, tFor, type Translate } from './crm/crm-ui';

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
}: {
  initialCreateOpen?: boolean;
  onClearCreateFlag?: () => void;
  recordId?: string | null;
}) {
  const { lang, session, fmtCurrency, fmtDate, fmtNum, setActiveModule, showToast, retryApi } = useDyar();
  const router = useRouter();
  const t = tFor(lang);
  const can = useCallback((code: string) => Boolean(session?.permissions.includes(code)), [session]);
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<CrmProject[]>([]);
  const [total, setTotal] = useState(0);
  const [assignees, setAssignees] = useState<CrmAssignee[]>([]);
  const [customers, setCustomers] = useState<CrmCustomer[]>([]);
  const [units, setUnits] = useState<CrmUnit[]>([]);
  const [leads, setLeads] = useState<CrmLead[]>([]);
  const [manualOpen, setManualOpen] = useState(false);
  const open = initialCreateOpen || manualOpen;
  const [detail, setDetail] = useState<CrmProject | null>(null);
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
      const page = await listProjects({ q, limit, offset }, fresh ? { skipCache: true } : {});
      if (gen !== loadGen.current || epoch !== getSyncEpoch()) return;
      setRows(page.items);
      setTotal(page.total);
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
  }, [can, offset, q, t]);

  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => later(() => void loadRef.current()), [q, offset]);

  useResourceSync([RESOURCE_FAMILIES.projects], {
    visible: true,
    dirty: open,
    onInvalidate: ({ fresh }) => void load(fresh),
    onConflict: () => showToast?.(t('تم تحديث السجل من موظف آخر. احفظ مسودتك قبل إعادة التحميل.', 'Another employee updated this record. Keep your draft, then reload to inspect the latest version.')),
  });

  const shownDetail = recordId ? rows.find((row) => String(row.id) === recordId) || null : detail;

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

  return (
    <Page>
      <section className="flex flex-wrap items-center justify-between gap-4">
        <Stack gap="sm">
          <h1 className="font-headline text-headline-lg text-primary">{t('المشاريع والمواقع النشطة', 'Projects and active sites')}</h1>
          <p className="font-body text-body-sm text-on-surface-variant">
            {t(
              'المشروع التمهيدي يُنشأ لعميل ووحدة قائمتين. التعاقد يتم فقط بعد تأكيد العقد.',
              'A preliminary project is created for an existing customer and unit. Contracting happens only after contract confirmation.'
            )}
          </p>
        </Stack>
        <Cluster>
          <TextField
            value={q}
            onChange={(event) => {
              setQ(event.target.value);
              setOffset(0);
            }}
            placeholder={t('بحث بالكود أو الاسم', 'Search code or name')}
            aria-label={t('بحث', 'Search')}
          />
          {can('projects.create') ? (
            <Button variant="accent" onClick={() => setManualOpen(true)}>
              {t('إنشاء مشروع', 'Create project')}
            </Button>
          ) : null}
          <Button variant="outline" onClick={() => setActiveModule('field')}>
            {t('فتح تطبيق الموقع الميداني', 'Open mobile site field')}
          </Button>
        </Cluster>
      </section>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      ) : error ? (
        <ErrorState message={error} />
      ) : !rows.length ? (
        <EmptyState message={t('لا مشاريع في النطاق', 'No projects in scope')} />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {rows.map((project) => {
            const statusMeta = STATUS_LABELS[project.status] || STATUS_LABELS.onTrack;
            const commercial = project.commercial_status === 'contracted' ? t('متعاقد', 'Contracted') : t('تمهيدي', 'Preliminary');
            const completion = Number(project.completion || 0);
            return (
              <Surface
                key={String(project.uid || project.code || project.id)}
                className="flex cursor-pointer flex-col gap-3"
                onClick={() => {
                  setDetail(project);
                  if (isUuid(String(project.id))) router.push(hrefForProject(String(project.id)));
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-mono-sm text-accent">{project.code}</span>
                  <Cluster>
                    <span className="rounded bg-surface-container px-2 py-0.5 font-label text-label-sm text-on-surface">{commercial}</span>
                    <span className={`rounded px-2 py-0.5 font-label text-label-sm ${statusMeta.cls}`}>
                      {lang === 'ar' ? statusMeta.ar : statusMeta.en}
                    </span>
                  </Cluster>
                </div>
                <h2 className="font-headline text-title-md text-primary">{lang === 'ar' ? project.ar_name : project.en_name}</h2>
                <p className="font-body text-body-sm text-on-surface-variant">
                  {lang === 'ar' ? project.ar_client : project.en_client} · {lang === 'ar' ? project.ar_pm : project.en_pm}
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-container-high">
                    <div className="h-full rounded-full bg-accent" style={{ width: `${completion}%` }} />
                  </div>
                  <span className="font-label text-label-md tabular-nums text-primary">{fmtNum(completion)}%</span>
                </div>
                <div className="grid grid-cols-2 gap-2 border-t border-outline-variant/40 pt-2 text-body-sm">
                  <div className="flex flex-col">
                    <span className="text-on-surface-variant">{t('قيمة التعاقد', 'Contract')}</span>
                    <span className="font-headline tabular-nums text-primary">{moneyOrDash(project.contract, fmtCurrency)}</span>
                  </div>
                  <div className="flex flex-col items-end">
                    <span className="text-on-surface-variant">{t('تاريخ التسليم', 'Deadline')}</span>
                    <span className="font-label tabular-nums text-primary">
                      {project.deadline ? fmtDate(String(project.deadline).slice(0, 10)) : '—'}
                    </span>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-on-surface-variant">{t('التكلفة', 'Cost')}</span>
                    <span className="font-label tabular-nums text-primary">{moneyOrDash(project.cost, fmtCurrency)}</span>
                  </div>
                  <div className="flex flex-col items-end">
                    <span className="text-on-surface-variant">{t('الربح', 'Profit')}</span>
                    <span className="font-label tabular-nums text-primary">{moneyOrDash(project.profit, fmtCurrency)}</span>
                  </div>
                </div>
              </Surface>
            );
          })}
        </div>
      )}
      <Pager total={total} limit={limit} offset={offset} onOffset={setOffset} t={t} />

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

      <Dialog
        open={Boolean(shownDetail)}
        onClose={() => {
          setDetail(null);
          router.push('/projects');
        }}
        title={shownDetail ? (lang === 'ar' ? shownDetail.ar_name : shownDetail.en_name) : ''}
        closeLabel={t('إغلاق', 'Close')}
      >
        {shownDetail ? (
          <Stack>
            <p className="font-mono text-mono-sm">{shownDetail.code}</p>
            <p className="font-body text-body-sm">
              {t('الحالة التجارية', 'Commercial status')}:{' '}
              {shownDetail.commercial_status === 'contracted' ? t('متعاقد', 'Contracted') : t('تمهيدي', 'Preliminary')}
            </p>
            <p className="font-body text-body-sm">
              {t('العميل', 'Customer')}: {lang === 'ar' ? shownDetail.ar_client : shownDetail.en_client}
            </p>
            <p className="font-body text-body-sm">
              {t('مدير المشروع', 'Project manager')}: {lang === 'ar' ? shownDetail.ar_pm : shownDetail.en_pm}
            </p>
            <p className="font-body text-body-sm">
              {t('التعاقد', 'Contract')}: {moneyOrDash(shownDetail.contract, fmtCurrency)}
            </p>
            <p className="font-body text-body-sm">
              {t('التكلفة', 'Cost')}: {moneyOrDash(shownDetail.cost, fmtCurrency)}
            </p>
            <p className="font-body text-body-sm">
              {t('الربح', 'Profit')}: {moneyOrDash(shownDetail.profit, fmtCurrency)}
            </p>
          </Stack>
        ) : null}
      </Dialog>
    </Page>
  );
}
