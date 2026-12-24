'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActionMenu,
  ActionMenuItem,
  Button,
  Cluster,
  ComboboxField,
  DataTable,
  DatePickerField,
  Drawer,
  MonthPickerField,
  Stack,
  StatusBadge,
  Surface,
  TextAreaField,
  TimePickerField,
} from '@/components/ui';
import {
  cancelFollowUp,
  completeFollowUp,
  listCustomers,
  listFollowUps,
  listLeads,
  rescheduleFollowUp,
  scheduleLeadFollowUp,
  type CrmCustomer,
  type CrmFollowUp,
  type CrmLead,
} from '@/lib/crm-api';
import type { Lang } from '@/lib/dyar-types';
import { MetricCard, MetricSkeleton, PageIntro, channelLabel, channelOptions, followUpStateLabel, later, ListState, Pager, tFor } from './crm-ui';

type View = 'agenda' | 'calendar';
type Bucket = '' | 'today' | 'upcoming' | 'overdue' | 'completed' | 'cancelled';

export function FollowUpsPanel({
  lang,
  can,
  onToast,
  presetCustomerId,
  presetLeadId,
}: {
  lang: Lang;
  can: (code: string) => boolean;
  onToast: (msg: string) => void;
  presetCustomerId?: string;
  presetLeadId?: string;
}) {
  const t = tFor(lang);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<CrmFollowUp[]>([]);
  const [calendarRows, setCalendarRows] = useState<CrmFollowUp[]>([]);
  const [total, setTotal] = useState(0);
  const [view, setView] = useState<View>('agenda');
  const [bucket, setBucket] = useState<Bucket>('today');
  const [target, setTarget] = useState<CrmFollowUp | null>(null);
  const [date, setDate] = useState('');
  const [note, setNote] = useState('');
  const [createOpen, setCreateOpen] = useState(Boolean(presetLeadId || presetCustomerId));
  const [customers, setCustomers] = useState<CrmCustomer[]>([]);
  const [leads, setLeads] = useState<CrmLead[]>([]);
  const [form, setForm] = useState({
    customerId: presetCustomerId || '',
    leadId: presetLeadId || '',
    date: '',
    time: '',
    channel: 'call',
    note: '',
  });
  const [busy, setBusy] = useState(false);
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const limit = 25;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const status = bucket === 'completed' || bucket === 'cancelled' ? bucket : bucket || undefined;
      const page = await listFollowUps({ limit, offset, status, customerId: presetCustomerId, leadId: presetLeadId });
      setRows(page.items);
      setTotal(page.total);
      const from = `${month}-01`;
      const toDate = new Date(`${month}-01T00:00:00`);
      toDate.setMonth(toDate.getMonth() + 1);
      toDate.setDate(0);
      const calendar = await listFollowUps({
        limit: 100,
        offset: 0,
        from,
        to: toDate.toISOString().slice(0, 10),
        customerId: presetCustomerId,
        leadId: presetLeadId,
      });
      setCalendarRows(calendar.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
    } finally {
      setLoading(false);
    }
  }, [bucket, month, offset, presetCustomerId, presetLeadId, t]);

  useEffect(() => later(() => void load()), [load]);

  const searchCustomers = (query: string) => {
    void listCustomers({ q: query, limit: 25 }).then((page) => setCustomers(page.items)).catch(() => setCustomers([]));
  };
  useEffect(() => later(() => searchCustomers('')), []);
  useEffect(
    () =>
      later(() => {
        if (!form.customerId) {
          setLeads([]);
          return;
        }
        void listLeads({ customerId: form.customerId, limit: 50 }).then((page) => setLeads(page.items)).catch(() => setLeads([]));
      }),
    [form.customerId]
  );

  const days = useMemo(() => {
    const start = new Date(`${month}-01T00:00:00`);
    const count = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
    return Array.from({ length: count }, (_, index) => {
      const day = String(index + 1).padStart(2, '0');
      const iso = `${month}-${day}`;
      return { iso, items: calendarRows.filter((row) => row.follow_date.slice(0, 10) === iso) };
    });
  }, [calendarRows, month]);

  const saveReschedule = async () => {
    if (!target || !date) return;
    try {
      await rescheduleFollowUp(target.id, { date, note: note || undefined });
      onToast(t('تم إعادة الجدولة', 'Follow-up rescheduled'));
      setTarget(null);
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('تعذر التنفيذ', 'Action failed'));
    }
  };

  const saveCreate = async () => {
    if (!form.leadId || !form.date || !form.note.trim()) {
      onToast(t('اختر فرصة البيع والتاريخ والملاحظة', 'Select an opportunity, date, and note'));
      return;
    }
    setBusy(true);
    try {
      await scheduleLeadFollowUp(form.leadId, {
        date: form.date,
        note: form.note.trim(),
        time: form.time || undefined,
        channel: form.channel,
      });
      onToast(t('تم جدولة المتابعة', 'Follow-up scheduled'));
      setCreateOpen(false);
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
        title={t('المتابعات والمواعيد', 'Follow-ups and appointments')}
        description={t(
          'تابع مواعيد اليوم والمتأخرة والقادمة، مع إمكانية إعادة الجدولة أو الإكمال أو الإلغاء.',
          'Track today, overdue, and upcoming appointments, then reschedule, complete, or cancel them.'
        )}
        actions={
          <Cluster>
            <Button size="sm" variant={view === 'agenda' ? 'primary' : 'outline'} onClick={() => setView('agenda')}>
              {t('القائمة', 'Agenda')}
            </Button>
            <Button size="sm" variant={view === 'calendar' ? 'primary' : 'outline'} onClick={() => setView('calendar')}>
              {t('التقويم', 'Calendar')}
            </Button>
            {can('leads.follow_up') ? (
              <Button onClick={() => setCreateOpen(true)}>{t('جدولة متابعة', 'Schedule follow-up')}</Button>
            ) : null}
          </Cluster>
        }
      />
      {loading && !calendarRows.length ? (
        <MetricSkeleton count={4} />
      ) : (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label={t('مواعيد اليوم', 'Today appointments')} value={String(calendarRows.filter((row) => row.follow_date.slice(0, 10) === new Date().toISOString().slice(0, 10)).length)} />
        <MetricCard label={t('المواعيد القادمة', 'Upcoming appointments')} value={String(calendarRows.filter((row) => row.follow_date.slice(0, 10) > new Date().toISOString().slice(0, 10) && row.status === 'scheduled').length)} />
        <MetricCard label={t('المتأخرة', 'Overdue')} value={String(calendarRows.filter((row) => row.state === 'overdue').length)} tone="danger" />
        <MetricCard label={t('المكتملة', 'Completed')} value={String(calendarRows.filter((row) => row.status === 'completed').length)} tone="success" />
      </div>
      )}
      <Cluster>
        {(
          [
            ['today', t('اليوم', 'Today')],
            ['upcoming', t('قادمة', 'Upcoming')],
            ['overdue', t('متأخرة', 'Overdue')],
            ['completed', t('مكتملة', 'Completed')],
            ['cancelled', t('ملغاة', 'Cancelled')],
            ['', t('الكل', 'All')],
          ] as Array<[Bucket, string]>
        ).map(([id, label]) => (
          <Button
            key={id || 'all'}
            size="sm"
            variant={bucket === id ? 'primary' : 'outline'}
            onClick={() => {
              setBucket(id);
              setOffset(0);
            }}
          >
            {label}
          </Button>
        ))}
      </Cluster>

      {view === 'calendar' ? (
        <Stack>
          <MonthPickerField lang={lang} label={t('الشهر', 'Month')} value={month} onChange={setMonth} />
          {loading && !calendarRows.length ? (
            <div className="grid grid-cols-2 gap-2 md:grid-cols-7">
              {Array.from({ length: 14 }, (_, index) => (
                <Surface key={index} padding="sm">
                  <div className="h-16" />
                </Surface>
              ))}
            </div>
          ) : (
          <div className="grid grid-cols-2 gap-2 md:grid-cols-7">
            {days.map((day) => (
              <Surface key={day.iso} padding="sm" className="min-h-24">
                <p className="font-label text-label-sm text-on-surface-variant tabular-nums" dir="ltr">{day.iso.slice(8)}</p>
                {day.items.map((item) => (
                  <p key={item.id} className="mt-1 rounded bg-primary-container px-1.5 py-1 font-body text-body-sm text-on-primary-container">
                    {item.customer_name || item.lead_code}
                    {item.follow_time ? ` · ${item.follow_time.slice(0, 5)}` : ''}
                  </p>
                ))}
              </Surface>
            ))}
          </div>
          )}
        </Stack>
      ) : (
        <>
          <ListState loading={loading} error={error} empty={!rows.length} emptyText={t('لا متابعات', 'No follow-ups')}>
            <DataTable
              empty={t('لا متابعات', 'No follow-ups')}
              rowKey={(row) => row.id}
              rows={rows}
              columns={[
                { key: 'follow_date', header: t('التاريخ', 'Date'), render: (row) => row.follow_date.slice(0, 10) },
                { key: 'follow_time', header: t('الوقت', 'Time'), render: (row) => row.follow_time?.slice(0, 5) || '—' },
                { key: 'customer_name', header: t('العميل', 'Customer'), render: (row) => row.customer_name || '—' },
                { key: 'lead_code', header: t('فرصة البيع', 'Opportunity') },
                { key: 'channel', header: t('طريقة التواصل', 'Method'), render: (row) => channelLabel(row.channel, lang) },
                {
                  key: 'state',
                  header: t('الحالة', 'State'),
                  render: (row) => (
                    <StatusBadge tone={row.state === 'overdue' ? 'danger' : row.state === 'completed' ? 'success' : 'neutral'}>
                      {followUpStateLabel(row.state, lang)}
                    </StatusBadge>
                  ),
                },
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
                      <ActionMenu label={t('إجراءات', 'Actions')}>
                        <ActionMenuItem
                          onClick={() =>
                            void completeFollowUp(row.id)
                              .then(() => {
                                onToast(t('تم إكمال المتابعة', 'Follow-up completed'));
                                void load();
                              })
                              .catch((err: Error) => onToast(err.message))
                          }
                        >
                          {t('إكمال المتابعة', 'Complete follow-up')}
                        </ActionMenuItem>
                        <ActionMenuItem
                          onClick={() => {
                            setTarget(row);
                            setDate(row.follow_date?.slice(0, 10) || '');
                            setNote('');
                          }}
                        >
                          {t('إعادة جدولة المتابعة', 'Reschedule follow-up')}
                        </ActionMenuItem>
                        <ActionMenuItem
                          danger
                          onClick={() =>
                            void cancelFollowUp(row.id, t('إلغاء من شاشة المتابعات', 'Cancelled from follow-ups'))
                              .then(() => {
                                onToast(t('تم إلغاء المتابعة', 'Follow-up cancelled'));
                                void load();
                              })
                              .catch((err: Error) => onToast(err.message))
                          }
                        >
                          {t('إلغاء المتابعة', 'Cancel follow-up')}
                        </ActionMenuItem>
                      </ActionMenu>
                    ) : null,
                },
              ]}
            />
          </ListState>
          <Pager total={total} limit={limit} offset={offset} onOffset={setOffset} t={t} />
        </>
      )}

      <Drawer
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
          <DatePickerField lang={lang} required label={t('التاريخ الجديد', 'New date')} value={date} onChange={setDate} />
          <TextAreaField rows={3} label={t('ملاحظة', 'Note')} hint={t('اختياري', 'Optional')} value={note} onChange={(event) => setNote(event.target.value)} />
        </Stack>
      </Drawer>

      <Drawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        wide
        title={t('جدولة متابعة', 'Schedule follow-up')}
        closeLabel={t('إغلاق', 'Close')}
        footer={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button disabled={busy} onClick={() => void saveCreate()}>
              {busy ? t('جاري الحفظ...', 'Saving...') : t('حفظ', 'Save')}
            </Button>
          </>
        }
      >
        <div className="grid gap-4 md:grid-cols-2">
          <ComboboxField
            required
            label={t('العميل', 'Customer')}
            value={form.customerId}
            onChange={(value) => setForm({ ...form, customerId: value, leadId: '' })}
            options={customers.map((item) => ({ value: item.id, label: `${item.code} — ${item.fullName}`, hint: item.phone }))}
            placeholder={t('ابحث عن عميل', 'Search customers')}
            searchPlaceholder={t('بحث', 'Search')}
            emptyText={t('لا نتائج', 'No matches')}
            onSearch={searchCustomers}
          />
          <ComboboxField
            required
            label={t('فرصة البيع', 'Sales opportunity')}
            value={form.leadId}
            onChange={(value) => setForm({ ...form, leadId: value })}
            options={leads.map((item) => ({ value: item.id, label: `${item.code} — ${lang === 'ar' ? item.ar_name : item.en_name}` }))}
            placeholder={t('فرص هذا العميل', 'Opportunities for this customer')}
            searchPlaceholder={t('بحث', 'Search')}
            emptyText={t('لا فرص لهذا العميل', 'No opportunities for this customer')}
          />
          <DatePickerField lang={lang} required label={t('التاريخ', 'Date')} value={form.date} onChange={(value) => setForm({ ...form, date: value })} />
          <TimePickerField lang={lang} label={t('الوقت', 'Time')} optionalLabel={t('اختياري', 'Optional')} value={form.time} onChange={(value) => setForm({ ...form, time: value })} />
          <ComboboxField
            label={t('طريقة التواصل', 'Communication method')}
            value={form.channel}
            onChange={(value) => setForm({ ...form, channel: value })}
            options={channelOptions(lang)}
            placeholder={t('اختر الطريقة', 'Select method')}
            searchPlaceholder={t('بحث', 'Search')}
            emptyText={t('لا نتائج', 'No matches')}
          />
          <div className="md:col-span-2">
            <TextAreaField required rows={3} label={t('ملاحظات', 'Notes')} value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} />
          </div>
        </div>
      </Drawer>
    </Stack>
  );
}
