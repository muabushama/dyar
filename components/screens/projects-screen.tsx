'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { z } from 'zod';
import {
  Button,
  Cluster,
  Dialog,
  EmptyState,
  ErrorState,
  FieldErrorsProvider,
  Page,
  Section,
  SelectField,
  Skeleton,
  Stack,
  Surface,
  TextField,
  validateForm,
} from '@/components/ui';
import { createPreliminaryProject, listAssignees, listProjects, type CrmAssignee, type CrmProject } from '@/lib/crm-api';
import { dyarRequest } from '@/lib/dyar-api';
import { useDyar } from '@/lib/dyar-context';
import { optionalDate, optionalText, requiredText } from '@/lib/form-schema';
import { ProjectStatus } from '@/lib/dyar-types';
import { AssigneeField, later, Pager, tFor, type Translate } from './crm/crm-ui';

const STATUS_LABELS: Record<ProjectStatus, { ar: string; en: string; cls: string }> = {
  onTrack: { ar: 'منتظم', en: 'On Track', cls: 'bg-success-container text-on-success-container' },
  delayed: { ar: 'متأخر', en: 'Delayed', cls: 'bg-danger-container text-on-danger-container' },
  atRisk: { ar: 'معرّض للخطر', en: 'At Risk', cls: 'bg-warning-container text-on-warning-container' },
};

function projectSchema(t: Translate) {
  return z.object({
    arName: requiredText(t('اسم المشروع بالعربية مطلوب', 'Arabic project name is required')),
    enName: requiredText(t('اسم المشروع بالإنجليزية مطلوب', 'English project name is required')),
    arClient: requiredText(t('اسم العميل بالعربية مطلوب', 'Arabic client name is required')),
    enClient: requiredText(t('اسم العميل بالإنجليزية مطلوب', 'English client name is required')),
    managerUserId: requiredText(t('مدير المشروع مطلوب', 'Project manager is required')),
    contract: optionalText,
    cost: optionalText,
    completion: z.preprocess(
      (value) => (value === '' || value == null ? '0' : value),
      z.string().refine((value) => Number(value) >= 0 && Number(value) <= 100, t('نسبة من 0 إلى 100', 'Completion must be 0–100'))
    ),
    status: z.enum(['onTrack', 'delayed', 'atRisk']),
    deadline: optionalDate,
  });
}

function moneyOrDash(value: string | number | null | undefined, format: (val: number | string | null | undefined) => string) {
  if (value == null || value === '') return '—';
  return format(value);
}

