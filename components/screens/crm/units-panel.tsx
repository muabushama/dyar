'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { isAccessDenied } from '@/lib/dyar-api';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
import { z } from 'zod';
import {
  ActionMenu,
  ActionMenuItem,
  Button,
  ComboboxField,
  DataTable,
  Drawer,
  FieldErrorsProvider,
  NumberField,
  Stack,
  Surface,
  TextAreaField,
  TextField,
  validateForm,
} from '@/components/ui';
import {
  archiveUnit,
  createUnit,
  getCrmAnalytics,
  listCustomers,
  listUnits,
  patchUnit,
  type CrmCustomer,
  type CrmLookup,
  type CrmUnit,
} from '@/lib/crm-api';
import { peekPage } from '@/lib/crm-cache';
import { RESOURCE_FAMILIES } from '@/lib/sync/registry';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import { optionalPositiveDecimal, optionalText, requiredText } from '@/lib/form-schema';
import type { Lang } from '@/lib/dyar-types';
import {
  CrmIcon,
  FinishingBadge,
  FormSection,
  MetricCard,
  MetricSkeleton,
  PageIntro,
  confirmDiscard,
  formatArea,
  formatPercent,
  later,
  ListState,
  Pager,
  lookupCombobox,
  lookupLabel,
  tFor,
  type Translate,
} from './crm-ui';

function unitSchema(t: Translate) {
  return z.object({
    customerId: requiredText(t('العميل مطلوب', 'Customer is required')),
    address: requiredText(t('العنوان مطلوب', 'Address is required')),
    unitType: requiredText(t('نوع الوحدة مطلوب', 'Unit type is required')),
    areaName: optionalText,
    areaM2: optionalPositiveDecimal(t('أدخل مساحة موجبة', 'Enter a positive area')),
    finishingStatus: optionalText,
    requestedWork: optionalText,
    surveyNotes: optionalText,
  });
}

const emptyForm = {
  customerId: '',
  address: '',
  unitType: '',
  areaName: '',
  areaM2: '',
  finishingStatus: '',
  requestedWork: '',
  surveyNotes: '',
};

