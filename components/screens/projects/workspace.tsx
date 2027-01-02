'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Button,
  ComboboxField,
  Drawer,
  EmptyState,
  ErrorState,
  SelectField,
  Skeleton,
  Stack,
  TextField,
} from '@/components/ui';
import { DyarApiError, isAccessDenied } from '@/lib/dyar-api';
import { useDyar } from '@/lib/dyar-context';
import { hrefForModule, hrefForProject, hrefForQuotesTab, hrefForTechTab } from '@/lib/nav/routes';
import {
  addProjectMember,
  completeProjectStage,
  completeProjectTask,
  createProjectStage,
  createProjectTask,
  getProjectWorkspace,
  handoverProjectStage,
  listProjectTasks,
  patchProject,
  patchProjectStage,
  removeProjectMember,
  type ProjectMember,
  type ProjectStage,
  type ProjectTask,
  type ProjectWorkspace,
} from '@/lib/projects-api';
import { listAssignees, type CrmAssignee } from '@/lib/crm-api';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
import { RESOURCE_FAMILIES } from '@/lib/sync/registry';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import { ProjectStatus } from '@/lib/dyar-types';
import { AssigneeField, later, tFor, type Translate } from '@/components/screens/crm/crm-ui';

const TABS = [
  { id: 'summary', ar: 'الملخص', en: 'Summary' },
  { id: 'stages', ar: 'مراحل التنفيذ', en: 'Execution stages' },
  { id: 'team', ar: 'الفريق والمهام', en: 'Team and assignments' },
] as const;

type TabId = (typeof TABS)[number]['id'];

const STATUS_LABELS: Record<ProjectStatus, { ar: string; en: string; tone: 'success' | 'warning' | 'danger' }> = {
  onTrack: { ar: 'منتظم', en: 'On Track', tone: 'success' },
  delayed: { ar: 'متأخر', en: 'Delayed', tone: 'warning' },
  atRisk: { ar: 'معرّض للخطر', en: 'At Risk', tone: 'danger' },
};

const STAGE_LABELS: Record<string, { ar: string; en: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  pending: { ar: 'مجدولة', en: 'Scheduled', tone: 'neutral' },
  in_progress: { ar: 'قيد التنفيذ', en: 'In progress', tone: 'warning' },
  completed: { ar: 'مكتملة', en: 'Completed', tone: 'success' },
  blocked: { ar: 'محظورة', en: 'Blocked', tone: 'danger' },
};

const PAYMENT_LABELS: Record<string, { ar: string; en: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'info' }> = {
  unavailable: { ar: 'غير متاح', en: 'Unavailable', tone: 'neutral' },
  unverified: { ar: 'غير مؤكد', en: 'Unverified', tone: 'warning' },
  recorded: { ar: 'مسجّل', en: 'Recorded', tone: 'info' },
};

function stageCode(sequence: number) {
  return `STG-${String(sequence).padStart(2, '0')}`;
}

function progressTone(status: string): 'success' | 'warning' | 'danger' | undefined {
  if (status === 'completed') return 'success';
  if (status === 'in_progress') return 'warning';
  if (status === 'blocked') return 'danger';
  return undefined;
}

const ROLE_LABELS: Record<string, { ar: string; en: string }> = {
  pm: { ar: 'مدير المشروع', en: 'Project manager' },
  site_eng: { ar: 'مهندس موقع', en: 'Site engineer' },
  tech_mgr: { ar: 'منسق المكتب الفني', en: 'Technical coordinator' },
  qc_mgr: { ar: 'مهندس جودة', en: 'Quality engineer' },
};

function moneyOrDash(value: string | number | null | undefined, format: (val: number | string | null | undefined) => string) {
  if (value == null || value === '') return '—';
  return format(value);
}

function durationDays(start: string | null | undefined, end: string | null | undefined): number {
  if (!start || !end) return 0;
  const a = Date.parse(`${start}T00:00:00Z`);
  const b = Date.parse(`${end}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 0;
  return Math.floor((b - a) / 86_400_000) + 1;
}

function formatProgress(progress: string | number | null | undefined, fmtNum: (value: number) => string) {
  if (progress == null || progress === '') return '—';
  const value = Number(progress);
  if (!Number.isFinite(value)) return '—';
  return `${fmtNum(value)}%`;
}

function saveError(err: unknown, t: Translate) {
  if (err instanceof DyarApiError && err.code === 'NOT_CONFIGURED') {
    return t(
      'إجراءات التنفيذ غير متاحة حتى تُطبَّق الهجرة 018 على قاعدة البيانات المعزولة.',
      'Execution actions are unavailable until migration 018 is applied on the isolated database.'
    );
  }
  return err instanceof Error ? err.message : t('تعذر الحفظ', 'Save failed');
}

function memberAssignees(members: ProjectMember[]): CrmAssignee[] {
  return members.map((member) => ({
    id: member.user_id,
    arName: member.ar_name,
    enName: member.en_name,
    roleAr: ROLE_LABELS[member.role_code]?.ar || member.role_code,
    roleEn: ROLE_LABELS[member.role_code]?.en || member.role_code,
  }));
}

function isoDay(value: string | null | undefined) {
  return value ? String(value).slice(0, 10) : '';
}

function addDays(iso: string, days: number) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function weekStart(iso: string) {
  const date = new Date(`${iso}T00:00:00Z`);
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() - (day - 1));
  return date.toISOString().slice(0, 10);
}

function weeksCovering(stages: ProjectStage[]) {
  const dates = stages.flatMap((stage) => [isoDay(stage.planned_start), isoDay(stage.planned_end)].filter(Boolean));
  if (!dates.length) return [] as string[];
  dates.sort();
  const start = weekStart(dates[0]);
  const end = dates[dates.length - 1];
  const weeks: string[] = [];
  let cursor = start;
  while (cursor <= end && weeks.length < 26) {
    weeks.push(cursor);
    cursor = addDays(cursor, 7);
  }
  return weeks;
}

function barStyle(stage: ProjectStage, weeks: string[]) {
  if (!weeks.length || !stage.planned_start || !stage.planned_end) return { display: 'none' };
  const start = isoDay(stage.planned_start);
  const end = isoDay(stage.planned_end);
  const first = weeks[0];
  const last = addDays(weeks[weeks.length - 1], 6);
  const span = Math.max(1, Date.parse(`${last}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`));
  const left = Math.max(0, Date.parse(`${start}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`));
  const width = Math.max(Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`), 86_400_000);
  return {
    marginInlineStart: `${(left / span) * 100}%`,
    width: `${Math.min(100, (width / span) * 100)}%`,
  };
}

