'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { hrefForTechTab, parseAppLocation, withView, type TechTab } from '@/lib/nav/routes';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import { RESOURCE_FAMILIES } from '@/lib/sync/registry';
import {
  Button,
  Cluster,
  ComboboxField,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  Page,
  SelectField,
  Skeleton,
  Surface,
  TextField,
} from '@/components/ui';
import { useDyar } from '@/lib/dyar-context';
import { isAccessDenied } from '@/lib/dyar-api';
import { peekQueryCache, queryCacheIdentity } from '@/lib/query-cache';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
import {
  addTechRequirement,
  approveTechBoq,
  approveTechSurvey,
  cancelTechSurvey,
  cloneTechBoq,
  completeTechSurvey,
  createTechBoq,
  createTechDrawing,
  createTechSurvey,
  deleteTechBoqLine,
  downloadTechFile,
  getTechBoq,
  getTechDrawing,
  getTechOverview,
  getTechRoom,
  getTechSurvey,
  getTechWorkspace,
  handoffTechBoq,
  listTechBoqs,
  listTechDrawings,
  listTechEngineers,
  listTechProducts,
  listTechRooms,
  listTechSurveys,
  listTechUom,
  listTechWorkspaces,
  reviewTechDrawing,
  submitTechBoq,
  uploadDrawingRevision,
  uploadSurveyDocument,
  upsertTechBoqLine,
  upsertTechRoom,
} from '@/lib/tech-api';

const TABS: Array<{ id: TechTab; ar: string; en: string; family: string }> = [
  { id: 'overview', ar: 'نظرة عامة', en: 'Overview', family: RESOURCE_FAMILIES.techOverview },
  { id: 'workspaces', ar: 'ملفات العمل', en: 'Technical Workspaces', family: RESOURCE_FAMILIES.techWorkspaces },
  { id: 'surveys', ar: 'المعاينات', en: 'Site Surveys', family: RESOURCE_FAMILIES.techSurveys },
  { id: 'drawings', ar: 'الرسومات والتصميمات', en: 'Drawings & Designs', family: RESOURCE_FAMILIES.techDrawings },
  { id: 'requirements', ar: 'متطلبات العملاء', en: 'Customer Requirements', family: RESOURCE_FAMILIES.techRequirements },
  { id: 'boq', ar: 'حصر الكميات والمقايسات', en: 'Quantity Takeoff & BOQ', family: RESOURCE_FAMILIES.techBoq },
];

