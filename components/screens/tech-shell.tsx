'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { hrefForTechTab, parseAppLocation, type TechTab } from '@/lib/nav/routes';
import { Button, ComboboxField, Drawer, ErrorState, Page, SelectField, TextAreaField, TextField } from '@/components/ui';
import { useDyar } from '@/lib/dyar-context';
import type { ToastTone } from '@/components/ui';
import {
  addTechRequirement,
  approveTechSurvey,
  cancelTechSurvey,
  completeTechSurvey,
  createTechBoq,
  createTechDrawing,
  createTechSurvey,
  listTechEngineers,
  listTechProducts,
  listTechUom,
  listTechWorkspaces,
  patchTechSurvey,
  reviewTechDrawing,
  uploadDrawingRevision,
  uploadSurveyDocument,
  upsertTechBoqLine,
  upsertTechRoom,
  type TechSurveyRow,
  type TechWorkspaceRow,
} from '@/lib/tech-api';
import type { TechEngineer, TechProduct, TechUom } from '@/lib/tech-types';
import { datetimeLocalToIso, isoToDatetimeLocal } from '@/lib/business-time';
import { DyarApiError } from '@/lib/dyar-api';
import { TECH_TABS, confirmDiscard, tFor } from './tech/tech-ui';
import { TechOverviewPanel } from './tech/overview-panel';
import { TechWorkspacesPanel } from './tech/workspaces-panel';
import { SurveyCompleteFields, TechSurveysPanel } from './tech/surveys-panel';
import { TechDrawingsPanel } from './tech/drawings-panel';
import { TechRequirementsPanel } from './tech/requirements-panel';
import { TechBoqPanel } from './tech/boq-panel';

function techErrorMessage(err: unknown, t: (ar: string, en: string) => string) {
  const message = err instanceof Error ? err.message : '';
  const code = err instanceof DyarApiError ? err.code : '';
  if (code === 'NOT_CONFIGURED' || /File storage is not configured|DYAR_FILE_STORAGE_DIR/i.test(message)) {
    return t(
      'تخزين الملفات غير مُعد. اضبط مجلد تخزين خاص خارج مسار التطبيق ثم أعد المحاولة.',
      'Private file storage is not configured. Set a persistent directory outside the app path, then retry.'
    );
  }
  if (/Drawing approval requires an uploaded document/i.test(message)) {
    return t('لا يمكن اعتماد الرسمة قبل حفظ ملف النسخة.', 'Drawing approval requires a saved document.');
  }
  return message || t('فشلت العملية', 'Action failed');
}

