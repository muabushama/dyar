'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isAccessDenied } from '@/lib/dyar-api';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
import {
  Button,
  Cluster,
  ComboboxField,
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
import { peekPage } from '@/lib/crm-cache';
import { RESOURCE_FAMILIES } from '@/lib/sync/registry';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import type { Lang } from '@/lib/dyar-types';
import {
  CrmIcon,
  MetricCard,
  MetricSkeleton,
  PageIntro,
  ViewToggle,
  channelIcon,
  channelLabel,
  channelOptions,
  followUpStateLabel,
  later,
  ListState,
  Pager,
  tFor,
} from './crm-ui';

type View = 'agenda' | 'calendar';
type Bucket = '' | 'today' | 'upcoming' | 'overdue' | 'completed' | 'cancelled';

export function FollowUpsPanel({
  lang,
  visible = true,
  can,
  onToast,
  presetCustomerId,
  presetLeadId,
  viewMode,
  onViewMode,
}: {
  lang: Lang;
  visible?: boolean;
  can: (code: string) => boolean;
  onToast: (msg: string) => void;
  presetCustomerId?: string;
  presetLeadId?: string;
  viewMode?: View;
  onViewMode?: (view: View) => void;
}) {
  const t = tFor(lang);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const initialFollow = peekPage<CrmFollowUp>('/api/crm/follow-ups', { limit: 25, offset: 0 });
  const [loading, setLoading] = useState(!initialFollow);
  const [rows, setRows] = useState<CrmFollowUp[]>(initialFollow?.value.items ?? []);
  const [calendarRows, setCalendarRows] = useState<CrmFollowUp[]>([]);
  const [total, setTotal] = useState(0);
  const [viewState, setViewState] = useState<View>('agenda');
  const view = viewMode || viewState;
  const setView = (next: View) => {
    setViewState(next);
    onViewMode?.(next);
  };
  const [bucket, setBucket] = useState<Bucket>('');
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

  const loadGen = useRef(0);
  const load = useCallback(async (fresh = false) => {
    const gen = ++loadGen.current;
    const epoch = getSyncEpoch();
    const status = bucket === 'completed' || bucket === 'cancelled' ? bucket : bucket || undefined;
    const cached = fresh
      ? undefined
      : peekPage<CrmFollowUp>('/api/crm/follow-ups', { limit, offset, status, customerId: presetCustomerId, leadId: presetLeadId });
    if (cached) {
      setRows(cached.value.items);
      setTotal(cached.value.total);
      setLoading(false);
    }
    setError(null);
    const init = fresh ? { skipCache: true } : {};
    try {
      const from = `${month}-01`;
      const toDate = new Date(`${month}-01T00:00:00`);
      toDate.setMonth(toDate.getMonth() + 1);
      toDate.setDate(0);
      const [page, calendar] = await Promise.all([
        listFollowUps({ limit, offset, status, customerId: presetCustomerId, leadId: presetLeadId }, init),
        listFollowUps(
          {
            limit: 100,
            offset: 0,
            from,
            to: toDate.toISOString().slice(0, 10),
            customerId: presetCustomerId,
            leadId: presetLeadId,
          },
          init
        ),
      ]);
      if (gen !== loadGen.current || epoch !== getSyncEpoch()) return;
      setRows(page.items);
      setTotal(page.total);
      setCalendarRows(calendar.items);
    } catch (err) {
      if (gen !== loadGen.current || epoch !== getSyncEpoch()) return;
      if (isAccessDenied(err)) {
        setRows([]);
        setTotal(0);
        setCalendarRows([]);
      }
      setError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
    } finally {
      if (gen === loadGen.current && epoch === getSyncEpoch()) setLoading(false);
    }
  }, [bucket, month, offset, presetCustomerId, presetLeadId, t]);

  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (!visible) return;
    return later(() => void loadRef.current());
  }, [visible, bucket, month, offset, presetCustomerId, presetLeadId]);

  useResourceSync([RESOURCE_FAMILIES.followUps, RESOURCE_FAMILIES.leads], {
    visible,
    dirty: createOpen || Boolean(target),
    onInvalidate: ({ fresh }) => void load(fresh),
    onConflict: () => onToast(t('تم تحديث السجل من موظف آخر. احفظ مسودتك قبل إعادة التحميل.', 'Another employee updated this record. Keep your draft, then reload to inspect the latest version.')),
  });

  const searchCustomers = (query: string) => {
    void listCustomers({ q: query, limit: 25 }).then((page) => setCustomers(page.items)).catch(() => setCustomers([]));
  };
  useEffect(() => {
    if (!visible) return;
    return later(() => searchCustomers(''));
  }, [visible]);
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
      await load(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : t('تعذر التنفيذ', 'Action failed'));
    }
  };

  const saveCreate = async () => {
    if (!form.leadId || !form.date || !form.note.trim()) {
      onToast(t('اختر طلب العميل والتاريخ والملاحظة', 'Select a customer request, date, and note'));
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
      await load(true);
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
          'جدولة وإدارة المكالمات، المعاينات الميدانية، واجتماعات المكتب لفريق المبيعات.',
          'Schedule and manage calls, site visits, and office meetings for the sales team.'
        )}
        actions={
          <Cluster>
            <ViewToggle
              value={view}
              onChange={(id) => setView(id as View)}
              options={[
                { id: 'agenda', label: t('جدول الأعمال', 'Agenda'), icon: 'view_agenda' },
                { id: 'calendar', label: t('التقويم', 'Calendar'), icon: 'calendar_month' },
              ]}
            />
            {can('leads.follow_up') ? (
              <Button onClick={() => setCreateOpen(true)}>
                <CrmIcon name="event_available" />
                {t('جدولة متابعة جديدة', 'Schedule new follow-up')}
              </Button>
            ) : null}
          </Cluster>
        }
      />
      {loading && !calendarRows.length ? (
        <MetricSkeleton count={4} />
      ) : (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard icon="today" iconTone="info" label={t('مواعيد اليوم', 'Today appointments')} value={String(calendarRows.filter((row) => row.follow_date.slice(0, 10) === new Date().toISOString().slice(0, 10)).length)} />
        <MetricCard icon="upcoming" label={t('المواعيد القادمة', 'Upcoming appointments')} value={String(calendarRows.filter((row) => row.follow_date.slice(0, 10) > new Date().toISOString().slice(0, 10) && row.status === 'scheduled').length)} />
        <MetricCard icon="notification_important" iconTone="danger" label={t('المتابعات المتأخرة', 'Overdue follow-ups')} value={String(calendarRows.filter((row) => row.state === 'overdue').length)} tone="danger" />
        <MetricCard icon="task_alt" iconTone="success" label={t('المتابعات المكتملة', 'Completed follow-ups')} value={String(calendarRows.filter((row) => row.status === 'completed').length)} tone="success" />
      </div>
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className={`${view === 'calendar' ? 'hidden lg:flex' : 'flex'} lg:col-span-7 flex-col overflow-hidden rounded-md border border-outline-variant bg-surface`}>
            <div className="crm-tabs px-4" role="tablist">
              {(
                [
                  ['today', t('اليوم', 'Today')],
                  ['upcoming', t('القادمة', 'Upcoming')],
                  ['overdue', t('المتأخرة', 'Overdue')],
                  ['completed', t('المكتملة', 'Completed')],
                  ['cancelled', t('الملغاة', 'Cancelled')],
                  ['', t('الكل', 'All')],
                ] as Array<[Bucket, string]>
              ).map(([id, label]) => (
                <button
                  key={id || 'all'}
                  type="button"
                  role="tab"
                  className="crm-tab"
                  aria-selected={bucket === id}
                  onClick={() => {
                    setBucket(id);
                    setOffset(0);
                  }}
                >
                  {label}
                  {id === 'today' || id === 'upcoming' || id === 'overdue' || id === 'completed' || id === 'cancelled'
                    ? ` (${
                        id === 'today'
                          ? calendarRows.filter((row) => row.follow_date.slice(0, 10) === new Date().toISOString().slice(0, 10)).length
                          : id === 'upcoming'
                            ? calendarRows.filter((row) => row.follow_date.slice(0, 10) > new Date().toISOString().slice(0, 10) && row.status === 'scheduled').length
                            : id === 'overdue'
                              ? calendarRows.filter((row) => row.state === 'overdue').length
                              : calendarRows.filter((row) => row.status === id).length
                      })`
                    : ''}
                </button>
              ))}
            </div>
            <ListState loading={loading} error={error} empty={!rows.length} emptyText={t('لا متابعات', 'No follow-ups')}>
              <div className="divide-y divide-outline-variant">
                {rows.map((row) => {
                  const overdue = row.state === 'overdue';
                  const timeLabel = row.follow_time ? row.follow_time.slice(0, 5) : '';
                  return (
                    <article key={row.id} className={`flex flex-col gap-3 p-5 ${overdue ? 'bg-danger-container/20' : 'hover:bg-surface-subtle'}`}>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-headline text-[15px] font-semibold text-on-surface">{row.customer_name || row.lead_code}</span>
                            <span className={`rounded-full px-2 py-0.5 font-label text-label-sm ${overdue ? 'bg-danger-container text-on-danger-container' : 'bg-info-container text-on-info-container'}`}>
                              {overdue ? followUpStateLabel(row.state, lang) : `${row.follow_date.slice(0, 10)}${timeLabel ? ` ${timeLabel}` : ''}`}
                            </span>
                          </div>
                          <span className="font-body text-body-sm text-on-surface-variant">
                            {t('طلب', 'Customer request')}: {row.lead_code}
                            {(lang === 'ar' ? row.ar_note || row.en_note : row.en_note || row.ar_note) ? ` — ${lang === 'ar' ? row.ar_note || row.en_note : row.en_note || row.ar_note}` : ''}
                          </span>
                          <span className="font-caption text-[12px] text-on-surface-variant">
                            {t('المسؤول', 'Owner')}: {(lang === 'ar' ? row.assigned_ar : row.assigned_en) || '—'}
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1 rounded bg-surface-container px-2 py-1 font-label text-label-sm text-on-surface-variant">
                          <CrmIcon name={channelIcon(row.channel)} className="text-[16px]" />
                          {channelLabel(row.channel, lang)}
                        </span>
                      </div>
                      {row.status === 'scheduled' && can('leads.follow_up') ? (
                        <div className="flex flex-wrap items-center gap-2 border-t border-outline-variant pt-3">
                          <Button
                            size="sm"
                            onClick={() =>
                              void completeFollowUp(row.id)
                                .then(() => {
                                  onToast(t('تم إكمال المتابعة', 'Follow-up completed'));
                                  void load(true);
                                })
                                .catch((err: Error) => onToast(err.message))
                            }
                          >
                            {t('إكمال المتابعة', 'Complete follow-up')}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setTarget(row);
                              setDate(row.follow_date?.slice(0, 10) || '');
                              setNote('');
                            }}
                          >
                            {t('إعادة الجدولة', 'Reschedule')}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              void cancelFollowUp(row.id, t('إلغاء من شاشة المتابعات', 'Cancelled from follow-ups'))
                                .then(() => {
                                  onToast(t('تم إلغاء المتابعة', 'Follow-up cancelled'));
                                  void load(true);
                                })
                                .catch((err: Error) => onToast(err.message))
                            }
                          >
                            {t('إلغاء المتابعة', 'Cancel follow-up')}
                          </Button>
                        </div>
                      ) : (
                        <StatusBadge tone={row.state === 'completed' ? 'success' : row.state === 'overdue' ? 'danger' : 'neutral'}>
                          {followUpStateLabel(row.state, lang)}
                        </StatusBadge>
                      )}
                    </article>
                  );
                })}
              </div>
            </ListState>
            <div className="border-t border-outline-variant p-3">
              <Pager total={total} limit={limit} offset={offset} onOffset={setOffset} t={t} />
            </div>
          </div>
        <Surface className={`${view === 'agenda' ? 'hidden lg:block' : ''} lg:col-span-5`}>
          <header className="mb-4 flex items-center justify-between gap-2">
            <h3 className="font-headline text-[18px] font-semibold text-on-surface">
              {new Date(`${month}-01T00:00:00`).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', { month: 'long', year: 'numeric' })}
            </h3>
            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant="ghost"
                className="h-8 w-8 min-h-8 px-0"
                aria-label={t('الشهر السابق', 'Previous month')}
                onClick={() => {
                  const next = new Date(`${month}-01T00:00:00`);
                  next.setMonth(next.getMonth() - 1);
                  setMonth(next.toISOString().slice(0, 7));
                }}
              >
                <CrmIcon name={lang === 'ar' ? 'chevron_right' : 'chevron_left'} />
              </Button>
              <Button size="sm" variant="outline" onClick={() => setMonth(new Date().toISOString().slice(0, 7))}>
                {t('اليوم', 'Today')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-8 w-8 min-h-8 px-0"
                aria-label={t('الشهر التالي', 'Next month')}
                onClick={() => {
                  const next = new Date(`${month}-01T00:00:00`);
                  next.setMonth(next.getMonth() + 1);
                  setMonth(next.toISOString().slice(0, 7));
                }}
              >
                <CrmIcon name={lang === 'ar' ? 'chevron_left' : 'chevron_right'} />
              </Button>
            </div>
          </header>
          <MonthPickerField lang={lang} label={t('الشهر', 'Month')} value={month} onChange={setMonth} />
          <div className="mb-2 mt-3 grid grid-cols-7 gap-1 text-center font-label text-label-sm text-on-surface-variant">
            {(lang === 'ar' ? ['سبت', 'أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة'] : ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri']).map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1 text-center font-body text-body-sm tabular-nums">
            {(() => {
              const start = new Date(`${month}-01T00:00:00`);
              const leading = (start.getDay() + 1) % 7;
              const cells = [
                ...Array.from({ length: leading }, (_, index) => ({ iso: `pad-${index}`, items: [] as typeof days[number]['items'], muted: true, label: '' })),
                ...days.map((day) => ({ ...day, muted: false, label: day.iso.slice(8) })),
              ];
              return cells.map((day) => {
                const hasOverdue = day.items.some((item) => item.state === 'overdue');
                const hasScheduled = day.items.some((item) => item.status === 'scheduled');
                return (
                  <div
                    key={day.iso}
                    className={`flex min-h-12 flex-col items-center gap-1 rounded border py-2 ${
                      day.muted ? 'border-transparent text-on-surface-variant/40' : 'border-outline-variant'
                    }`}
                  >
                    <span>{day.label}</span>
                    {day.items.length ? (
                      <span className={`h-2 w-2 rounded-full ${hasOverdue ? 'bg-danger' : hasScheduled ? 'bg-info' : 'bg-success'}`} />
                    ) : null}
                  </div>
                );
              });
            })()}
          </div>
        </Surface>
      </div>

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
        icon={<CrmIcon name="event_available" />}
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
            label={t('طلب العميل', 'Customer request')}
            value={form.leadId}
            onChange={(value) => setForm({ ...form, leadId: value })}
            options={leads.map((item) => ({ value: item.id, label: `${item.code} — ${lang === 'ar' ? item.ar_name : item.en_name}` }))}
            placeholder={t('طلبات هذا العميل', 'Customer requests for this customer')}
            searchPlaceholder={t('بحث', 'Search')}
            emptyText={t('لا طلبات لهذا العميل', 'No customer requests for this customer')}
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
