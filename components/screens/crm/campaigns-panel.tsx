'use client';

import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';
import {
  ActionMenu,
  ActionMenuItem,
  BarChart,
  Button,
  Cluster,
  ComboboxField,
  CurrencyField,
  DataTable,
  DatePickerField,
  Drawer,
  FieldErrorsProvider,
  Stack,
  StatusBadge,
  Surface,
  TextAreaField,
  TextField,
  validateForm,
} from '@/components/ui';
import {
  archiveCampaign,
  createCampaign,
  getCampaignPerformance,
  listCampaigns,
  patchCampaign,
  type CrmAssignee,
  type CrmCampaign,
  type CrmLookup,
} from '@/lib/crm-api';
import { optionalDate, optionalText, requiredText } from '@/lib/form-schema';
import type { Lang } from '@/lib/dyar-types';
import {
  AssigneeField,
  PageIntro,
  confirmDiscard,
  customerLifecycleLabel,
  later,
  ListState,
  Pager,
  lookupCombobox,
  stageLabel,
  tFor,
  type Translate,
} from './crm-ui';

function campaignSchema(t: Translate) {
  return z.object({
    name: requiredText(t('اسم الحملة مطلوب', 'Campaign name is required')),
    platform: optionalText,
    status: optionalText,
    startsOn: optionalDate,
    endsOn: optionalDate,
    notes: optionalText,
    description: optionalText,
    ownerUserId: z.preprocess((value) => (value === '' ? undefined : value), z.string().uuid().optional()),
    budgetAmount: optionalText,
    actualSpend: optionalText,
  });
}

const emptyForm = {
  name: '',
  platform: '',
  status: 'active',
  startsOn: '',
  endsOn: '',
  notes: '',
  description: '',
  ownerUserId: '',
  budgetAmount: '',
  actualSpend: '',
};