export function ProjectsScreen({
  initialCreateOpen = false,
  onClearCreateFlag,
}: {
  initialCreateOpen?: boolean;
  onClearCreateFlag?: () => void;
}) {
  const { lang, session, fmtCurrency, fmtDate, fmtNum, setActiveModule, showToast, retryApi } = useDyar();
  const t = tFor(lang);
  const can = useCallback((code: string) => Boolean(session?.permissions.includes(code)), [session]);
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<CrmProject[]>([]);
  const [total, setTotal] = useState(0);
  const [assignees, setAssignees] = useState<CrmAssignee[]>([]);
  const [manualOpen, setManualOpen] = useState(false);
  const open = initialCreateOpen || manualOpen;
  const [detail, setDetail] = useState<CrmProject | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    arName: '',
    enName: '',
    arClient: '',
    enClient: '',
    managerUserId: '',
    contract: '',
    cost: '',
    completion: '0',
    status: 'onTrack' as ProjectStatus,
    deadline: '',
  });
  const limit = 25;

  const load = useCallback(async () => {
    if (!can('projects.read')) {
      setError(t('ليست لديك صلاحية عرض المشاريع.', 'You do not have permission to view projects.'));
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const page = await listProjects({ q, limit, offset });
      setRows(page.items);
      setTotal(page.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('تعذر التحميل', 'Unable to load'));
    } finally {
      setLoading(false);
    }
  }, [can, offset, q, t]);

  useEffect(() => later(() => void load()), [load]);

  useEffect(() => {
    let cancelled = false;
    const stop = later(() => {
      void (async () => {
        try {
          if (can('leads.update')) {
            const data = await listAssignees();
            if (!cancelled) setAssignees(data.items);
            return;
          }
        } catch {
          /* try admin users */
        }
        if (can('users.read')) {
          try {
            const users = await dyarRequest<Array<{ id: string; ar_name: string; en_name: string; is_active: boolean }>>(
              '/api/admin/users'
            );
            if (!cancelled) {
              setAssignees(
                users
                  .filter((user) => user.is_active)
                  .map((user) => ({ id: user.id, arName: user.ar_name, enName: user.en_name }))
              );
            }
          } catch {
            if (!cancelled) setAssignees([]);
          }
        }
      })();
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, [can]);

  const closeModal = () => {
    setManualOpen(false);
    onClearCreateFlag?.();
  };

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = validateForm(projectSchema(t), form);
    if (parsed.errors) {
      setErrors(parsed.errors);
      return;
    }
    const manager = assignees.find((item) => item.id === parsed.data.managerUserId);
    if (!manager) {
      setErrors({ managerUserId: t('اختر مديراً من القائمة', 'Pick a manager from the list') });
      return;
    }
    const contract = typeof parsed.data.contract === 'string' ? parsed.data.contract : undefined;
    const cost = typeof parsed.data.cost === 'string' ? parsed.data.cost : undefined;
    if (contract && !/^(?:\d+)(?:\.\d+)?$/.test(contract)) {
      setErrors({ contract: t('قيمة غير صالحة', 'Invalid amount') });
      return;
    }
    if (cost && !/^(?:\d+)(?:\.\d+)?$/.test(cost)) {
      setErrors({ cost: t('قيمة غير صالحة', 'Invalid amount') });
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await createPreliminaryProject({
        arName: parsed.data.arName,
        enName: parsed.data.enName,
        arClient: parsed.data.arClient,
        enClient: parsed.data.enClient,
        arPm: manager.arName,
        enPm: manager.enName,
        managerUserId: manager.id,
        contract,
        cost,
        completion: Number(parsed.data.completion || 0),
        status: parsed.data.status,
        deadline: parsed.data.deadline || null,
      });
      showToast(t('تم إنشاء مشروع تمهيدي. الربح والتعاقد لا يُحفظان من هذا النموذج.', 'Preliminary project created. Profit and contracted status are not stored here.'));
      setForm({
        arName: '',
        enName: '',
        arClient: '',
        enClient: '',
        managerUserId: '',
        contract: '',
        cost: '',
        completion: '0',
        status: 'onTrack',
        deadline: '',
      });
      closeModal();
      retryApi();
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('تعذر الحفظ', 'Save failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page>
      <section className="flex flex-wrap items-center justify-between gap-4">
        <Stack gap="sm">
          <h1 className="font-headline text-headline-lg text-primary">
            {t('المشاريع والمواقع النشطة', 'Projects & Site Execution')}
          </h1>
          <p className="font-body text-body-sm text-on-surface-variant">
            {t(
              'الإنشاء عبر المعرّفات يبني مشروعاً تمهيدياً فقط. التعاقد يتم من تأكيد عقد العميل.',
              'Creates a preliminary project from user IDs. Contracted status is written only by confirm-contract.'
            )}
          </p>
        </Stack>
        <Cluster>
          <TextField
            value={q}
            onChange={(event) => {
              setQ(event.target.value);
              setOffset(0);
            }}
            placeholder={t('بحث بالكود أو الاسم', 'Search code or name')}
            aria-label={t('بحث', 'Search')}
          />
          {can('projects.create') ? (
            <Button variant="accent" onClick={() => setManualOpen(true)}>
              {t('إنشاء مشروع تمهيدي', 'Create preliminary project')}
            </Button>
          ) : null}
          <Button variant="outline" onClick={() => setActiveModule('field')}>
            {t('فتح تطبيق الموقع الميداني', 'Open Mobile Site Field')}
          </Button>
        </Cluster>
      </section>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      ) : error ? (
        <ErrorState message={error} />
      ) : !rows.length ? (
        <EmptyState message={t('لا مشاريع في النطاق', 'No projects in scope')} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {rows.map((project) => {
            const statusMeta = STATUS_LABELS[project.status] || STATUS_LABELS.onTrack;
            const commercial = project.commercial_status === 'contracted' ? t('متعاقد', 'Contracted') : t('تمهيدي', 'Preliminary');
            const completion = Number(project.completion || 0);
            return (
              <Surface
                key={String(project.uid || project.code || project.id)}
                className="flex flex-col gap-3 cursor-pointer"
                onClick={() => setDetail(project)}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-mono-sm text-accent">{project.code}</span>
                  <Cluster>
                    <span className="px-2 py-0.5 rounded font-label text-label-sm bg-surface-container text-on-surface">
                      {commercial}
                    </span>
                    <span className={`px-2 py-0.5 rounded font-label text-label-sm ${statusMeta.cls}`}>
                      {lang === 'ar' ? statusMeta.ar : statusMeta.en}
                    </span>
                  </Cluster>
                </div>
                <h2 className="font-headline text-title-md text-primary">{lang === 'ar' ? project.ar_name : project.en_name}</h2>
                <p className="font-body text-body-sm text-on-surface-variant">
                  {lang === 'ar' ? project.ar_client : project.en_client} · {lang === 'ar' ? project.ar_pm : project.en_pm}
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <div className="flex-1 h-2 rounded-full bg-surface-container-high overflow-hidden">
                    <div className="h-full bg-accent rounded-full" style={{ width: `${completion}%` }} />
                  </div>
                  <span className="font-label text-label-md tabular-nums text-primary">{fmtNum(completion)}%</span>
                </div>
                <div className="pt-2 border-t border-outline-variant/40 grid grid-cols-2 gap-2 text-body-sm">
                  <div className="flex flex-col">
                    <span className="text-on-surface-variant">{t('قيمة التعاقد', 'Contract')}</span>
                    <span className="font-headline text-primary tabular-nums">{moneyOrDash(project.contract, fmtCurrency)}</span>
                  </div>
                  <div className="flex flex-col items-end">
                    <span className="text-on-surface-variant">{t('تاريخ التسليم', 'Deadline')}</span>
                    <span className="font-label text-primary tabular-nums">
                      {project.deadline ? fmtDate(String(project.deadline).slice(0, 10)) : '—'}
                    </span>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-on-surface-variant">{t('التكلفة', 'Cost')}</span>
                    <span className="font-label text-primary tabular-nums">{moneyOrDash(project.cost, fmtCurrency)}</span>
                  </div>
                  <div className="flex flex-col items-end">
                    <span className="text-on-surface-variant">{t('الربح', 'Profit')}</span>
                    <span className="font-label text-primary tabular-nums">{moneyOrDash(project.profit, fmtCurrency)}</span>
                  </div>
                </div>
              </Surface>
            );
          })}
        </div>
      )}
      <Pager total={total} limit={limit} offset={offset} onOffset={setOffset} t={t} />

      <Dialog
        open={open}
        onClose={closeModal}
        title={t('إنشاء مشروع تمهيدي', 'Create preliminary project')}
        closeLabel={t('إغلاق', 'Close')}
        footer={
          <>
            <Button variant="outline" onClick={closeModal}>
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button disabled={busy} onClick={() => {
              const formEl = document.getElementById('dyar-project-create') as HTMLFormElement | null;
              formEl?.requestSubmit();
            }}>
              {t('حفظ المشروع التمهيدي', 'Save preliminary project')}
            </Button>
          </>
        }
      >
        <FieldErrorsProvider errors={errors}>
          <form id="dyar-project-create" className="flex flex-col gap-3" onSubmit={(event) => void handleCreate(event)} noValidate>
            <p className="font-body text-body-sm text-on-surface-variant">
              {t(
                'يُحفظ دائماً كتمهيدي. لا تُرسل حالة متعاقد ولا ربح محسوب من الواجهة.',
                'Always stored as preliminary. The UI does not send contracted status or a client-calculated profit.'
              )}
            </p>
            <TextField name="arName" required label={t('اسم المشروع (عربي)', 'Project name (Arabic)')} value={form.arName} onChange={(event) => setForm({ ...form, arName: event.target.value })} />
            <TextField name="enName" required label={t('اسم المشروع (إنجليزي)', 'Project name (English)')} value={form.enName} onChange={(event) => setForm({ ...form, enName: event.target.value })} />
            <TextField name="arClient" required label={t('العميل (عربي)', 'Client (Arabic)')} value={form.arClient} onChange={(event) => setForm({ ...form, arClient: event.target.value })} />
            <TextField name="enClient" required label={t('العميل (إنجليزي)', 'Client (English)')} value={form.enClient} onChange={(event) => setForm({ ...form, enClient: event.target.value })} />
            <AssigneeField
              name="managerUserId"
              required
              label={t('مدير المشروع', 'Project manager')}
              value={form.managerUserId}
              onChange={(value) => setForm({ ...form, managerUserId: value })}
              assignees={assignees}
              lang={lang}
              hint={t('يُرسل المعرّف. الأسماء تُؤخذ من حساب المستخدم.', 'Sends the user id. Names come from that account.')}
            />
            <TextField name="contract" dir="ltr" label={t('قيمة التعاقد (اختياري)', 'Contract (optional)')} value={form.contract} onChange={(event) => setForm({ ...form, contract: event.target.value })} />
            <TextField name="cost" dir="ltr" label={t('التكلفة (اختياري)', 'Cost (optional)')} value={form.cost} onChange={(event) => setForm({ ...form, cost: event.target.value })} />
            <TextField name="completion" type="number" min={0} max={100} label={t('نسبة الإنجاز %', 'Completion %')} value={form.completion} onChange={(event) => setForm({ ...form, completion: event.target.value })} />
            <SelectField
              name="status"
              label={t('حالة التنفيذ', 'Execution status')}
              value={form.status}
              options={(Object.keys(STATUS_LABELS) as ProjectStatus[]).map((key) => ({
                value: key,
                label: `${STATUS_LABELS[key].ar} / ${STATUS_LABELS[key].en}`,
              }))}
              onChange={(event) => setForm({ ...form, status: event.target.value as ProjectStatus })}
            />
            <TextField name="deadline" type="date" label={t('تاريخ التسليم (اختياري)', 'Deadline (optional)')} value={form.deadline} onChange={(event) => setForm({ ...form, deadline: event.target.value })} />
          </form>
        </FieldErrorsProvider>
      </Dialog>

      <Dialog
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail ? (lang === 'ar' ? detail.ar_name : detail.en_name) : ''}
        closeLabel={t('إغلاق', 'Close')}
      >
        {detail ? (
          <Stack>
            <p className="font-mono text-mono-sm">{detail.code}</p>
            <p className="font-body text-body-sm">
              {t('الحالة التجارية', 'Commercial status')}:{' '}
              {detail.commercial_status === 'contracted' ? t('متعاقد', 'Contracted') : t('تمهيدي', 'Preliminary')}
            </p>
            <p className="font-body text-body-sm">
              {t('مدير المشروع', 'Manager')}: {lang === 'ar' ? detail.ar_pm : detail.en_pm}
              {detail.manager_user_id ? ` · ${detail.manager_user_id}` : ''}
            </p>
            <p className="font-body text-body-sm">
              {t('التعاقد', 'Contract')}: {moneyOrDash(detail.contract, fmtCurrency)}
            </p>
            <p className="font-body text-body-sm">
              {t('التكلفة', 'Cost')}: {moneyOrDash(detail.cost, fmtCurrency)}
            </p>
            <p className="font-body text-body-sm">
              {t('الربح', 'Profit')}: {moneyOrDash(detail.profit, fmtCurrency)}
            </p>
            <p className="font-body text-body-sm text-on-surface-variant">
              {t(
                'لا يوجد تعديل تجاري من هذه الشاشة. حوّل الاستفسار عبر تأكيد العقد في المبيعات.',
                'Commercial edits are not made here. Convert a lead with confirm-contract in Sales.'
              )}
            </p>
          </Stack>
        ) : null}
      </Dialog>
    </Page>
  );
}