export function TechShell() {
  const { lang, session, showToast, fmtDate, fmtDateTime } = useDyar();
  const pathname = usePathname() || '/tech';
  const searchParams = useSearchParams();
  const router = useRouter();
  const location = parseAppLocation(pathname, searchParams.toString());
  const tab = location.techTab;
  const t = tFor(lang);
  const can = useCallback((code: string) => Boolean(session?.isRoot || session?.permissions.includes(code)), [session]);
  const toast = (msg: string, tone: ToastTone = 'success') => showToast(msg, tone);

  const go = (next: TechTab, recordId?: string | null, project?: string | null, view?: string | null) => {
    router.push(hrefForTechTab(next, recordId, { project: project ?? location.projectId, view: view ?? (next === 'surveys' ? location.view : null) }));
  };

  const [visited, setVisited] = useState<Set<TechTab>>(() => new Set(['overview', tab]));
  useEffect(() => {
    setVisited((current) => (current.has(tab) ? current : new Set(current).add(tab)));
  }, [tab]);

  const [drawer, setDrawer] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [engineers, setEngineers] = useState<TechEngineer[]>([]);
  const [uom, setUom] = useState<TechUom[]>([]);
  const [products, setProducts] = useState<TechProduct[]>([]);
  const [workspaces, setWorkspaces] = useState<TechWorkspaceRow[]>([]);
  const [activeSurveyId, setActiveSurveyId] = useState<string | null>(null);
  const [activeBoqId, setActiveBoqId] = useState<string | null>(null);
  const drawerDirty = Boolean(drawer);
  const closeDrawer = () => {
    if (!confirmDiscard(drawerDirty, t)) return;
    setDrawer(null);
    setForm({});
  };

  const openLookups = (needEngineers = false, needProducts = false) => {
    void listTechWorkspaces({ limit: 100 }).then((data) => setWorkspaces(data.items || [])).catch(() => setWorkspaces([]));
    void listTechUom().then((data) => setUom(data.items || [])).catch(() => setUom([]));
    if (needEngineers) void listTechEngineers().then((data) => setEngineers(data.items || [])).catch(() => setEngineers([]));
    if (needProducts) void listTechProducts('').then((data) => setProducts(data.items || [])).catch(() => setProducts([]));
  };

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      toast(ok);
      setDrawer(null);
      setForm({});
    } catch (err) {
      toast(techErrorMessage(err, t), 'danger');
    } finally {
      setBusy(false);
    }
  };

  const projectOptions = useMemo(
    () =>
      workspaces.map((row) => ({
        value: row.id,
        label: `${row.code} — ${row.customer_name || row.ar_name || row.en_name || ''}`,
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

  const show = (id: TechTab) => visited.has(id) || tab === id;

  return (
    <Page className="crm-workspace crm-page crm-enter">
      <div className="crm-tabs" role="tablist">
        {TECH_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className="crm-tab"
            onClick={() => {
              if (!confirmDiscard(drawerDirty, t)) return;
              go(item.id, null, item.id === 'overview' ? null : location.projectId);
            }}
          >
            {lang === 'ar' ? item.ar : item.en}
          </button>
        ))}
      </div>

      {show('overview') ? (
        <div hidden={tab !== 'overview'} className={tab === 'overview' ? 'crm-enter' : undefined}>
          <TechOverviewPanel
            lang={lang}
            visible={tab === 'overview'}
            can={can}
            fmtDateTime={fmtDateTime}
            onOpenTab={(next, id, project) => go(next, id, project)}
            drawerDirty={drawerDirty}
            onToast={toast}
            onSchedule={() => { openLookups(true); setDrawer('survey'); }}
            onUpload={() => { openLookups(true); setDrawer('drawing'); }}
            onCreateBoq={() => { openLookups(); setDrawer('boq'); }}
          />
        </div>
      ) : null}

      {show('workspaces') ? (
        <div hidden={tab !== 'workspaces'} className={tab === 'workspaces' ? 'crm-enter' : undefined}>
          <TechWorkspacesPanel
            lang={lang}
            visible={tab === 'workspaces'}
            recordId={tab === 'workspaces' ? location.recordId : null}
            can={can}
            fmtDate={fmtDate}
            drawerDirty={drawerDirty}
            onToast={toast}
            onOpenList={() => go('workspaces')}
            onOpenRecord={(id) => go('workspaces', id)}
            onOpenTab={(next, id, project) => go(next, id, project)}
          />
        </div>
      ) : null}

      {show('surveys') ? (
        <div hidden={tab !== 'surveys'} className={tab === 'surveys' ? 'crm-enter' : undefined}>
          <TechSurveysPanel
            lang={lang}
            visible={tab === 'surveys'}
            recordId={tab === 'surveys' ? location.recordId : null}
            projectId={location.projectId}
            view={location.view}
            can={can}
            fmtDateTime={fmtDateTime}
            onOpenList={() => go('surveys', null, location.projectId)}
            onOpenRecord={(id) => go('surveys', id, location.projectId)}
            onView={(next) => go('surveys', location.recordId, location.projectId, next)}
            drawerDirty={drawerDirty}
            onToast={toast}
            onSchedule={() => { openLookups(true); setForm(location.projectId ? { projectId: location.projectId } : {}); setDrawer('survey'); }}
            onReschedule={(survey: TechSurveyRow) => {
              setActiveSurveyId(survey.id);
              setForm({
                scheduledAt: survey.scheduledAt ? isoToDatetimeLocal(survey.scheduledAt) : '',
                notes: survey.notes || '',
              });
              setDrawer('reschedule');
            }}
            onComplete={(survey: TechSurveyRow) => { setActiveSurveyId(survey.id); setForm({}); setDrawer('complete'); }}
            onApprove={(id) => void run(() => approveTechSurvey(id), t('تم الاعتماد', 'Approved'))}
            onCancel={(id) => void run(() => cancelTechSurvey(id), t('أُلغيت', 'Cancelled'))}
            onAttach={(id, file) => void run(() => uploadSurveyDocument(id, file), t('تم إرفاق الملف', 'Attachment saved'))}
            busy={busy}
          />
        </div>
      ) : null}

      {show('drawings') ? (
        <div hidden={tab !== 'drawings'} className={tab === 'drawings' ? 'crm-enter' : undefined}>
          <TechDrawingsPanel
            lang={lang}
            visible={tab === 'drawings'}
            recordId={tab === 'drawings' ? location.recordId : null}
            projectId={location.projectId}
            can={can}
            onOpenList={() => go('drawings', null, location.projectId)}
            onOpenRecord={(id) => go('drawings', id, location.projectId)}
            drawerDirty={drawerDirty}
            onToast={toast}
            onCreate={() => { openLookups(true); setForm(location.projectId ? { projectId: location.projectId, drawingKind: '2d' } : { drawingKind: '2d' }); setDrawer('drawing'); }}
            onUploadRevision={(id, file, notes) => void run(() => uploadDrawingRevision(id, file, notes), t('تم رفع المراجعة', 'Revision uploaded'))}
            onReview={(id, action, notes) => void run(() => reviewTechDrawing(id, { action, notes }), action === 'approve' ? t('اعتمدت الرسمة', 'Drawing approved') : t('طلب تعديل', 'Revision requested'))}
            busy={busy}
          />
        </div>
      ) : null}

      {show('requirements') ? (
        <div hidden={tab !== 'requirements'} className={tab === 'requirements' ? 'crm-enter' : undefined}>
          <TechRequirementsPanel
            lang={lang}
            visible={tab === 'requirements'}
            recordId={tab === 'requirements' ? location.recordId : null}
            projectId={location.projectId}
            can={can}
            onOpenList={() => go('requirements', null, location.projectId)}
            onOpenRecord={(id) => go('requirements', id, location.projectId)}
            drawerDirty={drawerDirty}
            onAddRoom={() => { openLookups(); setForm(location.projectId ? { projectId: location.projectId } : {}); setDrawer('room'); }}
            onAddRequirement={() => { openLookups(false, true); setDrawer('requirement'); }}
            onToast={toast}
          />
        </div>
      ) : null}

      {show('boq') ? (
        <div hidden={tab !== 'boq'} className={tab === 'boq' ? 'crm-enter' : undefined}>
          <TechBoqPanel
            lang={lang}
            visible={tab === 'boq'}
            recordId={tab === 'boq' ? location.recordId : null}
            projectId={location.projectId}
            can={can}
            fmtDate={fmtDate}
            onOpenList={() => go('boq', null, location.projectId)}
            onOpenRecord={(id) => { setActiveBoqId(id); go('boq', id, location.projectId); }}
            drawerDirty={drawerDirty}
            onCreate={() => { openLookups(); setForm(location.projectId ? { projectId: location.projectId } : {}); setDrawer('boq'); }}
            onAddLine={() => { openLookups(false, true); if (location.recordId) setActiveBoqId(location.recordId); setDrawer('line'); }}
            onToast={toast}
          />
        </div>
      ) : null}

      <Drawer open={drawer === 'survey'} onClose={closeDrawer} title={t('جدولة معاينة', 'Schedule survey')} footer={<Button type="submit" form="tech-survey-form" disabled={busy}>{t('حفظ', 'Save')}</Button>}>
        <form id="tech-survey-form" className="flex flex-col gap-3" onSubmit={(event) => {
          event.preventDefault();
          void run(() => createTechSurvey({ projectId: form.projectId, engineerUserId: form.engineerUserId, scheduledAt: datetimeLocalToIso(form.scheduledAt), notes: form.notes }), t('حُفظ الموعد', 'Scheduled'));
        }}>
          <SelectField label={t('ملف العمل', 'Workspace')} required value={form.projectId || ''} onChange={(e) => setForm({ ...form, projectId: e.target.value })} options={projectOptions} placeholder={t('اختر مشروعًا مصرحًا', 'Select an authorized project')} />
          <SelectField label={t('المهندس', 'Engineer')} required value={form.engineerUserId || ''} onChange={(e) => setForm({ ...form, engineerUserId: e.target.value })} options={engineers.map((item) => ({ value: item.id, label: lang === 'ar' ? item.arName : item.enName }))} placeholder={t('اختر', 'Select')} />
          <TextField label={t('الموعد', 'Appointment')} type="datetime-local" value={form.scheduledAt || ''} onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })} required />
          <TextAreaField label={t('ملاحظات', 'Notes')} value={form.notes || ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        </form>
      </Drawer>

      <Drawer open={drawer === 'reschedule'} onClose={closeDrawer} title={t('إعادة جدولة المعاينة', 'Reschedule survey')} footer={<Button type="submit" form="tech-reschedule-form" disabled={busy || !activeSurveyId}>{t('حفظ', 'Save')}</Button>}>
        <form id="tech-reschedule-form" className="flex flex-col gap-3" onSubmit={(event) => {
          event.preventDefault();
          if (!activeSurveyId) return;
          void run(() => patchTechSurvey(activeSurveyId, { scheduledAt: datetimeLocalToIso(form.scheduledAt), notes: form.notes }), t('عُدّل الموعد', 'Rescheduled'));
        }}>
          <TextField label={t('الموعد', 'Appointment')} type="datetime-local" value={form.scheduledAt || ''} onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })} required />
          <TextAreaField label={t('ملاحظات', 'Notes')} value={form.notes || ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        </form>
      </Drawer>

      <Drawer open={drawer === 'complete'} onClose={closeDrawer} title={t('إكمال المعاينة', 'Complete survey')} footer={<Button type="submit" form="tech-complete-form" disabled={busy || !activeSurveyId}>{t('تأكيد الإكمال', 'Confirm complete')}</Button>}>
        <form id="tech-complete-form" className="flex flex-col gap-3" onSubmit={(event) => {
          event.preventDefault();
          if (!activeSurveyId) return;
          void run(() => completeTechSurvey(activeSurveyId, form), t('اكتملت المعاينة', 'Survey completed'));
        }}>
          <SurveyCompleteFields form={form} setForm={setForm} t={t} />
        </form>
      </Drawer>

      <Drawer open={drawer === 'drawing'} onClose={closeDrawer} title={t('رسمة جديدة', 'New drawing')} footer={<Button type="submit" form="tech-drawing-form" disabled={busy}>{t('إنشاء', 'Create')}</Button>}>
        <form id="tech-drawing-form" className="flex flex-col gap-3" onSubmit={(event) => {
          event.preventDefault();
          void run(() => createTechDrawing({ projectId: form.projectId, title: form.title, drawingKind: (form.drawingKind as '2d' | '3d') || '2d', assignedUserId: form.assignedUserId || undefined }), t('أُنشئت الرسمة', 'Drawing created'));
        }}>
          <SelectField label={t('ملف العمل', 'Workspace')} required value={form.projectId || ''} onChange={(e) => setForm({ ...form, projectId: e.target.value })} options={projectOptions} placeholder={t('اختر مشروعًا مصرحًا', 'Select an authorized project')} />
          <TextField label={t('العنوان', 'Title')} value={form.title || ''} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
          <SelectField label="2D/3D" value={form.drawingKind || '2d'} onChange={(e) => setForm({ ...form, drawingKind: e.target.value })} options={[{ value: '2d', label: '2D' }, { value: '3d', label: '3D' }]} />
          <SelectField label={t('المهندس', 'Engineer')} value={form.assignedUserId || ''} onChange={(e) => setForm({ ...form, assignedUserId: e.target.value })} options={engineers.map((item) => ({ value: item.id, label: lang === 'ar' ? item.arName : item.enName }))} placeholder={t('اختياري', 'Optional')} />
        </form>
      </Drawer>

      <Drawer open={drawer === 'room'} onClose={closeDrawer} title={t('غرفة', 'Room')} footer={<Button type="submit" form="tech-room-form" disabled={busy}>{t('حفظ', 'Save')}</Button>}>
        <form id="tech-room-form" className="flex flex-col gap-3" onSubmit={(event) => {
          event.preventDefault();
          void run(() => upsertTechRoom({ projectId: form.projectId, name: form.name, roomType: form.roomType, notes: form.notes, areaM2: form.areaM2 }), t('حُفظت الغرفة', 'Room saved'));
        }}>
          <SelectField label={t('ملف العمل', 'Workspace')} required value={form.projectId || ''} onChange={(e) => setForm({ ...form, projectId: e.target.value })} options={projectOptions} placeholder={t('اختر مشروعًا مصرحًا', 'Select an authorized project')} />
          <TextField label={t('الاسم', 'Name')} value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          <SelectField
            label={t('النوع', 'Type')}
            value={form.roomType || ''}
            onChange={(e) => setForm({ ...form, roomType: e.target.value })}
            options={[
              { value: 'living', label: t('معيشة', 'Living') },
              { value: 'bedroom', label: t('غرفة نوم', 'Bedroom') },
              { value: 'kitchen', label: t('مطبخ', 'Kitchen') },
              { value: 'bathroom', label: t('حمام', 'Bathroom') },
              { value: 'dining', label: t('سفرة', 'Dining') },
              { value: 'reception', label: t('استقبال', 'Reception') },
            ]}
            placeholder={t('اختر', 'Select')}
          />
          <TextField label={t('المساحة م²', 'Area m²')} value={form.areaM2 || ''} onChange={(e) => setForm({ ...form, areaM2: e.target.value })} />
          <TextAreaField label={t('ملاحظات', 'Notes')} value={form.notes || ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        </form>
      </Drawer>

      <Drawer open={drawer === 'requirement'} onClose={closeDrawer} title={t('متطلب', 'Requirement')} footer={<Button type="submit" form="tech-req-form" disabled={busy || !location.recordId}>{t('حفظ', 'Save')}</Button>}>
        <form id="tech-req-form" className="flex flex-col gap-3" onSubmit={(event) => {
          event.preventDefault();
          if (!location.recordId) return;
          void run(() => addTechRequirement({ roomId: location.recordId as string, description: form.description, quantity: form.quantity, uomId: form.uomId || undefined, productId: form.productId || undefined }), t('أُضيف المتطلب', 'Requirement added'));
        }}>
          <TextField label={t('الوصف', 'Description')} value={form.description || ''} onChange={(e) => setForm({ ...form, description: e.target.value })} required />
          <ComboboxField label={t('المنتج', 'Product')} value={form.productId || ''} onChange={(value) => setForm({ ...form, productId: value })} options={products.map((item) => ({ value: item.id, label: String(item.name || item.sku) }))} onSearch={(q) => { void listTechProducts(q).then((data) => setProducts(data.items || [])).catch(() => setProducts([])); }} placeholder={t('بحث في المنتجات المصرح بها', 'Search authorized products')} />
          <TextField label={t('الكمية', 'Quantity')} value={form.quantity || ''} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
          <SelectField label={t('وحدة القياس', 'UoM')} value={form.uomId || ''} onChange={(e) => setForm({ ...form, uomId: e.target.value })} options={uom.map((item) => ({ value: item.id, label: `${item.code} — ${item.name}` }))} placeholder={t('وحدة', 'UoM')} />
        </form>
      </Drawer>

      <Drawer open={drawer === 'boq'} onClose={closeDrawer} title={t('مقايسة جديدة', 'New BOQ')} footer={<Button type="submit" form="tech-boq-form" disabled={busy}>{t('إنشاء', 'Create')}</Button>}>
        <form id="tech-boq-form" className="flex flex-col gap-3" onSubmit={(event) => {
          event.preventDefault();
          void run(() => createTechBoq({ projectId: form.projectId, title: form.title }), t('أُنشئت المقايسة', 'BOQ created'));
        }}>
          <SelectField label={t('ملف العمل', 'Workspace')} required value={form.projectId || ''} onChange={(e) => setForm({ ...form, projectId: e.target.value })} options={projectOptions} placeholder={t('اختر مشروعًا مصرحًا', 'Select an authorized project')} />
          <TextField label={t('العنوان', 'Title')} value={form.title || ''} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </form>
      </Drawer>

      <Drawer open={drawer === 'line'} onClose={closeDrawer} title={t('بند مقايسة', 'BOQ line')} footer={<Button type="submit" form="tech-line-form" disabled={busy || !activeBoqId}>{t('حفظ', 'Save')}</Button>}>
        <form id="tech-line-form" className="flex flex-col gap-3" onSubmit={(event) => {
          event.preventDefault();
          if (!activeBoqId) return;
          void run(() => upsertTechBoqLine(activeBoqId, { description: form.description, quantity: form.quantity, uomId: form.uomId, quantitySource: form.quantitySource || 'manual', workCategory: form.workCategory, productId: form.productId || undefined }), t('حُفظ البند', 'Line saved'));
        }}>
          <TextField label={t('الوصف', 'Description')} value={form.description || ''} onChange={(e) => setForm({ ...form, description: e.target.value })} required />
          <TextField label={t('التصنيف', 'Category')} value={form.workCategory || ''} onChange={(e) => setForm({ ...form, workCategory: e.target.value })} />
          <ComboboxField label={t('المنتج', 'Product')} value={form.productId || ''} onChange={(value) => setForm({ ...form, productId: value })} options={products.map((item) => ({ value: item.id, label: String(item.name || item.sku) }))} onSearch={(q) => { void listTechProducts(q).then((data) => setProducts(data.items || [])).catch(() => setProducts([])); }} placeholder={t('بحث في المنتجات المصرح بها', 'Search authorized products')} />
          <TextField label={t('الكمية', 'Quantity')} value={form.quantity || ''} onChange={(e) => setForm({ ...form, quantity: e.target.value })} required />
          <SelectField label={t('وحدة القياس', 'UoM')} required value={form.uomId || ''} onChange={(e) => setForm({ ...form, uomId: e.target.value })} options={uom.map((item) => ({ value: item.id, label: `${item.code} — ${item.name}` }))} placeholder={t('وحدة', 'UoM')} />
          <SelectField
            label={t('مصدر الكمية', 'Quantity source')}
            value={form.quantitySource || 'manual'}
            onChange={(e) => setForm({ ...form, quantitySource: e.target.value })}
            options={[
              { value: 'manual', label: t('يدوي', 'Manual') },
              { value: 'drawing', label: t('من الرسمة', 'From drawing') },
              { value: 'survey', label: t('من المعاينة', 'From survey') },
              { value: 'requirement', label: t('من المتطلبات', 'From requirements') },
            ]}
          />
        </form>
      </Drawer>
    </Page>
  );
}