export function UnitsPanel({
  lang,
  q,
  visible = true,
  can,
  lookups,
  onToast,
  presetCustomerId,
}: {
  lang: Lang;
  q: string;
  visible?: boolean;
  can: (code: string) => boolean;
  lookups: CrmLookup[];
  onToast: (msg: string) => void;
  presetCustomerId?: string;
}) {
  const t = tFor(lang);
  const optional = t('اختياري', 'Optional');
  const [search, setSearch] = useState(q);
  const [committedSearch, setCommittedSearch] = useState(q);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const initialUnits = peekPage<CrmUnit>('/api/crm/units', { q, limit: 25, offset: 0 });
  const [loading, setLoading] = useState(!initialUnits);
  const [rows, setRows] = useState<CrmUnit[]>(initialUnits?.value.items ?? []);
  const [total, setTotal] = useState(initialUnits?.value.total ?? 0);
  const [customers, setCustomers] = useState<CrmCustomer[]>([]);
  const [form, setForm] = useState({ ...emptyForm, customerId: presetCustomerId || '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<CrmUnit | null>(null);
  const [open, setOpen] = useState(Boolean(presetCustomerId));
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<CrmUnit | null>(null);
  const [filters, setFilters] = useState({ unitType: '', location: '', finishingStatus: '' });
  const [metrics, setMetrics] = useState<{
    total: number;
    types: Array<{ unitType: string; count: number }>;
    core: number | null;
  } | null>(null);
  const limit = 25;
  const types = lookupCombobox(lookups, 'unit_type', lang);
  const finishing = lookupCombobox(lookups, 'finishing_condition', lang);
  const dirty = JSON.stringify(form) !== JSON.stringify({ ...emptyForm, customerId: presetCustomerId || '' });

  const [queryKey, setQueryKey] = useState(q);
  if (queryKey !== q) {
    setQueryKey(q);
    setSearch(q);
    setCommittedSearch(q);
    setOffset(0);
  }

  const loadGen = useRef(0);
  const load = useCallback(async (fresh = false) => {
    const gen = ++loadGen.current;
    const epoch = getSyncEpoch();
    const params = {
      q: committedSearch,
      limit,
      offset,
      unitType: filters.unitType || undefined,
      location: filters.location || undefined,
      finishingStatus: filters.finishingStatus || undefined,
    };
    const cached = fresh ? undefined : peekPage<CrmUnit>('/api/crm/units', params);
    if (cached) {
      setRows(cached.value.items);
      setTotal(cached.value.total);
      setLoading(false);
    }
    setError(null);
    try {
      const page = await listUnits(
        {
          q: committedSearch,
          limit,
          offset,
          unitType: filters.unitType || undefined,
          location: filters.location || undefined,
          finishingStatus: filters.finishingStatus || undefined,
        },
        fresh ? { skipCache: true } : {}
      );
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
  }, [committedSearch, filters.finishingStatus, filters.location, filters.unitType, offset, t]);

  const loadMetrics = useCallback(async () => {
    if (!can('crm.analytics.read')) {
      setMetrics(null);
      return;
    }
    try {
      const today = new Date().toISOString().slice(0, 10);
      const analytics = await getCrmAnalytics({ from: `${today.slice(0, 4)}-01-01`, to: today, grain: 'year' });
      const typesDist = (analytics.unitTypeDistribution as Array<{ unitType: string; count: number }>) || [];
      const finishingDist = (analytics.finishingDistribution as Array<{ finishing: string | null; count: number }>) || [];
      const core = finishingDist.find((item) => item.finishing === 'core')?.count ?? null;
      const unfiltered = await listUnits({ limit: 1 });
      setMetrics({ total: unfiltered.total, types: typesDist, core });
    } catch {
      setMetrics({ total: 0, types: [], core: null });
    }
  }, [can]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setCommittedSearch(search);
      setOffset(0);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (!visible) return;
    return later(() => void loadRef.current());
  }, [visible, committedSearch, offset, filters.finishingStatus, filters.location, filters.unitType]);

  useResourceSync([RESOURCE_FAMILIES.units], {
    visible,
    dirty: dirty && open,
    onInvalidate: ({ fresh }) => void load(fresh),
    onConflict: () => onToast(t('تم تحديث السجل من موظف آخر. احفظ مسودتك قبل إعادة التحميل.', 'Another employee updated this record. Keep your draft, then reload to inspect the latest version.')),
  });
  useEffect(() => {
    if (!visible) return;
    return later(() => void loadMetrics());
  }, [loadMetrics, visible]);

  const searchCustomers = (query: string) => {
    void listCustomers({ q: query, limit: 25 })
      .then((page) => setCustomers(page.items))
      .catch(() => setCustomers([]));
  };

  useEffect(() => {
    if (!visible) return;
    return later(() => searchCustomers(''));
  }, [visible]);

  const close = () => {
    if (!confirmDiscard(dirty && open, t)) return;
    setOpen(false);
    setEditing(null);
    setForm({ ...emptyForm, customerId: presetCustomerId || '' });
  };

  const submit = async () => {
    const parsed = validateForm(editing ? unitSchema(t).omit({ customerId: true }) : unitSchema(t), form);
    if (parsed.errors) {
      setErrors(parsed.errors);
      return;
    }
    setBusy(true);
    try {
      if (editing) await patchUnit(editing.id, parsed.data);
      else await createUnit(parsed.data);
      onToast(editing ? t('تم تحديث الوحدة', 'Unit updated') : t('تم حفظ الوحدة', 'Unit saved'));
      close();
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('تعذر الحفظ', 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack>
      <PageIntro
        title={t('الوحدات العقارية', 'Property units')}
        count={`${total} ${t('وحدة', 'units')}`}
        description={t('دليل الوحدات السكنية والتجارية والإدارية، المساحات، حالة التشطيب الحالية، والطلبات المرتبطة.', 'Directory of residential, commercial, and administrative units, areas, finishing status, and related customer requests.')}
        actions={
          can('customers.update') ? (
            <Button
              onClick={() => {
                setEditing(null);
                setForm({ ...emptyForm, customerId: presetCustomerId || '' });
                setOpen(true);
              }}
            >
              <CrmIcon name="add_home_work" />
              {t('إضافة وحدة عقارية', 'Add property unit')}
            </Button>
          ) : null
        }
      />
      {detail ? (
        <Surface>
          <div className="flex flex-wrap items-center gap-2 font-body text-body-sm text-on-surface-variant">
            <button type="button" className="text-primary" onClick={() => setDetail(null)}>
              {t('الوحدات', 'Units')}
            </button>
            <span>/</span>
            <span>{detail.customer_code || t('وحدة', 'Unit')}</span>
          </div>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-headline text-[24px] font-bold text-on-surface">{detail.address}</h2>
              <p className="mt-1 font-body text-body-sm text-on-surface-variant">
                {lookupLabel(lookups, 'unit_type', detail.unit_type, lang)} · {detail.customer_code || '—'}
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={() => setDetail(null)}>
              {t('العودة', 'Back')}
            </Button>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <p className="font-body text-body-sm">{t('المنطقة', 'Location')}: {detail.area_name || '—'}</p>
            <p className="font-body text-body-sm">{t('العميل', 'Customer')}: {detail.customer_name || detail.customer_code || '—'}</p>
            <p className="font-body text-body-sm">{t('المساحة', 'Area')}: {formatArea(detail.area_m2, lang)}</p>
            <p className="font-body text-body-sm">{t('التشطيب', 'Finishing')}: {lookupLabel(lookups, 'finishing_condition', detail.finishing_status, lang)}</p>
            <p className="font-body text-body-sm">{t('الأعمال المطلوبة', 'Requested work')}: {detail.requested_work || '—'}</p>
            <p className="font-body text-body-sm md:col-span-2">{t('ملاحظات المعاينة', 'Survey notes')}: {detail.survey_notes || '—'}</p>
          </div>
        </Surface>
      ) : (
      <>
      {loading && !metrics ? (
        <MetricSkeleton count={5} />
      ) : (
        (() => {
          const typesDist = metrics?.types || [];
          const totalUnits = metrics?.total ?? total;
          const countFor = (codes: string[]) =>
            typesDist
              .filter((item) => codes.some((code) => (item.unitType || '').toLowerCase().includes(code)))
              .reduce((sum, item) => sum + item.count, 0);
          const villas = countFor(['villa', 'town']);
          const apartments = countFor(['apartment', 'duplex', 'flat', 'شقة']);
          const offices = countFor(['office', 'commercial', 'hq', 'admin', 'مقر']);
          const pct = (n: number) => (totalUnits ? formatPercent(n / totalUnits) : undefined);
          return (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <MetricCard label={t('إجمالي الوحدات المسجلة', 'Registered units')} value={String(totalUnits)} icon="home_work" />
          <MetricCard
            label={t('فيلات وتاون هاوس', 'Villas and townhouses')}
            value={String(villas)}
            icon="villa"
            subvalue={pct(villas)}
          />
          <MetricCard
            label={t('شقق سكنية ودوبلكس', 'Apartments and duplexes')}
            value={String(apartments)}
            icon="apartment"
            iconTone="info"
            subvalue={pct(apartments)}
          />
          <MetricCard
            label={t('مقرات إدارية وتجارية', 'Offices and commercial')}
            value={String(offices)}
            icon="business"
            iconTone="success"
            subvalue={pct(offices)}
          />
          <MetricCard
            label={t('وحدات على الطوب الأحمر', 'Core / red-brick units')}
            value={metrics?.core == null ? '—' : String(metrics.core)}
            tone="danger"
            icon="foundation"
            iconTone="warning"
            subvalue={t('أولوية تشطيب', 'Finishing priority')}
          />
        </div>
          );
        })()
      )}
      <div className="crm-toolbar">
        <div className="crm-toolbar-row">
          <div className="crm-search">
            <CrmIcon name="search" />
            <TextField
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
              }}
              placeholder={t('ابحث بكود الوحدة، اسم العميل، أو المنطقة', 'Search by unit code, customer name, or location')}
              aria-label={t('بحث', 'Search')}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
          <ComboboxField
            value={filters.unitType}
            onChange={(value) => {
              setFilters({ ...filters, unitType: value });
              setOffset(0);
            }}
            options={types}
            placeholder={t('كل أنواع الوحدات', 'All unit types')}
            searchPlaceholder={t('بحث', 'Search')}
            emptyText={t('لا نتائج', 'No matches')}
          />
          <TextField
            value={filters.location}
            onChange={(event) => {
              setFilters({ ...filters, location: event.target.value });
              setOffset(0);
            }}
            placeholder={t('كل المناطق', 'All locations')}
            aria-label={t('المنطقة', 'Location')}
          />
          <ComboboxField
            value={filters.finishingStatus}
            onChange={(value) => {
              setFilters({ ...filters, finishingStatus: value });
              setOffset(0);
            }}
            options={finishing}
            placeholder={t('كل حالات التشطيب', 'All finishing conditions')}
            searchPlaceholder={t('بحث', 'Search')}
            emptyText={t('لا نتائج', 'No matches')}
          />
          </div>
        </div>
      </div>
      <ListState loading={loading} error={error} empty={!rows.length} emptyText={t('لا وحدات', 'No units')} onRetry={() => void load()} retryLabel={t('إعادة المحاولة', 'Retry')}>
        <DataTable
          empty={t('لا وحدات', 'No units')}
          rowKey={(row) => row.id}
          rows={rows}
          columns={[
            {
              key: 'id',
              header: t('معرف الوحدة', 'Unit id'),
              render: (row) => (
                <button type="button" className="font-mono text-body-sm font-semibold text-primary" dir="ltr" onClick={() => setDetail(row)}>
                  {row.customer_code ? `${row.customer_code}-${row.id.slice(0, 4).toUpperCase()}` : row.id.slice(0, 8).toUpperCase()}
                </button>
              ),
            },
            { key: 'customer_name', header: t('العميل المالك', 'Owner customer'), render: (row) => row.customer_name || row.customer_code || '—' },
            { key: 'unit_type', header: t('نوع الوحدة', 'Unit type'), render: (row) => lookupLabel(lookups, 'unit_type', row.unit_type, lang) },
            {
              key: 'address',
              header: t('المنطقة والعنوان', 'Location and address'),
              render: (row) => (
                <button type="button" className="text-start" onClick={() => setDetail(row)}>
                  <span className="block font-label text-label-md">{row.area_name || t('غير محدد', 'Unspecified')}</span>
                  <span className="font-body text-body-sm text-on-surface-variant">{row.address}</span>
                </button>
              ),
            },
            { key: 'area_m2', header: t('المساحة', 'Area'), render: (row) => formatArea(row.area_m2, lang) },
            {
              key: 'finishing_status',
              header: t('حالة التشطيب الحالية', 'Current finishing'),
              render: (row) => (
                <FinishingBadge
                  code={row.finishing_status}
                  label={lookupLabel(lookups, 'finishing_condition', row.finishing_status, lang)}
                />
              ),
            },
            {
              key: 'related',
              header: t('الطلبات والمشاريع', 'Customer requests and projects'),
              render: (row) =>
                `${Number(row.lead_count || 0)} ${t('طلبات', 'requests')} • ${Number(row.project_count || 0)} ${t('مشاريع', 'projects')}`,
            },
            {
              key: 'actions',
              header: t('إجراءات', 'Actions'),
              render: (row) => (
                <ActionMenu label={t('المزيد', 'More')}>
                  <ActionMenuItem onClick={() => setDetail(row)}>{t('عرض الوحدة', 'Open unit')}</ActionMenuItem>
                  {can('customers.update') ? (
                    <ActionMenuItem
                      onClick={() => {
                        setEditing(row);
                        setForm({
                          customerId: row.customer_id,
                          address: row.address,
                          unitType: row.unit_type,
                          areaName: row.area_name || '',
                          areaM2: row.area_m2 || '',
                          finishingStatus: row.finishing_status || '',
                          requestedWork: row.requested_work || '',
                          surveyNotes: row.survey_notes || '',
                        });
                        setOpen(true);
                      }}
                    >
                      {t('تعديل الوحدة', 'Edit unit')}
                    </ActionMenuItem>
                  ) : null}
                  {can('customers.update') ? (
                    <ActionMenuItem
                      danger
                      onClick={() =>
                        void archiveUnit(row.id)
                          .then(() => {
                            onToast(t('تمت الأرشفة', 'Archived'));
                            void load();
                          })
                          .catch((err: Error) => onToast(err.message))
                      }
                    >
                      {t('أرشفة الوحدة', 'Archive unit')}
                    </ActionMenuItem>
                  ) : null}
                </ActionMenu>
              ),
            },
          ]}
        />
      </ListState>
      <Pager total={total} limit={limit} offset={offset} onOffset={setOffset} t={t} />
      </>
      )}

      <Drawer
        open={open}
        onClose={close}
        wide
        icon={<CrmIcon name="add_home_work" />}
        title={editing ? t('تعديل الوحدة', 'Edit unit') : t('إضافة وحدة عقارية', 'Add property unit')}
        closeLabel={t('إغلاق', 'Close')}
        footer={
          <>
            <Button variant="outline" onClick={close}>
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
            <FormSection title={t('بيانات الوحدة', 'Unit details')}>
          <div className="grid gap-4 md:grid-cols-2">
            {!editing ? (
              <ComboboxField
                name="customerId"
                required
                label={t('العميل', 'Customer')}
                value={form.customerId}
                onChange={(value) => setForm({ ...form, customerId: value })}
                options={customers.map((item) => ({ value: item.id, label: `${item.code} — ${item.fullName}`, hint: item.phone }))}
                placeholder={t('ابحث عن العميل', 'Search for a customer')}
                searchPlaceholder={t('بحث', 'Search')}
                emptyText={t('لا نتائج', 'No matches')}
                onSearch={searchCustomers}
              />
            ) : null}
            <TextField name="address" required label={t('العنوان', 'Address')} value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} />
            {types.length ? (
              <ComboboxField
                name="unitType"
                required
                label={t('نوع الوحدة', 'Unit type')}
                value={form.unitType}
                onChange={(value) => setForm({ ...form, unitType: value })}
                options={types}
                placeholder={t('اختر النوع', 'Select type')}
                searchPlaceholder={t('بحث', 'Search')}
                emptyText={t('لا نتائج', 'No matches')}
              />
            ) : (
              <TextField name="unitType" required label={t('نوع الوحدة', 'Unit type')} value={form.unitType} onChange={(event) => setForm({ ...form, unitType: event.target.value })} />
            )}
            <TextField name="areaName" label={t('المنطقة', 'Location')} hint={optional} value={form.areaName} onChange={(event) => setForm({ ...form, areaName: event.target.value })} />
            <NumberField name="areaM2" label={t('المساحة م²', 'Area m²')} optionalLabel={optional} value={form.areaM2} onChange={(value) => setForm({ ...form, areaM2: value })} />
            {finishing.length ? (
              <ComboboxField
                name="finishingStatus"
                label={t('حالة التشطيب', 'Finishing status')}
                optionalLabel={optional}
                value={form.finishingStatus}
                onChange={(value) => setForm({ ...form, finishingStatus: value })}
                options={finishing}
                placeholder={t('اختر حالة التشطيب', 'Select finishing condition')}
                searchPlaceholder={t('بحث', 'Search')}
                emptyText={t('لا نتائج', 'No matches')}
              />
            ) : (
              <TextField name="finishingStatus" label={t('حالة التشطيب', 'Finishing status')} hint={optional} value={form.finishingStatus} onChange={(event) => setForm({ ...form, finishingStatus: event.target.value })} />
            )}
            <div className="md:col-span-2">
              <TextAreaField name="requestedWork" rows={2} label={t('الأعمال المطلوبة', 'Requested work')} hint={optional} value={form.requestedWork} onChange={(event) => setForm({ ...form, requestedWork: event.target.value })} />
            </div>
            <div className="md:col-span-2">
              <TextAreaField name="surveyNotes" rows={3} label={t('ملاحظات المعاينة', 'Survey notes')} hint={optional} value={form.surveyNotes} onChange={(event) => setForm({ ...form, surveyNotes: event.target.value })} />
            </div>
          </div>
            </FormSection>
          </div>
        </FieldErrorsProvider>
      </Drawer>
    </Stack>
  );
}