function StageTimeline({
  stages,
  lang,
  t,
  overall,
  fmtNum,
}: {
  stages: ProjectStage[];
  lang: 'ar' | 'en';
  t: Translate;
  overall: number | null;
  fmtNum: (value: number) => string;
}) {
  const weeks = useMemo(() => weeksCovering(stages), [stages]);
  if (!stages.length || !weeks.length) return null;
  return (
    <section className="pm-card pm-desktop-only">
      <div className="pm-card-head">
        <h2>{t('الجدول الزمني الأسبوعي', 'Weekly timeline')}</h2>
        <span className="pm-num font-caption text-caption text-on-surface-variant" dir="ltr">
          {t('الإنجاز العام', 'Overall progress')}: {overall == null ? '—' : `${fmtNum(overall)}%`}
        </span>
      </div>
      <div className="pm-gantt-legend">
        <div className="flex flex-wrap items-center gap-4">
          <span className="pm-gantt-legend-item">
            <span className="pm-gantt-swatch" data-status="completed" />
            {t('مكتمل', 'Completed')}
          </span>
          <span className="pm-gantt-legend-item">
            <span className="pm-gantt-swatch" data-status="in_progress" />
            {t('قيد التنفيذ', 'In progress')}
          </span>
          <span className="pm-gantt-legend-item">
            <span className="pm-gantt-swatch" data-status="blocked" />
            {t('محظور', 'Blocked')}
          </span>
          <span className="pm-gantt-legend-item">
            <span className="pm-gantt-swatch" data-status="pending" />
            {t('مجدول', 'Scheduled')}
          </span>
        </div>
      </div>
      <div className="pm-gantt">
        <div className="pm-gantt-grid" style={{ ['--pm-weeks' as string]: weeks.length }}>
          <div className="pm-gantt-head">
            <span className="font-label text-label-sm text-on-surface-variant">{t('المرحلة', 'Stage')}</span>
            {weeks.map((week) => (
              <span key={week} className="font-mono text-caption text-on-surface-variant text-center pm-num" dir="ltr">
                {week.slice(5)}
              </span>
            ))}
          </div>
          {stages.map((stage) => (
            <div key={stage.id} className="pm-gantt-row">
              <span className="truncate">
                <span className="pm-code">{stageCode(stage.sequence_no)}</span>{' '}
                <span className="font-body text-body-sm">{lang === 'ar' ? stage.ar_name : stage.en_name}</span>
              </span>
              <div className="relative" style={{ gridColumn: '2 / -1' }}>
                <div className="pm-gantt-bar" data-status={stage.status} style={barStyle(stage, weeks)} dir="ltr">
                  {formatProgress(stage.progress, fmtNum)}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function ProjectWorkspaceScreen({ recordId, view }: { recordId: string; view?: string | null }) {
  const { lang, session, fmtCurrency, fmtDate, fmtNum, showToast } = useDyar();
  const router = useRouter();
  const t = tFor(lang);
  const can = useCallback((code: string) => Boolean(session?.permissions.includes(code)), [session]);
  const tab: TabId = view === 'stages' || view === 'team' ? view : 'summary';
  const [detail, setDetail] = useState<ProjectWorkspace | null>(null);
  const [tasks, setTasks] = useState<ProjectTask[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [assignees, setAssignees] = useState<CrmAssignee[]>([]);
  const [stageOpen, setStageOpen] = useState(false);
  const [memberOpen, setMemberOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const [blockerOpen, setBlockerOpen] = useState(false);
  const [progressOpen, setProgressOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stageForm, setStageForm] = useState({ arName: '', enName: '', responsibleUserId: '', plannedStart: '', plannedEnd: '' });
  const [memberForm, setMemberForm] = useState({ userId: '', roleCode: 'site_eng' });
  const [taskForm, setTaskForm] = useState({ title: '', assigneeUserId: '', deadline: '' });
  const [blockerForm, setBlockerForm] = useState({ stageId: '', note: '' });
  const [progressForm, setProgressForm] = useState({ stageId: '', progress: '0' });
  const [editForm, setEditForm] = useState({ managerUserId: '', plannedStart: '', plannedEnd: '', deadline: '', status: '' });
  const gen = useRef(0);

  const load = useCallback(
    async (fresh = false) => {
      const n = ++gen.current;
      const epoch = getSyncEpoch();
      if (!can('projects.read')) {
        setError(t('ليست لديك صلاحية عرض المشاريع.', 'You do not have permission to view projects.'));
        setLoading(false);
        return;
      }
      setError(null);
      try {
        const next = await getProjectWorkspace(recordId, fresh ? { skipCache: true } : {});
        if (n !== gen.current || epoch !== getSyncEpoch()) return;
        setDetail(next);
        const taskPage = await listProjectTasks(recordId, fresh ? { skipCache: true } : {});
        if (n !== gen.current) return;
        setTasks(taskPage.items);
      } catch (err) {
        if (n !== gen.current) return;
        setError(isAccessDenied(err) ? t('غير مصرح', 'Forbidden') : err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
      } finally {
        if (n === gen.current) setLoading(false);
      }
    },
    [can, recordId, t]
  );

  useEffect(() => later(() => void load()), [load]);
  useResourceSync([RESOURCE_FAMILIES.projects], {
    visible: true,
    dirty: stageOpen || memberOpen || taskOpen || blockerOpen || progressOpen || editOpen,
    onInvalidate: ({ fresh }) => void load(fresh),
  });

  useEffect(() => {
    if (!can('projects.update') && !can('tasks.assign')) return;
    void Promise.all([
      listAssignees('', 'project_manager').catch(() => ({ items: [] as CrmAssignee[] })),
      listAssignees('', 'site_engineer').catch(() => ({ items: [] as CrmAssignee[] })),
      listAssignees('', 'technical_engineer').catch(() => ({ items: [] as CrmAssignee[] })),
    ]).then(([pm, site, tech]) => {
      const byId = new Map<string, CrmAssignee>();
      for (const item of [...pm.items, ...site.items, ...tech.items]) byId.set(item.id, item);
      setAssignees([...byId.values()]);
    });
  }, [can]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      showToast(ok);
      setStageOpen(false);
      setMemberOpen(false);
      setTaskOpen(false);
      setBlockerOpen(false);
      setProgressOpen(false);
      setEditOpen(false);
      await load(true);
    } catch (err) {
      showToast(saveError(err, t), 'danger');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !detail) return <Skeleton className="h-96" />;
  if (error) return <ErrorState message={error} />;
  if (!detail) return <EmptyState message={t('المشروع غير موجود في النطاق', 'Project is not in scope')} />;

  const key = String(detail.uid || detail.id);
  const statusMeta = STATUS_LABELS[detail.status] || STATUS_LABELS.onTrack;
  const commercial = detail.commercial_status === 'contracted' ? t('متعاقد', 'Contracted') : t('تمهيدي', 'Preliminary');
  const stages = detail.stages || [];
  const contracted = detail.commercial_status === 'contracted';
  const schemaReady = detail.schemaReady === true;
  const members = detail.members || [];
  const teamAssignees = memberAssignees(members);
  const canPlan = schemaReady && can('projects.update');
  const canExecute = canPlan && contracted;
  const overallProgress = schemaReady ? Number(detail.completion || 0) : null;
  const unitLabel = [detail.unit?.unit_type, detail.unit?.address_line, detail.unit?.area_m2 ? `${detail.unit.area_m2} م²` : null]
    .filter(Boolean)
    .join(' — ');
  const paymentHint = t(
    'تأكيد الدفعات غير متاح حتى يوجد تخصيص محاسبي. لا تُعامل الدفعات غير المؤكدة كمدفوعة.',
    'Payment confirmation is unavailable until accounting allocations exist. Unverified payments are never treated as paid.'
  );

  return (
    <div className="pm-workspace">
      <button type="button" className="pm-link text-start" onClick={() => router.push(hrefForModule('projects'))}>
        {t('← جميع المشاريع', '← All projects')}
      </button>
      <section className="pm-exec">
        <div className="flex flex-col gap-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="pm-code text-label-lg" dir="ltr">
              {detail.code}
            </span>
            <h1 className="font-headline text-headline-lg text-on-surface">{lang === 'ar' ? detail.ar_name : detail.en_name}</h1>
            <span className="pm-pill" data-tone={statusMeta.tone}>
              {lang === 'ar' ? statusMeta.ar : statusMeta.en}
            </span>
            <span className="pm-pill" data-tone="neutral">
              {commercial}
            </span>
          </div>
          <div className="pm-exec-meta">
            <span>
              {t('العميل', 'Customer')}: <strong>{lang === 'ar' ? detail.ar_client : detail.en_client}</strong>
            </span>
            {unitLabel ? (
              <span>
                {t('الوحدة', 'Unit')}: <strong>{unitLabel}</strong>
              </span>
            ) : null}
            <span>
              {t('مدير المشروع', 'Project manager')}: <strong>{lang === 'ar' ? detail.ar_pm : detail.en_pm}</strong>
              {can('projects.update') ? (
                <button
                  type="button"
                  className="pm-link ms-2"
                  onClick={() => {
                    setEditForm({
                      managerUserId: String(detail.manager_user_id || ''),
                      plannedStart: isoDay(detail.planned_start),
                      plannedEnd: isoDay(detail.planned_end),
                      deadline: isoDay(String(detail.deadline || '')),
                      status: detail.status,
                    });
                    setEditOpen(true);
                  }}
                >
                  {t('تغيير', 'Change')}
                </button>
              ) : null}
            </span>
            {detail.approvedContract?.id ? (
              <span>
                {t('العقد', 'Contract')}:{' '}
                <button type="button" className="pm-link" onClick={() => router.push(hrefForQuotesTab('contracts', detail.approvedContract?.id))}>
                  {t('فتح العقد المعتمد', 'Open approved contract')}
                </button>
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <div className="pm-exec-value">
            <span>{t('القيمة التعاقدية الحالية', 'Current contract value')}</span>
            <span className="pm-num font-headline text-headline-md font-bold" dir="ltr">
              {moneyOrDash(detail.approvedContract?.revisedAmount ?? detail.contract, fmtCurrency)}
            </span>
          </div>
          {canPlan && tab === 'stages' ? (
            <Button onClick={() => setStageOpen(true)}>{t('+ إضافة مرحلة تنفيذ', '+ Add execution stage')}</Button>
          ) : null}
          {can('projects.update') && tab === 'team' ? (
            <Button onClick={() => setMemberOpen(true)}>{t('+ تعيين عضو للفريق', '+ Assign team member')}</Button>
          ) : null}
        </div>
      </section>

      {!schemaReady ? (
        <p className="pm-banner" data-tone="warning">
          {t(
            'مخطط إدارة المشاريع (الهجرة 018) غير مطبّق. يمكن عرض المراحل التاريخية وتعيين الفريق، لكن إضافة المراحل وتحديث التقدّم والمعوقات والتسليم غير متاحة حتى تُطبَّق الهجرة على القاعدة المعزولة.',
            'Project Management schema (migration 018) is not applied. Historical stages and team assignment remain visible, but adding stages, progress, blockers, and handover stay unavailable until the isolated database is migrated.'
          )}
        </p>
      ) : null}
      {schemaReady && !contracted ? (
        <p className="pm-banner" data-tone="info">
          {t(
            'هذا مشروع تمهيدي: التخطيط متاح (أسماء المراحل والتواريخ والفريق والمهام). بدء التنفيذ وتحديث التقدّم وتسجيل المعوقات وإكمال المراحل والتسليم تتطلب عقداً مؤكداً.',
            'This is a preliminary project: planning is available (stage names, dates, team, and tasks). Starting execution, updating progress, recording blockers, completing stages, and handover require a confirmed contract.'
          )}
        </p>
      ) : null}

      <nav className="pm-tabs" aria-label={t('أقسام المشروع', 'Project sections')}>
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            className="pm-tab"
            aria-current={tab === item.id ? 'page' : undefined}
            onClick={() => router.push(hrefForProject(key, item.id))}
          >
            {lang === 'ar' ? item.ar : item.en}
          </button>
        ))}
      </nav>

      {tab === 'summary' ? (
        <Stack>
          <section className="pm-kpis" aria-label={t('ملخص التنفيذ', 'Execution summary')}>
            <article className="pm-kpi" data-tone={overallProgress != null && overallProgress < 100 && detail.status === 'delayed' ? 'warning' : undefined}>
              <dt>{t('التقدم الفعلي', 'Actual progress')}</dt>
              <dd dir="ltr">{overallProgress == null ? '—' : `${fmtNum(overallProgress)}%`}</dd>
            </article>
            <article className="pm-kpi">
              <dt>{t('التسليم المتوقع', 'Expected handover')}</dt>
              <dd dir="ltr">{detail.deadline ? fmtDate(String(detail.deadline).slice(0, 10)) : '—'}</dd>
            </article>
            <article className="pm-kpi">
              <dt>{t('القيمة التعاقدية', 'Contract value')}</dt>
              <dd dir="ltr">{moneyOrDash(detail.contract, fmtCurrency)}</dd>
            </article>
            <article className="pm-kpi" data-tone={stages.some((stage) => stage.status === 'blocked') ? 'danger' : undefined}>
              <dt>{t('المعوقات النشطة', 'Active blockers')}</dt>
              <dd dir="ltr">{String(stages.filter((stage) => stage.status === 'blocked').length)}</dd>
            </article>
          </section>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="flex flex-col gap-4 lg:col-span-2">
              <section className="pm-card">
                <div className="pm-card-head">
                  <h2>{t('ملخص مراحل التنفيذ', 'Execution stage summary')}</h2>
                  <button type="button" className="pm-link" onClick={() => router.push(hrefForProject(key, 'stages'))}>
                    {t('إدارة جميع المراحل ←', 'Manage all stages →')}
                  </button>
                </div>
                <div className="pm-table-wrap pm-desktop-only">
                  <table className="pm-table">
                    <thead>
                      <tr>
                        <th>{t('المرحلة', 'Stage')}</th>
                        <th>{t('المسؤول', 'Owner')}</th>
                        <th className="pm-num">{t('الإنجاز', 'Progress')}</th>
                        <th>{t('الحالة', 'Status')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stages.map((stage) => {
                        const meta = STAGE_LABELS[stage.status] || STAGE_LABELS.pending;
                        return (
                          <tr key={stage.id} className={stage.status === 'in_progress' ? 'bg-warning-container/10' : stage.status === 'blocked' ? 'bg-danger-container/10' : undefined}>
                            <td>
                              <span className="pm-code">{stageCode(stage.sequence_no)}</span>
                              {' · '}
                              {lang === 'ar' ? stage.ar_name : stage.en_name}
                            </td>
                            <td>{lang === 'ar' ? stage.responsible_ar || '—' : stage.responsible_en || '—'}</td>
                            <td className="pm-num" dir="ltr">
                              {formatProgress(stage.progress, fmtNum)}
                            </td>
                            <td>
                              <span className="pm-pill" data-tone={meta.tone}>
                                {lang === 'ar' ? meta.ar : meta.en}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="pm-cards">
                  {stages.map((stage) => {
                    const meta = STAGE_LABELS[stage.status] || STAGE_LABELS.pending;
                    return (
                      <article key={stage.id} className="pm-list-card">
                        <div className="flex items-center justify-between gap-2">
                          <span className="pm-code" dir="ltr">
                            {stageCode(stage.sequence_no)}
                          </span>
                          <span className="pm-pill" data-tone={meta.tone}>
                            {lang === 'ar' ? meta.ar : meta.en}
                          </span>
                        </div>
                        <div className="font-semibold text-body-sm">{lang === 'ar' ? stage.ar_name : stage.en_name}</div>
                        <div className="pm-progress" data-tone={progressTone(stage.status)}>
                          <span style={{ width: `${Math.min(100, Number(stage.progress ?? 0))}%` }} />
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <section className="pm-card">
                  <div className="pm-card-head">
                    <h2>{t('العقد والملاحق المعتمدة', 'Approved contract and addenda')}</h2>
                  </div>
                  <div className="pm-card-body">
                    <dl className="pm-rows">
                      <div className="pm-row">
                        <dt>{t('الحالة التجارية', 'Commercial status')}</dt>
                        <dd>{commercial}</dd>
                      </div>
                      <div className="pm-row">
                        <dt>{t('العقد الأساسي', 'Base contract')}</dt>
                        <dd className="pm-num" dir="ltr">
                          {moneyOrDash(detail.approvedContract?.contractualAmount ?? detail.contract, fmtCurrency)}
                        </dd>
                      </div>
                      <div className="pm-row">
                        <dt>{t('بعد الملاحق', 'After addenda')}</dt>
                        <dd className="pm-num" dir="ltr">
                          {moneyOrDash(detail.approvedContract?.revisedAmount ?? null, fmtCurrency)}
                        </dd>
                      </div>
                    </dl>
                    {detail.approvedContract?.id ? (
                      <button type="button" className="pm-link" onClick={() => router.push(hrefForQuotesTab('contracts', detail.approvedContract?.id))}>
                        {t('فتح ملف العقد في المبيعات والعقود ←', 'Open contract in sales and contracts →')}
                      </button>
                    ) : (
                      <p className="font-body text-body-sm text-on-surface-variant">
                        {t('لا تنفيذ تجاري قبل تأكيد العقد.', 'No commercial execution before contract confirmation.')}
                      </p>
                    )}
                  </div>
                </section>
                <section className="pm-card">
                  <div className="pm-card-head">
                    <h2>{t('المكتب الفني والوثائق', 'Technical office and documents')}</h2>
                  </div>
                  <div className="pm-card-body">
                    <dl className="pm-rows">
                      <div className="pm-row">
                        <dt>{t('المقايسة المعتمدة', 'Approved BOQ')}</dt>
                        <dd>
                          {detail.boq?.id ? (
                            <button type="button" className="pm-link pm-code" onClick={() => router.push(hrefForTechTab('boq', detail.boq?.id, { project: key }))}>
                              BOQ-{String(detail.boq.version_no).padStart(3, '0')}
                            </button>
                          ) : (
                            '—'
                          )}
                        </dd>
                      </div>
                    </dl>
                    {detail.boq?.id ? (
                      <button type="button" className="pm-link" onClick={() => router.push(hrefForTechTab('boq', detail.boq?.id, { project: key }))}>
                        {t('فتح المقايسة المعتمدة ←', 'Open approved BOQ →')}
                      </button>
                    ) : null}
                  </div>
                </section>
              </div>
            </div>
            <div className="flex flex-col gap-4">
              <section className="pm-card">
                <div className="pm-card-head">
                  <h2>{t('فريق المشروع', 'Project team')}</h2>
                  <button type="button" className="pm-link" onClick={() => router.push(hrefForProject(key, 'team'))}>
                    {t('إدارة الفريق', 'Manage team')}
                  </button>
                </div>
                <div className="pm-card-body">
                  {members.length ? (
                    members.map((member) => (
                      <div key={member.id} className="pm-member">
                        <span className="font-label text-label-sm">{lang === 'ar' ? member.ar_name : member.en_name}</span>
                        <span className="font-caption text-caption text-on-surface-variant">
                          {lang === 'ar' ? ROLE_LABELS[member.role_code]?.ar || member.role_code : ROLE_LABELS[member.role_code]?.en || member.role_code}
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="font-body text-body-sm text-on-surface-variant">{t('لا أعضاء معينون', 'No assigned members')}</p>
                  )}
                </div>
              </section>
              <section className="pm-card">
                <div className="pm-card-head">
                  <h2>{t('مراحل الدفع', 'Payment stages')}</h2>
                </div>
                <div className="pm-card-body">
                  <p className="font-body text-body-sm text-on-surface-variant">{paymentHint}</p>
                  {(detail.paymentStages || []).map((stage) => {
                    const meta = PAYMENT_LABELS[stage.payment_status] || PAYMENT_LABELS.unavailable;
                    return (
                      <div key={stage.id} className="pm-member">
                        <span>{stage.name}</span>
                        <span className="pm-pill" data-tone={meta.tone}>
                          {lang === 'ar' ? meta.ar : meta.en}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          </div>
        </Stack>
      ) : null}

      {tab === 'stages' ? (
        <Stack>
          <section className="pm-card">
            <div className="pm-card-head">
              <h2>{t('جدول مراحل التنفيذ والجاهزية', 'Execution stages and readiness')}</h2>
            </div>
            {!stages.length ? <EmptyState message={t('لا مراحل مخططة', 'No planned stages')} /> : null}
            <div className="pm-table-wrap pm-desktop-only">
              <table className="pm-table">
                <thead>
                  <tr>
                    <th>{t('اسم المرحلة', 'Stage name')}</th>
                    <th>{t('المهندس المسؤول', 'Responsible engineer')}</th>
                    <th>{t('التواريخ', 'Dates')}</th>
                    <th className="pm-num">{t('المدة', 'Duration')}</th>
                    <th className="pm-num">{t('التقدم', 'Progress')}</th>
                    <th>{t('الحالة', 'Status')}</th>
                    <th>{t('إجراء', 'Action')}</th>
                  </tr>
                </thead>
                <tbody>
                  {stages.map((stage) => {
                    const meta = STAGE_LABELS[stage.status] || STAGE_LABELS.pending;
                    return (
                      <tr key={stage.id} className={stage.status === 'blocked' ? 'bg-danger-container/10' : stage.status === 'in_progress' ? 'bg-warning-container/10' : undefined}>
                        <td>
                          <div className="flex flex-col gap-0.5">
                            <span className="pm-code" dir="ltr">
                              {stageCode(stage.sequence_no)}
                            </span>
                            <span className="font-medium">{lang === 'ar' ? stage.ar_name : stage.en_name}</span>
                            {stage.blocker_note ? <span className="font-caption text-caption text-danger">{stage.blocker_note}</span> : null}
                          </div>
                        </td>
                        <td>{lang === 'ar' ? stage.responsible_ar || '—' : stage.responsible_en || '—'}</td>
                        <td className="pm-num font-caption text-caption" dir="ltr">
                          {isoDay(stage.planned_start) || '—'} → {isoDay(stage.planned_end) || '—'}
                        </td>
                        <td className="pm-num" dir="ltr">
                          {durationDays(isoDay(stage.planned_start), isoDay(stage.planned_end)) || '—'}
                        </td>
                        <td className="pm-num font-bold" dir="ltr">
                          {formatProgress(stage.progress, fmtNum)}
                        </td>
                        <td>
                          <span className="pm-pill" data-tone={meta.tone}>
                            {lang === 'ar' ? meta.ar : meta.en}
                          </span>
                        </td>
                        <td>
                          <div className="pm-stage-actions">
                            {canExecute && stage.status === 'pending' ? (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                onClick={() =>
                                  void run(
                                    () => patchProjectStage(key, stage.id, { status: 'in_progress' }),
                                    t('تم تحديث المرحلة', 'Stage updated')
                                  )
                                }
                              >
                                {t('بدء', 'Start')}
                              </Button>
                            ) : null}
                            {canExecute && stage.status === 'in_progress' ? (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                onClick={() => {
                                  setProgressForm({ stageId: stage.id, progress: String(Number(stage.progress || 0)) });
                                  setProgressOpen(true);
                                }}
                              >
                                {t('تقدّم', 'Progress')}
                              </Button>
                            ) : null}
                            {canExecute && stage.status === 'blocked' ? (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                onClick={() =>
                                  void run(
                                    () => patchProjectStage(key, stage.id, { status: 'in_progress', blockerNote: null }),
                                    t('تم حل المعوق', 'Blocker cleared')
                                  )
                                }
                              >
                                {t('حل المعوق', 'Clear blocker')}
                              </Button>
                            ) : null}
                            {canExecute && (stage.status === 'pending' || stage.status === 'in_progress') ? (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                onClick={() => {
                                  setBlockerForm({ stageId: stage.id, note: stage.blocker_note || '' });
                                  setBlockerOpen(true);
                                }}
                              >
                                {t('معوق', 'Blocker')}
                              </Button>
                            ) : null}
                            {canExecute && stage.status === 'in_progress' ? (
                              <Button
                                size="sm"
                                disabled={busy}
                                onClick={() => void run(() => completeProjectStage(key, stage.id), t('اكتملت المرحلة', 'Stage completed'))}
                              >
                                {t('إكمال', 'Complete')}
                              </Button>
                            ) : null}
                            {can('projects.approve') && schemaReady && contracted && stage.status === 'completed' && !stage.handed_over_at ? (
                              <Button
                                size="sm"
                                disabled={busy}
                                onClick={() => void run(() => handoverProjectStage(key, stage.id), t('تم تسليم المرحلة', 'Stage handed over'))}
                              >
                                {t('تسليم', 'Handover')}
                              </Button>
                            ) : null}
                            {stage.handed_over_at ? <span className="font-caption text-caption text-success">{t('مسلّمة', 'Handed over')}</span> : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="pm-cards">
              {stages.map((stage) => {
                const meta = STAGE_LABELS[stage.status] || STAGE_LABELS.pending;
                return (
                  <article key={stage.id} className="pm-list-card" data-status={stage.status}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="pm-code" dir="ltr">
                        {stageCode(stage.sequence_no)}
                      </span>
                      <span className="pm-pill" data-tone={meta.tone}>
                        {lang === 'ar' ? meta.ar : meta.en} {formatProgress(stage.progress, fmtNum)}
                      </span>
                    </div>
                    <div className="font-semibold text-body-sm">{lang === 'ar' ? stage.ar_name : stage.en_name}</div>
                    <div className="text-[11px] text-on-surface-variant pm-num" dir="ltr">
                      {isoDay(stage.planned_start) || '—'} → {isoDay(stage.planned_end) || '—'}
                      {durationDays(isoDay(stage.planned_start), isoDay(stage.planned_end))
                        ? ` · ${durationDays(isoDay(stage.planned_start), isoDay(stage.planned_end))}d`
                        : ''}
                    </div>
                    {stage.blocker_note ? <div className="text-[11px] text-danger">{stage.blocker_note}</div> : null}
                    <div className="pm-progress" data-tone={progressTone(stage.status)}>
                      <span style={{ width: `${Math.min(100, Number(stage.progress ?? 0))}%` }} />
                    </div>
                    <div className="pm-stage-actions pt-1">
                      {canExecute && stage.status === 'pending' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() =>
                            void run(
                              () => patchProjectStage(key, stage.id, { status: 'in_progress' }),
                              t('تم تحديث المرحلة', 'Stage updated')
                            )
                          }
                        >
                          {t('بدء', 'Start')}
                        </Button>
                      ) : null}
                      {canExecute && stage.status === 'in_progress' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => {
                            setProgressForm({ stageId: stage.id, progress: String(Number(stage.progress || 0)) });
                            setProgressOpen(true);
                          }}
                        >
                          {t('تقدّم', 'Progress')}
                        </Button>
                      ) : null}
                      {canExecute && stage.status === 'blocked' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() =>
                            void run(
                              () => patchProjectStage(key, stage.id, { status: 'in_progress', blockerNote: null }),
                              t('تم حل المعوق', 'Blocker cleared')
                            )
                          }
                        >
                          {t('حل المعوق', 'Clear blocker')}
                        </Button>
                      ) : null}
                      {canExecute && (stage.status === 'pending' || stage.status === 'in_progress') ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => {
                            setBlockerForm({ stageId: stage.id, note: stage.blocker_note || '' });
                            setBlockerOpen(true);
                          }}
                        >
                          {t('معوق', 'Blocker')}
                        </Button>
                      ) : null}
                      {canExecute && stage.status === 'in_progress' ? (
                        <Button size="sm" disabled={busy} onClick={() => void run(() => completeProjectStage(key, stage.id), t('اكتملت المرحلة', 'Stage completed'))}>
                          {t('إكمال', 'Complete')}
                        </Button>
                      ) : null}
                      {can('projects.approve') && schemaReady && contracted && stage.status === 'completed' && !stage.handed_over_at ? (
                        <Button size="sm" disabled={busy} onClick={() => void run(() => handoverProjectStage(key, stage.id), t('تم تسليم المرحلة', 'Stage handed over'))}>
                          {t('تسليم', 'Handover')}
                        </Button>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
          <StageTimeline stages={stages} lang={lang} t={t} overall={overallProgress} fmtNum={fmtNum} />
        </Stack>
      ) : null}

      {tab === 'team' ? (
        <Stack>
          <section className="pm-card">
            <div className="pm-card-head">
              <h2>
                {t(`الأعضاء المعينون على المشروع (${members.length} أعضاء)`, `Assigned project members (${members.length})`)}
              </h2>
              <span className="font-caption text-caption text-on-surface-variant">{lang === 'ar' ? detail.ar_name : detail.en_name}</span>
            </div>
            {!members.length ? (
              <EmptyState
                message={t(
                  'لا أعضاء في فريق المشروع. احفظ مدير المشروع أو عيّن عضواً قبل إسناد المهام.',
                  'No project team members. Save the project manager or assign a member before creating tasks.'
                )}
              />
            ) : null}
            <div className="pm-table-wrap pm-desktop-only">
              <table className="pm-table">
                <thead>
                  <tr>
                    <th>{t('الاسم', 'Name')}</th>
                    <th>{t('الدور في المشروع', 'Project role')}</th>
                    <th>{t('إجراء', 'Action')}</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((member) => (
                    <tr key={member.id}>
                      <td className="font-semibold">{lang === 'ar' ? member.ar_name : member.en_name}</td>
                      <td>{lang === 'ar' ? ROLE_LABELS[member.role_code]?.ar || member.role_code : ROLE_LABELS[member.role_code]?.en || member.role_code}</td>
                      <td>
                        {can('projects.update') ? (
                          <Button size="sm" variant="outline" onClick={() => void run(() => removeProjectMember(key, member.id), t('أُزيل العضو', 'Member removed'))}>
                            {t('إزالة', 'Remove')}
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pm-cards">
              {members.map((member) => (
                <article key={member.id} className="pm-list-card">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-body-sm">{lang === 'ar' ? member.ar_name : member.en_name}</span>
                    <span className="pm-pill" data-tone="success">
                      {t('نشط', 'Active')}
                    </span>
                  </div>
                  <div className="text-[11px] text-on-surface-variant">
                    {lang === 'ar' ? ROLE_LABELS[member.role_code]?.ar || member.role_code : ROLE_LABELS[member.role_code]?.en || member.role_code}
                  </div>
                  {can('projects.update') ? (
                    <Button size="sm" variant="outline" onClick={() => void run(() => removeProjectMember(key, member.id), t('أُزيل العضو', 'Member removed'))}>
                      {t('إزالة', 'Remove')}
                    </Button>
                  ) : null}
                </article>
              ))}
            </div>
          </section>
          <section className="pm-card">
            <div className="pm-card-head">
              <h2>{t('المهام', 'Tasks')}</h2>
              {can('tasks.assign') && schemaReady ? (
                <Button size="sm" disabled={!members.length} onClick={() => setTaskOpen(true)}>
                  {t('إسناد مهمة', 'Assign task')}
                </Button>
              ) : null}
            </div>
            {!schemaReady ? (
              <p className="px-4 pb-3 font-body text-body-sm text-on-surface-variant">
                {t('إسناد المهام غير متاح قبل الهجرة 018.', 'Task assignment is unavailable until migration 018.')}
              </p>
            ) : null}
            {!tasks.length ? (
              <EmptyState
                message={
                  members.length
                    ? t('لا مهام مسندة على هذا المشروع.', 'No tasks assigned on this project.')
                    : t('أضف أعضاء للفريق أولاً ثم أسند المهام إليهم.', 'Add team members first, then assign tasks to them.')
                }
              />
            ) : null}
            <div className="pm-table-wrap pm-desktop-only">
              <table className="pm-table">
                <thead>
                  <tr>
                    <th>{t('المهمة', 'Task')}</th>
                    <th>{t('المسؤول', 'Assignee')}</th>
                    <th className="pm-num">{t('الموعد', 'Deadline')}</th>
                    <th>{t('الحالة', 'Status')}</th>
                    <th>{t('إجراء', 'Action')}</th>
                  </tr>
                </thead>
                <tbody>
                  {tasks.map((task) => (
                    <tr key={String(task.id)}>
                      <td>{lang === 'ar' ? task.ar_title : task.en_title}</td>
                      <td>{lang === 'ar' ? task.assignee_ar || '—' : task.assignee_en || '—'}</td>
                      <td className="pm-num" dir="ltr">
                        {task.deadline ? fmtDate(String(task.deadline).slice(0, 10)) : '—'}
                      </td>
                      <td>
                        <span className="pm-pill" data-tone={task.status === 'done' ? 'success' : 'warning'}>
                          {task.status === 'done' ? t('منجزة', 'Done') : t('قيد التنفيذ', 'In progress')}
                        </span>
                      </td>
                      <td>
                        {can('tasks.update') && task.status !== 'done' ? (
                          <Button size="sm" onClick={() => void run(() => completeProjectTask(key, String(task.id)), t('أُنجزت المهمة', 'Task completed'))}>
                            {t('إنجاز', 'Complete')}
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pm-cards">
              {tasks.map((task) => (
                <article key={String(task.id)} className="pm-list-card">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-body-sm">{lang === 'ar' ? task.ar_title : task.en_title}</span>
                    <span className="pm-pill" data-tone={task.status === 'done' ? 'success' : 'warning'}>
                      {task.status === 'done' ? t('منجزة', 'Done') : t('قيد التنفيذ', 'In progress')}
                    </span>
                  </div>
                  <div className="text-[11px] text-on-surface-variant">
                    {lang === 'ar' ? task.assignee_ar || '—' : task.assignee_en || '—'}
                    {task.deadline ? ` · ${fmtDate(String(task.deadline).slice(0, 10))}` : ''}
                  </div>
                  {can('tasks.update') && task.status !== 'done' ? (
                    <Button size="sm" onClick={() => void run(() => completeProjectTask(key, String(task.id)), t('أُنجزت المهمة', 'Task completed'))}>
                      {t('إنجاز', 'Complete')}
                    </Button>
                  ) : null}
                </article>
              ))}
            </div>
          </section>
        </Stack>
      ) : null}

      <Drawer
        open={stageOpen}
        onClose={() => setStageOpen(false)}
        compact
        title={t('إضافة مرحلة تنفيذ', 'Add execution stage')}
        description={
          members.length
            ? undefined
            : t('احفظ مدير المشروع أو عيّن عضواً قبل اختيار مهندس مسؤول.', 'Save the project manager or assign a member before choosing a responsible engineer.')
        }
        footer={
          <>
            <Button variant="outline" onClick={() => setStageOpen(false)}>
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button
              disabled={busy || !stageForm.arName.trim()}
              onClick={() =>
                void run(
                  () =>
                    createProjectStage(key, {
                      arName: stageForm.arName,
                      enName: stageForm.enName || stageForm.arName,
                      responsibleUserId: stageForm.responsibleUserId || undefined,
                      plannedStart: stageForm.plannedStart || undefined,
                      plannedEnd: stageForm.plannedEnd || undefined,
                    }),
                  t('أُضيفت المرحلة', 'Stage added')
                )
              }
            >
              {t('حفظ', 'Save')}
            </Button>
          </>
        }
      >
        <div className="pm-form-grid">
          <div className="pm-span-2">
            <TextField label={t('اسم المرحلة', 'Stage name')} value={stageForm.arName} onChange={(event) => setStageForm({ ...stageForm, arName: event.target.value, enName: event.target.value })} />
          </div>
          <div className="pm-span-2">
            <AssigneeField
              name="responsibleUserId"
              label={t('المهندس المسؤول', 'Responsible engineer')}
              value={stageForm.responsibleUserId}
              onChange={(value) => setStageForm({ ...stageForm, responsibleUserId: value })}
              assignees={teamAssignees}
              lang={lang}
            />
          </div>
          <TextField type="date" label={t('تاريخ البدء المخطط', 'Planned start date')} value={stageForm.plannedStart} onChange={(event) => setStageForm({ ...stageForm, plannedStart: event.target.value })} />
          <TextField type="date" label={t('تاريخ الانتهاء المخطط', 'Planned end date')} value={stageForm.plannedEnd} onChange={(event) => setStageForm({ ...stageForm, plannedEnd: event.target.value })} />
        </div>
      </Drawer>

      <Drawer
        open={memberOpen}
        onClose={() => setMemberOpen(false)}
        compact
        title={t('تعيين عضو', 'Assign member')}
        footer={
          <>
            <Button variant="outline" onClick={() => setMemberOpen(false)}>
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button
              disabled={busy || !memberForm.userId}
              onClick={() =>
                void run(
                  () => addProjectMember(key, { userId: memberForm.userId, roleCode: memberForm.roleCode }),
                  t('أُضيف العضو', 'Member added')
                )
              }
            >
              {t('حفظ', 'Save')}
            </Button>
          </>
        }
      >
        <div className="pm-form-grid">
          <ComboboxField
            label={t('الموظف', 'Employee')}
            value={memberForm.userId}
            onChange={(value) => setMemberForm({ ...memberForm, userId: value })}
            options={assignees.map((item) => ({ value: item.id, label: lang === 'ar' ? item.arName : item.enName }))}
            placeholder={t('اختر موظفاً', 'Select an employee')}
            searchPlaceholder={t('بحث', 'Search')}
            emptyText={t('لا نتائج', 'No matches')}
          />
          <SelectField
            label={t('الدور في المشروع', 'Project role')}
            value={memberForm.roleCode}
            onChange={(event) => setMemberForm({ ...memberForm, roleCode: event.target.value })}
            options={Object.entries(ROLE_LABELS).map(([value, labels]) => ({ value, label: lang === 'ar' ? labels.ar : labels.en }))}
          />
        </div>
      </Drawer>

      <Drawer
        open={taskOpen}
        onClose={() => setTaskOpen(false)}
        compact
        title={t('إسناد مهمة', 'Assign task')}
        description={t('المهام تُسند فقط لأعضاء فريق المشروع.', 'Tasks can be assigned only to project team members.')}
        footer={
          <>
            <Button variant="outline" onClick={() => setTaskOpen(false)}>
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button
              disabled={busy || !taskForm.title.trim() || !taskForm.assigneeUserId || !taskForm.deadline}
              onClick={() =>
                void run(
                  () =>
                    createProjectTask(key, {
                      title: taskForm.title,
                      assigneeUserId: taskForm.assigneeUserId,
                      deadline: taskForm.deadline,
                    }),
                  t('أُسندت المهمة', 'Task assigned')
                )
              }
            >
              {t('حفظ', 'Save')}
            </Button>
          </>
        }
      >
        <div className="pm-form-grid">
          <div className="pm-span-2">
            <TextField label={t('عنوان المهمة', 'Task title')} value={taskForm.title} onChange={(event) => setTaskForm({ ...taskForm, title: event.target.value })} />
          </div>
          <AssigneeField
            name="assigneeUserId"
            label={t('المسؤول', 'Assignee')}
            value={taskForm.assigneeUserId}
            onChange={(value) => setTaskForm({ ...taskForm, assigneeUserId: value })}
            assignees={teamAssignees}
            lang={lang}
          />
          <TextField type="date" label={t('الموعد', 'Deadline')} value={taskForm.deadline} onChange={(event) => setTaskForm({ ...taskForm, deadline: event.target.value })} />
        </div>
      </Drawer>

      <Drawer
        open={blockerOpen}
        onClose={() => setBlockerOpen(false)}
        compact
        title={t('تسجيل معوق', 'Record blocker')}
        footer={
          <>
            <Button variant="outline" onClick={() => setBlockerOpen(false)}>
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button
              disabled={busy || !blockerForm.stageId || !blockerForm.note.trim()}
              onClick={() =>
                void run(
                  () =>
                    patchProjectStage(key, blockerForm.stageId, {
                      status: 'blocked',
                      blockerNote: blockerForm.note.trim(),
                    }),
                  t('سُجّل المعوق', 'Blocker recorded')
                )
              }
            >
              {t('حفظ', 'Save')}
            </Button>
          </>
        }
      >
        <div className="pm-form-grid">
          <div className="pm-span-2">
            <TextField
              label={t('وصف المعوق', 'Blocker note')}
              value={blockerForm.note}
              onChange={(event) => setBlockerForm({ ...blockerForm, note: event.target.value })}
            />
          </div>
        </div>
      </Drawer>

      <Drawer
        open={progressOpen}
        onClose={() => setProgressOpen(false)}
        compact
        title={t('تحديث التقدم', 'Update progress')}
        footer={
          <>
            <Button variant="outline" onClick={() => setProgressOpen(false)}>
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button
              disabled={
                busy ||
                !progressForm.stageId ||
                !Number.isFinite(Number(progressForm.progress)) ||
                Number(progressForm.progress) < 0 ||
                Number(progressForm.progress) > 100
              }
              onClick={() =>
                void run(
                  () =>
                    patchProjectStage(key, progressForm.stageId, {
                      status: 'in_progress',
                      progress: Number(progressForm.progress),
                    }),
                  t('تم تحديث التقدم', 'Progress updated')
                )
              }
            >
              {t('حفظ', 'Save')}
            </Button>
          </>
        }
      >
        <div className="pm-form-grid">
          <TextField
            type="number"
            label={t('نسبة الإنجاز', 'Progress %')}
            value={progressForm.progress}
            onChange={(event) => setProgressForm({ ...progressForm, progress: event.target.value })}
          />
        </div>
      </Drawer>

      <Drawer
        open={editOpen}
        onClose={() => setEditOpen(false)}
        compact
        title={t('تعديل بيانات المشروع', 'Edit project details')}
        footer={
          <>
            <Button variant="outline" onClick={() => setEditOpen(false)}>
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button
              disabled={busy}
              onClick={() => {
                const body: Record<string, unknown> = {};
                if (editForm.managerUserId) body.managerUserId = editForm.managerUserId;
                if (editForm.status) body.status = editForm.status;
                if (editForm.deadline) body.deadline = editForm.deadline;
                if (schemaReady && editForm.plannedStart) body.plannedStart = editForm.plannedStart;
                if (schemaReady && editForm.plannedEnd) body.plannedEnd = editForm.plannedEnd;
                void run(() => patchProject(key, body), t('تم تحديث المشروع', 'Project updated'));
              }}
            >
              {t('حفظ', 'Save')}
            </Button>
          </>
        }
      >
        <div className="pm-form-grid">
          <div className="pm-span-2">
            <AssigneeField
              name="managerUserId"
              label={t('مدير المشروع', 'Project manager')}
              value={editForm.managerUserId}
              onChange={(value) => setEditForm({ ...editForm, managerUserId: value })}
              assignees={assignees}
              lang={lang}
            />
          </div>
          <SelectField
            label={t('حالة التنفيذ', 'Execution status')}
            value={editForm.status}
            onChange={(event) => setEditForm({ ...editForm, status: event.target.value })}
            options={[
              { value: 'onTrack', label: t('منتظم', 'On track') },
              { value: 'delayed', label: t('متأخر', 'Delayed') },
              { value: 'atRisk', label: t('معرّض للخطر', 'At risk') },
            ]}
          />
          <TextField
            type="date"
            label={t('التسليم المتوقع', 'Expected handover')}
            value={editForm.deadline}
            onChange={(event) => setEditForm({ ...editForm, deadline: event.target.value })}
          />
          {schemaReady ? (
            <>
              <TextField
                type="date"
                label={t('البدء المخطط', 'Planned start')}
                value={editForm.plannedStart}
                onChange={(event) => setEditForm({ ...editForm, plannedStart: event.target.value })}
              />
              <TextField
                type="date"
                label={t('الانتهاء المخطط', 'Planned end')}
                value={editForm.plannedEnd}
                onChange={(event) => setEditForm({ ...editForm, plannedEnd: event.target.value })}
              />
            </>
          ) : null}
        </div>
      </Drawer>
    </div>
  );
}