function later(run: () => void) {
  let cancelled = false;
  queueMicrotask(() => {
    if (!cancelled) run();
  });
  return () => {
    cancelled = true;
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

export function TechShell() {
  const { lang, session, showToast } = useDyar();
  const pathname = usePathname() || '/tech';
  const searchParams = useSearchParams();
  const router = useRouter();
  const location = parseAppLocation(pathname, searchParams.toString());
  const tab = location.techTab;
  const t = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  const can = useCallback((code: string) => Boolean(session?.isRoot || session?.permissions.includes(code)), [session]);
  const setTab = (next: TechTab, recordId?: string | null) => {
    const href = hrefForTechTab(next, recordId);
    router.push(next === 'surveys' && location.view ? withView(href, location.view) : href);
  };

  const [error, setError] = useState<string | null>(null);
  const [overview, setOverview] = useState<Record<string, unknown> | null>(
    () => peekQueryCache<Record<string, unknown>>('/api/tech/overview')?.value ?? null
  );
  const [workspaces, setWorkspaces] = useState<Array<Record<string, unknown>>>([]);
  const [surveys, setSurveys] = useState<Array<Record<string, unknown>>>([]);
  const [drawings, setDrawings] = useState<Array<Record<string, unknown>>>([]);
  const [rooms, setRooms] = useState<Array<Record<string, unknown>>>([]);
  const [boqs, setBoqs] = useState<Array<Record<string, unknown>>>([]);
  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [drawer, setDrawer] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [engineers, setEngineers] = useState<Array<{ id: string; arName: string; enName: string }>>([]);
  const [uom, setUom] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [products, setProducts] = useState<Array<Record<string, unknown>>>([]);
  const [busy, setBusy] = useState(false);
  const gen = useRef(0);

  const family = TABS.find((item) => item.id === tab)?.family || RESOURCE_FAMILIES.techOverview;

  const loadList = useCallback(
    async (fresh = false) => {
      if (!can('technical_office.read')) {
        setError(t('غير مصرح', 'Forbidden'));
        setLoading(false);
        return;
      }
      const epoch = getSyncEpoch();
      const identity = queryCacheIdentity();
      const n = ++gen.current;
      setError(null);
      const init = fresh ? { skipCache: true } : {};
      const stillCurrent = () => n === gen.current && epoch === getSyncEpoch() && identity === queryCacheIdentity();
      try {
        if (tab === 'overview') {
          const data = await getTechOverview(init);
          if (!stillCurrent()) return;
          setOverview(data);
        }
        if (tab === 'workspaces' && !location.recordId) {
          const data = await listTechWorkspaces({}, init);
          if (!stillCurrent()) return;
          setWorkspaces(data.items);
        }
        if (tab === 'workspaces' && location.recordId) {
          const data = await getTechWorkspace(location.recordId, init);
          if (!stillCurrent()) return;
          setDetail(data);
        }
        if (tab === 'surveys' && !location.recordId) {
          const data = await listTechSurveys({}, init);
          if (!stillCurrent()) return;
          setSurveys(data.items);
        }
        if (tab === 'surveys' && location.recordId) {
          const data = await getTechSurvey(location.recordId, init);
          if (!stillCurrent()) return;
          setDetail(data);
        }
        if (tab === 'drawings' && !location.recordId) {
          const data = await listTechDrawings({}, init);
          if (!stillCurrent()) return;
          setDrawings(data.items);
        }
        if (tab === 'drawings' && location.recordId) {
          const data = await getTechDrawing(location.recordId, init);
          if (!stillCurrent()) return;
          setDetail(data);
        }
        if (tab === 'requirements' && !location.recordId) {
          const data = await listTechRooms({}, init);
          if (!stillCurrent()) return;
          setRooms(data.items);
        }
        if (tab === 'requirements' && location.recordId) {
          const data = await getTechRoom(location.recordId, init);
          if (!stillCurrent()) return;
          setDetail(data);
        }
        if (tab === 'boq' && !location.recordId) {
          const data = await listTechBoqs({}, init);
          if (!stillCurrent()) return;
          setBoqs(data.items);
        }
        if (tab === 'boq' && location.recordId) {
          const data = await getTechBoq(location.recordId, init);
          if (!stillCurrent()) return;
          setDetail(data);
        }
      } catch (err) {
        if (!stillCurrent()) return;
        if (isAccessDenied(err)) setError(t('غير مصرح', 'Forbidden'));
        else setError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
      } finally {
        if (stillCurrent()) setLoading(false);
      }
    },
    [can, location.recordId, tab]
  );

  useEffect(() => later(() => void loadList()), [loadList]);

  const [visible, setVisible] = useState(() => (typeof document === 'undefined' ? true : document.visibilityState !== 'hidden'));
  useEffect(() => {
    const onVis = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const formDirty = Boolean(drawer) && !busy;

  useResourceSync([family], {
    visible,
    dirty: formDirty,
    onInvalidate: ({ fresh }) => {
      void loadList(fresh);
    },
  });

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      showToast(ok);
      setDrawer(null);
      setForm({});
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('فشلت العملية', 'Action failed'));
    } finally {
      setBusy(false);
    }
  };

  const openLookups = (needEngineers = false, needProducts = false) => {
    void listTechWorkspaces({ limit: 100 }).then((data) => setWorkspaces(data.items || [])).catch(() => setWorkspaces([]));
    void listTechUom().then((data) => setUom(data.items || [])).catch(() => setUom([]));
    if (needEngineers) {
      void listTechEngineers()
        .then((data) => setEngineers(data.items || []))
        .catch(() => setEngineers([]));
    }
    if (needProducts) {
      void listTechProducts('')
        .then((data) => setProducts(data.items || []))
        .catch(() => setProducts([]));
    }
  };

  const projectOptions = useMemo(
    () =>
      workspaces.map((row) => ({
        value: String(row.id),
        label: `${String(row.code || '')} — ${String(row.customer_name || row.ar_name || row.en_name || '')}`,
      })),
    [workspaces]
  );

  if (!can('technical_office.read')) {
    return (
      <Page>
        <ErrorState message={t('لا صلاحية لعرض المكتب الفني', 'You cannot view the Technical Office')} />
      </Page>
    );
  }

  const counts = (overview?.counts || {}) as Record<string, number>;
  const incoming = Array.isArray(overview?.incoming) ? (overview.incoming as Array<Record<string, unknown>>) : [];
  const drawing = asRecord(detail?.drawing);
  const room = asRecord(detail?.room);
  const boq = asRecord(detail?.boq);
  const revisions = Array.isArray(detail?.revisions) ? (detail.revisions as Array<Record<string, unknown>>) : [];
  const requirements = Array.isArray(detail?.requirements) ? (detail.requirements as Array<Record<string, unknown>>) : [];
  const lines = Array.isArray(detail?.lines) ? (detail.lines as Array<Record<string, unknown>>) : [];

  return (
    <Page>
      <div className="flex flex-col gap-4">
        <header>
          <h1 className="font-headline text-headline-lg text-primary">{t('المكتب الفني', 'Technical Office')}</h1>
          <p className="text-on-surface-variant">{t('معاينات ورسومات ومتطلبات وحصر كميات مرتبط بالمشروع التمهيدي', 'Surveys, drawings, requirements, and BOQ on the preliminary project')}</p>
        </header>
        <nav className="flex flex-wrap gap-2 border-b border-outline-variant pb-2">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`px-3 py-1.5 rounded-md font-label text-label-md ${tab === item.id ? 'bg-primary text-on-primary' : 'bg-surface-container-low'}`}
              onClick={() => setTab(item.id)}
            >
              {lang === 'ar' ? item.ar : item.en}
            </button>
          ))}
        </nav>
        {error ? <ErrorState message={error} /> : null}
        {loading && !overview && !workspaces.length ? <Skeleton className="h-32" /> : null}

        {tab === 'overview' && overview ? (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {(
                [
                  ['workspaces', t('ملفات العمل', 'Workspaces'), 'workspaces'],
                  ['upcomingSurveys', t('معاينات قادمة', 'Upcoming surveys'), 'surveys'],
                  ['surveysAwaitingApproval', t('بانتظار اعتماد المعاينة', 'Surveys awaiting approval'), 'surveys'],
                  ['pendingDrawings', t('رسومات قيد العمل', 'Pending drawings'), 'drawings'],
                  ['drawingsAwaitingReview', t('رسومات للمراجعة', 'Drawings awaiting review'), 'drawings'],
                  ['incompleteRequirements', t('متطلبات ناقصة', 'Incomplete requirements'), 'requirements'],
                  ['draftBoqs', t('مقايسات مسودة', 'Draft BOQs'), 'boq'],
                  ['boqsAwaitingReview', t('مقايسات للمراجعة', 'BOQs awaiting review'), 'boq'],
                ] as Array<[string, string, TechTab]>
              ).map(([key, label, target]) => (
                <button key={key} type="button" onClick={() => setTab(target)} className="text-start">
                  <Surface className="p-4">
                    <div className="text-label-sm text-on-surface-variant">{label}</div>
                    <div className="text-headline-md tabular-nums">{counts[key] ?? 0}</div>
                  </Surface>
                </button>
              ))}
            </div>
            {incoming.length ? (
              <Surface className="p-4">
                <h2 className="font-headline mb-2">{t('مشاريع تمهيدية واردة', 'Incoming preliminary projects')}</h2>
                <DataTable
                  rows={incoming}
                  rowKey={(row) => String(row.id)}
                  empty={t('لا مشاريع واردة', 'No incoming projects')}
                  columns={[
                    {
                      key: 'code',
                      header: t('الكود', 'Code'),
                      render: (row) => (
                        <button type="button" className="underline" onClick={() => setTab('workspaces', String(row.id))}>
                          {String(row.code)}
                        </button>
                      ),
                    },
                    { key: 'customer_name', header: t('العميل', 'Customer') },
                    { key: 'commercial_status', header: t('الحالة', 'Status') },
                  ]}
                />
              </Surface>
            ) : null}
          </>
        ) : null}

        {tab === 'workspaces' && !location.recordId ? (
          workspaces.length ? (
            <DataTable
              rows={workspaces}
              rowKey={(row) => String(row.id)}
              empty={t('لا ملفات عمل', 'No technical workspaces')}
              columns={[
                {
                  key: 'code',
                  header: t('الكود', 'Code'),
                  render: (row) => (
                    <button type="button" className="underline" onClick={() => setTab('workspaces', String(row.id))}>
                      {String(row.code)}
                    </button>
                  ),
                },
                { key: 'customer_name', header: t('العميل', 'Customer') },
                { key: 'unit_code', header: t('الوحدة', 'Unit') },
                { key: 'commercial_status', header: t('الحالة التجارية', 'Commercial') },
                { key: 'status', header: t('الحالة', 'Status') },
              ]}
            />
          ) : (
            <EmptyState message={t('لا ملفات عمل', 'No technical workspaces')} />
          )
        ) : null}

        {tab === 'workspaces' && detail ? (
          <Surface className="p-4 flex flex-col gap-3">
            <h2 className="font-headline">{String(asRecord(detail.project).code || '')}</h2>
            <p>{String(asRecord(detail.project).customer_name || '')}</p>
            {'contract' in asRecord(detail.project) ? (
              <p className="text-sm">{t('قيمة العقد ظاهرة للصلاحية المالية فقط', 'Contract amount visible only with financial permission')}</p>
            ) : (
              <p className="text-sm text-on-surface-variant">{t('المبالغ المالية مخفاة', 'Financial amounts hidden')}</p>
            )}
            <Cluster>
              <Button type="button" onClick={() => setTab('surveys')}>{t('المعاينات', 'Surveys')}</Button>
              <Button type="button" onClick={() => setTab('drawings')}>{t('الرسومات', 'Drawings')}</Button>
              <Button type="button" onClick={() => setTab('requirements')}>{t('المتطلبات', 'Requirements')}</Button>
              <Button type="button" onClick={() => setTab('boq')}>{t('المقايسة', 'BOQ')}</Button>
            </Cluster>
          </Surface>
        ) : null}

        {tab === 'surveys' && !location.recordId ? (
          <>
            <Button type="button" onClick={() => { openLookups(true); setDrawer('survey'); }} disabled={!can('surveys.schedule')}>
              {t('جدولة معاينة', 'Schedule survey')}
            </Button>
            {surveys.length ? (
              <DataTable
                rows={surveys}
                rowKey={(row) => String(row.id)}
                empty={t('لا معاينات', 'No surveys')}
                columns={[
                  {
                    key: 'code',
                    header: t('الكود', 'Code'),
                    render: (row) => (
                      <button type="button" className="underline" onClick={() => setTab('surveys', String(row.id))}>
                        {String(row.code)}
                      </button>
                    ),
                  },
                  { key: 'projectCode', header: t('المشروع', 'Project') },
                  { key: 'customerName', header: t('العميل', 'Customer') },
                  { key: 'status', header: t('الحالة', 'Status') },
                  { key: 'scheduledAt', header: t('الموعد', 'When') },
                ]}
              />
            ) : (
              <EmptyState message={t('لا معاينات', 'No surveys')} />
            )}
          </>
        ) : null}

        {tab === 'surveys' && detail ? (
          <Surface className="p-4 flex flex-col gap-3">
            <h2>{String(detail.code)}</h2>
            <p>{String(detail.status)} — {String(detail.projectCode || '')}</p>
            {can('surveys.approve') && (detail.status === 'pending_approval' || detail.status === 'proposed') ? (
              <Button type="button" disabled={busy} onClick={() => void run(() => approveTechSurvey(String(detail.id)), t('تم الاعتماد', 'Approved'))}>
                {t('اعتماد الموعد', 'Approve appointment')}
              </Button>
            ) : null}
            {can('surveys.complete') && detail.status === 'scheduled' ? (
              <Button type="button" onClick={() => setDrawer('complete')}>{t('إكمال المعاينة', 'Complete survey')}</Button>
            ) : null}
            {can('surveys.complete') ? (
              <input
                type="file"
                disabled={busy}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  void run(() => uploadSurveyDocument(String(detail.id), file), t('تم إرفاق الملف', 'Attachment saved'));
                }}
              />
            ) : null}
            {can('surveys.schedule') && detail.status !== 'completed' ? (
              <Button type="button" disabled={busy} onClick={() => void run(() => cancelTechSurvey(String(detail.id)), t('أُلغيت', 'Cancelled'))}>
                {t('إلغاء', 'Cancel')}
              </Button>
            ) : null}
          </Surface>
        ) : null}

        {tab === 'drawings' && !location.recordId ? (
          <>
            <Button type="button" onClick={() => { openLookups(true); setDrawer('drawing'); }} disabled={!can('drawings.upload')}>
              {t('رفع رسمة', 'Upload drawing')}
            </Button>
            {drawings.length ? (
              <DataTable
                rows={drawings}
                rowKey={(row) => String(row.id)}
                empty={t('لا رسومات', 'No drawings')}
                columns={[
                  {
                    key: 'code',
                    header: t('الكود', 'Code'),
                    render: (row) => (
                      <button type="button" className="underline" onClick={() => setTab('drawings', String(row.id))}>
                        {String(row.code)}
                      </button>
                    ),
                  },
                  { key: 'title', header: t('العنوان', 'Title') },
                  { key: 'project_code', header: t('المشروع', 'Project') },
                  { key: 'drawing_kind', header: '2D/3D' },
                  { key: 'status', header: t('الحالة', 'Status') },
                ]}
              />
            ) : (
              <EmptyState message={t('لا رسومات', 'No drawings')} />
            )}
          </>
        ) : null}

        {tab === 'drawings' && detail ? (
          <Surface className="p-4 flex flex-col gap-3">
            <h2>{String(drawing.title || '')}</h2>
            <p>{String(drawing.project_code || '')} · {String(drawing.drawing_kind || '')}</p>
            <input
              type="file"
              disabled={!can('drawings.upload') || busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                void run(
                  () => uploadDrawingRevision(String(drawing.id), file),
                  t('تم رفع المراجعة', 'Revision uploaded')
                );
              }}
            />
            {revisions.length ? (
              <DataTable
                rows={revisions}
                rowKey={(row) => String(row.id)}
                empty={t('لا مراجعات', 'No revisions')}
                columns={[
                  { key: 'revision_no', header: t('المراجعة', 'Rev') },
                  { key: 'original_name', header: t('الملف', 'File') },
                  {
                    key: 'file_id',
                    header: t('تنزيل', 'Download'),
                    render: (row) =>
                      can('files.read') ? (
                        <Button
                          type="button"
                          onClick={() => void downloadTechFile(String(row.file_id), String(row.original_name || 'drawing'))}
                        >
                          {t('تنزيل', 'Download')}
                        </Button>
                      ) : null,
                  },
                ]}
              />
            ) : null}
            {can('drawings.review') ? (
              <Button type="button" disabled={busy} onClick={() => void run(() => reviewTechDrawing(String(drawing.id), { action: 'request_revision' }), t('طلب تعديل', 'Revision requested'))}>
                {t('طلب تعديل', 'Request revision')}
              </Button>
            ) : null}
            {can('drawings.approve') ? (
              <Button type="button" disabled={busy} onClick={() => void run(() => reviewTechDrawing(String(drawing.id), { action: 'approve' }), t('اعتمدت الرسمة', 'Drawing approved'))}>
                {t('اعتماد', 'Approve')}
              </Button>
            ) : null}
          </Surface>
        ) : null}

        {tab === 'requirements' && !location.recordId ? (
          <>
            <Button type="button" onClick={() => { openLookups(); setDrawer('room'); }} disabled={!can('technical_office.manage')}>
              {t('إضافة غرفة', 'Add room')}
            </Button>
            {rooms.length ? (
              <DataTable
                rows={rooms}
                rowKey={(row) => String(row.id)}
                empty={t('لا غرف', 'No rooms')}
                columns={[
                  {
                    key: 'name',
                    header: t('الغرفة', 'Room'),
                    render: (row) => (
                      <button type="button" className="underline" onClick={() => setTab('requirements', String(row.id))}>
                        {String(row.name)}
                      </button>
                    ),
                  },
                  { key: 'room_type', header: t('النوع', 'Type') },
                  { key: 'project_code', header: t('المشروع', 'Project') },
                ]}
              />
            ) : (
              <EmptyState message={t('لا غرف', 'No rooms')} />
            )}
          </>
        ) : null}

        {tab === 'requirements' && detail ? (
          <Surface className="p-4 flex flex-col gap-3">
            <h2>{String(room.name || '')}</h2>
            <Button type="button" onClick={() => { openLookups(false, true); setDrawer('requirement'); }} disabled={!can('technical_office.manage')}>
              {t('إضافة متطلب', 'Add requirement')}
            </Button>
            {requirements.length ? (
              <DataTable
                rows={requirements}
                rowKey={(row) => String(row.id)}
                empty={t('لا متطلبات', 'No requirements')}
                columns={[
                  { key: 'description', header: t('الوصف', 'Description') },
                  { key: 'product_name', header: t('المنتج', 'Product') },
                  { key: 'quantity', header: t('الكمية', 'Qty') },
                  { key: 'uom_code', header: t('الوحدة', 'UoM') },
                  { key: 'status', header: t('الحالة', 'Status') },
                ]}
              />
            ) : (
              <EmptyState message={t('لا متطلبات', 'No requirements')} />
            )}
          </Surface>
        ) : null}

        {tab === 'boq' && !location.recordId ? (
          <>
            <Button type="button" onClick={() => { openLookups(); setDrawer('boq'); }} disabled={!can('boq.update')}>
              {t('إنشاء مقايسة', 'Create BOQ')}
            </Button>
            {boqs.length ? (
              <DataTable
                rows={boqs}
                rowKey={(row) => String(row.id)}
                empty={t('لا مقايسات', 'No BOQs')}
                columns={[
                  {
                    key: 'code',
                    header: t('الكود', 'Code'),
                    render: (row) => (
                      <button type="button" className="underline" onClick={() => setTab('boq', String(row.id))}>
                        {String(row.code)}
                      </button>
                    ),
                  },
                  { key: 'project_code', header: t('المشروع', 'Project') },
                  { key: 'version_no', header: t('النسخة', 'Version') },
                  { key: 'status', header: t('الحالة', 'Status') },
                ]}
              />
            ) : (
              <EmptyState message={t('لا مقايسات', 'No BOQs')} />
            )}
          </>
        ) : null}

        {tab === 'boq' && detail ? (
          <Surface className="p-4 flex flex-col gap-3">
            <h2>{String(boq.code || '')}</h2>
            <p>{t('مجاميع حسب وحدة القياس فقط', 'Totals are per unit of measure only')}</p>
            <p className="text-sm">{JSON.stringify(detail.quantityTotals || [])}</p>
            {detail.financialsVisible ? <p>{t('العرض المالي مصرح', 'Financial view authorized')}</p> : <p>{t('لا أسعار في هذه الشاشة', 'No prices on this screen')}</p>}
            {lines.length ? (
              <DataTable
                rows={lines}
                rowKey={(row) => String(row.id)}
                empty={t('لا بنود', 'No lines')}
                columns={[
                  { key: 'description', header: t('الوصف', 'Description') },
                  { key: 'product_name', header: t('المنتج', 'Product') },
                  { key: 'quantity', header: t('الكمية', 'Qty') },
                  { key: 'uom_code', header: t('الوحدة', 'UoM') },
                  {
                    key: 'id',
                    header: '',
                    render: (row) =>
                      can('boq.update') && boq.status === 'draft' ? (
                        <Button
                          type="button"
                          disabled={busy}
                          onClick={() => void run(() => deleteTechBoqLine(String(boq.id), String(row.id)), t('حُذف البند', 'Line deleted'))}
                        >
                          {t('حذف', 'Delete')}
                        </Button>
                      ) : null,
                  },
                ]}
              />
            ) : null}
            {can('boq.update') && boq.status === 'draft' ? (
              <>
                <Button type="button" onClick={() => { openLookups(false, true); setDrawer('line'); }}>{t('إضافة بند', 'Add line')}</Button>
                <Button type="button" disabled={busy} onClick={() => void run(() => submitTechBoq(String(boq.id)), t('أُرسلت للمراجعة', 'Submitted'))}>{t('إرسال للمراجعة', 'Submit for review')}</Button>
              </>
            ) : null}
            {can('boq.approve') && boq.status === 'in_review' ? (
              <Button type="button" disabled={busy} onClick={() => void run(() => approveTechBoq(String(boq.id)), t('اعتمدت', 'Approved'))}>{t('اعتماد فني', 'Technical approval')}</Button>
            ) : null}
            {can('boq.update') ? (
              <Button type="button" disabled={busy} onClick={() => void run(() => cloneTechBoq(String(boq.id)), t('نُسخت نسخة جديدة', 'Cloned to a new draft'))}>{t('نسخ نسخة جديدة', 'Clone new draft')}</Button>
            ) : null}
            {can('boq.approve') && boq.status === 'approved' ? (
              <Button type="button" disabled={busy} onClick={() => void run(() => handoffTechBoq(String(boq.id)), t('سُلمت للتسعير', 'Handed off'))}>{t('تسليم للتسعير', 'Handoff for quotation')}</Button>
            ) : null}
          </Surface>
        ) : null}
      </div>

      <Drawer open={drawer === 'survey'} onClose={() => setDrawer(null)} title={t('جدولة معاينة', 'Schedule survey')}>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run(
              () =>
                createTechSurvey({
                  projectId: form.projectId,
                  engineerUserId: form.engineerUserId,
                  scheduledAt: form.scheduledAt,
                  notes: form.notes,
                }),
              t('حُفظ الموعد', 'Scheduled')
            );
          }}
        >
          <SelectField
            label={t('ملف العمل', 'Workspace')}
            required
            value={form.projectId || ''}
            onChange={(e) => setForm({ ...form, projectId: e.target.value })}
            options={projectOptions}
            placeholder={t('اختر مشروعًا مصرحًا', 'Select an authorized project')}
          />
          <SelectField
            label={t('المهندس', 'Engineer')}
            required
            value={form.engineerUserId || ''}
            onChange={(e) => setForm({ ...form, engineerUserId: e.target.value })}
            options={engineers.map((item) => ({ value: item.id, label: lang === 'ar' ? item.arName : item.enName }))}
            placeholder={t('اختر', 'Select')}
          />
          <TextField label={t('الموعد', 'Appointment')} type="datetime-local" value={form.scheduledAt || ''} onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })} required />
          <Button type="submit" disabled={busy}>{t('حفظ', 'Save')}</Button>
        </form>
      </Drawer>

      <Drawer open={drawer === 'complete'} onClose={() => setDrawer(null)} title={t('إكمال المعاينة', 'Complete survey')}>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => completeTechSurvey(String(detail?.id), form), t('اكتملت المعاينة', 'Survey completed'));
          }}
        >
          <TextField label={t('المساحة المسجلة', 'Registered area')} value={form.registeredAreaM2 || ''} onChange={(e) => setForm({ ...form, registeredAreaM2: e.target.value })} />
          <TextField label={t('المساحة المقاسة', 'Measured area')} value={form.measuredAreaM2 || ''} onChange={(e) => setForm({ ...form, measuredAreaM2: e.target.value })} />
          <TextField label={t('ملاحظات الأرضيات', 'Floor notes')} value={form.floorNotes || ''} onChange={(e) => setForm({ ...form, floorNotes: e.target.value })} />
          <TextField label={t('ملاحظات الحوائط', 'Wall notes')} value={form.wallNotes || ''} onChange={(e) => setForm({ ...form, wallNotes: e.target.value })} />
          <TextField label={t('ملاحظات الكهرباء', 'Electrical notes')} value={form.electricalNotes || ''} onChange={(e) => setForm({ ...form, electricalNotes: e.target.value })} />
          <TextField label={t('ملاحظات السباكة', 'Plumbing notes')} value={form.plumbingNotes || ''} onChange={(e) => setForm({ ...form, plumbingNotes: e.target.value })} />
          <TextField label={t('ملاحظات عامة', 'General notes')} value={form.generalNotes || ''} onChange={(e) => setForm({ ...form, generalNotes: e.target.value })} />
          <Button type="submit" disabled={busy}>{t('تأكيد الإكمال', 'Confirm complete')}</Button>
        </form>
      </Drawer>

      <Drawer open={drawer === 'drawing'} onClose={() => setDrawer(null)} title={t('رسمة جديدة', 'New drawing')}>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run(
              () =>
                createTechDrawing({
                  projectId: form.projectId,
                  title: form.title,
                  drawingKind: form.drawingKind || '2d',
                  discipline: form.discipline,
                  assignedUserId: form.assignedUserId || undefined,
                }),
              t('أُنشئت الرسمة', 'Drawing created')
            );
          }}
        >
          <SelectField
            label={t('ملف العمل', 'Workspace')}
            required
            value={form.projectId || ''}
            onChange={(e) => setForm({ ...form, projectId: e.target.value })}
            options={projectOptions}
            placeholder={t('اختر مشروعًا مصرحًا', 'Select an authorized project')}
          />
          <TextField label={t('العنوان', 'Title')} value={form.title || ''} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
          <SelectField
            label="2D/3D"
            value={form.drawingKind || '2d'}
            onChange={(e) => setForm({ ...form, drawingKind: e.target.value })}
            options={[
              { value: '2d', label: '2D' },
              { value: '3d', label: '3D' },
            ]}
          />
          <SelectField
            label={t('المهندس', 'Engineer')}
            value={form.assignedUserId || ''}
            onChange={(e) => setForm({ ...form, assignedUserId: e.target.value })}
            options={engineers.map((item) => ({ value: item.id, label: lang === 'ar' ? item.arName : item.enName }))}
            placeholder={t('اختياري', 'Optional')}
          />
          <Button type="submit" disabled={busy}>{t('إنشاء', 'Create')}</Button>
        </form>
      </Drawer>

      <Drawer open={drawer === 'room'} onClose={() => setDrawer(null)} title={t('غرفة', 'Room')}>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => upsertTechRoom({ projectId: form.projectId, name: form.name, roomType: form.roomType, notes: form.notes }), t('حُفظت الغرفة', 'Room saved'));
          }}
        >
          <SelectField
            label={t('ملف العمل', 'Workspace')}
            required
            value={form.projectId || ''}
            onChange={(e) => setForm({ ...form, projectId: e.target.value })}
            options={projectOptions}
            placeholder={t('اختر مشروعًا مصرحًا', 'Select an authorized project')}
          />
          <TextField label={t('الاسم', 'Name')} value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          <TextField label={t('النوع', 'Type')} value={form.roomType || ''} onChange={(e) => setForm({ ...form, roomType: e.target.value })} />
          <Button type="submit" disabled={busy}>{t('حفظ', 'Save')}</Button>
        </form>
      </Drawer>

      <Drawer open={drawer === 'requirement'} onClose={() => setDrawer(null)} title={t('متطلب', 'Requirement')}>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run(
              () =>
                addTechRequirement({
                  roomId: location.recordId,
                  description: form.description,
                  quantity: form.quantity,
                  uomId: form.uomId || undefined,
                  productId: form.productId || undefined,
                }),
              t('أُضيف المتطلب', 'Requirement added')
            );
          }}
        >
          <TextField label={t('الوصف', 'Description')} value={form.description || ''} onChange={(e) => setForm({ ...form, description: e.target.value })} required />
          <ComboboxField
            label={t('المنتج', 'Product')}
            value={form.productId || ''}
            onChange={(value) => setForm({ ...form, productId: value })}
            options={products.map((item) => ({ value: String(item.id), label: String(item.name || item.sku) }))}
            onSearch={(q) => {
              void listTechProducts(q)
                .then((data) => setProducts(data.items || []))
                .catch(() => setProducts([]));
            }}
            placeholder={t('بحث في المنتجات المصرح بها', 'Search authorized products')}
          />
          <TextField label={t('الكمية', 'Quantity')} value={form.quantity || ''} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
          <SelectField
            label={t('وحدة القياس', 'UoM')}
            value={form.uomId || ''}
            onChange={(e) => setForm({ ...form, uomId: e.target.value })}
            options={uom.map((item) => ({ value: item.id, label: `${item.code} — ${item.name}` }))}
            placeholder={t('وحدة', 'UoM')}
          />
          <Button type="submit" disabled={busy}>{t('حفظ', 'Save')}</Button>
        </form>
      </Drawer>

      <Drawer open={drawer === 'boq'} onClose={() => setDrawer(null)} title={t('مقايسة جديدة', 'New BOQ')}>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => createTechBoq({ projectId: form.projectId, title: form.title }), t('أُنشئت المقايسة', 'BOQ created'));
          }}
        >
          <SelectField
            label={t('ملف العمل', 'Workspace')}
            required
            value={form.projectId || ''}
            onChange={(e) => setForm({ ...form, projectId: e.target.value })}
            options={projectOptions}
            placeholder={t('اختر مشروعًا مصرحًا', 'Select an authorized project')}
          />
          <TextField label={t('العنوان', 'Title')} value={form.title || ''} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <Button type="submit" disabled={busy}>{t('إنشاء', 'Create')}</Button>
        </form>
      </Drawer>

      <Drawer open={drawer === 'line'} onClose={() => setDrawer(null)} title={t('بند مقايسة', 'BOQ line')}>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run(
              () =>
                upsertTechBoqLine(String(boq.id), {
                  description: form.description,
                  quantity: form.quantity,
                  uomId: form.uomId,
                  quantitySource: form.quantitySource || 'manual',
                  workCategory: form.workCategory,
                  productId: form.productId || undefined,
                }),
              t('حُفظ البند', 'Line saved')
            );
          }}
        >
          <TextField label={t('الوصف', 'Description')} value={form.description || ''} onChange={(e) => setForm({ ...form, description: e.target.value })} required />
          <ComboboxField
            label={t('المنتج', 'Product')}
            value={form.productId || ''}
            onChange={(value) => setForm({ ...form, productId: value })}
            options={products.map((item) => ({ value: String(item.id), label: String(item.name || item.sku) }))}
            onSearch={(q) => {
              void listTechProducts(q)
                .then((data) => setProducts(data.items || []))
                .catch(() => setProducts([]));
            }}
            placeholder={t('بحث في المنتجات المصرح بها', 'Search authorized products')}
          />
          <TextField label={t('الكمية', 'Quantity')} value={form.quantity || ''} onChange={(e) => setForm({ ...form, quantity: e.target.value })} required />
          <SelectField
            label={t('وحدة القياس', 'UoM')}
            required
            value={form.uomId || ''}
            onChange={(e) => setForm({ ...form, uomId: e.target.value })}
            options={uom.map((item) => ({ value: item.id, label: `${item.code} — ${item.name}` }))}
            placeholder={t('وحدة', 'UoM')}
          />
          <Button type="submit" disabled={busy}>{t('حفظ', 'Save')}</Button>
        </form>
      </Drawer>
    </Page>
  );
}
