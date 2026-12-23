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
  archiveCustomer,
  createCustomer,
  listCustomers,
  mergeCustomers,
  updateCustomer,
  type CrmAssignee,
  type CrmCustomer,
  type CrmLookup,
} from '@/lib/crm-api';
import { DyarApiError } from '@/lib/dyar-api';
import { optionalText, optionalUuid, requiredText } from '@/lib/form-schema';
import type { Lang } from '@/lib/dyar-types';
import { AssigneeField, customerLifecycleLabel, later, ListState, Pager, lookupOptions, tFor, type Translate } from './crm-ui';

function customerSchema(t: Translate) {
  return z.object({
    fullName: requiredText(t('الاسم مطلوب', 'Name is required')),
    phone: requiredText(t('الهاتف مطلوب', 'Phone is required')),
    source: optionalText,
    email: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.string().email(t('بريد غير صالح', 'Invalid email')).optional()
    ),
    customerType: optionalText,
    notes: optionalText,
    assignedUserId: optionalUuid,
  });
}

export function CustomersPanel({
  lang,
  q,
  can,
  lookups,
  assignees,
  onToast,
  onOpenProfile,
}: {
  lang: Lang;
  q: string;
  can: (code: string) => boolean;
  lookups: CrmLookup[];
  assignees: CrmAssignee[];
  onToast: (msg: string) => void;
  onOpenProfile: (id: string) => void;
}) {
  const t = tFor(lang);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<CrmCustomer[]>([]);
  const [total, setTotal] = useState(0);
  const [form, setForm] = useState({
    fullName: '',
    phone: '',
    source: '',
    email: '',
    customerType: '',
    notes: '',
    assignedUserId: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [ackDup, setAckDup] = useState(false);
  const [dupHint, setDupHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<CrmCustomer | null>(null);
  const [mergeLoser, setMergeLoser] = useState('');
  const [customersForMerge, setCustomersForMerge] = useState<CrmCustomer[]>([]);
  const limit = 25;

  const [queryKey, setQueryKey] = useState(q);
  if (queryKey !== q) {
    setQueryKey(q);
    setOffset(0);
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const page = await listCustomers({ q, limit, offset });
      setRows(page.items);
      setTotal(page.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
    } finally {
      setLoading(false);
    }
  }, [offset, q, t]);

  useEffect(() => later(() => void load()), [load]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = validateForm(customerSchema(t), form);
    if (parsed.errors) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await createCustomer({ ...parsed.data, acknowledgeDuplicates: ackDup || undefined });
      onToast(t('تم حفظ العميل', 'Customer saved'));
      setForm({ fullName: '', phone: '', source: form.source, email: '', customerType: '', notes: '', assignedUserId: '' });
      setAckDup(false);
      setDupHint(null);
      await load();
    } catch (err) {
      if (err instanceof DyarApiError && err.status === 409) {
        setAckDup(true);
        const candidates = err.details.candidates;
        setDupHint(
          t('يوجد عميل بنفس الهاتف. أكّد الحفظ إن كان عميلاً مختلفاً.', 'A customer with this phone exists. Confirm to save anyway.')
        );
        if (Array.isArray(candidates)) {
          setDupHint(
            `${t('عملاء مطابقون', 'Matching customers')}: ${candidates
              .map((item) => (item as { code?: string; fullName?: string }).code || (item as { fullName?: string }).fullName)
              .join(', ')}`
          );
        }
      }
      onToast(err instanceof Error ? err.message : t('تعذر الحفظ', 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async () => {
    if (!editing) return;
    const parsed = validateForm(customerSchema(t), {
      fullName: editing.fullName,
      phone: editing.phone,
      source: editing.source || '',
      email: editing.email || '',
      customerType: editing.customerType || '',
      notes: editing.notes || '',
      assignedUserId: editing.assignedUserId || '',
    });
    if (parsed.errors) {
      setErrors(parsed.errors);
      return;
    }
    setBusy(true);
    try {
      await updateCustomer(editing.id, parsed.data);
      if (mergeLoser && can('customers.merge')) {
        await mergeCustomers(editing.id, mergeLoser);
        onToast(t('تم الدمج', 'Customers merged'));
      } else {
        onToast(t('تم تحديث العميل', 'Customer updated'));
      }
      setEditing(null);
      setMergeLoser('');
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('تعذر الحفظ', 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  const sources = lookupOptions(lookups, 'acquisition_source', lang);
  const types = lookupOptions(lookups, 'customer_classification', lang);

  return (
    <div className="grid min-w-0 lg:grid-cols-[minmax(0,1fr)_22rem] gap-4">
      <Section title={t('العملاء', 'Customers')}>
        <ListState loading={loading} error={error} empty={!rows.length} emptyText={t('لا يوجد عملاء', 'No customers')}>
          <DataTable
            empty={t('لا يوجد عملاء', 'No customers')}
            rowKey={(row) => row.id}
            rows={rows}
            columns={[
              {
                key: 'code',
                header: t('الكود', 'Code'),
                render: (row) => (
                  <button type="button" className="font-mono text-mono-sm text-primary" onClick={() => onOpenProfile(row.id)}>
                    {row.code}
                  </button>
                ),
              },
              { key: 'fullName', header: t('الاسم', 'Name') },
              { key: 'phone', header: t('الهاتف', 'Phone'), numeric: true },
              {
                key: 'status',
                header: t('الحالة', 'Lifecycle'),
                render: (row) => customerLifecycleLabel(row.status, lang),
              },
              {
                key: 'actions',
                header: t('إجراءات', 'Actions'),
                render: (row) => (
                  <Cluster>
                    {can('customers.update') ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setEditing(row);
                          setMergeLoser('');
                          void listCustomers({ limit: 100 }).then((page) => setCustomersForMerge(page.items));
                        }}
                      >
                        {t('تعديل', 'Edit')}
                      </Button>
                    ) : null}
                    {can('customers.archive') ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          void archiveCustomer(row.id)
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

      {can('customers.create') ? (
        <Section title={t('عميل جديد', 'New customer')}>
          <FieldErrorsProvider errors={errors}>
            <form className="flex flex-col gap-3" onSubmit={(event) => void submit(event)} noValidate>
              <TextField
                name="fullName"
                required
                label={t('الاسم الكامل', 'Full name')}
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
                name="email"
                type="email"
                dir="ltr"
                label={t('البريد', 'Email')}
                value={form.email}
                onChange={(event) => setForm({ ...form, email: event.target.value })}
              />
              {sources.length ? (
                <SelectField
                  name="source"
                  label={t('المصدر', 'Source')}
                  value={form.source}
                  options={sources}
                  placeholder={t('اختر المصدر', 'Select source')}
                  onChange={(event) => setForm({ ...form, source: event.target.value })}
                />
              ) : (
                <TextField
                  name="source"
                  label={t('المصدر', 'Source')}
                  value={form.source}
                  onChange={(event) => setForm({ ...form, source: event.target.value })}
                />
              )}
              {types.length ? (
                <SelectField
                  name="customerType"
                  label={t('التصنيف', 'Classification')}
                  value={form.customerType}
                  options={types}
                  placeholder={t('اختياري', 'Optional')}
                  onChange={(event) => setForm({ ...form, customerType: event.target.value })}
                />
              ) : null}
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
              <TextAreaField
                name="notes"
                rows={3}
                label={t('ملاحظات', 'Notes')}
                value={form.notes}
                onChange={(event) => setForm({ ...form, notes: event.target.value })}
              />
              {dupHint ? <p className="font-body text-body-sm text-warning">{dupHint}</p> : null}
              {ackDup ? (
                <label className="flex items-center gap-2 font-body text-body-sm">
                  <input type="checkbox" checked={ackDup} onChange={(event) => setAckDup(event.target.checked)} />
                  {t('تأكيد الحفظ مع وجود تطابق', 'Acknowledge possible duplicate')}
                </label>
              ) : null}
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
        title={t('تعديل العميل', 'Edit customer')}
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
              label={t('الاسم', 'Name')}
              value={editing.fullName}
              onChange={(event) => setEditing({ ...editing, fullName: event.target.value })}
            />
            <TextField
              dir="ltr"
              label={t('الهاتف', 'Phone')}
              value={editing.phone}
              onChange={(event) => setEditing({ ...editing, phone: event.target.value })}
            />
            <TextField
              dir="ltr"
              label={t('البريد', 'Email')}
              value={editing.email || ''}
              onChange={(event) => setEditing({ ...editing, email: event.target.value || null })}
            />
            {can('customers.merge') ? (
              <SelectField
                label={t('دمج من عميل (اختياري)', 'Merge from customer (optional)')}
                value={mergeLoser}
                placeholder={t('بدون دمج', 'No merge')}
                options={customersForMerge
                  .filter((item) => item.id !== editing.id)
                  .map((item) => ({ value: item.id, label: `${item.code} — ${item.fullName}` }))}
                onChange={(event) => setMergeLoser(event.target.value)}
              />
            ) : null}
          </Stack>
        ) : null}
      </Dialog>
    </div>
  );
}
