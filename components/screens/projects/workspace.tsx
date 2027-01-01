'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Button,
  Cluster,
  ComboboxField,
  Drawer,
  EmptyState,
  ErrorState,
  SelectField,
  Skeleton,
  Stack,
  Surface,
  TextField,
} from '@/components/ui';
import { isAccessDenied } from '@/lib/dyar-api';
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
  patchProjectStage,
  removeProjectMember,
  type ProjectStage,
  type ProjectTask,
  type ProjectWorkspace,
} from '@/lib/projects-api';
import { listAssignees, type CrmAssignee } from '@/lib/crm-api';
import { getSyncEpoch } from '@/lib/sync/session-epoch';
import { RESOURCE_FAMILIES } from '@/lib/sync/registry';
import { useResourceSync } from '@/lib/sync/use-resource-sync';
import { ProjectStatus } from '@/lib/dyar-types';
import { AssigneeField, MetricCard, later, tFor, type Translate } from '@/components/screens/crm/crm-ui';

const TABS = [
  { id: 'summary', ar: 'الملخص', en: 'Summary' },
  { id: 'stages', ar: 'مراحل التنفيذ', en: 'Execution stages' },
  { id: 'team', ar: 'الفريق والمهام', en: 'Team and assignments' },
] as const;

type TabId = (typeof TABS)[number]['id'];

const STATUS_LABELS: Record<ProjectStatus, { ar: string; en: string; cls: string }> = {
  onTrack: { ar: 'منتظم', en: 'On Track', cls: 'bg-success-container text-on-success-container' },
  delayed: { ar: 'متأخر', en: 'Delayed', cls: 'bg-warning-container text-on-warning-container' },
  atRisk: { ar: 'معرّض للخطر', en: 'At Risk', cls: 'bg-danger-container text-on-danger-container' },
};

const STAGE_LABELS: Record<string, { ar: string; en: string; cls: string }> = {
  pending: { ar: 'مجدولة', en: 'Scheduled', cls: 'bg-surface-container text-on-surface-variant' },
  in_progress: { ar: 'قيد التنفيذ', en: 'In progress', cls: 'bg-warning-container text-on-warning-container' },
  completed: { ar: 'مكتملة', en: 'Completed', cls: 'bg-success-container text-on-success-container' },
  blocked: { ar: 'محظورة', en: 'Blocked', cls: 'bg-danger-container text-on-danger-container' },
};

const PAYMENT_LABELS: Record<string, { ar: string; en: string; cls: string }> = {
  unavailable: { ar: 'غير متاح', en: 'Unavailable', cls: 'bg-surface-container text-on-surface-variant' },
  unverified: { ar: 'غير مؤكد', en: 'Unverified', cls: 'bg-warning-container text-on-warning-container' },
  recorded: { ar: 'مسجّل', en: 'Recorded', cls: 'bg-info-container text-on-info-container' },
};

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

