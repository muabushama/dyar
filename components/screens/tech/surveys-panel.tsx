'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, DataTable, ErrorState, Skeleton, Surface, TextField } from '@/components/ui';
import { isAccessDenied } from '@/lib/dyar-api';
import { queryCacheIdentity } from '@/lib/query-cache';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import { RESOURCE_FAMILIES } from '@/lib/sync/registry';
import type { Lang } from '@/lib/dyar-types';
import { downloadTechFile, getTechSurvey, listTechSurveys, type TechSurveyRow } from '@/lib/tech-api';
import { requestSourceLabel, surveyStatusLabel } from '@/lib/tech-labels';
import { BackLink, PageIntro, TechFilePreview, TechPager, TechStatus, TechToolbar, later, tFor } from './tech-ui';

export function TechSurveysPanel({
  lang,
  visible,
  recordId,
  projectId,
  view,
  can,
  fmtDateTime,
  onOpenList,
  onOpenRecord,
  onView,
  onSchedule,
  onReschedule,
  onComplete,
  onApprove,
  onCancel,
  onAttach,
  busy,
}: {
  lang: Lang;
  visible: boolean;
  recordId: string | null;
  projectId: string | null;
  view: string | null;
  can: (code: string) => boolean;
  fmtDateTime: (iso: string) => string;
  onOpenList: () => void;
  onOpenRecord: (id: string) => void;
  onView: (view: 'list' | 'calendar') => void;
  onSchedule: () => void;
  onReschedule: (survey: TechSurveyRow) => void;
  onComplete: (survey: TechSurveyRow) => void;
  onApprove: (id: string) => void;
  onCancel: (id: string) => void;
  onAttach: (id: string, file: File) => void;
  busy: boolean;
}) {
  const t = tFor(lang);
  const [rows, setRows] = useState<TechSurveyRow[]>([]);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const [detail, setDetail] = useState<TechSurveyRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const gen = useRef(0);
  const calendar = view === 'calendar';
  const sessionKey = `${recordId || 'list'}:${projectId || ''}:${queryCacheIdentity()}`;

  const load = useCallback(
    async (fresh = false) => {
      const n = ++gen.current;
      const epoch = getSyncEpoch();
      const identity = queryCacheIdentity();
      setError(null);
      const init = fresh ? { skipCache: true } : {};
      try {
        if (recordId) {
          const next = await getTechSurvey(recordId, init);
          if (n !== gen.current || epoch !== getSyncEpoch() || identity !== queryCacheIdentity()) return;
          setDetail(next);
        } else {
          const next = await listTechSurveys({ q, limit: 25, offset, projectId: projectId || undefined }, init);
          if (n !== gen.current || epoch !== getSyncEpoch() || identity !== queryCacheIdentity()) return;
          setRows(next.items);
          setTotal(next.total);
          setDetail(null);
        }
      } catch (err) {
        if (n !== gen.current) return;
        setDetail(null);
        if (isAccessDenied(err)) setError(t('غير مصرح', 'Forbidden'));
        else setError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
      } finally {
        if (n === gen.current) setLoading(false);
      }
    },
    [offset, projectId, q, recordId, t]
  );

  useEffect(() => {
    if (!visible) return;
    setLoading(true);
    if (recordId) setDetail(null);
    return later(() => void load());
  }, [visible, load, sessionKey, recordId]);

  useResourceSync([RESOURCE_FAMILIES.techSurveys], {
    visible,
    onInvalidate: ({ fresh }) => void load(fresh),
  });

  const byDay = useMemo(() => {
    const map = new Map<string, TechSurveyRow[]>();
    for (const row of rows) {
      const day = (row.scheduledAt || '').slice(0, 10);
      if (!day) continue;
      const list = map.get(day) || [];
      list.push(row);
      map.set(day, list);
    }
    return map;
  }, [rows]);

  if (error) return <ErrorState message={error} />;
  if (loading && !rows.length && !detail) return <Skeleton className="h-40" />;

  if (recordId && detail?.id) {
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

  if (recordId && !loading && !detail) {
    return <ErrorState message={t('المعاينة غير موجودة', 'Survey not found')} />;
  }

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
      <TechToolbar search={q} onSearch={(value) => { setQ(value); setOffset(0); }} searchLabel={t('بحث بالكود أو المشروع', 'Search code or project')} />
      {calendar ? (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {[...byDay.entries()].map(([day, items]) => (
            <Surface key={day} className="p-3">
              <p className="mb-2 font-mono text-caption" dir="ltr">{day}</p>
              {items.map((row) => (
                <button key={row.id} type="button" className="mb-1 flex w-full items-center justify-between rounded bg-surface-subtle px-2 py-1 text-start" onClick={() => onOpenRecord(row.code || row.id)}>
                  <span>{row.code}</span>
                  <TechStatus code={row.status} label={surveyStatusLabel(row.status, lang)} />
                </button>
              ))}
            </Surface>
          ))}
        </div>
      ) : (
        <DataTable
          rows={rows}
          rowKey={(row) => row.id}
          empty={t('لا معاينات', 'No surveys')}
          columns={[
            { key: 'code', header: t('الكود', 'Code'), render: (row) => (
              <button type="button" className="font-mono text-primary underline" dir="ltr" onClick={() => onOpenRecord(row.code || row.id)}>{row.code}</button>
            ) },
            { key: 'projectCode', header: t('المشروع', 'Project'), render: (row) => row.projectCode || '—' },
            { key: 'customerName', header: t('العميل', 'Customer'), render: (row) => row.customerName || '—' },
            { key: 'engineer', header: t('المهندس', 'Engineer'), render: (row) => (lang === 'ar' ? row.engineerAr : row.engineerEn) || '—' },
            { key: 'status', header: t('الحالة', 'Status'), render: (row) => <TechStatus code={row.status} label={surveyStatusLabel(row.status, lang)} /> },
            { key: 'scheduledAt', header: t('الموعد', 'When'), render: (row) => (row.scheduledAt ? fmtDateTime(row.scheduledAt) : '—') },
          ]}
        />
      )}
      <TechPager lang={lang} total={total} limit={25} offset={offset} onPage={setOffset} />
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
