'use client';

import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';
import { Button, Cluster, DataTable, Dialog, Stack, TextAreaField, TextField, validateForm } from '@/components/ui';
import { cancelFollowUp, completeFollowUp, listFollowUps, rescheduleFollowUp, type CrmFollowUp } from '@/lib/crm-api';
import { optionalText, requiredText } from '@/lib/form-schema';
import type { Lang } from '@/lib/dyar-types';
import { followUpStateLabel, later, ListState, Pager, tFor, type Translate } from './crm-ui';

function rescheduleSchema(t: Translate) {
  return z.object({
    date: requiredText(t('التاريخ مطلوب', 'Date is required')),
    note: optionalText,
  });
}

export function FollowUpsPanel({
  lang,
  can,
  onToast,
}: {
  lang: Lang;
  can: (code: string) => boolean;
  onToast: (msg: string) => void;
}) {
  const t = tFor(lang);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<CrmFollowUp[]>([]);
  const [total, setTotal] = useState(0);
  const [target, setTarget] = useState<CrmFollowUp | null>(null);
  const [date, setDate] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const limit = 25;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const page = await listFollowUps({ limit, offset });
      setRows(page.items);
      setTotal(page.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
    } finally {
      setLoading(false);
    }
  }, [offset, t]);

  useEffect(() => later(() => void load()), [load]);

  const saveReschedule = async () => {
    if (!target) return;
    const parsed = validateForm(rescheduleSchema(t), { date, note });
    if (parsed.errors) {
      setErrors(parsed.errors);
      return;
    }
    try {
      await rescheduleFollowUp(target.id, {
        date: parsed.data.date,
        note: typeof parsed.data.note === 'string' ? parsed.data.note : undefined,
      });
      onToast(t('تم إعادة الجدولة', 'Follow-up rescheduled'));
      setTarget(null);
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('تعذر التنفيذ', 'Action failed'));
    }
  };

  return (
    <>
      <ListState loading={loading} error={error} empty={!rows.length} emptyText={t('لا متابعات', 'No follow-ups')}>
        <DataTable
          empty={t('لا متابعات', 'No follow-ups')}
          rowKey={(row) => row.id}
          rows={rows}
          columns={[
            { key: 'follow_date', header: t('التاريخ', 'Date') },
            {
              key: 'state',
              header: t('الحالة', 'State'),
              render: (row) => followUpStateLabel(row.state, lang),
            },
            { key: 'lead_code', header: t('الاستفسار', 'Lead') },
            {
              key: 'note',
              header: t('ملاحظة', 'Note'),
              render: (row) => String(lang === 'ar' ? row.ar_note || row.en_note || '' : row.en_note || row.ar_note || ''),
            },
            {
              key: 'actions',
              header: t('إجراءات', 'Actions'),
              render: (row) =>
                row.status === 'scheduled' && can('leads.follow_up') ? (
                  <Cluster>
                    <Button
                      size="sm"
                      onClick={() =>
                        void completeFollowUp(row.id)
                          .then(() => {
                            onToast(t('تم إكمال المتابعة', 'Follow-up completed'));
                            void load();
                          })
                          .catch((err: Error) => onToast(err.message))
                      }
                    >
                      {t('إكمال', 'Complete')}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setTarget(row);
                        setDate(row.follow_date?.slice(0, 10) || '');
                        setNote('');
                        setErrors({});
                      }}
                    >
                      {t('إعادة جدولة', 'Reschedule')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        void cancelFollowUp(row.id, t('إلغاء من الواجهة', 'Cancelled from UI'))
                          .then(() => {
                            onToast(t('تم إلغاء المتابعة', 'Follow-up cancelled'));
                            void load();
                          })
                          .catch((err: Error) => onToast(err.message))
                      }
                    >
                      {t('إلغاء', 'Cancel')}
                    </Button>
                  </Cluster>
                ) : null,
            },
          ]}
        />
      </ListState>
      <Pager total={total} limit={limit} offset={offset} onOffset={setOffset} t={t} />

      <Dialog
        open={Boolean(target)}
        onClose={() => setTarget(null)}
        title={t('إعادة جدولة المتابعة', 'Reschedule follow-up')}
        closeLabel={t('إغلاق', 'Close')}
        footer={
          <>
            <Button variant="outline" onClick={() => setTarget(null)}>
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button onClick={() => void saveReschedule()}>{t('حفظ', 'Save')}</Button>
          </>
        }
      >
        <Stack>
          <TextField
            name="date"
            type="date"
            required
            label={t('التاريخ الجديد', 'New date')}
            error={errors.date}
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
          <TextAreaField
            name="note"
            rows={3}
            label={t('ملاحظة (اختياري)', 'Note (optional)')}
            error={errors.note}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </Stack>
      </Dialog>
    </>
  );
}
