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
import { later, ListState, Pager, lookupOptions, tFor, type Translate } from './crm-ui';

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

export function UnitsPanel({
  lang,
  q,
  can,
  lookups,
  onToast,
}: {
  lang: Lang;
  q: string;
  can: (code: string) => boolean;
  lookups: CrmLookup[];
  onToast: (msg: string) => void;
}) {
  const t = tFor(lang);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<CrmUnit[]>([]);
  const [total, setTotal] = useState(0);
  const [customers, setCustomers] = useState<CrmCustomer[]>([]);
  const [form, setForm] = useState({
    customerId: '',
    address: '',
    unitType: '',
    areaName: '',
    areaM2: '',
    finishingStatus: '',
    requestedWork: '',
    surveyNotes: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<CrmUnit | null>(null);
  const [busy, setBusy] = useState(false);
  const limit = 25;
  const types = lookupOptions(lookups, 'unit_type', lang);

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

  useEffect(
    () =>
      later(() => {
        void listCustomers({ limit: 100 })
          .then((page) => setCustomers(page.items))
          .catch(() => setCustomers([]));
      }),
    []
  );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = validateForm(unitSchema(t), form);
    if (parsed.errors) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await createUnit(parsed.data);
      onToast(t('تم حفظ الوحدة', 'Unit saved'));
      setForm({ ...form, address: '', unitType: '', areaName: '', areaM2: '', finishingStatus: '', requestedWork: '', surveyNotes: '' });
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('تعذر الحفظ', 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async () => {
    if (!editing) return;
    const parsed = validateForm(
      unitSchema(t).omit({ customerId: true }),
      {
        address: editing.address,
        unitType: editing.unit_type,
        areaName: editing.area_name || '',
        areaM2: editing.area_m2 || '',
        finishingStatus: editing.finishing_status || '',
        requestedWork: editing.requested_work || '',
        surveyNotes: editing.survey_notes || '',
      }
    );
    if (parsed.errors) {
      setErrors(parsed.errors);
      return;
    }
    setBusy(true);
    try {
      await patchUnit(editing.id, parsed.data);
      onToast(t('تم تحديث الوحدة', 'Unit updated'));
      setEditing(null);
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('تعذر الحفظ', 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  const customerOptions = customers.map((item) => ({ value: item.id, label: `${item.code} — ${item.fullName}` }));

  return (
    <div className="grid min-w-0 lg:grid-cols-[minmax(0,1fr)_22rem] gap-4">
      <Section title={t('الوحدات', 'Units')}>
        <ListState loading={loading} error={error} empty={!rows.length} emptyText={t('لا وحدات', 'No units')}>
          <DataTable
            empty={t('لا وحدات', 'No units')}
            rowKey={(row) => row.id}
            rows={rows}
            columns={[
              { key: 'customer_code', header: t('العميل', 'Customer') },
              { key: 'unit_type', header: t('النوع', 'Type') },
              { key: 'address', header: t('العنوان', 'Address') },
              { key: 'area_m2', header: t('المساحة', 'Area') },
              {
                key: 'actions',
                header: t('إجراءات', 'Actions'),
                render: (row) => (
                  <Cluster>
                    {can('customers.update') ? (
                      <Button size="sm" variant="outline" onClick={() => setEditing(row)}>
                        {t('تعديل', 'Edit')}
                      </Button>
                    ) : null}
                    {can('customers.update') ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          void archiveUnit(row.id)
                            .then(() => {
                              onToast(t('تمت الأرشفة', 'Archived'));
                              void load();
                            })
                            .catch((err: Error) => onToast(err.message))
                        }
                      >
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

      {can('customers.update') ? (
        <Section title={t('وحدة جديدة', 'New unit')}>
          <FieldErrorsProvider errors={errors}>
            <form className="flex flex-col gap-3" onSubmit={(event) => void submit(event)} noValidate>
              <SelectField
                name="customerId"
                required
                label={t('العميل', 'Customer')}
                value={form.customerId}
                options={customerOptions}
                placeholder={t('اختر العميل', 'Select customer')}
                onChange={(event) => setForm({ ...form, customerId: event.target.value })}
              />
              <TextField
                name="address"
                required
                label={t('العنوان', 'Address')}
                value={form.address}
                onChange={(event) => setForm({ ...form, address: event.target.value })}
              />
              {types.length ? (
                <SelectField
                  name="unitType"
                  required
                  label={t('نوع الوحدة', 'Unit type')}
                  value={form.unitType}
                  options={types}
                  placeholder={t('اختر النوع', 'Select type')}
                  onChange={(event) => setForm({ ...form, unitType: event.target.value })}
                />
              ) : (
                <TextField
                  name="unitType"
                  required
                  label={t('نوع الوحدة', 'Unit type')}
                  value={form.unitType}
                  onChange={(event) => setForm({ ...form, unitType: event.target.value })}
                />
              )}
              <TextField
                name="areaName"
                label={t('المنطقة', 'Area name')}
                value={form.areaName}
                onChange={(event) => setForm({ ...form, areaName: event.target.value })}
              />
              <TextField
                name="areaM2"
                dir="ltr"
                label={t('المساحة م²', 'Area m²')}
                hint={t('اتركها فارغة إن لم تُقاس بعد', 'Leave blank if not measured yet')}
                value={form.areaM2}
                onChange={(event) => setForm({ ...form, areaM2: event.target.value })}
              />
              <TextField
                name="finishingStatus"
                label={t('التشطيب', 'Finishing')}
                value={form.finishingStatus}
                onChange={(event) => setForm({ ...form, finishingStatus: event.target.value })}
              />
              <TextAreaField
                name="surveyNotes"
                rows={3}
                label={t('ملاحظات المعاينة', 'Survey notes')}
                value={form.surveyNotes}
                onChange={(event) => setForm({ ...form, surveyNotes: event.target.value })}
              />
              <Button type="submit" disabled={busy}>
                {t('حفظ', 'Save')}
              </Button>
            </form>
          </FieldErrorsProvider>
        </Section>
      ) : null}

      <Dialog
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={t('تعديل الوحدة', 'Edit unit')}
        closeLabel={t('إغلاق', 'Close')}
        footer={
          <>
            <Button variant="outline" onClick={() => setEditing(null)}>
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button disabled={busy} onClick={() => void saveEdit()}>
              {t('حفظ', 'Save')}
            </Button>
          </>
        }
      >
        {editing ? (
          <Stack>
            <TextField
              label={t('العنوان', 'Address')}
              value={editing.address}
              onChange={(event) => setEditing({ ...editing, address: event.target.value })}
            />
            <TextField
              label={t('نوع الوحدة', 'Unit type')}
              value={editing.unit_type}
              onChange={(event) => setEditing({ ...editing, unit_type: event.target.value })}
            />
            <TextField
              dir="ltr"
              label={t('المساحة م²', 'Area m²')}
              value={editing.area_m2 || ''}
              onChange={(event) => setEditing({ ...editing, area_m2: event.target.value || null })}
            />
            <TextField
              label={t('التشطيب', 'Finishing')}
              value={editing.finishing_status || ''}
              onChange={(event) => setEditing({ ...editing, finishing_status: event.target.value || null })}
            />
          </Stack>
        ) : null}
      </Dialog>
    </div>
  );
}
