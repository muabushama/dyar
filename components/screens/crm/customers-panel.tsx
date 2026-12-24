'use client';

import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';
import {
  ActionMenu,
  ActionMenuItem,
  Button,
  Cluster,
  ComboboxField,
  DataTable,
  Drawer,
  FieldErrorsProvider,
  PhoneField,
  Stack,
  StatusBadge,
  Surface,
  TextAreaField,
  TextField,
  validateForm,
} from '@/components/ui';
import {
  archiveCustomer,
  createCampaign,
  createCustomer,
  listCampaigns,
  listCustomers,
  updateCustomer,
  type CrmAssignee,
  type CrmCampaign,
  type CrmCustomer,
  type CrmLookup,
} from '@/lib/crm-api';
import { DyarApiError, downloadCsv } from '@/lib/dyar-api';
import { toQuery } from '@/lib/module-api';
import { optionalText, optionalUuid, requiredText } from '@/lib/form-schema';
import type { Lang } from '@/lib/dyar-types';
import {
  AssigneeField,
  FormSection,
  PageIntro,
  confirmDiscard,
  customerLifecycleLabel,
  later,
  ListState,
  Pager,
  lookupCombobox,
  lookupLabel,
  campaignStatusLabel,
  tFor,
  type Translate,
} from './crm-ui';

function customerSchema(t: Translate) {
  return z.object({
    fullName: requiredText(t('الاسم مطلوب', 'Name is required')),
    phone: requiredText(t('الهاتف مطلوب', 'Phone is required')),
    extraPhone: optionalText,
    source: optionalText,
    campaignId: optionalUuid,
    email: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().email(t('بريد غير صالح', 'Invalid email')).optional()
    ),
    customerType: optionalText,
    notes: optionalText,
    assignedUserId: optionalUuid,
  });
}

const emptyForm = {
  fullName: '',
  phone: '',
  extraPhone: '',
  source: '',
  campaignId: '',
  email: '',
  customerType: '',
  notes: '',
  assignedUserId: '',
};

