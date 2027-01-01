'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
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
import { peekPage } from '@/lib/crm-cache';
import { RESOURCE_FAMILIES } from '@/lib/sync/registry';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import { DyarApiError, downloadCsv, isAccessDenied } from '@/lib/dyar-api';
import { toQuery } from '@/lib/module-api';
import { optionalText, optionalUuid, requiredText } from '@/lib/form-schema';
import type { Lang } from '@/lib/dyar-types';
import {
  AssigneeField,
  ClassificationPill,
  CrmIcon,
  FilterChip,
  FormSection,
  LifecycleBadge,
  PageIntro,
  confirmDiscard,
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
  visible = true,
  can,
  lookups,
  assignees,
  assigneesLoading,
  assigneesError,
  onToast,
  onOpenProfile,
  onQuery,
  onStartIntake,
}: {
  lang: Lang;
  q: string;
  visible?: boolean;
  can: (code: string) => boolean;
  lookups: CrmLookup[];
  assignees: CrmAssignee[];
  assigneesLoading?: boolean;
  assigneesError?: string | null;
  onToast: (msg: string) => void;
  onOpenProfile: (id: string) => void;
  onQuery?: (value: string) => void;
  onStartIntake?: () => void;
}) {
  const t = tFor(lang);
  const optional = t('اختياري', 'Optional');
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const initialPage = peekPage<CrmCustomer>('/api/crm/customers', { q, limit: 25, offset: 0, status: '', customerType: '', source: '', campaignId: '', assignedUserId: '', sort: 'created_at', dir: 'desc' });
  const [loading, setLoading] = useState(!initialPage);
  const [rows, setRows] = useState<CrmCustomer[]>(initialPage?.value.items ?? []);
  const [total, setTotal] = useState(initialPage?.value.total ?? 0);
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
  const [searchDraft, setSearchDraft] = useState(q);
  if (queryKey !== q) {
    setQueryKey(q);
    setOffset(0);
    if (searchDraft !== q) setSearchDraft(q);
  }

  const loadGen = useRef(0);
  const load = useCallback(async (fresh = false) => {
    const gen = ++loadGen.current;
    const epoch = getSyncEpoch();
    const cached = fresh ? undefined : peekPage<CrmCustomer>('/api/crm/customers', { q, limit, offset, ...filters });
    if (cached) {
      setRows(cached.value.items);
      setTotal(cached.value.total);
      setLoading(false);
    }
    setError(null);
    try {
      const page = await listCustomers({ q, limit, offset, ...filters }, fresh ? { skipCache: true } : {});
      if (gen !== loadGen.current || epoch !== getSyncEpoch()) return;
      setRows(page.items);
      setTotal(page.total);
    } catch (err) {
      if (gen !== loadGen.current || epoch !== getSyncEpoch()) return;
      if (isAccessDenied(err)) {
        setRows([]);
        setTotal(0);
      }
      setError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
    } finally {
      if (gen === loadGen.current && epoch === getSyncEpoch()) setLoading(false);
    }
  }, [filters, offset, q, t]);

  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (!visible) return;
    return later(() => void loadRef.current());
  }, [visible, q, offset, filters]);

  useEffect(() => {
    if (searchDraft === q) return;
    const timer = window.setTimeout(() => onQuery?.(searchDraft), 300);
    return () => window.clearTimeout(timer);
  }, [searchDraft, q, onQuery]);

  useResourceSync([RESOURCE_FAMILIES.customers], {
    visible,
    dirty: dirty && open,
    onInvalidate: ({ fresh }) => void load(fresh),
    onConflict: () => onToast(t('تم تحديث السجل من موظف آخر. احفظ مسودتك قبل إعادة التحميل.', 'Another employee updated this record. Keep your draft, then reload to inspect the latest version.')),
  });

  const searchCampaigns = useCallback(
    (query: string) => {
      if (!can('advertising.read')) return;
      void listCampaigns({ q: query, limit: 25 })
        .then((page) => setCampaigns(page.items))
        .catch(() => setCampaigns([]));
    },
    [can]
  );

  useEffect(() => {
    if (!visible) return;
    return later(() => searchCampaigns(''));
  }, [searchCampaigns, visible]);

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
                <CrmIcon name="download" />
                {t('تصدير البيانات', 'Export data')}
              </Button>
            ) : null}
            {can('customers.create') ? (
              <Button
                onClick={() => {
                  if (onStartIntake) {
                    onStartIntake();
                    return;
                  }
                  setEditing(null);
                  setForm(emptyForm);
                  setOpen(true);
                }}
              >
                <CrmIcon name="person_add" />
                {t('إضافة عميل جديد', 'Add new customer')}
              </Button>
            ) : null}
          </Cluster>
        }
      />
      <div className="crm-toolbar">
        <div className="crm-toolbar-row">
          <div className="crm-search">
            <CrmIcon name="search" />
            <TextField
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              placeholder={t('ابحث باسم العميل، الكود، أو رقم الهاتف', 'Search by name, code, or phone')}
              aria-label={t('بحث', 'Search')}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {filters.status ? (
              <FilterChip
                label={`${t('الحالة', 'Status')}: ${filters.status === 'potential' ? t('محتمل', 'Potential') : filters.status === 'actual' ? t('فعلي', 'Actual') : t('غير محوّل', 'Not converted')}`}
                active
                onClear={() => { setFilters({ ...filters, status: '' }); setOffset(0); }}
              />
            ) : null}
            {filters.source ? (
              <FilterChip
                label={`${t('المصدر', 'Source')}: ${lookupLabel(lookups, 'acquisition_source', filters.source, lang)}`}
                active
                onClear={() => { setFilters({ ...filters, source: '' }); setOffset(0); }}
              />
            ) : null}
            {filters.customerType ? (
              <FilterChip
                label={`${t('التصنيف', 'Type')}: ${lookupLabel(lookups, 'customer_classification', filters.customerType, lang)}`}
                active
                onClear={() => { setFilters({ ...filters, customerType: '' }); setOffset(0); }}
              />
            ) : null}
            {filters.campaignId ? (
              <FilterChip
                label={`${t('الحملة', 'Campaign')}: ${campaigns.find((item) => item.id === filters.campaignId)?.name || ''}`}
                active
                onClear={() => { setFilters({ ...filters, campaignId: '' }); setOffset(0); }}
              />
            ) : null}
            {filters.assignedUserId ? (
              <FilterChip
                label={`${t('المسؤول', 'Owner')}: ${(lang === 'ar' ? assignees.find((item) => item.id === filters.assignedUserId)?.arName : assignees.find((item) => item.id === filters.assignedUserId)?.enName) || ''}`}
                active
                onClear={() => { setFilters({ ...filters, assignedUserId: '' }); setOffset(0); }}
              />
            ) : null}
            <FilterChip label={t('الكل', 'All')} active={!filters.status} onClick={() => { setFilters({ ...filters, status: '' }); setOffset(0); }} />
            <FilterChip label={t('محتمل', 'Potential')} active={filters.status === 'potential'} onClick={() => { setFilters({ ...filters, status: 'potential' }); setOffset(0); }} />
            <FilterChip label={t('فعلي', 'Actual')} active={filters.status === 'actual'} onClick={() => { setFilters({ ...filters, status: 'actual' }); setOffset(0); }} />
            <Button
              size="sm"
              variant={filtersOpen ? 'primary' : 'outline'}
              className={filtersOpen || [filters.customerType, filters.source, filters.campaignId, filters.assignedUserId].some(Boolean) ? 'border-primary bg-primary-container text-on-primary-container' : ''}
              onClick={() => setFiltersOpen((current) => !current)}
            >
              <CrmIcon name="tune" />
              {t('تصفية متقدمة', 'Advanced filters')}
              {(() => {
                const n = [filters.customerType, filters.source, filters.campaignId, filters.assignedUserId, filters.status].filter(Boolean).length;
                return n ? ` (${n})` : '';
              })()}
            </Button>
          </div>
        </div>
        {filtersOpen ? (
      <div className="grid grid-cols-1 gap-3 border-t border-outline-variant pt-4 sm:grid-cols-2 lg:grid-cols-4">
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
          loading={assigneesLoading}
          error={assigneesError}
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
      </div>
        ) : null}
      </div>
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
            {
              key: 'customerType',
              header: t('التصنيف', 'Classification'),
              render: (row) => (
                <ClassificationPill emphasis={Boolean(row.customerType && /vip|investor|مستثمر/i.test(row.customerType))}>
                  {lookupLabel(lookups, 'customer_classification', row.customerType, lang)}
                </ClassificationPill>
              ),
            },
            {
              key: 'status',
              header: t('الحالة', 'Status'),
              render: (row) => <LifecycleBadge status={row.status} lang={lang} />,
            },
            {
              key: 'source',
              header: t('مصدر الوصول والحملة', 'Source and campaign'),
              render: (row) => (
                <span className="flex flex-col">
                  <span>{lookupLabel(lookups, 'acquisition_source', row.source, lang)}</span>
                  {row.campaignName ? <span className="font-body text-body-sm text-on-surface-variant">{row.campaignName}</span> : null}
                </span>
              ),
            },
            {
              key: 'assigned',
              header: t('المسؤول', 'Owner'),
              render: (row) => (lang === 'ar' ? row.assignedArName : row.assignedEnName) || '—',
            },
            {
              key: 'related',
              header: t('الوحدات / الطلبات', 'Units / customer requests'),
              render: (row) =>
                `${row.unitCount ?? 0} ${t('وحدة', 'units')} • ${row.leadCount ?? 0} ${t('طلبات', 'requests')}`,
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
        icon={<CrmIcon name="person_add" />}
        title={editing ? t('تعديل العميل', 'Edit customer') : t('إضافة عميل جديد', 'Add new customer')}
        description={t('التصنيف ودورة الحياة حقلان منفصلان. الحملة مطلوبة فقط عند اختيار مصدر إعلاني.', 'Classification and lifecycle are separate. A campaign is required only for advertising sources.')}
        closeLabel={t('إغلاق', 'Close')}
        footerHint={t('سيتم إنشاء سجل العميل وربطه بالحملة المحددة مباشرة عند اختيار مصدر إعلاني.', 'The customer record is created and linked to the selected campaign when an advertising source is chosen.')}
        footer={
          <>
            <Button variant="outline" onClick={closeForm}>
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button disabled={busy} onClick={() => void submit()}>
              <CrmIcon name="check" />
              {busy ? t('جاري الحفظ...', 'Saving...') : t('حفظ العميل', 'Save customer')}
            </Button>
          </>
        }
      >
        <FieldErrorsProvider errors={errors}>
          <div className="flex flex-col gap-6">
            <FormSection
              title={t('أولاً: بيانات العميل', '1. Customer information')}
              meta={t('الحقول المميزة بـ * مطلوبة', 'Fields marked * are required')}
            >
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
            <FormSection
              title={t('ثانياً: مصدر الوصول', '2. Acquisition source')}
              meta={form.source === 'campaign' ? t('الحملة إلزامية', 'Campaign required') : undefined}
            >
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
              <div className="md:col-span-2 rounded-md border-2 border-primary bg-surface-subtle p-4">
                <p className="mb-2 font-caption text-[12px] text-on-surface-variant">
                  {t('حقل إلزامي عند اختيار مصدر إعلاني', 'Required when an advertising source is selected')}
                </p>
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
                    hint: `${lookupLabel(lookups, 'campaign_platform', item.platform, lang)}${item.starts_on ? ` · ${item.starts_on}` : ''}${item.ends_on ? ` → ${item.ends_on}` : ''}`,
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
                loading={assigneesLoading}
                error={assigneesError}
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
