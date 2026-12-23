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
  archiveCampaign,
  createCampaign,
  listCampaigns,
  patchCampaign,
  type CrmAssignee,
  type CrmCampaign,
  type CrmLookup,
} from '@/lib/crm-api';
import { optionalDate, optionalText, requiredText } from '@/lib/form-schema';
import type { Lang } from '@/lib/dyar-types';
import { AssigneeField, later, ListState, Pager, lookupOptions, tFor, type Translate } from './crm-ui';

function campaignSchema(t: Translate) {
  return z.object({
    name: requiredText(t('اسم الحملة مطلوب', 'Campaign name is required')),
    platform: optionalText,
    startsOn: optionalDate,
    endsOn: optionalDate,
    notes: optionalText,
    ownerUserId: z.preprocess((value) => (value === '' ? undefined : value), z.string().uuid().optional()),
    budgetAmount: optionalText,
    actualSpend: optionalText,
  });
}

export function CampaignsPanel({
  lang,
  q,
  can,
  lookups,
  assignees,
  onToast,
}: {
  lang: Lang;
  q: string;
  can: (code: string) => boolean;
  lookups: CrmLookup[];
  assignees: CrmAssignee[];
  onToast: (msg: string) => void;
}) {
  const t = tFor(lang);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<CrmCampaign[]>([]);
  const [total, setTotal] = useState(0);
  const [form, setForm] = useState({
    name: '',
    platform: '',
    startsOn: '',
    endsOn: '',
    notes: '',
    ownerUserId: '',
    budgetAmount: '',
    actualSpend: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<CrmCampaign | null>(null);
  const [busy, setBusy] = useState(false);
  const limit = 25;
  const platforms = lookupOptions(lookups, 'campaign_platform', lang);
  const canFinanceRead = can('advertising.financials.read');
  const canFinanceWrite = can('advertising.financials.update');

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

  const submit = async (event: FormEvent) => {
    event.preventDefault();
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
    setErrors({});
    setBusy(true);
    try {
      await createCampaign(body);
      onToast(t('تم إنشاء الحملة', 'Campaign created'));
      setForm({ name: '', platform: form.platform, startsOn: '', endsOn: '', notes: '', ownerUserId: '', budgetAmount: '', actualSpend: '' });
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('تعذر الحفظ', 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async () => {
    if (!editing) return;
    const parsed = validateForm(campaignSchema(t), {
      name: editing.name,
      platform: editing.platform || '',
      startsOn: editing.starts_on || '',
      endsOn: editing.ends_on || '',
      notes: editing.notes || '',
      ownerUserId: editing.owner_user_id || '',
      budgetAmount: editing.budget_amount || '',
      actualSpend: editing.actual_spend || '',
    });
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
      await patchCampaign(editing.id, body);
      onToast(t('تم تحديث الحملة', 'Campaign updated'));
      setEditing(null);
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('تعذر الحفظ', 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-w-0 lg:grid-cols-[minmax(0,1fr)_22rem] gap-4">
      <Section title={t('الحملات', 'Campaigns')}>
        <ListState loading={loading} error={error} empty={!rows.length} emptyText={t('لا حملات', 'No campaigns')}>
          <DataTable
            empty={t('لا حملات', 'No campaigns')}
            rowKey={(row) => row.id}
            rows={rows}
            columns={[
              { key: 'code', header: t('الكود', 'Code') },
              { key: 'name', header: t('الاسم', 'Name') },
              { key: 'platform', header: t('المنصة', 'Platform') },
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
                  <Cluster>
                    {can('advertising.manage') ? (
                      <Button size="sm" variant="outline" onClick={() => setEditing(row)}>
                        {t('تعديل', 'Edit')}
                      </Button>
                    ) : null}
                    {can('advertising.manage') ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          void archiveCampaign(row.id)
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

      {can('advertising.manage') ? (
        <Section title={t('حملة جديدة', 'New campaign')}>
          <FieldErrorsProvider errors={errors}>
            <form className="flex flex-col gap-3" onSubmit={(event) => void submit(event)} noValidate>
              <TextField
                name="name"
                required
                label={t('الاسم', 'Name')}
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
              />
              {platforms.length ? (
                <SelectField
                  name="platform"
                  label={t('المنصة', 'Platform')}
                  value={form.platform}
                  options={platforms}
                  placeholder={t('اختياري', 'Optional')}
                  onChange={(event) => setForm({ ...form, platform: event.target.value })}
                />
              ) : (
                <TextField
                  name="platform"
                  label={t('المنصة', 'Platform')}
                  value={form.platform}
                  onChange={(event) => setForm({ ...form, platform: event.target.value })}
                />
              )}
              <TextField
                name="startsOn"
                type="date"
                label={t('البداية', 'Starts')}
                value={form.startsOn}
                onChange={(event) => setForm({ ...form, startsOn: event.target.value })}
              />
              <TextField
                name="endsOn"
                type="date"
                label={t('النهاية', 'Ends')}
                value={form.endsOn}
                onChange={(event) => setForm({ ...form, endsOn: event.target.value })}
              />
              <AssigneeField
                name="ownerUserId"
                label={t('المالك', 'Owner')}
                value={form.ownerUserId}
                onChange={(value) => setForm({ ...form, ownerUserId: value })}
                assignees={assignees}
                lang={lang}
              />
              {canFinanceWrite ? (
                <>
                  <TextField
                    name="budgetAmount"
                    dir="ltr"
                    label={t('الميزانية', 'Budget')}
                    value={form.budgetAmount}
                    onChange={(event) => setForm({ ...form, budgetAmount: event.target.value })}
                  />
                  <TextField
                    name="actualSpend"
                    dir="ltr"
                    label={t('الإنفاق الفعلي', 'Actual spend')}
                    value={form.actualSpend}
                    onChange={(event) => setForm({ ...form, actualSpend: event.target.value })}
                  />
                </>
              ) : null}
              <TextAreaField
                name="notes"
                rows={3}
                label={t('ملاحظات', 'Notes')}
                value={form.notes}
                onChange={(event) => setForm({ ...form, notes: event.target.value })}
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
        title={t('تعديل الحملة', 'Edit campaign')}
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
              value={editing.name}
              onChange={(event) => setEditing({ ...editing, name: event.target.value })}
            />
            <TextField
              label={t('المنصة', 'Platform')}
              value={editing.platform || ''}
              onChange={(event) => setEditing({ ...editing, platform: event.target.value || null })}
            />
            <TextAreaField
              rows={3}
              label={t('ملاحظات', 'Notes')}
              value={editing.notes || ''}
              onChange={(event) => setEditing({ ...editing, notes: event.target.value || null })}
            />
          </Stack>
        ) : null}
      </Dialog>
    </div>
  );
}
