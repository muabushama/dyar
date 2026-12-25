'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, ErrorState, Skeleton, Surface } from '@/components/ui';
import { isAccessDenied } from '@/lib/dyar-api';
import { peekQueryCache, queryCacheIdentity } from '@/lib/query-cache';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import { RESOURCE_FAMILIES } from '@/lib/sync/registry';
import type { Lang } from '@/lib/dyar-types';
import type { TechTab } from '@/lib/nav/routes';
import { getTechOverview, type TechOverview } from '@/lib/tech-api';
import { boqStatusLabel, drawingStatusLabel, surveyStatusLabel } from '@/lib/tech-labels';
import { CrmIcon, MetricCard, PageIntro, TechStatus, later, tFor } from './tech-ui';

export function TechOverviewPanel({
  lang,
  visible,
  can,
  fmtDateTime,
  onOpenTab,
  onSchedule,
  onUpload,
  onCreateBoq,
  drawerDirty,
  onToast,
}: {
  lang: Lang;
  visible: boolean;
  can: (code: string) => boolean;
  fmtDateTime: (iso: string) => string;
  onOpenTab: (tab: TechTab, recordId?: string | null, project?: string | null) => void;
  onSchedule: () => void;
  onUpload: () => void;
  onCreateBoq: () => void;
  drawerDirty?: boolean;
  onToast?: (msg: string, tone?: 'success' | 'danger') => void;
}) {
  const t = tFor(lang);
  const tRef = useRef(t);
  tRef.current = t;
  const cached = peekQueryCache<TechOverview>('/api/tech/overview');
  const [data, setData] = useState<TechOverview | null>(cached?.value ?? null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!cached);
  const gen = useRef(0);

  const load = useCallback(
    async (fresh = false) => {
      if (!can('technical_office.read')) return;
      const n = ++gen.current;
      const epoch = getSyncEpoch();
      const identity = queryCacheIdentity();
      const translate = tRef.current;
      setError(null);
      try {
        const next = await getTechOverview(fresh ? { skipCache: true } : {});
        if (n !== gen.current || epoch !== getSyncEpoch() || identity !== queryCacheIdentity()) return;
        setData(next);
      } catch (err) {
        if (n !== gen.current) return;
        if (isAccessDenied(err)) setError(translate('غير مصرح', 'Forbidden'));
        else setError(err instanceof Error ? err.message : translate('تعذر التحميل', 'Unable to load'));
      } finally {
        if (n === gen.current) setLoading(false);
      }
    },
    [can]
  );

  useEffect(() => {
    if (!visible) return;
    return later(() => void load());
  }, [visible, load]);

  useResourceSync([RESOURCE_FAMILIES.techOverview], {
    visible,
    dirty: Boolean(drawerDirty),
    onInvalidate: ({ fresh }) => void load(fresh),
    onConflict: () =>
      onToast?.(
        t('تم تحديث السجل من موظف آخر. احفظ مسودتك قبل إعادة التحميل.', 'Another employee updated this record. Keep your draft, then reload to inspect the latest version.'),
        'danger'
      ),
  });

  const counts = data?.counts;
  const incoming = data?.incoming || [];
  const upcoming = data?.upcomingSurveys || [];
  const drawings = data?.recentDrawings || [];
  const boqs = data?.recentBoqs || [];

  if (error) return <ErrorState message={error} />;
  if (loading && !data) return <Skeleton className="h-40" />;
  if (!data || !counts) return null;

  const kpis: Array<{ key: keyof typeof counts; label: string; hint: string; icon: string; tone: 'neutral' | 'danger' | 'warning' | 'info' | 'primary' | 'success'; tab: TechTab }> = [
    { key: 'workspaces', label: t('ملفات العمل', 'Workspaces'), hint: t('مشاريع تمهيدية', 'Preliminary projects'), icon: 'folder_open', tone: 'neutral', tab: 'workspaces' },
    { key: 'upcomingSurveys', label: t('معاينات قادمة', 'Upcoming surveys'), hint: t('مجدولة', 'Scheduled'), icon: 'event', tone: 'info', tab: 'surveys' },
    { key: 'surveysAwaitingApproval', label: t('معاينات بانتظار الاعتماد', 'Surveys awaiting approval'), hint: t('تحتاج إجراء', 'Needs action'), icon: 'pending_actions', tone: 'warning', tab: 'surveys' },
    { key: 'pendingDrawings', label: t('رسومات قيد العمل', 'Drawings in progress'), hint: t('مسودة أو تعديل', 'Draft or revision'), icon: 'architecture', tone: 'neutral', tab: 'drawings' },
    { key: 'drawingsAwaitingReview', label: t('رسومات قيد المراجعة', 'Drawings in review'), hint: t('بانتظار الفحص', 'Awaiting review'), icon: 'rate_review', tone: 'primary', tab: 'drawings' },
    { key: 'draftBoqs', label: t('مقايسات مسودة', 'Draft BOQs'), hint: t('حصر كميات', 'Quantity takeoff'), icon: 'description', tone: 'neutral', tab: 'boq' },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageIntro
        title={t('المكتب الفني', 'Technical Office')}
        description={t('إدارة المعاينات والرسومات ومتطلبات العملاء والمقايسات من مكان واحد.', 'Surveys, drawings, requirements, and BOQ in one place.')}
        actions={
          <div className="flex flex-wrap gap-2">
            {can('surveys.schedule') ? (
              <Button size="sm" onClick={onSchedule}>
                <CrmIcon name="event_available" />
                {t('جدولة معاينة', 'Schedule survey')}
              </Button>
            ) : null}
            {can('drawings.upload') ? (
              <Button size="sm" variant="outline" onClick={onUpload}>
                <CrmIcon name="upload_file" />
                {t('رفع رسومات', 'Upload drawings')}
              </Button>
            ) : null}
            {can('boq.update') ? (
              <Button size="sm" variant="outline" onClick={onCreateBoq}>
                <CrmIcon name="calculate" />
                {t('إنشاء مقايسة', 'Create BOQ')}
              </Button>
            ) : null}
          </div>
        }
      />

      {incoming.length ? (
        <section className="rounded-md border border-info bg-info-container/40 p-4">
          <div className="mb-3 flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-info-container text-on-info-container">
              <CrmIcon name="notifications_active" />
            </span>
            <div>
              <p className="font-label text-label-sm text-info">{t('تحويل وارد من المبيعات', 'Incoming from sales')}</p>
              <p className="font-body text-body-sm text-on-surface-variant">
                {t('مشاريع تمهيدية بانتظار بدء العمل الفني', 'Preliminary projects waiting for technical work')}
              </p>
            </div>
          </div>
          <ul className="flex flex-col gap-2">
            {incoming.slice(0, 5).map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-outline-variant bg-surface px-3 py-2">
                <div>
                  <p className="font-headline text-headline-sm" dir="ltr">{row.code}</p>
                  <p className="font-body text-body-sm">{row.customer_name || '—'}</p>
                </div>
                <Button size="sm" variant="outline" onClick={() => onOpenTab('workspaces', row.id)}>
                  {t('فتح ملف العمل', 'Open workspace')}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        {kpis.map((item) => (
          <button key={item.key} type="button" className="text-start" onClick={() => onOpenTab(item.tab)}>
            <MetricCard
              label={item.label}
              value={counts[item.key]}
              hint={item.hint}
              icon={item.icon}
              iconTone={item.tone === 'neutral' ? 'neutral' : item.tone === 'primary' ? 'primary' : item.tone}
              tone={item.tone === 'warning' || item.tone === 'danger' ? 'danger' : item.tone === 'primary' ? 'primary' : 'default'}
            />
          </button>
        ))}
      </section>

      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-4">
        <Surface className="flex flex-col gap-3 p-4">
          <header className="flex items-center justify-between border-b border-outline-variant pb-2">
            <h2 className="font-headline text-headline-sm">{t('يحتاج إلى إجراء', 'Needs action')}</h2>
            <span className="rounded-full bg-primary-container px-2 py-0.5 font-caption text-caption text-on-primary-container">
              {counts.surveysAwaitingApproval + counts.drawingsAwaitingReview + counts.draftBoqs}
            </span>
          </header>
          {upcoming
            .filter((row) => row.status === 'pending_approval' || row.status === 'proposed')
            .map((row) => (
              <button key={row.id} type="button" className="rounded border border-outline-variant bg-surface-subtle p-3 text-start" onClick={() => onOpenTab('surveys', row.code || row.id)}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-caption" dir="ltr">{row.code}</span>
                  <TechStatus code={row.status} label={surveyStatusLabel(row.status, lang)} />
                </div>
                <p className="font-body text-body-sm">{row.customerName || row.projectCode}</p>
              </button>
            ))}
          {drawings
            .filter((row) => row.status === 'in_review')
            .map((row) => (
              <button key={row.id} type="button" className="rounded border border-outline-variant bg-surface-subtle p-3 text-start" onClick={() => onOpenTab('drawings', row.code || row.id)}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-caption" dir="ltr">{row.code}</span>
                  <TechStatus code={row.status} label={drawingStatusLabel(row.status, lang)} />
                </div>
                <p className="font-body text-body-sm">{row.title}</p>
              </button>
            ))}
          {boqs.map((row) => (
            <button key={row.id} type="button" className="rounded border border-outline-variant bg-surface-subtle p-3 text-start" onClick={() => onOpenTab('boq', row.code || row.id)}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-caption" dir="ltr">{row.code}</span>
                <TechStatus code={row.status} label={boqStatusLabel(row.status, lang)} />
              </div>
              <p className="font-body text-body-sm">{row.project_code}</p>
            </button>
          ))}
        </Surface>

        <Surface className="flex flex-col gap-3 p-4">
          <header className="flex items-center justify-between border-b border-outline-variant pb-2">
            <h2 className="font-headline text-headline-sm">{t('المعاينات القادمة', 'Upcoming surveys')}</h2>
            <button type="button" className="font-label text-label-sm text-primary" onClick={() => onOpenTab('surveys', null, null)}>
              {t('التقويم', 'Calendar')}
            </button>
          </header>
          {upcoming.length ? (
            upcoming.map((row) => (
              <button key={row.id} type="button" className="rounded border border-outline-variant p-3 text-start" onClick={() => onOpenTab('surveys', row.code || row.id)}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-caption" dir="ltr">{row.code} · {row.projectCode}</span>
                  <TechStatus code={row.status} label={surveyStatusLabel(row.status, lang)} />
                </div>
                <p className="font-label text-label-md">{row.customerName || '—'}</p>
                <p className="font-caption text-caption text-on-surface-variant" dir="ltr">
                  {row.scheduledAt ? fmtDateTime(row.scheduledAt) : '—'}
                </p>
              </button>
            ))
          ) : (
            <p className="font-body text-body-sm text-on-surface-variant">{t('لا معاينات قادمة', 'No upcoming surveys')}</p>
          )}
        </Surface>

        <Surface className="flex flex-col gap-3 p-4">
          <header className="flex items-center justify-between border-b border-outline-variant pb-2">
            <h2 className="font-headline text-headline-sm">{t('الرسومات الأخيرة', 'Recent drawings')}</h2>
            <button type="button" className="font-label text-label-sm text-primary" onClick={() => onOpenTab('drawings')}>
              {t('المكتبة', 'Library')}
            </button>
          </header>
          {drawings.length ? (
            drawings.map((row) => (
              <button key={row.id} type="button" className="flex items-center justify-between gap-2 rounded border border-outline-variant p-2 text-start" onClick={() => onOpenTab('drawings', row.code || row.id)}>
                <div>
                  <p className="font-label text-label-sm">{row.title || row.code}</p>
                  <p className="font-mono text-caption text-on-surface-variant" dir="ltr">
                    {row.code} · {row.project_code}
                  </p>
                </div>
                <TechStatus code={row.status} label={drawingStatusLabel(row.status, lang)} />
              </button>
            ))
          ) : (
            <p className="font-body text-body-sm text-on-surface-variant">{t('لا رسومات', 'No drawings')}</p>
          )}
        </Surface>

        <Surface className="flex flex-col gap-3 p-4">
          <header className="flex items-center justify-between border-b border-outline-variant pb-2">
            <h2 className="font-headline text-headline-sm">{t('ملفات العمل الحالية', 'Current workspaces')}</h2>
            <button type="button" className="font-label text-label-sm text-primary" onClick={() => onOpenTab('workspaces')}>
              {t('عرض الكل', 'View all')}
            </button>
          </header>
          {incoming.length ? (
            incoming.slice(0, 6).map((row) => (
              <button key={row.id} type="button" className="rounded border border-outline-variant p-3 text-start" onClick={() => onOpenTab('workspaces', row.id)}>
                <p className="font-mono text-caption" dir="ltr">{row.code}</p>
                <p className="font-label text-label-md">{row.customer_name || (lang === 'ar' ? row.ar_name : row.en_name) || '—'}</p>
              </button>
            ))
          ) : (
            <p className="font-body text-body-sm text-on-surface-variant">{t('لا ملفات عمل واردة', 'No incoming workspaces')}</p>
          )}
        </Surface>
      </section>
    </div>
  );
}
