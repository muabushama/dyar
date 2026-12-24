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
  getCrmAnalytics,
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
  MetricCard,
  PageIntro,
  campaignStatusLabel,
  confirmDiscard,
  customerLifecycleLabel,
  later,
  ListState,
  MetricSkeleton,
  Pager,
  formatCrmMoney,
  lookupCombobox,
  lookupLabel,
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
  const [analytics, setAnalytics] = useState<Record<string, unknown> | null>(null);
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
      if (can('crm.analytics.read')) {
        const today = new Date().toISOString().slice(0, 10);
        try {
          setAnalytics(await getCrmAnalytics({ from: `${today.slice(0, 4)}-01-01`, to: today, grain: 'month' }));
        } catch {
          setAnalytics(null);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
    } finally {
      setLoading(false);
    }
  }, [can, offset, q, t]);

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
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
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
                      [t('الميزانية', 'Budget'), formatCrmMoney(performance.budgetAmount, lang), {}],
                      [t('الإنفاق الفعلي', 'Actual spend'), formatCrmMoney(performance.actualSpend, lang), {}],
                      [t('تكلفة العميل المكتسب', 'Cost per acquired customer'), formatCrmMoney(performance.costPerAcquiredCustomer, lang), {}],
                      [t('تكلفة العميل المتعاقد', 'Cost per converted customer'), formatCrmMoney(performance.costPerConvertedCustomer, lang), {}],
                      [t('تكلفة فرصة البيع', 'Cost per opportunity'), formatCrmMoney(performance.costPerOpportunity, lang), {}],
                    ]
                  : []),
              ].map(([label, value, next]) => (
                <button
                  key={String(label)}
                  type="button"
                  className="text-start"
                  onClick={() => setFilters({ ...filters, ...(next as Record<string, string>) })}
                >
                  <MetricCard label={String(label)} value={value == null || value === '' ? '—' : String(value)} />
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
                label: item.classification ? lookupLabel(lookups, 'customer_classification', item.classification, lang) : t('غير محدد', 'Unspecified'),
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
                { key: 'customer_type', header: t('التصنيف', 'Classification'), render: (row) => lookupLabel(lookups, 'customer_classification', String(row.customer_type || ''), lang) },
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
      {loading && !rows.length ? (
        <MetricSkeleton />
      ) : (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-6">
        <MetricCard label={t('إجمالي الحملات', 'Total campaigns')} value={String(total)} />
        <MetricCard label={t('الحملات النشطة', 'Active campaigns')} value={String(rows.filter((row) => row.status === 'active').length)} tone="success" />
        <MetricCard
          label={t('العملاء الفريدون المكتسبون', 'Unique acquired customers')}
          value={analytics?.newlyAcquiredCustomers == null ? '—' : String(analytics.newlyAcquiredCustomers)}
        />
        <MetricCard
          label={t('العملاء الفعليون', 'Actual customers')}
          value={analytics?.actualCustomers == null ? '—' : String(analytics.actualCustomers)}
          tone="success"
        />
        <MetricCard
          label={t('معدل التحويل العام', 'Overall conversion')}
          value={analytics?.leadConversionRate == null ? '—' : `${Math.round(Number(analytics.leadConversionRate) * 1000) / 10}%`}
        />
        {canFinanceRead ? (
          <MetricCard
            label={t('الإنفاق الفعلي المعتمد', 'Approved actual spend')}
            value="—"
            hint={t('يظهر إنفاق كل حملة في بطاقتها. الإجمالي غير متاح في قائمة الحملات.', 'Each campaign card shows its own spend. A list-wide total is not available.')}
          />
        ) : (
          <MetricCard label={t('الإنفاق الفعلي المعتمد', 'Approved actual spend')} value="—" hint={t('غير متاح بدون صلاحية مالية', 'Unavailable without financial permission')} />
        )}
      </div>
      )}
      {analytics ? (
        <Surface>
          <h3 className="font-headline text-[18px] font-semibold text-on-surface">{t('مقارنة أداء الحملات والمنصات', 'Campaign and platform performance')}</h3>
          <p className="mt-1 font-body text-body-sm text-on-surface-variant">
            {t('العملاء المكتسبون مقابل الفرص حسب كل حملة. أعداد العملاء الفريدة منفصلة عن فرص المبيعات.', 'Acquired customers versus opportunities by campaign. Unique customers stay separate from opportunity counts.')}
          </p>
          <div className="mt-4">
            <BarChart
              empty={t('لا بيانات مقارنة', 'No comparison data')}
              items={((analytics.campaignConversion as Array<{ campaignName: string | null; captured: number }>) || []).map((item) => ({
                label: item.campaignName || t('بدون حملة', 'No campaign'),
                value: item.captured,
              }))}
            />
          </div>
        </Surface>
      ) : (
        <Surface>
          <p className="font-body text-body-sm text-on-surface-variant">
            {can('crm.analytics.read')
              ? t('مقارنة أداء الحملات غير متاحة حالياً.', 'Campaign performance comparison is currently unavailable.')
              : t('مقارنة أداء الحملات تتطلب صلاحية التحليلات.', 'Campaign performance comparison requires analytics permission.')}
          </p>
        </Surface>
      )}
      <ListState loading={loading} error={error} empty={!rows.length} emptyText={t('لا حملات', 'No campaigns')} onRetry={() => void load()} retryLabel={t('إعادة المحاولة', 'Retry')}>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((row) => (
            <Surface key={row.id} className="crm-metric">
              <div className="flex items-start justify-between gap-2">
                <button type="button" className="text-start" onClick={() => setDetailId(row.id)}>
                  <p className="font-headline text-[15px] font-semibold text-on-surface">{row.name}</p>
                  <p className="font-mono text-mono-sm text-on-surface-variant" dir="ltr">{row.code}</p>
                </button>
                <StatusBadge tone={row.status === 'active' ? 'success' : 'neutral'}>{campaignStatusLabel(row.status, lang)}</StatusBadge>
              </div>
              <p className="mt-3 font-body text-body-sm text-on-surface-variant">
                {lookupLabel(lookups, 'campaign_platform', row.platform, lang)} · {row.starts_on || '—'} → {row.ends_on || '—'}
              </p>
              {canFinanceRead ? (
                <p className="mt-2 font-body text-body-sm">
                  {t('الإنفاق', 'Spend')}: {formatCrmMoney(row.actual_spend, lang)}
                </p>
              ) : null}
              <div className="mt-3">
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
              </div>
            </Surface>
          ))}
        </div>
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