export function CampaignsPanel({
  lang,
  q,
  can,
  lookups,
  assignees,
  onToast,
  onOpenCustomer,
}: {
  lang: Lang;
  q: string;
  can: (code: string) => boolean;
  lookups: CrmLookup[];
  assignees: CrmAssignee[];
  onToast: (msg: string) => void;
  onOpenCustomer?: (id: string) => void;
}) {
  const t = tFor(lang);
  const optional = t('اختياري', 'Optional');
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<CrmCampaign[]>([]);
  const [total, setTotal] = useState(0);
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<CrmCampaign | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [performance, setPerformance] = useState<Record<string, unknown> | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [filters, setFilters] = useState({
    customerType: '',
    status: '',
    assignedUserId: '',
    unitType: '',
    location: '',
    leadStatus: '',
    createdFrom: '',
    convertedFrom: '',
  });
  const [busy, setBusy] = useState(false);
  const limit = 25;
  const platforms = lookupCombobox(lookups, 'campaign_platform', lang);
  const types = lookupCombobox(lookups, 'customer_classification', lang);
  const unitTypes = lookupCombobox(lookups, 'unit_type', lang);
  const canFinanceRead = can('advertising.financials.read');
  const canFinanceWrite = can('advertising.financials.update');
  const dirty = JSON.stringify(form) !== JSON.stringify(emptyForm);

  const [queryKey, setQueryKey] = useState(q);
  if (queryKey !== q) {
    setQueryKey(q);
    setOffset(0);
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const page = await listCampaigns({ q, limit, offset });
      setRows(page.items);
      setTotal(page.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
    } finally {
      setLoading(false);
    }
  }, [offset, q, t]);

  useEffect(() => later(() => void load()), [load]);

  const loadDetail = useCallback(async () => {
    if (!detailId) return;
    setDetailLoading(true);
    try {
      setPerformance(await getCampaignPerformance(detailId, filters));
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('تعذر فتح الحملة', 'Unable to open campaign'));
    } finally {
      setDetailLoading(false);
    }
  }, [detailId, filters, onToast, t]);

  useEffect(() => later(() => void loadDetail()), [loadDetail]);

  const closeForm = () => {
    if (!confirmDiscard(dirty && open, t)) return;
    setOpen(false);
    setEditing(null);
    setForm(emptyForm);
    setErrors({});
  };

  const submit = async () => {
    const parsed = validateForm(campaignSchema(t), form);
    if (parsed.errors) {
      setErrors(parsed.errors);
      return;
    }
    const body = { ...parsed.data } as Record<string, unknown>;
    if (!canFinanceWrite) {
      delete body.budgetAmount;
      delete body.actualSpend;
    }
    setBusy(true);
    try {
      if (editing) await patchCampaign(editing.id, body);
      else await createCampaign(body);
      onToast(editing ? t('تم تحديث الحملة', 'Campaign updated') : t('تم إنشاء الحملة', 'Campaign created'));
      setOpen(false);
      setEditing(null);
      setForm(emptyForm);
      await load();
      if (detailId) await loadDetail();
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('تعذر الحفظ', 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  const campaign = (performance?.campaign || null) as CrmCampaign | null;
  const customers = (performance?.customers || []) as Array<Record<string, unknown>>;
  const opportunities = (performance?.opportunities || []) as Array<Record<string, unknown>>;

  if (detailId) {
    return (
      <Stack>
        <PageIntro
          title={campaign ? `${campaign.name} · ${campaign.code}` : t('تفاصيل الحملة', 'Campaign details')}
          description={t(
            'أعداد العملاء الفريدة منفصلة عن أعداد فرص المبيعات. تكلفة العميل تُحسب من الإنفاق الكلي للحملة.',
            'Unique customer counts are separate from opportunity counts. Cost metrics use lifetime campaign spend.'
          )}
          actions={
            <Cluster>
              <Button variant="outline" onClick={() => setDetailId(null)}>
                {t('العودة للحملات', 'Back to campaigns')}
              </Button>
              {can('advertising.manage') && campaign ? (
                <Button
                  onClick={() => {
                    setEditing(campaign);
                    setForm({
                      name: campaign.name,
                      platform: campaign.platform || '',
                      status: campaign.status,
                      startsOn: campaign.starts_on || '',
                      endsOn: campaign.ends_on || '',
                      notes: campaign.notes || '',
                      description: campaign.description || '',
                      ownerUserId: campaign.owner_user_id || '',
                      budgetAmount: campaign.budget_amount || '',
                      actualSpend: campaign.actual_spend || '',
                    });
                    setOpen(true);
                  }}
                >
                  {t('تعديل الحملة', 'Edit campaign')}
                </Button>
              ) : null}
            </Cluster>
          }
        />
        {detailLoading || !performance ? (
          <ListState loading error={null} emptyText="">{null}</ListState>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              {[
                [t('عملاء فريدون', 'Unique customers'), performance.uniqueCustomers, { status: '' }],
                [t('عملاء متعاقدون', 'Converted customers'), performance.convertedCustomers, { status: 'actual' }],
                [t('عملاء محتملون', 'Potential customers'), performance.potentialCustomers, { status: 'potential' }],
                [t('غير محوّلين', 'Not converted'), performance.notConvertedCustomers, { status: 'not_converted' }],
                [
                  t('نسبة تحويل العملاء', 'Customer conversion'),
                  performance.customerConversionRate == null
                    ? '—'
                    : `${Math.round(Number(performance.customerConversionRate) * 1000) / 10}%`,
                  {},
                ],
                [t('فرص المبيعات', 'Sales opportunities'), performance.opportunityCount, { leadStatus: '' }],
                [t('فرص متعاقدة', 'Converted opportunities'), performance.convertedOpportunities, { leadStatus: 'contracted' }],
                [t('فرص غير متعاقدة', 'Lost opportunities'), performance.lostOpportunities, { leadStatus: 'lost' }],
                [t('مشاريع تمهيدية', 'Preliminary projects'), performance.preliminaryProjects, {}],
                [t('مشاريع متعاقدة', 'Contracted projects'), performance.contractedProjects, {}],
                ...(canFinanceRead
                  ? [
                      [t('الميزانية', 'Budget'), performance.budgetAmount ?? '—', {}],
                      [t('الإنفاق الفعلي', 'Actual spend'), performance.actualSpend ?? '—', {}],
                      [t('تكلفة العميل المكتسب', 'Cost per acquired customer'), performance.costPerAcquiredCustomer ?? '—', {}],
                      [t('تكلفة العميل المتعاقد', 'Cost per converted customer'), performance.costPerConvertedCustomer ?? '—', {}],
                      [t('تكلفة فرصة البيع', 'Cost per opportunity'), performance.costPerOpportunity ?? '—', {}],
                    ]
                  : []),
              ].map(([label, value, next]) => (
                <button
                  key={String(label)}
                  type="button"
                  className="text-start"
                  onClick={() => setFilters({ ...filters, ...(next as Record<string, string>) })}
                >
                  <Surface padding="sm">
                    <p className="font-label text-label-sm text-on-surface-variant">{String(label)}</p>
                    <p className="font-headline text-title-md text-primary">{value == null || value === '' ? '—' : String(value)}</p>
                  </Surface>
                </button>
              ))}
            </div>
            <Cluster>
              <ComboboxField
                label={t('التصنيف', 'Classification')}
                value={filters.customerType}
                onChange={(value) => setFilters({ ...filters, customerType: value })}
                options={types}
                placeholder={t('الكل', 'All')}
                searchPlaceholder={t('بحث', 'Search')}
                emptyText={t('لا نتائج', 'No matches')}
              />
              <ComboboxField
                label={t('دورة الحياة', 'Lifecycle')}
                value={filters.status}
                onChange={(value) => setFilters({ ...filters, status: value })}
                options={[
                  { value: 'potential', label: t('محتمل', 'Potential') },
                  { value: 'actual', label: t('فعلي', 'Actual') },
                  { value: 'not_converted', label: t('غير محوّل', 'Not converted') },
                ]}
                placeholder={t('الكل', 'All')}
                searchPlaceholder={t('بحث', 'Search')}
                emptyText={t('لا نتائج', 'No matches')}
              />
              <AssigneeField
                name="assignedUserId"
                label={t('موظف المبيعات المسؤول', 'Assigned sales employee')}
                value={filters.assignedUserId}
                onChange={(value) => setFilters({ ...filters, assignedUserId: value })}
                assignees={assignees}
                lang={lang}
              />
              <ComboboxField
                label={t('نوع الوحدة', 'Unit type')}
                value={filters.unitType}
                onChange={(value) => setFilters({ ...filters, unitType: value })}
                options={unitTypes}
                placeholder={t('الكل', 'All')}
                searchPlaceholder={t('بحث', 'Search')}
                emptyText={t('لا نتائج', 'No matches')}
              />
              <TextField label={t('الموقع', 'Location')} value={filters.location} onChange={(event) => setFilters({ ...filters, location: event.target.value })} />
              <ComboboxField
                label={t('مرحلة الفرصة', 'Opportunity stage')}
                value={filters.leadStatus}
                onChange={(value) => setFilters({ ...filters, leadStatus: value })}
                options={[
                  { value: 'new', label: t('طلب جديد', 'New request') },
                  { value: 'visit', label: t('تواصل ومعاينة', 'Contact and visit') },
                  { value: 'drawings', label: t('رسومات', 'Drawings') },
                  { value: 'negotiation', label: t('عرض سعر', 'Quotation') },
                  { value: 'contracted', label: t('متعاقد', 'Contracted') },
                  { value: 'lost', label: t('لم يتم التعاقد', 'Not contracted') },
                ]}
                placeholder={t('الكل', 'All')}
                searchPlaceholder={t('بحث', 'Search')}
                emptyText={t('لا نتائج', 'No matches')}
              />
              <DatePickerField lang={lang} label={t('تاريخ التسجيل من', 'Registered from')} value={filters.createdFrom} onChange={(value) => setFilters({ ...filters, createdFrom: value })} />
              <DatePickerField lang={lang} label={t('تاريخ التحويل من', 'Converted from')} value={filters.convertedFrom} onChange={(value) => setFilters({ ...filters, convertedFrom: value })} />
              <Button variant="outline" onClick={() => setFilters({ customerType: '', status: '', assignedUserId: '', unitType: '', location: '', leadStatus: '', createdFrom: '', convertedFrom: '' })}>
                {t('إعادة التصفية', 'Reset filters')}
              </Button>
            </Cluster>
            <BarChart
              empty={t('لا تصنيفات', 'No classifications')}
              items={((performance.classificationBreakdown as Array<{ classification: string | null; count: number }>) || []).map((item) => ({
                label: item.classification || t('غير محدد', 'Unspecified'),
                value: item.count,
              }))}
            />
            <h3 className="font-headline text-title-md text-primary">{t('عملاء الحملة', 'Campaign customers')}</h3>
            <DataTable
              empty={t('لا عملاء مرتبطون', 'No related customers')}
              rowKey={(row) => String(row.id)}
              rows={customers}
              columns={[
                { key: 'code', header: t('الكود', 'Code') },
                {
                  key: 'full_name',
                  header: t('الاسم', 'Name'),
                  render: (row) => (
                    <button type="button" onClick={() => onOpenCustomer?.(String(row.id))}>
                      {String(row.full_name)}
                    </button>
                  ),
                },
                { key: 'phone', header: t('الهاتف', 'Phone') },
                { key: 'customer_type', header: t('التصنيف', 'Classification'), render: (row) => String(row.customer_type || '—') },
                {
                  key: 'status',
                  header: t('دورة الحياة', 'Lifecycle'),
                  render: (row) => customerLifecycleLabel(String(row.status), lang),
                },
                { key: 'created_at', header: t('التسجيل', 'Registered'), render: (row) => String(row.created_at || '').slice(0, 10) },
              ]}
            />
            <h3 className="font-headline text-title-md text-primary">{t('فرص المبيعات المرتبطة', 'Related sales opportunities')}</h3>
            <DataTable
              empty={t('لا فرص مرتبطة', 'No related opportunities')}
              rowKey={(row) => String(row.id)}
              rows={opportunities}
              columns={[
                { key: 'code', header: t('الكود', 'Code') },
                { key: 'customer_name', header: t('العميل', 'Customer') },
                { key: 'status', header: t('المرحلة', 'Stage'), render: (row) => stageLabel(String(row.status), lang) },
                { key: 'follow_up', header: t('المتابعة', 'Follow-up'), render: (row) => String(row.follow_up || '—').slice(0, 10) },
              ]}
            />
          </>
        )}
        <CampaignDrawer
          open={open}
          editing={Boolean(editing)}
          form={form}
          setForm={setForm}
          errors={errors}
          busy={busy}
          platforms={platforms}
          assignees={assignees}
          lang={lang}
          canFinanceWrite={canFinanceWrite}
          optional={optional}
          t={t}
          onClose={closeForm}
          onSave={() => void submit()}
        />
      </Stack>
    );
  }

  return (
    <Stack>
      <PageIntro
        title={t('الحملات الإعلانية', 'Advertising campaigns')}
        description={t(
          'إدارة الحملات ومتابعة العملاء والفرص الناتجة عنها.',
          'Manage campaigns and review the customers and opportunities they generate.'
        )}
        actions={
          can('advertising.manage') ? (
            <Button
              onClick={() => {
                setEditing(null);
                setForm(emptyForm);
                setOpen(true);
              }}
            >
              {t('إنشاء حملة إعلانية', 'Create advertising campaign')}
            </Button>
          ) : null
        }
      />
      <ListState loading={loading} error={error} empty={!rows.length} emptyText={t('لا حملات', 'No campaigns')}>
        <DataTable
          empty={t('لا حملات', 'No campaigns')}
          rowKey={(row) => row.id}
          rows={rows}
          columns={[
            {
              key: 'code',
              header: t('الكود', 'Code'),
              render: (row) => (
                <button type="button" className="font-mono text-mono-sm text-primary" onClick={() => setDetailId(row.id)}>
                  {row.code}
                </button>
              ),
            },
            {
              key: 'name',
              header: t('الاسم', 'Name'),
              render: (row) => (
                <button type="button" className="text-start" onClick={() => setDetailId(row.id)}>
                  {row.name}
                </button>
              ),
            },
            { key: 'platform', header: t('المنصة', 'Platform'), render: (row) => row.platform || '—' },
            { key: 'status', header: t('الحالة', 'Status'), render: (row) => <StatusBadge>{row.status}</StatusBadge> },
            { key: 'starts_on', header: t('البداية', 'Starts'), render: (row) => row.starts_on || '—' },
            { key: 'ends_on', header: t('النهاية', 'Ends'), render: (row) => row.ends_on || '—' },
            ...(canFinanceRead
              ? [
                  {
                    key: 'actual_spend',
                    header: t('الإنفاق', 'Spend'),
                    render: (row: CrmCampaign) => (row.actual_spend == null || row.actual_spend === '' ? '—' : String(row.actual_spend)),
                  },
                ]
              : []),
            {
              key: 'actions',
              header: t('إجراءات', 'Actions'),
              render: (row: CrmCampaign) => (
                <ActionMenu label={t('إجراءات', 'Actions')}>
                  <ActionMenuItem onClick={() => setDetailId(row.id)}>{t('فتح تفاصيل الحملة', 'Open campaign details')}</ActionMenuItem>
                  {can('advertising.manage') ? (
                    <ActionMenuItem
                      onClick={() => {
                        setEditing(row);
                        setForm({
                          name: row.name,
                          platform: row.platform || '',
                          status: row.status,
                          startsOn: row.starts_on || '',
                          endsOn: row.ends_on || '',
                          notes: row.notes || '',
                          description: row.description || '',
                          ownerUserId: row.owner_user_id || '',
                          budgetAmount: row.budget_amount || '',
                          actualSpend: row.actual_spend || '',
                        });
                        setOpen(true);
                      }}
                    >
                      {t('تعديل الحملة', 'Edit campaign')}
                    </ActionMenuItem>
                  ) : null}
                  {can('advertising.manage') ? (
                    <ActionMenuItem
                      danger
                      onClick={() =>
                        void archiveCampaign(row.id)
                          .then(() => {
                            onToast(t('تمت الأرشفة', 'Archived'));
                            void load();
                          })
                          .catch((err: Error) => onToast(err.message))
                      }
                    >
                      {t('أرشفة الحملة', 'Archive campaign')}
                    </ActionMenuItem>
                  ) : null}
                </ActionMenu>
              ),
            },
          ]}
        />
      </ListState>
      <Pager total={total} limit={limit} offset={offset} onOffset={setOffset} t={t} />
      <CampaignDrawer
        open={open}
        editing={Boolean(editing)}
        form={form}
        setForm={setForm}
        errors={errors}
        busy={busy}
        platforms={platforms}
        assignees={assignees}
        lang={lang}
        canFinanceWrite={canFinanceWrite}
        optional={optional}
        t={t}
        onClose={closeForm}
        onSave={() => void submit()}
      />
    </Stack>
  );
}

function CampaignDrawer({
  open,
  editing,
  form,
  setForm,
  errors,
  busy,
  platforms,
  assignees,
  lang,
  canFinanceWrite,
  optional,
  t,
  onClose,
  onSave,
}: {
  open: boolean;
  editing: boolean;
  form: typeof emptyForm;
  setForm: (next: typeof emptyForm) => void;
  errors: Record<string, string>;
  busy: boolean;
  platforms: Array<{ value: string; label: string }>;
  assignees: CrmAssignee[];
  lang: Lang;
  canFinanceWrite: boolean;
  optional: string;
  t: Translate;
  onClose: () => void;
  onSave: () => void;
}) {
  return (
    <Drawer
      open={open}
      onClose={onClose}
      wide
      title={editing ? t('تعديل الحملة', 'Edit campaign') : t('إنشاء حملة إعلانية', 'Create advertising campaign')}
      closeLabel={t('إغلاق', 'Close')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('إلغاء', 'Cancel')}
          </Button>
          <Button disabled={busy} onClick={onSave}>
            {busy ? t('جاري الحفظ...', 'Saving...') : t('حفظ', 'Save')}
          </Button>
        </>
      }
    >
      <FieldErrorsProvider errors={errors}>
        <div className="grid gap-4 md:grid-cols-2">
          <TextField name="name" required label={t('اسم الحملة', 'Campaign name')} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          <ComboboxField
            name="platform"
            label={t('المنصة', 'Platform')}
            optionalLabel={optional}
            value={form.platform}
            onChange={(value) => setForm({ ...form, platform: value })}
            options={platforms}
            placeholder={t('اختر المنصة', 'Select platform')}
            searchPlaceholder={t('بحث', 'Search')}
            emptyText={t('لا نتائج', 'No matches')}
          />
          <ComboboxField
            name="status"
            label={t('الحالة', 'Status')}
            value={form.status}
            onChange={(value) => setForm({ ...form, status: value })}
            options={[
              { value: 'draft', label: t('مسودة', 'Draft') },
              { value: 'active', label: t('نشطة', 'Active') },
              { value: 'paused', label: t('متوقفة', 'Paused') },
              { value: 'completed', label: t('مكتملة', 'Completed') },
            ]}
            placeholder={t('اختر الحالة', 'Select status')}
            searchPlaceholder={t('بحث', 'Search')}
            emptyText={t('لا نتائج', 'No matches')}
          />
          <AssigneeField
            name="ownerUserId"
            label={t('مدير الحملة', 'Campaign manager')}
            value={form.ownerUserId}
            onChange={(value) => setForm({ ...form, ownerUserId: value })}
            assignees={assignees}
            lang={lang}
          />
          <DatePickerField lang={lang} label={t('تاريخ البداية', 'Start date')} optionalLabel={optional} value={form.startsOn} onChange={(value) => setForm({ ...form, startsOn: value })} />
          <DatePickerField lang={lang} label={t('تاريخ النهاية', 'End date')} optionalLabel={optional} value={form.endsOn} onChange={(value) => setForm({ ...form, endsOn: value })} />
          {canFinanceWrite ? (
            <>
              <CurrencyField name="budgetAmount" label={t('الميزانية', 'Budget')} optionalLabel={optional} value={form.budgetAmount} onChange={(value) => setForm({ ...form, budgetAmount: value })} />
              <CurrencyField name="actualSpend" label={t('الإنفاق الفعلي', 'Actual spend')} optionalLabel={optional} value={form.actualSpend} onChange={(value) => setForm({ ...form, actualSpend: value })} />
            </>
          ) : null}
          <div className="md:col-span-2">
            <TextAreaField name="description" rows={3} label={t('الوصف', 'Description')} hint={optional} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
          </div>
          <div className="md:col-span-2">
            <TextAreaField name="notes" rows={3} label={t('ملاحظات', 'Notes')} hint={optional} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
          </div>
        </div>
      </FieldErrorsProvider>
    </Drawer>
  );
}
