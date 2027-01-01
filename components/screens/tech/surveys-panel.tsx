'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, DataTable, ErrorState, MonthPickerField, Skeleton, Surface, TextField } from '@/components/ui';
import { isAccessDenied } from '@/lib/dyar-api';
import { queryCacheIdentity } from '@/lib/query-cache';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import { RESOURCE_FAMILIES } from '@/lib/sync/registry';
import type { Lang } from '@/lib/dyar-types';
import { isoToDatetimeLocal } from '@/lib/business-time';
import { matchesTechRecord, monthBounds, shiftMonth } from '@/lib/tech-record';
import { downloadTechFile, getTechSurvey, listTechSurveys, type TechSurveyRow } from '@/lib/tech-api';
import { requestSourceLabel, surveyStatusLabel } from '@/lib/tech-labels';
import { BackLink, CrmIcon, PageIntro, TechFilePreview, TechPager, TechStatus, TechToolbar, later, tFor, useDebouncedSearch } from './tech-ui';

export function TechSurveysPanel({
  lang,
  visible,
  recordId,
  projectId,
  view,
  can,
  fmtDateTime,
  drawerDirty,
  onOpenList,
  onOpenRecord,
  onView,
  onSchedule,
  onReschedule,
  onComplete,
  onApprove,
  onCancel,
  onAttach,
  onToast,
  busy,
}: {
  lang: Lang;
  visible: boolean;
  recordId: string | null;
  projectId: string | null;
  view: string | null;
  can: (code: string) => boolean;
  fmtDateTime: (iso: string) => string;
  drawerDirty?: boolean;
  onOpenList: () => void;
  onOpenRecord: (id: string) => void;
  onView: (view: 'list' | 'calendar') => void;
  onSchedule: () => void;
  onReschedule: (survey: TechSurveyRow) => void;
  onComplete: (survey: TechSurveyRow) => void;
  onApprove: (id: string) => void;
  onCancel: (id: string) => void;
  onAttach: (id: string, file: File) => void;
  onToast: (msg: string, tone?: 'success' | 'danger') => void;
  busy: boolean;
}) {
  const t = tFor(lang);
  const tRef = useRef(t);
  tRef.current = t;
  const { search, onSearch, q } = useDebouncedSearch();
  const [rows, setRows] = useState<TechSurveyRow[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [detail, setDetail] = useState<TechSurveyRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const gen = useRef(0);
  const calendar = view === 'calendar';
  const sessionKey = `${recordId || 'list'}:${projectId || ''}:${queryCacheIdentity()}`;
  const live = matchesTechRecord(recordId, detail?.id, detail?.code);

  const load = useCallback(
    async (fresh = false) => {
      const n = ++gen.current;
      const epoch = getSyncEpoch();
      const identity = queryCacheIdentity();
      const translate = tRef.current;
      setError(null);
      const init = fresh ? { skipCache: true } : {};
      try {
        if (recordId) {
          const next = await getTechSurvey(recordId, init);
          if (n !== gen.current || epoch !== getSyncEpoch() || identity !== queryCacheIdentity()) return;
          if (!matchesTechRecord(recordId, next.id, next.code)) {
            setDetail(null);
            setError(translate('المعاينة غير موجودة', 'Survey not found'));
            return;
          }
          setDetail(next);
        } else {
          const range = monthBounds(month);
          const next = await listTechSurveys(
            calendar
              ? { q, limit: 100, offset: 0, projectId: projectId || undefined, from: range.from, to: range.to }
              : { q, limit: 25, offset, projectId: projectId || undefined },
            init
          );
          if (n !== gen.current || epoch !== getSyncEpoch() || identity !== queryCacheIdentity()) return;
          setRows(next.items);
          setTotal(next.total);
          setDetail(null);
        }
      } catch (err) {
        if (n !== gen.current) return;
        setDetail(null);
        if (isAccessDenied(err)) setError(translate('غير مصرح', 'Forbidden'));
        else setError(err instanceof Error ? err.message : translate('تعذر التحميل', 'Unable to load'));
      } finally {
        if (n === gen.current) setLoading(false);
      }
    },
    [calendar, month, offset, projectId, q, recordId]
  );

  useEffect(() => {
    if (!visible) return;
    setLoading(true);
    if (recordId) setDetail(null);
    return later(() => void load());
  }, [visible, load, sessionKey, recordId]);

  useResourceSync([RESOURCE_FAMILIES.techSurveys], {
    visible,
    dirty: Boolean(drawerDirty),
    onInvalidate: ({ fresh }) => void load(fresh),
    onConflict: () =>
      onToast(
        t('تم تحديث السجل من موظف آخر. احفظ مسودتك قبل إعادة التحميل.', 'Another employee updated this record. Keep your draft, then reload to inspect the latest version.'),
        'danger'
      ),
  });

  const days = useMemo(() => {
    const { from, to } = monthBounds(month);
    const start = new Date(`${from}T00:00:00`);
    const end = new Date(`${to}T00:00:00`);
    const list: Array<{ iso: string; items: TechSurveyRow[] }> = [];
    for (let cursor = new Date(start); cursor < end; cursor.setDate(cursor.getDate() + 1)) {
      const iso = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
      list.push({
        iso,
        items: rows.filter((row) => isoToDatetimeLocal(row.scheduledAt || '').slice(0, 10) === iso),
      });
    }
    return list;
  }, [month, rows]);

  if (error) return <ErrorState message={error} />;
  if (loading && !rows.length && !detail) return <Skeleton className="h-40" />;

  if (recordId && live && detail) {
    const locked = detail.status === 'completed' || detail.status === 'cancelled';
    return (
      <div className="flex flex-col gap-4">
        <BackLink onClick={onOpenList}>{t('كل المعاينات', 'All surveys')}</BackLink>
        <PageIntro
          title={detail.code}
          description={`${detail.customerName || '—'} · ${detail.projectCode || ''}`}
          count={surveyStatusLabel(detail.status, lang)}
          actions={
            <div className="flex flex-wrap gap-2">
              {can('surveys.approve') && (detail.status === 'pending_approval' || detail.status === 'proposed') ? (
                <Button size="sm" disabled={busy} onClick={() => onApprove(detail.id)}>{t('اعتماد الموعد', 'Approve appointment')}</Button>
              ) : null}
              {can('surveys.complete') && detail.status === 'scheduled' ? (
                <Button size="sm" onClick={() => onComplete(detail)}>{t('إكمال المعاينة', 'Complete survey')}</Button>
              ) : null}
              {can('surveys.schedule') && !locked ? (
                <Button size="sm" variant="outline" onClick={() => onReschedule(detail)}>{t('إعادة الجدولة', 'Reschedule')}</Button>
              ) : null}
              {can('surveys.schedule') && !locked ? (
                <Button size="sm" variant="danger" disabled={busy} onClick={() => onCancel(detail.id)}>{t('إلغاء', 'Cancel')}</Button>
              ) : null}
            </div>
          }
        />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Surface className="flex flex-col gap-2 p-4">
            <p><span className="text-on-surface-variant">{t('المهندس', 'Engineer')}: </span>{lang === 'ar' ? detail.engineerAr : detail.engineerEn || '—'}</p>
            <p><span className="text-on-surface-variant">{t('الموعد', 'Appointment')}: </span>{detail.scheduledAt ? fmtDateTime(detail.scheduledAt) : '—'}</p>
            <p><span className="text-on-surface-variant">{t('المساحة المسجلة', 'Registered area')}: </span>{detail.registeredAreaM2 || '—'}</p>
            <p><span className="text-on-surface-variant">{t('المساحة المقاسة', 'Measured area')}: </span>{detail.measuredAreaM2 || '—'}</p>
            {detail.floorNotes ? <p>{t('الأرضيات', 'Floors')}: {detail.floorNotes}</p> : null}
            {detail.wallNotes ? <p>{t('الحوائط', 'Walls')}: {detail.wallNotes}</p> : null}
            {detail.electricalNotes ? <p>{t('الكهرباء', 'Electrical')}: {detail.electricalNotes}</p> : null}
            {detail.plumbingNotes ? <p>{t('السباكة', 'Plumbing')}: {detail.plumbingNotes}</p> : null}
            {detail.generalNotes ? <p>{t('ملاحظات', 'Notes')}: {detail.generalNotes}</p> : null}
            {detail.notes ? <p>{t('ملاحظات الجدولة', 'Schedule notes')}: {detail.notes}</p> : null}
          </Surface>
          <Surface className="flex flex-col gap-3 p-4">
            <h3 className="font-headline text-headline-sm">{t('المرفقات', 'Attachments')}</h3>
            {can('surveys.complete') && !locked ? (
              <input type="file" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) onAttach(detail.id, file); }} />
            ) : null}
            {(detail.history || []).length ? (
              <div className="rounded border border-outline-variant p-2">
                <h4 className="mb-1 font-label text-label-sm">{t('سجل المواعيد', 'Schedule history')}</h4>
                {(detail.history || []).map((row, index) => (
                  <p key={`${row.proposed_at || index}`} className="font-caption text-caption text-on-surface-variant">
                    {row.proposed_at ? fmtDateTime(row.proposed_at) : '—'} · {surveyStatusLabel(row.status, lang)}
                    {row.request_source ? ` · ${requestSourceLabel(row.request_source, lang)}` : ''}
                  </p>
                ))}
              </div>
            ) : null}
            {(detail.documents || []).map((doc) => (
              <div key={doc.file_id} className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-body text-body-sm">{doc.original_name}</span>
                  {can('files.read') ? (
                    <Button size="sm" variant="ghost" onClick={() => void downloadTechFile(doc.file_id, doc.original_name || 'survey')}>{t('تنزيل', 'Download')}</Button>
                  ) : null}
                </div>
                {can('files.read') ? <TechFilePreview fileId={doc.file_id} mime={doc.mime_type} name={doc.original_name} /> : null}
              </div>
            ))}
          </Surface>
        </div>
      </div>
    );
  }

  if (recordId && !loading && !live) {
    return <ErrorState message={t('المعاينة غير موجودة', 'Survey not found')} />;
  }

  const headers = lang === 'ar' ? ['سبت', 'أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة'] : ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

  return (
    <div className="flex flex-col gap-4">
      <PageIntro
        title={t('المعاينات الميدانية', 'Site surveys')}
        description={projectId ? t('معاينات ملف العمل المحدد', 'Surveys for the selected workspace') : t('جدولة واعتماد وإكمال المعاينات', 'Schedule, approve, and complete surveys')}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={calendar ? 'outline' : 'secondary'} onClick={() => onView('list')}>{t('قائمة', 'List')}</Button>
            <Button size="sm" variant={calendar ? 'secondary' : 'outline'} onClick={() => onView('calendar')}>{t('تقويم', 'Calendar')}</Button>
            {can('surveys.schedule') ? <Button size="sm" onClick={onSchedule}>{t('جدولة معاينة', 'Schedule survey')}</Button> : null}
          </div>
        }
      />
      <TechToolbar search={search} onSearch={(value) => { onSearch(value); setOffset(0); }} searchLabel={t('بحث بالكود أو المشروع', 'Search code or project')} />
      {calendar ? (
        <Surface className="p-4">
          <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-headline text-[18px] font-semibold">
              {new Date(`${month}-01T00:00:00`).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', { month: 'long', year: 'numeric' })}
            </h3>
            <div className="flex items-center gap-1">
              <Button size="sm" variant="ghost" className="h-8 w-8 min-h-8 px-0" aria-label={t('الشهر السابق', 'Previous month')} onClick={() => setMonth((current) => shiftMonth(current, -1))}>
                <CrmIcon name={lang === 'ar' ? 'chevron_right' : 'chevron_left'} />
              </Button>
              <Button size="sm" variant="outline" onClick={() => setMonth(new Date().toISOString().slice(0, 7))}>{t('اليوم', 'Today')}</Button>
              <Button size="sm" variant="ghost" className="h-8 w-8 min-h-8 px-0" aria-label={t('الشهر التالي', 'Next month')} onClick={() => setMonth((current) => shiftMonth(current, 1))}>
                <CrmIcon name={lang === 'ar' ? 'chevron_left' : 'chevron_right'} />
              </Button>
            </div>
          </header>
          <MonthPickerField lang={lang} label={t('الشهر', 'Month')} value={month} onChange={setMonth} />
          <div className="mb-2 mt-3 grid grid-cols-7 gap-1 text-center font-label text-label-sm text-on-surface-variant">
            {headers.map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {(() => {
              const start = new Date(`${month}-01T00:00:00`);
              const leading = (start.getDay() + 1) % 7;
              const cells = [
                ...Array.from({ length: leading }, (_, index) => ({ iso: `pad-${index}`, items: [] as TechSurveyRow[], muted: true, label: '' })),
                ...days.map((day) => ({ ...day, muted: false, label: day.iso.slice(8) })),
              ];
              return cells.map((day) => (
                <div
                  key={day.iso}
                  className={`flex min-h-[88px] flex-col gap-1 rounded border p-1 text-start ${
                    day.muted ? 'border-transparent text-on-surface-variant/40' : 'border-outline-variant bg-surface'
                  }`}
                >
                  <span className="px-1 font-label text-label-sm tabular-nums">{day.label}</span>
                  {day.items.map((row) => (
                    <button
                      key={row.id}
                      type="button"
                      className="truncate rounded bg-primary-container px-1 py-0.5 text-start font-mono text-[11px] text-on-primary-container"
                      onClick={() => onOpenRecord(row.code || row.id)}
                    >
                      {row.code}
                    </button>
                  ))}
                </div>
              ));
            })()}
          </div>
        </Surface>
      ) : (
        <DataTable
          rows={rows}
          rowKey={(row) => row.id}
          empty={t('لا معاينات', 'No surveys')}
          columns={[
            { key: 'code', header: t('الكود', 'Code'), render: (row) => (
              <button type="button" className="font-mono text-info underline" dir="ltr" onClick={() => onOpenRecord(row.code || row.id)}>{row.code}</button>
            ) },
            { key: 'projectCode', header: t('المشروع', 'Project'), render: (row) => row.projectCode || '—' },
            { key: 'customerName', header: t('العميل', 'Customer'), render: (row) => row.customerName || '—' },
            { key: 'engineer', header: t('المهندس', 'Engineer'), render: (row) => (lang === 'ar' ? row.engineerAr : row.engineerEn) || '—' },
            { key: 'status', header: t('الحالة', 'Status'), render: (row) => <TechStatus code={row.status} label={surveyStatusLabel(row.status, lang)} /> },
            { key: 'scheduledAt', header: t('الموعد', 'When'), render: (row) => (row.scheduledAt ? fmtDateTime(row.scheduledAt) : '—') },
          ]}
        />
      )}
      {calendar ? null : <TechPager lang={lang} total={total} limit={25} offset={offset} onPage={setOffset} />}
    </div>
  );
}