export function CustomersPanel({
  lang,
  q,
  can,
  lookups,
  assignees,
  onToast,
  onOpenProfile,
  onQuery,
}: {
  lang: Lang;
  q: string;
  can: (code: string) => boolean;
  lookups: CrmLookup[];
  assignees: CrmAssignee[];
  onToast: (msg: string) => void;
  onOpenProfile: (id: string) => void;
  onQuery?: (value: string) => void;
}) {
  const t = tFor(lang);
  const optional = t('اختياري', 'Optional');
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<CrmCustomer[]>([]);
  const [total, setTotal] = useState(0);
  const [filters, setFilters] = useState({ status: '', customerType: '', source: '', campaignId: '', assignedUserId: '', sort: 'created_at', dir: 'desc' });
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [ackDup, setAckDup] = useState(false);
  const [dupHint, setDupHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<CrmCustomer | null>(null);
  const [campaigns, setCampaigns] = useState<CrmCampaign[]>([]);
  const [inlineCampaign, setInlineCampaign] = useState(false);
  const [campaignName, setCampaignName] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const limit = 25;
  const sources = lookupCombobox(lookups, 'acquisition_source', lang);
  const types = lookupCombobox(lookups, 'customer_classification', lang);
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
      const page = await listCustomers({ q, limit, offset, ...filters });
      setRows(page.items);
      setTotal(page.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
    } finally {
      setLoading(false);
    }
  }, [filters, offset, q, t]);

  useEffect(() => later(() => void load()), [load]);

  const searchCampaigns = useCallback(
    (query: string) => {
      if (!can('advertising.read')) return;
      void listCampaigns({ q: query, limit: 25 })
        .then((page) => setCampaigns(page.items))
        .catch(() => setCampaigns([]));
    },
    [can]
  );

  useEffect(() => later(() => searchCampaigns('')), [searchCampaigns]);

  const closeForm = () => {
    if (!confirmDiscard(dirty && open, t)) return;
    setOpen(false);
    setEditing(null);
    setForm(emptyForm);
    setErrors({});
    setAckDup(false);
    setDupHint(null);
    setInlineCampaign(false);
  };

  const submit = async () => {
    const parsed = validateForm(customerSchema(t), form);
    if (parsed.errors) {
      setErrors(parsed.errors);
      return;
    }
    if (parsed.data.source === 'campaign' && !parsed.data.campaignId) {
      setErrors({ campaignId: t('الحملة الإعلانية مطلوبة', 'Advertising campaign is required') });
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const body = {
        ...parsed.data,
        extraPhones: parsed.data.extraPhone ? [{ phone: parsed.data.extraPhone }] : undefined,
        campaignId: parsed.data.source === 'campaign' ? parsed.data.campaignId : null,
        acknowledgeDuplicates: ackDup || undefined,
      };
      if (editing) await updateCustomer(editing.id, body);
      else await createCustomer(body);
      onToast(editing ? t('تم تحديث العميل', 'Customer updated') : t('تم حفظ العميل', 'Customer saved'));
      setOpen(false);
      setEditing(null);
      setForm(emptyForm);
      await load();
    } catch (err) {
      if (err instanceof DyarApiError && err.status === 409) {
        setAckDup(true);
        setDupHint(t('يوجد عميل بنفس الهاتف. أكّد الحفظ إن كان عميلاً مختلفاً.', 'A customer with this phone exists. Confirm to save anyway.'));
      }
      onToast(err instanceof Error ? err.message : t('تعذر الحفظ', 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack>
      <PageIntro
        title={t('إدارة العملاء', 'Customer management')}
        count={`${total} ${t('عميل', 'customers')}`}
        description={t(
          'قاعدة بيانات العملاء الموحدة، تصنيفاتهم، مصادر الوصول، وحالة المتابعة الحالية.',
          'Unified customer records, classifications, acquisition sources, and follow-up status.'
        )}
        actions={
          <Cluster>
            {can('customers.export') ? (
              <Button
                variant="outline"
                onClick={() => {
                  void downloadCsv(`/api/crm/customers/export${toQuery({ q, ...filters })}`, 'customers.csv').catch((err: Error) =>
                    onToast(err.message)
                  );
                }}
              >
                {t('تصدير البيانات', 'Export data')}
              </Button>
            ) : null}
            {can('customers.create') ? (
              <Button
                onClick={() => {
                  setEditing(null);
                  setForm(emptyForm);
                  setOpen(true);
                }}
              >
                {t('إضافة عميل جديد', 'Add new customer')}
              </Button>
            ) : null}
          </Cluster>
        }
      />
      <Surface>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TextField
            value={q}
            onChange={(event) => onQuery?.(event.target.value)}
            placeholder={t('ابحث باسم العميل، الكود، أو رقم الهاتف', 'Search by name, code, or phone')}
            aria-label={t('بحث', 'Search')}
          />
          <Button size="sm" variant={filtersOpen ? 'primary' : 'outline'} onClick={() => setFiltersOpen((current) => !current)}>
            {t('تصفية متقدمة', 'Advanced filters')}
          </Button>
        </div>
        {filtersOpen ? (
      <Cluster className="mt-4">
        <ComboboxField
          label={t('دورة الحياة', 'Lifecycle')}
          value={filters.status}
          onChange={(value) => {
            setFilters({ ...filters, status: value });
            setOffset(0);
          }}
          options={[
            { value: 'potential', label: t('محتمل', 'Potential') },
            { value: 'actual', label: t('فعلي', 'Actual') },
            { value: 'not_converted', label: t('غير محوّل', 'Not converted') },
          ]}
          placeholder={t('الكل', 'All')}
          searchPlaceholder={t('بحث', 'Search')}
          emptyText={t('لا نتائج', 'No matches')}
        />
        <ComboboxField
          label={t('التصنيف', 'Classification')}
          value={filters.customerType}
          onChange={(value) => {
            setFilters({ ...filters, customerType: value });
            setOffset(0);
          }}
          options={types}
          placeholder={t('الكل', 'All')}
          searchPlaceholder={t('بحث', 'Search')}
          emptyText={t('لا نتائج', 'No matches')}
        />
        <ComboboxField
          label={t('المصدر', 'Source')}
          value={filters.source}
          onChange={(value) => {
            setFilters({ ...filters, source: value });
            setOffset(0);
          }}
          options={sources}
          placeholder={t('الكل', 'All')}
          searchPlaceholder={t('بحث', 'Search')}
          emptyText={t('لا نتائج', 'No matches')}
        />
        <ComboboxField
          label={t('الحملة الإعلانية', 'Advertising campaign')}
          value={filters.campaignId}
          onChange={(value) => {
            setFilters({ ...filters, campaignId: value });
            setOffset(0);
          }}
          options={campaigns.map((item) => ({ value: item.id, label: item.name, hint: item.platform || undefined }))}
          placeholder={t('الكل', 'All')}
          searchPlaceholder={t('بحث', 'Search')}
          emptyText={t('لا نتائج', 'No matches')}
          onSearch={searchCampaigns}
        />
        <AssigneeField
          name="filterAssignedUserId"
          label={t('موظف المبيعات المسؤول', 'Assigned sales employee')}
          value={filters.assignedUserId}
          onChange={(value) => {
            setFilters({ ...filters, assignedUserId: value });
            setOffset(0);
          }}
          assignees={assignees}
          lang={lang}
        />
        <ComboboxField
          label={t('الترتيب', 'Sort')}
          value={`${filters.sort}:${filters.dir}`}
          onChange={(value) => {
            const [sort, dir] = value.split(':');
            setFilters({ ...filters, sort, dir });
            setOffset(0);
          }}
          options={[
            { value: 'created_at:desc', label: t('الأحدث أولاً', 'Newest first') },
            { value: 'created_at:asc', label: t('الأقدم أولاً', 'Oldest first') },
            { value: 'full_name:asc', label: t('الاسم أ-ي', 'Name A–Z') },
            { value: 'code:asc', label: t('الكود', 'Code') },
          ]}
          placeholder={t('الترتيب', 'Sort')}
          searchPlaceholder={t('بحث', 'Search')}
          emptyText={t('لا نتائج', 'No matches')}
        />
      </Cluster>
        ) : null}
      </Surface>
      <ListState
        loading={loading}
        error={error}
        empty={!rows.length}
        emptyText={
          q || filters.status || filters.customerType || filters.source || filters.campaignId || filters.assignedUserId
            ? t('لا نتائج مطابقة للتصفية', 'No matching results')
            : t('لا يوجد عملاء', 'No customers')
        }
        onRetry={() => void load()}
        retryLabel={t('إعادة المحاولة', 'Retry')}
      >
        <DataTable
          empty={t('لا يوجد عملاء', 'No customers')}
          rowKey={(row) => row.id}
          rows={rows}
          columns={[
            {
              key: 'fullName',
              header: t('العميل والكود', 'Customer and code'),
              render: (row) => (
                <button type="button" className="text-start" onClick={() => onOpenProfile(row.id)}>
                  <span className="block font-label text-label-md">{row.fullName}</span>
                  <span className="font-mono text-mono-sm text-on-surface-variant" dir="ltr">
                    {row.code}
                  </span>
                </button>
              ),
            },
            { key: 'phone', header: t('رقم الهاتف', 'Phone'), numeric: true },
            { key: 'customerType', header: t('التصنيف', 'Classification'), render: (row) => lookupLabel(lookups, 'customer_classification', row.customerType, lang) },
            {
              key: 'status',
              header: t('الحالة', 'Status'),
              render: (row) => (
                <StatusBadge tone={row.status === 'actual' ? 'success' : 'neutral'}>
                  {customerLifecycleLabel(row.status, lang)}
                </StatusBadge>
              ),
            },
            {
              key: 'source',
              header: t('مصدر الوصول والحملة', 'Source and campaign'),
              render: (row) => `${lookupLabel(lookups, 'acquisition_source', row.source, lang)}${row.campaignName ? ` · ${row.campaignName}` : ''}`,
            },
            {
              key: 'assigned',
              header: t('موظف المبيعات', 'Sales employee'),
              render: (row) => (lang === 'ar' ? row.assignedArName : row.assignedEnName) || '—',
            },
            { key: 'createdAt', header: t('التسجيل', 'Registered'), render: (row) => row.createdAt.slice(0, 10) },
            {
              key: 'related',
              header: t('الوحدات / الفرص', 'Units / opportunities'),
              render: (row) => `${row.unitCount ?? 0} / ${row.leadCount ?? 0}`,
            },
            { key: 'latestFollowUp', header: t('آخر متابعة', 'Latest follow-up'), render: (row) => row.latestFollowUp || '—' },
            {
              key: 'actions',
              header: t('إجراءات', 'Actions'),
              render: (row) => (
                <ActionMenu label={t('المزيد', 'More')}>
                  <ActionMenuItem onClick={() => onOpenProfile(row.id)}>{t('فتح ملف العميل', 'Open customer profile')}</ActionMenuItem>
                  {can('customers.update') ? (
                    <ActionMenuItem
                      onClick={() => {
                        setEditing(row);
                        setForm({
                          fullName: row.fullName,
                          phone: row.phone,
                          extraPhone: '',
                          source: row.source || '',
                          campaignId: row.campaignId || '',
                          email: row.email || '',
                          customerType: row.customerType || '',
                          notes: row.notes || '',
                          assignedUserId: row.assignedUserId || '',
                        });
                        setOpen(true);
                      }}
                    >
                      {t('تعديل بيانات العميل', 'Edit customer')}
                    </ActionMenuItem>
                  ) : null}
                  {can('customers.archive') ? (
                    <ActionMenuItem
                      danger
                      onClick={() =>
                        void archiveCustomer(row.id)
                          .then(() => {
                            onToast(t('تمت الأرشفة', 'Archived'));
                            void load();
                          })
                          .catch((err: Error) => onToast(err.message))
                      }
                    >
                      {t('أرشفة العميل', 'Archive customer')}
                    </ActionMenuItem>
                  ) : null}
                </ActionMenu>
              ),
            },
          ]}
        />
      </ListState>
      <Pager total={total} limit={limit} offset={offset} onOffset={setOffset} t={t} />

      <Drawer
        open={open}
        onClose={closeForm}
        wide
        title={editing ? t('تعديل العميل', 'Edit customer') : t('إضافة عميل جديد', 'Add new customer')}
        description={t('التصنيف ودورة الحياة حقلان منفصلان. الحملة مطلوبة فقط عند اختيار مصدر إعلاني.', 'Classification and lifecycle are separate. A campaign is required only for advertising sources.')}
        closeLabel={t('إغلاق', 'Close')}
        footer={
          <>
            <Button variant="outline" onClick={closeForm}>
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button disabled={busy} onClick={() => void submit()}>
              {busy ? t('جاري الحفظ...', 'Saving...') : t('حفظ', 'Save')}
            </Button>
          </>
        }
      >
        <FieldErrorsProvider errors={errors}>
          <div className="flex flex-col gap-5">
            <FormSection title={t('أولاً: بيانات العميل', '1. Customer information')}>
          <div className="grid gap-4 md:grid-cols-2">
            <TextField name="fullName" required label={t('الاسم الكامل', 'Full name')} value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} />
            <PhoneField name="phone" required label={t('رقم الهاتف الأساسي', 'Primary phone')} value={form.phone} onChange={(value) => setForm({ ...form, phone: value })} />
            <PhoneField name="extraPhone" label={t('هاتف إضافي', 'Additional phone')} value={form.extraPhone} onChange={(value) => setForm({ ...form, extraPhone: value })} />
            <TextField name="email" type="email" dir="ltr" label={t('البريد الإلكتروني', 'Email')} hint={optional} value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
            <ComboboxField
              name="customerType"
              label={t('تصنيف العميل', 'Customer classification')}
              optionalLabel={optional}
              value={form.customerType}
              onChange={(value) => setForm({ ...form, customerType: value })}
              options={types}
              placeholder={t('اختر التصنيف', 'Select classification')}
              searchPlaceholder={t('بحث', 'Search')}
              emptyText={t('لا نتائج', 'No matches')}
            />
          </div>
            </FormSection>
            <FormSection title={t('ثانياً: مصدر الوصول', '2. Acquisition source')}>
          <div className="grid gap-4 md:grid-cols-2">
            <ComboboxField
              name="source"
              label={t('مصدر الوصول', 'Acquisition source')}
              optionalLabel={optional}
              value={form.source}
              onChange={(value) => setForm({ ...form, source: value, campaignId: value === 'campaign' ? form.campaignId : '' })}
              options={sources}
              placeholder={t('اختر المصدر', 'Select source')}
              searchPlaceholder={t('بحث', 'Search')}
              emptyText={t('لا نتائج', 'No matches')}
            />
            {form.source === 'campaign' ? (
              <div className="md:col-span-2">
                <ComboboxField
                  name="campaignId"
                  required
                  label={t('الحملة الإعلانية', 'Advertising campaign')}
                  value={form.campaignId}
                  onChange={(value) => setForm({ ...form, campaignId: value })}
                  options={campaigns.map((item) => ({
                    value: item.id,
                    label: `${item.name} · ${item.platform || t('بدون منصة', 'No platform')}`,
                    hint: `${campaignStatusLabel(item.status, lang)}${item.starts_on ? ` · ${item.starts_on}` : ''}${item.ends_on ? ` → ${item.ends_on}` : ''}`,
                  }))}
                  placeholder={t('ابحث باسم الحملة أو المنصة', 'Search by campaign name or platform')}
                  searchPlaceholder={t('بحث', 'Search')}
                  emptyText={t('لا حملات مطابقة', 'No matching campaigns')}
                  onSearch={searchCampaigns}
                />
                {can('advertising.manage') ? (
                  <Button className="mt-2" size="sm" variant="outline" onClick={() => setInlineCampaign(true)}>
                    {t('إنشاء حملة إعلانية', 'Create advertising campaign')}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
            </FormSection>
            <FormSection title={t('ثالثاً: إدارة العلاقة', '3. Relationship management')}>
          <div className="grid gap-4 md:grid-cols-2">
            {can('leads.update') ? (
              <AssigneeField
                name="assignedUserId"
                label={t('موظف المبيعات المسؤول', 'Assigned sales employee')}
                value={form.assignedUserId}
                onChange={(value) => setForm({ ...form, assignedUserId: value })}
                assignees={assignees}
                lang={lang}
              />
            ) : null}
            <div className="md:col-span-2">
              <TextAreaField name="notes" rows={3} label={t('ملاحظات', 'Notes')} hint={optional} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
            </div>
          </div>
            </FormSection>
            {dupHint ? <p className="md:col-span-2 font-body text-body-sm text-warning">{dupHint}</p> : null}
            {ackDup ? (
              <label className="md:col-span-2 flex items-center gap-2 font-body text-body-sm">
                <input type="checkbox" checked={ackDup} onChange={(event) => setAckDup(event.target.checked)} />
                {t('تأكيد الحفظ مع وجود تطابق', 'Acknowledge possible duplicate')}
              </label>
            ) : null}
          </div>
        </FieldErrorsProvider>
      </Drawer>

      <Drawer
        open={inlineCampaign}
        onClose={() => setInlineCampaign(false)}
        title={t('إنشاء حملة إعلانية', 'Create advertising campaign')}
        closeLabel={t('إغلاق', 'Close')}
        footer={
          <>
            <Button variant="outline" onClick={() => setInlineCampaign(false)}>
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button
              onClick={() =>
                void createCampaign({ name: campaignName, status: 'active' })
                  .then((created) => {
                    setCampaigns((current) => [created, ...current]);
                    setForm((current) => ({ ...current, campaignId: created.id, source: 'campaign' }));
                    setInlineCampaign(false);
                    setCampaignName('');
                    onToast(t('تم إنشاء الحملة', 'Campaign created'));
                  })
                  .catch((err: Error) => onToast(err.message))
              }
            >
              {t('حفظ الحملة', 'Save campaign')}
            </Button>
          </>
        }
      >
        <TextField required label={t('اسم الحملة', 'Campaign name')} value={campaignName} onChange={(event) => setCampaignName(event.target.value)} />
        <p className="mt-2 font-body text-body-sm text-on-surface-variant">
          {t('ستبقى بيانات العميل الحالية كما هي بعد إنشاء الحملة.', 'The current customer form stays open after the campaign is created.')}
        </p>
      </Drawer>
    </Stack>
  );
}