function StageTimeline({ stages, lang, t }: { stages: ProjectStage[]; lang: 'ar' | 'en'; t: Translate }) {
  const weeks = useMemo(() => weeksCovering(stages), [stages]);
  if (!stages.length) return <EmptyState message={t('لا مراحل مخططة', 'No planned stages')} />;
  if (!weeks.length) {
    return (
      <div className="pm-stage-strip">
        {stages.map((stage) => {
          const meta = STAGE_LABELS[stage.status] || STAGE_LABELS.pending;
          return (
            <article key={stage.id} className={`rounded-md border border-outline-variant p-3 ${meta.cls}`}>
              <p className="font-mono text-caption pm-num" dir="ltr">
                STG-{String(stage.sequence_no).padStart(2, '0')} · {Number(stage.progress || 0)}%
              </p>
              <p className="font-label text-caption truncate">{lang === 'ar' ? stage.ar_name : stage.en_name}</p>
            </article>
          );
        })}
      </div>
    );
  }
  return (
    <div className="pm-gantt rounded-md border border-outline-variant bg-surface">
      <div className="pm-gantt-grid p-3" style={{ ['--pm-weeks' as string]: weeks.length }}>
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
            <span className="font-body text-body-sm truncate">{lang === 'ar' ? stage.ar_name : stage.en_name}</span>
            <div className="relative col-span-full" style={{ gridColumn: `2 / -1` }}>
              <div className="pm-gantt-bar flex items-center justify-center font-mono text-[11px]" data-status={stage.status} style={barStyle(stage, weeks)} dir="ltr">
                {Number(stage.progress || 0)}%
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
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
  const [busy, setBusy] = useState(false);
  const [stageForm, setStageForm] = useState({ arName: '', enName: '', responsibleUserId: '', plannedStart: '', plannedEnd: '' });
  const [memberForm, setMemberForm] = useState({ userId: '', roleCode: 'site_eng' });
  const [taskForm, setTaskForm] = useState({ title: '', assigneeUserId: '', deadline: '' });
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
    dirty: stageOpen || memberOpen || taskOpen,
    onInvalidate: ({ fresh }) => void load(fresh),
  });

  useEffect(() => {
    if (!can('projects.update') && !can('tasks.assign')) return;
    void listAssignees('', 'project_manager')
      .then((data) => setAssignees(data.items))
      .catch(() => setAssignees([]));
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
      await load(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('تعذر الحفظ', 'Save failed'));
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
  const paymentHint = t(
    'تأكيد الدفعات غير متاح حتى يوجد تخصيص محاسبي. لا تُعامل الدفعات غير المؤكدة كمدفوعة.',
    'Payment confirmation is unavailable until accounting allocations exist. Unverified payments are never treated as paid.'
  );

  return (
    <div className="pm-workspace flex flex-col gap-6">
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <button type="button" className="font-label text-label-sm text-on-surface-variant text-start" onClick={() => router.push(hrefForModule('projects'))}>
            {t('جميع المشاريع', 'All projects')}
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-label-lg font-bold text-accent pm-num" dir="ltr">
              {detail.code}
            </span>
            <h1 className="font-headline text-headline-lg text-on-surface">{lang === 'ar' ? detail.ar_name : detail.en_name}</h1>
            <span className={`rounded-full px-2 py-0.5 font-label text-caption ${statusMeta.cls}`}>{lang === 'ar' ? statusMeta.ar : statusMeta.en}</span>
            <span className="rounded-full bg-surface-container px-2 py-0.5 font-label text-caption">{commercial}</span>
          </div>
        </div>
        {can('projects.update') && tab === 'stages' ? (
          <Button onClick={() => setStageOpen(true)}>{t('+ إضافة مرحلة تنفيذ', '+ Add execution stage')}</Button>
        ) : null}
        {can('projects.update') && tab === 'team' ? (
          <Button onClick={() => setMemberOpen(true)}>{t('+ تعيين عضو للفريق', '+ Assign team member')}</Button>
        ) : null}
      </section>

      <nav className="flex items-center gap-6 overflow-x-auto border-b border-outline-variant" aria-label={t('أقسام المشروع', 'Project sections')}>
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`h-10 whitespace-nowrap border-b-2 font-label text-label-md ${tab === item.id ? 'border-accent text-accent font-semibold' : 'border-transparent text-on-surface-variant'}`}
            aria-current={tab === item.id ? 'page' : undefined}
            onClick={() => router.push(hrefForProject(key, item.id))}
          >
            {lang === 'ar' ? item.ar : item.en}
          </button>
        ))}
      </nav>

      {tab === 'summary' ? (
        <Stack>
          <section className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <MetricCard label={t('التقدم الفعلي', 'Actual progress')} value={`${fmtNum(Number(detail.completion || 0))}%`} />
            <MetricCard label={t('التسليم', 'Deadline')} value={detail.deadline ? fmtDate(String(detail.deadline).slice(0, 10)) : '—'} />
            <MetricCard label={t('القيمة التعاقدية', 'Contract value')} value={moneyOrDash(detail.contract, fmtCurrency)} />
            <MetricCard
              label={t('المعوقات', 'Blockers')}
              value={String(stages.filter((stage) => stage.status === 'blocked').length)}
              tone={stages.some((stage) => stage.status === 'blocked') ? 'danger' : 'default'}
            />
          </section>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Surface className="lg:col-span-2 overflow-hidden p-0">
              <div className="flex items-center justify-between border-b border-outline-variant px-4 py-3">
                <h2 className="font-headline text-title-lg">{t('ملخص مراحل التنفيذ', 'Execution stage summary')}</h2>
                <Button size="sm" variant="outline" onClick={() => router.push(hrefForProject(key, 'stages'))}>
                  {t('إدارة المراحل', 'Manage stages')}
                </Button>
              </div>
              <div className="pm-table-wrap">
                <table className="pm-table">
                  <thead>
                    <tr>
                      <th>{t('المرحلة', 'Stage')}</th>
                      <th>{t('المسؤول', 'Owner')}</th>
                      <th>{t('الإنجاز', 'Progress')}</th>
                      <th>{t('الحالة', 'Status')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stages.map((stage) => {
                      const meta = STAGE_LABELS[stage.status] || STAGE_LABELS.pending;
                      return (
                        <tr key={stage.id}>
                          <td>{lang === 'ar' ? stage.ar_name : stage.en_name}</td>
                          <td>{lang === 'ar' ? stage.responsible_ar || '—' : stage.responsible_en || '—'}</td>
                          <td className="pm-num" dir="ltr">
                            {fmtNum(Number(stage.progress || 0))}%
                          </td>
                          <td>
                            <span className={`rounded-full px-2 py-0.5 font-label text-caption ${meta.cls}`}>{lang === 'ar' ? meta.ar : meta.en}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Surface>
            <Stack>
              <Surface>
                <h2 className="font-headline text-title-lg">{t('العقد والملاحق المعتمدة', 'Approved contract and addenda')}</h2>
                <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 font-body text-body-sm">
                  <dt className="text-on-surface-variant">{t('الحالة التجارية', 'Commercial status')}</dt>
                  <dd>{commercial}</dd>
                  <dt className="text-on-surface-variant">{t('العقد', 'Contract')}</dt>
                  <dd className="pm-num" dir="ltr">
                    {moneyOrDash(detail.approvedContract?.contractualAmount ?? detail.contract, fmtCurrency)}
                  </dd>
                  <dt className="text-on-surface-variant">{t('بعد الملاحق', 'Revised')}</dt>
                  <dd className="pm-num" dir="ltr">
                    {moneyOrDash(detail.approvedContract?.revisedAmount ?? null, fmtCurrency)}
                  </dd>
                </dl>
                {detail.approvedContract?.id ? (
                  <Button size="sm" variant="outline" className="mt-3" onClick={() => router.push(hrefForQuotesTab('contracts', detail.approvedContract?.id))}>
                    {t('فتح العقد', 'Open contract')}
                  </Button>
                ) : (
                  <p className="mt-3 font-body text-body-sm text-on-surface-variant">
                    {t('لا تنفيذ تجاري قبل تأكيد العقد.', 'No commercial execution before contract confirmation.')}
                  </p>
                )}
              </Surface>
              <Surface>
                <h2 className="font-headline text-title-lg">{t('مراحل الدفع', 'Payment stages')}</h2>
                <p className="mt-2 font-body text-body-sm text-on-surface-variant">{paymentHint}</p>
                <ul className="mt-3 flex flex-col gap-2">
                  {(detail.paymentStages || []).map((stage) => {
                    const meta = PAYMENT_LABELS[stage.payment_status] || PAYMENT_LABELS.unavailable;
                    return (
                      <li key={stage.id} className="flex items-center justify-between gap-2 font-body text-body-sm">
                        <span>{stage.name}</span>
                        <span className={`rounded px-2 py-0.5 font-label text-caption ${meta.cls}`}>{lang === 'ar' ? meta.ar : meta.en}</span>
                      </li>
                    );
                  })}
                </ul>
              </Surface>
              {detail.boq?.id ? (
                <Button variant="outline" onClick={() => router.push(hrefForTechTab('boq', detail.boq?.id, { project: key }))}>
                  {t('فتح المقايسة المعتمدة', 'Open approved BOQ')}
                </Button>
              ) : null}
            </Stack>
          </div>
        </Stack>
      ) : null}

      {tab === 'stages' ? (
        <Stack>
          <StageTimeline stages={stages} lang={lang} t={t} />
          <Surface className="overflow-hidden p-0">
            <div className="pm-table-wrap">
              <table className="pm-table">
                <thead>
                  <tr>
                    <th>{t('المرحلة', 'Stage')}</th>
                    <th>{t('المسؤول', 'Owner')}</th>
                    <th>{t('التواريخ', 'Dates')}</th>
                    <th>{t('التقدم', 'Progress')}</th>
                    <th>{t('الحالة', 'Status')}</th>
                    <th>{t('إجراء', 'Action')}</th>
                  </tr>
                </thead>
                <tbody>
                  {stages.map((stage) => {
                    const meta = STAGE_LABELS[stage.status] || STAGE_LABELS.pending;
                    return (
                      <tr key={stage.id} className={stage.status === 'blocked' ? 'bg-danger-container/10' : undefined}>
                        <td>
                          <div className="flex flex-col">
                            <span className="font-mono text-caption text-accent pm-num" dir="ltr">
                              STG-{String(stage.sequence_no).padStart(2, '0')}
                            </span>
                            <span className="font-body text-body-sm">{lang === 'ar' ? stage.ar_name : stage.en_name}</span>
                            {stage.blocker_note ? <span className="font-caption text-caption text-danger">{stage.blocker_note}</span> : null}
                          </div>
                        </td>
                        <td>{lang === 'ar' ? stage.responsible_ar || '—' : stage.responsible_en || '—'}</td>
                        <td className="font-mono text-caption pm-num" dir="ltr">
                          {isoDay(stage.planned_start) || '—'} → {isoDay(stage.planned_end) || '—'}
                        </td>
                        <td className="pm-num" dir="ltr">
                          {fmtNum(Number(stage.progress || 0))}%
                        </td>
                        <td>
                          <span className={`rounded-full px-2 py-0.5 font-label text-caption ${meta.cls}`}>{lang === 'ar' ? meta.ar : meta.en}</span>
                        </td>
                        <td>
                          <Cluster>
                            {can('projects.update') && stage.status !== 'completed' ? (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                onClick={() =>
                                  void run(
                                    () => patchProjectStage(key, stage.id, { status: 'in_progress', progress: Math.max(Number(stage.progress || 0), 1) }),
                                    t('تم تحديث المرحلة', 'Stage updated')
                                  )
                                }
                              >
                                {t('بدء', 'Start')}
                              </Button>
                            ) : null}
                            {can('projects.update') && stage.status !== 'completed' ? (
                              <Button
                                size="sm"
                                disabled={busy || stage.status === 'blocked'}
                                onClick={() => void run(() => completeProjectStage(key, stage.id), t('اكتملت المرحلة', 'Stage completed'))}
                              >
                                {t('إكمال', 'Complete')}
                              </Button>
                            ) : null}
                            {can('projects.approve') && stage.status === 'completed' && !stage.handed_over_at ? (
                              <Button
                                size="sm"
                                disabled={busy || !contracted}
                                onClick={() => void run(() => handoverProjectStage(key, stage.id), t('تم تسليم المرحلة', 'Stage handed over'))}
                              >
                                {t('تسليم', 'Handover')}
                              </Button>
                            ) : null}
                            {stage.handed_over_at ? <span className="font-caption text-caption text-success">{t('مسلّمة', 'Handed over')}</span> : null}
                          </Cluster>
                          {!contracted && stage.status === 'completed' ? (
                            <p className="mt-1 font-caption text-caption text-on-surface-variant">
                              {t('التسليم يتطلب عقداً مؤكداً وصلاحية الاعتماد.', 'Handover requires a confirmed contract and approve permission.')}
                            </p>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Surface>
        </Stack>
      ) : null}

      {tab === 'team' ? (
        <Stack>
          <Surface className="overflow-hidden p-0">
            <div className="flex items-center justify-between border-b border-outline-variant px-4 py-3">
              <h2 className="font-headline text-title-lg">{t('الأعضاء المعينون', 'Assigned members')}</h2>
            </div>
            <div className="pm-table-wrap">
              <table className="pm-table">
                <thead>
                  <tr>
                    <th>{t('الاسم', 'Name')}</th>
                    <th>{t('الدور', 'Role')}</th>
                    <th>{t('إجراء', 'Action')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(detail.members || []).map((member) => (
                    <tr key={member.id}>
                      <td>{lang === 'ar' ? member.ar_name : member.en_name}</td>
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
          </Surface>
          <Surface className="overflow-hidden p-0">
            <div className="flex items-center justify-between border-b border-outline-variant px-4 py-3">
              <h2 className="font-headline text-title-lg">{t('المهام', 'Tasks')}</h2>
              {can('tasks.assign') ? (
                <Button size="sm" onClick={() => setTaskOpen(true)}>
                  {t('إسناد مهمة', 'Assign task')}
                </Button>
              ) : null}
            </div>
            <div className="pm-table-wrap">
              <table className="pm-table">
                <thead>
                  <tr>
                    <th>{t('المهمة', 'Task')}</th>
                    <th>{t('المسؤول', 'Assignee')}</th>
                    <th>{t('الموعد', 'Deadline')}</th>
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
                      <td>{task.status === 'done' ? t('منجزة', 'Done') : t('قيد التنفيذ', 'In progress')}</td>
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
          </Surface>
        </Stack>
      ) : null}

      <Drawer
        open={stageOpen}
        onClose={() => setStageOpen(false)}
        title={t('إضافة مرحلة تنفيذ', 'Add execution stage')}
        footer={
          <>
            <Button variant="outline" onClick={() => setStageOpen(false)}>
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button
              disabled={busy}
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
        <Stack>
          <TextField label={t('اسم المرحلة', 'Stage name')} value={stageForm.arName} onChange={(event) => setStageForm({ ...stageForm, arName: event.target.value, enName: event.target.value })} />
          <AssigneeField
            name="responsibleUserId"
            label={t('المسؤول', 'Owner')}
            value={stageForm.responsibleUserId}
            onChange={(value) => setStageForm({ ...stageForm, responsibleUserId: value })}
            assignees={assignees}
            lang={lang}
          />
          <TextField type="date" label={t('البداية المخططة', 'Planned start')} value={stageForm.plannedStart} onChange={(event) => setStageForm({ ...stageForm, plannedStart: event.target.value })} />
          <TextField type="date" label={t('النهاية المخططة', 'Planned end')} value={stageForm.plannedEnd} onChange={(event) => setStageForm({ ...stageForm, plannedEnd: event.target.value })} />
        </Stack>
      </Drawer>

      <Drawer
        open={memberOpen}
        onClose={() => setMemberOpen(false)}
        title={t('تعيين عضو', 'Assign member')}
        footer={
          <>
            <Button variant="outline" onClick={() => setMemberOpen(false)}>
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button
              disabled={busy}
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
        <Stack>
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
            label={t('الدور', 'Role')}
            value={memberForm.roleCode}
            onChange={(event) => setMemberForm({ ...memberForm, roleCode: event.target.value })}
            options={Object.entries(ROLE_LABELS).map(([value, labels]) => ({ value, label: lang === 'ar' ? labels.ar : labels.en }))}
          />
        </Stack>
      </Drawer>

      <Drawer
        open={taskOpen}
        onClose={() => setTaskOpen(false)}
        title={t('إسناد مهمة', 'Assign task')}
        footer={
          <>
            <Button variant="outline" onClick={() => setTaskOpen(false)}>
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button
              disabled={busy}
              onClick={() =>
                void run(
                  () =>
                    createProjectTask(key, {
                      title: taskForm.title,
                      assigneeUserId: taskForm.assigneeUserId || undefined,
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
        <Stack>
          <TextField label={t('عنوان المهمة', 'Task title')} value={taskForm.title} onChange={(event) => setTaskForm({ ...taskForm, title: event.target.value })} />
          <AssigneeField
            name="assigneeUserId"
            label={t('المسؤول', 'Assignee')}
            value={taskForm.assigneeUserId}
            onChange={(value) => setTaskForm({ ...taskForm, assigneeUserId: value })}
            assignees={assignees}
            lang={lang}
          />
          <TextField type="date" label={t('الموعد', 'Deadline')} value={taskForm.deadline} onChange={(event) => setTaskForm({ ...taskForm, deadline: event.target.value })} />
        </Stack>
      </Drawer>
    </div>
  );
}