export function SurveyCompleteFields({
  form,
  setForm,
  t,
}: {
  form: Record<string, string>;
  setForm: (next: Record<string, string>) => void;
  t: (ar: string, en: string) => string;
}) {
  return (
    <>
      <TextField label={t('المساحة المسجلة', 'Registered area')} value={form.registeredAreaM2 || ''} onChange={(e) => setForm({ ...form, registeredAreaM2: e.target.value })} />
      <TextField label={t('المساحة المقاسة', 'Measured area')} value={form.measuredAreaM2 || ''} onChange={(e) => setForm({ ...form, measuredAreaM2: e.target.value })} />
      <TextField label={t('ملاحظات الأرضيات', 'Floor notes')} value={form.floorNotes || ''} onChange={(e) => setForm({ ...form, floorNotes: e.target.value })} />
      <TextField label={t('ملاحظات الحوائط', 'Wall notes')} value={form.wallNotes || ''} onChange={(e) => setForm({ ...form, wallNotes: e.target.value })} />
      <TextField label={t('ملاحظات الكهرباء', 'Electrical notes')} value={form.electricalNotes || ''} onChange={(e) => setForm({ ...form, electricalNotes: e.target.value })} />
      <TextField label={t('ملاحظات السباكة', 'Plumbing notes')} value={form.plumbingNotes || ''} onChange={(e) => setForm({ ...form, plumbingNotes: e.target.value })} />
      <TextField label={t('ملاحظات عامة', 'General notes')} value={form.generalNotes || ''} onChange={(e) => setForm({ ...form, generalNotes: e.target.value })} />
    </>
  );
}
