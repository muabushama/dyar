'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, DataTable, ErrorState, Skeleton, Surface, TextAreaField } from '@/components/ui';
import { isAccessDenied } from '@/lib/dyar-api';
import { queryCacheIdentity } from '@/lib/query-cache';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import { RESOURCE_FAMILIES } from '@/lib/sync/registry';
import type { Lang } from '@/lib/dyar-types';
import { downloadTechFile, getTechDrawing, listTechDrawings, type TechDrawingDetail, type TechDrawingRow } from '@/lib/tech-api';
import { matchesTechRecord } from '@/lib/tech-record';
import { drawingKindLabel, drawingStatusLabel } from '@/lib/tech-labels';
import { BackLink, PageIntro, TechFilePreview, TechPager, TechStatus, TechToolbar, later, tFor, useDebouncedSearch } from './tech-ui';

export function TechDrawingsPanel({
  lang,
  visible,
  recordId,
  projectId,
  can,
  drawerDirty,
  onOpenList,
  onOpenRecord,
  onCreate,
  onUploadRevision,
  onReview,
  onToast,
  busy,
}: {
  lang: Lang;
  visible: boolean;
  recordId: string | null;
  projectId: string | null;
  can: (code: string) => boolean;
  drawerDirty?: boolean;
  onOpenList: () => void;
  onOpenRecord: (id: string) => void;
  onCreate: () => void;
  onUploadRevision: (id: string, file: File, notes?: string) => void;
  onReview: (id: string, action: 'approve' | 'request_revision', notes?: string) => void;
  onToast?: (msg: string, tone?: 'success' | 'danger') => void;
  busy: boolean;
}) {
  const t = tFor(lang);
  const tRef = useRef(t);
  tRef.current = t;
  const { search, onSearch, q } = useDebouncedSearch();
  const [rows, setRows] = useState<TechDrawingRow[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [detail, setDetail] = useState<TechDrawingDetail | null>(null);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const gen = useRef(0);
  const sessionKey = `${recordId || 'list'}:${projectId || ''}:${queryCacheIdentity()}`;
  const reviewDirty = Boolean(notes.trim());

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
          const next = await getTechDrawing(recordId, init);
          if (n !== gen.current || epoch !== getSyncEpoch() || identity !== queryCacheIdentity()) return;
          if (!matchesTechRecord(recordId, next.drawing?.id, next.drawing?.code)) {
            setDetail(null);
            setError(translate('الرسمة غير موجودة', 'Drawing not found'));
            return;
          }
          setDetail(next);
        } else {
          const next = await listTechDrawings({ q, limit: 25, offset, projectId: projectId || undefined }, init);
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
    [offset, projectId, q, recordId]
  );

  useEffect(() => {
    if (!visible) return;
    setLoading(true);
    if (recordId) setDetail(null);
    return later(() => void load());
  }, [visible, load, sessionKey, recordId]);

  useResourceSync([RESOURCE_FAMILIES.techDrawings], {
    visible,
    dirty: Boolean(drawerDirty) || reviewDirty,
    onInvalidate: ({ fresh }) => void load(fresh),
    onConflict: () =>
      onToast?.(
        t('تم تحديث السجل من موظف آخر. احفظ مسودتك قبل إعادة التحميل.', 'Another employee updated this record. Keep your draft, then reload to inspect the latest version.'),
        'danger'
      ),
  });

  const drawing = detail?.drawing;
  const live = matchesTechRecord(recordId, drawing?.id, drawing?.code);
  const revisions = detail?.revisions || [];
  const latest = revisions[revisions.length - 1];
  const locked = drawing?.status === 'approved' || drawing?.status === 'issued';

  if (error) return <ErrorState message={error} />;
  if (loading && !rows.length && !detail) return <Skeleton className="h-40" />;

  if (recordId && live && drawing?.id) {
    return (
      <div className="flex flex-col gap-4">
        <BackLink onClick={onOpenList}>{t('مكتبة الرسومات', 'Drawings library')}</BackLink>
        <PageIntro
          title={String(drawing.title || drawing.code)}
          description={`${drawing.project_code || ''} · ${drawingKindLabel(String(drawing.drawing_kind || ''), lang)}`}
          count={drawingStatusLabel(String(drawing.status), lang)}
          actions={
            <div className="flex flex-wrap gap-2">
              {can('drawings.review') && !locked ? (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => { onReview(String(drawing.id), 'request_revision', notes); setNotes(''); }}>
                  {t('طلب تعديل', 'Request revision')}
                </Button>
              ) : null}
              {can('drawings.approve') && !locked ? (
                <Button size="sm" disabled={busy} onClick={() => { onReview(String(drawing.id), 'approve', notes); setNotes(''); }}>
                  {t('اعتماد', 'Approve')}
                </Button>
              ) : null}
            </div>
          }
        />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Surface className="lg:col-span-2 p-4">
            {latest && can('files.read') ? (
              <TechFilePreview fileId={latest.file_id} mime={latest.mime_type} name={latest.original_name} />
            ) : (
              <p className="font-body text-body-sm text-on-surface-variant">{t('لا توجد نسخة للعرض', 'No revision to preview')}</p>
            )}
            {can('drawings.upload') && !locked ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input type="file" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) { onUploadRevision(String(drawing.id), file, notes); setNotes(''); event.target.value = ''; } }} />
              </div>
            ) : null}
            {!locked ? (
              <TextAreaField className="mt-3" label={t('ملاحظات المراجعة', 'Review notes')} value={notes} onChange={(e) => setNotes(e.target.value)} />
            ) : null}
          </Surface>
          <Surface className="flex flex-col gap-2 p-4">
            <h3 className="font-headline text-headline-sm">{t('سجل النسخ', 'Revision history')}</h3>
            {revisions.map((row) => (
              <div key={row.id} className="rounded border border-outline-variant p-2">
                <p className="font-label text-label-sm">R{String(row.revision_no).padStart(2, '0')} · {row.original_name}</p>
                {can('files.read') ? (
                  <Button size="sm" variant="ghost" onClick={() => void downloadTechFile(row.file_id, row.original_name || 'drawing')}>{t('تنزيل', 'Download')}</Button>
                ) : null}
              </div>
            ))}
          </Surface>
        </div>
      </div>
    );
  }

  if (recordId && !loading && !live) {
    return <ErrorState message={t('الرسمة غير موجودة', 'Drawing not found')} />;
  }

  return (
    <div className="flex flex-col gap-4">
      <PageIntro
        title={t('الرسومات والتصميمات', 'Drawings & designs')}
        description={t('مكتبة 2D/3D ومراجعات الملفات', '2D/3D library and file revisions')}
        actions={can('drawings.upload') ? <Button size="sm" onClick={onCreate}>{t('رفع رسمة', 'Upload drawing')}</Button> : null}
      />
      <TechToolbar search={search} onSearch={(value) => { onSearch(value); setOffset(0); }} searchLabel={t('بحث بالعنوان أو الكود', 'Search title or code')} />
      <DataTable
        rows={rows}
        rowKey={(row) => row.id}
        empty={t('لا رسومات', 'No drawings')}
        columns={[
          { key: 'code', header: t('الكود', 'Code'), render: (row) => (
            <button type="button" className="font-mono text-info underline" dir="ltr" onClick={() => onOpenRecord(row.code || row.id)}>{row.code}</button>
          ) },
          { key: 'title', header: t('العنوان', 'Title'), render: (row) => row.title || '—' },
          { key: 'project_code', header: t('المشروع', 'Project'), render: (row) => row.project_code || '—' },
          { key: 'drawing_kind', header: '2D/3D', render: (row) => drawingKindLabel(row.drawing_kind, lang) },
          { key: 'status', header: t('الحالة', 'Status'), render: (row) => <TechStatus code={row.status} label={drawingStatusLabel(row.status, lang)} /> },
        ]}
      />
      <TechPager lang={lang} total={total} limit={25} offset={offset} onPage={setOffset} />
    </div>
  );
}
