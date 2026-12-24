'use client';

import { useCallback, useEffect, useState } from 'react';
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
  listCustomers,
  listUnits,
  patchUnit,
  type CrmCustomer,
  type CrmLookup,
  type CrmUnit,
} from '@/lib/crm-api';
import { optionalPositiveDecimal, optionalText, requiredText } from '@/lib/form-schema';
import type { Lang } from '@/lib/dyar-types';
import { PageIntro, confirmDiscard, later, ListState, Pager, lookupCombobox, lookupLabel, tFor, type Translate } from './crm-ui';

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
  can,
  lookups,
  onToast,
  presetCustomerId,
}: {
  lang: Lang;
  q: string;
  can: (code: string) => boolean;
  lookups: CrmLookup[];
  onToast: (msg: string) => void;
  presetCustomerId?: string;
}) {
  const t = tFor(lang);
  const optional = t('اختياري', 'Optional');
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<CrmUnit[]>([]);
  const [total, setTotal] = useState(0);
  const [customers, setCustomers] = useState<CrmCustomer[]>([]);
  const [form, setForm] = useState({ ...emptyForm, customerId: presetCustomerId || '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<CrmUnit | null>(null);
  const [open, setOpen] = useState(Boolean(presetCustomerId));
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<CrmUnit | null>(null);
  const limit = 25;
  const types = lookupCombobox(lookups, 'unit_type', lang);
  const dirty = JSON.stringify(form) !== JSON.stringify({ ...emptyForm, customerId: presetCustomerId || '' });

  const [queryKey, setQueryKey] = useState(q);
  if (queryKey !== q) {
    setQueryKey(q);
    setOffset(0);
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const page = await listUnits({ q, limit, offset });
      setRows(page.items);
      setTotal(page.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
    } finally {
      setLoading(false);
    }
  }, [offset, q, t]);

  useEffect(() => later(() => void load()), [load]);

  const searchCustomers = (query: string) => {
    void listCustomers({ q: query, limit: 25 })
      .then((page) => setCustomers(page.items))
      .catch(() => setCustomers([]));
  };

  useEffect(() => later(() => searchCustomers('')), []);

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
        description={t('دليل الوحدات السكنية والتجارية والإدارية، المساحات، حالة التشطيب الحالية، والفرص المرتبطة.', 'Directory of residential, commercial, and administrative units, areas, finishing status, and related opportunities.')}
        actions={
          can('customers.update') ? (
            <Button
              onClick={() => {
                setEditing(null);
                setForm({ ...emptyForm, customerId: presetCustomerId || '' });
                setOpen(true);
              }}
            >
              {t('إضافة وحدة', 'Add unit')}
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
            <p className="font-body text-body-sm">{t('المساحة', 'Area')}: {detail.area_m2 ? `${detail.area_m2} م²` : '—'}</p>
            <p className="font-body text-body-sm">{t('التشطيب', 'Finishing')}: {lookupLabel(lookups, 'finishing_condition', detail.finishing_status, lang)}</p>
            <p className="font-body text-body-sm">{t('الأعمال المطلوبة', 'Requested work')}: {detail.requested_work || '—'}</p>
            <p className="font-body text-body-sm md:col-span-2">{t('ملاحظات المعاينة', 'Survey notes')}: {detail.survey_notes || '—'}</p>
          </div>
        </Surface>
      ) : (
      <>
      <ListState loading={loading} error={error} empty={!rows.length} emptyText={t('لا وحدات', 'No units')} onRetry={() => void load()} retryLabel={t('إعادة المحاولة', 'Retry')}>
        <DataTable
          empty={t('لا وحدات', 'No units')}
          rowKey={(row) => row.id}
          rows={rows}
          columns={[
            { key: 'customer_code', header: t('العميل', 'Customer') },
            { key: 'unit_type', header: t('النوع', 'Type'), render: (row) => lookupLabel(lookups, 'unit_type', row.unit_type, lang) },
            {
              key: 'address',
              header: t('العنوان', 'Address'),
              render: (row) => (
                <button type="button" className="text-start" onClick={() => setDetail(row)}>
                  {row.address}
                </button>
              ),
            },
            { key: 'area_name', header: t('المنطقة', 'Location'), render: (row) => row.area_name || '—' },
            { key: 'area_m2', header: t('المساحة', 'Area'), render: (row) => (row.area_m2 ? `${row.area_m2} م²` : '—') },
            { key: 'finishing_status', header: t('التشطيب', 'Finishing'), render: (row) => lookupLabel(lookups, 'finishing_condition', row.finishing_status, lang) },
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
        title={editing ? t('تعديل الوحدة', 'Edit unit') : t('إضافة وحدة', 'Add unit')}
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
            <TextField name="finishingStatus" label={t('حالة التشطيب', 'Finishing status')} hint={optional} value={form.finishingStatus} onChange={(event) => setForm({ ...form, finishingStatus: event.target.value })} />
            <div className="md:col-span-2">
              <TextAreaField name="surveyNotes" rows={3} label={t('ملاحظات المعاينة', 'Survey notes')} hint={optional} value={form.surveyNotes} onChange={(event) => setForm({ ...form, surveyNotes: event.target.value })} />
            </div>
          </div>
        </FieldErrorsProvider>
      </Drawer>
    </Stack>
  );
}
