'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, DataTable, ErrorState, Skeleton, Surface } from '@/components/ui';
import { isAccessDenied } from '@/lib/dyar-api';
import { queryCacheIdentity } from '@/lib/query-cache';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import { RESOURCE_FAMILIES } from '@/lib/sync/registry';
import type { Lang } from '@/lib/dyar-types';
import type { TechTab } from '@/lib/nav/routes';
import { getTechWorkspace, listTechWorkspaces, type TechWorkspaceDetail, type TechWorkspaceRow } from '@/lib/tech-api';
import { matchesTechRecord } from '@/lib/tech-record';
import { boqStatusLabel, commercialStatusLabel, drawingStatusLabel, surveyStatusLabel } from '@/lib/tech-labels';
import { BackLink, PageIntro, TechPager, TechStatus, TechToolbar, later, tFor, useDebouncedSearch } from './tech-ui';

export function TechWorkspacesPanel({
  lang,
  visible,
  recordId,
  can,
  fmtDate,
  drawerDirty,
  onOpenList,
  onOpenRecord,
  onOpenTab,
  onToast,
}: {
  lang: Lang;
  visible: boolean;
  recordId: string | null;
  can: (code: string) => boolean;
  fmtDate: (iso: string) => string;
  drawerDirty?: boolean;
  onOpenList: () => void;
  onOpenRecord: (id: string) => void;
  onOpenTab: (tab: TechTab, recordId?: string | null, project?: string | null) => void;
  onToast?: (msg: string, tone?: 'success' | 'danger') => void;
}) {
  const t = tFor(lang);
  const tRef = useRef(t);
  tRef.current = t;
  const { search, onSearch, q } = useDebouncedSearch();
  const [rows, setRows] = useState<TechWorkspaceRow[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [detail, setDetail] = useState<TechWorkspaceDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const gen = useRef(0);
  const sessionKey = `${recordId || 'list'}:${queryCacheIdentity()}`;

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
          const next = await getTechWorkspace(recordId, init);
          if (n !== gen.current || epoch !== getSyncEpoch() || identity !== queryCacheIdentity()) return;
          if (!matchesTechRecord(recordId, next.project?.id, next.project?.uid, next.project?.code)) {
            setDetail(null);
            setError(translate('ملف العمل غير موجود', 'Workspace not found'));
            return;
          }
          setDetail(next);
          setRows([]);
        } else {
          const next = await listTechWorkspaces({ q, limit: 25, offset }, init);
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
    [offset, q, recordId]
  );

  useEffect(() => {
    if (!visible) return;
    setLoading(true);
    setDetail(null);
    return later(() => void load());
  }, [visible, load, sessionKey]);

  useResourceSync([RESOURCE_FAMILIES.techWorkspaces], {
    visible,
    dirty: Boolean(drawerDirty),
    onInvalidate: ({ fresh }) => void load(fresh),
    onConflict: () =>
      onToast?.(
        t('تم تحديث السجل من موظف آخر. احفظ مسودتك قبل إعادة التحميل.', 'Another employee updated this record. Keep your draft, then reload to inspect the latest version.'),
        'danger'
      ),
  });

  if (error) return <ErrorState message={error} />;
  if (loading && !rows.length && !detail) return <Skeleton className="h-40" />;

  const live = matchesTechRecord(recordId, detail?.project?.id, detail?.project?.uid, detail?.project?.code);

  if (recordId && live && detail?.project) {
    const project = detail.project;
    const projectKey = String(project.uid || project.id);
    return (
      <div className="flex flex-col gap-4">
        <BackLink onClick={onOpenList}>{t('كل ملفات العمل', 'All workspaces')}</BackLink>
        <PageIntro
          title={`${project.code} — ${project.customer_name || (lang === 'ar' ? project.ar_name : project.en_name) || ''}`}
          description={t('ملف العمل الفني للمشروع التمهيدي', 'Technical workspace for the preliminary project')}
          count={commercialStatusLabel(project.commercial_status, lang)}
        />
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Surface className="p-4">
            <p className="font-label text-label-sm text-on-surface-variant">{t('الوحدة', 'Unit')}</p>
            <p className="font-body text-body-md">{project.unit_code || '—'}</p>
            {'contract' in project ? (
              <p className="mt-2 font-caption text-caption text-on-surface-variant">{t('المبالغ ظاهرة حسب الصلاحية المالية', 'Amounts shown only with financial permission')}</p>
            ) : (
              <p className="mt-2 font-caption text-caption text-on-surface-variant">{t('المبالغ المالية مخفاة', 'Financial amounts hidden')}</p>
            )}
          </Surface>
          <Surface className="flex flex-wrap gap-2 p-4">
            <Button size="sm" variant="outline" onClick={() => onOpenTab('surveys', null, projectKey)}>{t('المعاينات', 'Surveys')}</Button>
            <Button size="sm" variant="outline" onClick={() => onOpenTab('drawings', null, projectKey)}>{t('الرسومات', 'Drawings')}</Button>
            <Button size="sm" variant="outline" onClick={() => onOpenTab('requirements', null, projectKey)}>{t('المتطلبات', 'Requirements')}</Button>
            <Button size="sm" variant="outline" onClick={() => onOpenTab('boq', null, projectKey)}>{t('المقايسة', 'BOQ')}</Button>
          </Surface>
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Surface className="p-4">
            <h3 className="mb-2 font-headline text-headline-sm">{t('المعاينات', 'Surveys')}</h3>
            {detail.surveys.length ? detail.surveys.map((row) => (
              <button key={row.id} type="button" className="mb-2 flex w-full items-center justify-between rounded border border-outline-variant p-2 text-start" onClick={() => onOpenTab('surveys', row.code || row.id, projectKey)}>
                <span className="font-mono text-caption" dir="ltr">{row.code}</span>
                <TechStatus code={row.status} label={surveyStatusLabel(row.status, lang)} />
              </button>
            )) : <p className="font-body text-body-sm text-on-surface-variant">{t('لا معاينات بعد', 'No surveys yet')}</p>}
          </Surface>
          <Surface className="p-4">
            <h3 className="mb-2 font-headline text-headline-sm">{t('الرسومات', 'Drawings')}</h3>
            {detail.drawings.length ? detail.drawings.map((row) => (
              <button key={row.id} type="button" className="mb-2 flex w-full items-center justify-between rounded border border-outline-variant p-2 text-start" onClick={() => onOpenTab('drawings', row.code || row.id, projectKey)}>
                <span>{row.title || row.code}</span>
                <TechStatus code={row.status} label={drawingStatusLabel(row.status, lang)} />
              </button>
            )) : <p className="font-body text-body-sm text-on-surface-variant">{t('لا رسومات بعد', 'No drawings yet')}</p>}
          </Surface>
          <Surface className="p-4">
            <h3 className="mb-2 font-headline text-headline-sm">{t('الغرف', 'Rooms')}</h3>
            {detail.rooms.length ? detail.rooms.map((row) => (
              <button key={row.id} type="button" className="mb-2 block w-full rounded border border-outline-variant p-2 text-start" onClick={() => onOpenTab('requirements', row.id, projectKey)}>
                {row.name}
              </button>
            )) : <p className="font-body text-body-sm text-on-surface-variant">{t('لا غرف بعد', 'No rooms yet')}</p>}
          </Surface>
          <Surface className="p-4">
            <h3 className="mb-2 font-headline text-headline-sm">{t('المقايسات', 'BOQs')}</h3>
            {detail.boqs.length ? detail.boqs.map((row) => (
              <button key={row.id} type="button" className="mb-2 flex w-full items-center justify-between rounded border border-outline-variant p-2 text-start" onClick={() => onOpenTab('boq', row.code || row.id, projectKey)}>
                <span className="font-mono text-caption" dir="ltr">{row.code}</span>
                <TechStatus code={row.status} label={boqStatusLabel(row.status, lang)} />
              </button>
            )) : <p className="font-body text-body-sm text-on-surface-variant">{t('لا مقايسات بعد', 'No BOQs yet')}</p>}
          </Surface>
        </div>
      </div>
    );
  }

  if (recordId && !loading && !live) {
    return <ErrorState message={t('ملف العمل غير موجود', 'Workspace not found')} />;
  }

  return (
    <div className="flex flex-col gap-4">
      <PageIntro title={t('ملفات العمل', 'Technical workspaces')} description={t('المشاريع التمهيدية المرتبطة بالمكتب الفني', 'Preliminary projects in the technical office')} />
      <TechToolbar search={search} onSearch={(value) => { onSearch(value); setOffset(0); }} searchLabel={t('بحث بالكود أو العميل', 'Search code or customer')} />
      <DataTable
        rows={rows}
        rowKey={(row) => row.id}
        empty={t('لا ملفات عمل', 'No technical workspaces')}
        columns={[
          {
            key: 'code',
            header: t('الكود', 'Code'),
            render: (row) => (
              <button type="button" className="font-mono text-primary underline" dir="ltr" onClick={() => onOpenRecord(row.id)}>
                {row.code}
              </button>
            ),
          },
          { key: 'customer_name', header: t('العميل', 'Customer'), render: (row) => row.customer_name || '—' },
          { key: 'unit_code', header: t('الوحدة', 'Unit'), render: (row) => row.unit_code || '—' },
          {
            key: 'commercial_status',
            header: t('الحالة التجارية', 'Commercial'),
            render: (row) => <TechStatus code={row.commercial_status} label={commercialStatusLabel(row.commercial_status, lang)} />,
          },
          { key: 'created_at', header: t('أُنشئ', 'Created'), render: (row) => (row.created_at ? fmtDate(row.created_at) : '—') },
        ]}
      />
      <TechPager lang={lang} total={total} limit={25} offset={offset} onPage={setOffset} />
    </div>
  );
}
