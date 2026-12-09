'use client';

import React from 'react';
import {
  Building2,
  CheckCircle2,
  Compass,
  HardHat,
  Landmark,
  Lock,
  LockOpen,
  RotateCcw,
  ShoppingCart,
  Warehouse,
} from 'lucide-react';
import { useDyar } from '@/lib/dyar-context';
import { ModuleId } from '@/lib/dyar-types';

export function ErpModuleView({ moduleId }: { moduleId: ModuleId }) {
  const {
    lang,
    state,
    fmtNum,
    fmtCurrency,
    fmtDate,
    setActiveModule,
    completeTask,
    resetDemoData,
    showToast,
  } = useDyar();

  if (moduleId === 'tech') {
    return (
      <div className="flex flex-col gap-6">
        <section className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-headline text-headline-lg text-primary">
              {lang === 'ar' ? 'المكتب الفني والرسومات (Technical Office)' : 'Technical Office & BOQ'}
            </h1>
            <p className="font-body text-body-md text-on-surface-variant">
              {lang === 'ar'
                ? 'طلبات الرسومات الواردة من المبيعات وطلبات الخامات من الموقع'
                : 'Drawing requests from Sales CRM and site material requests against BOQ'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveModule('sales')}
            className="px-4 py-2 rounded bg-primary text-on-primary font-label text-label-md"
          >
            {lang === 'ar' ? 'العودة للمبيعات' : 'Go to Sales & CRM'}
          </button>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section className="bg-surface border border-outline-variant rounded-md p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between border-b border-outline-variant pb-3">
              <h2 className="font-headline text-title-lg text-primary flex items-center gap-2">
                <Compass className="w-5 h-5 text-accent" />
                <span>{lang === 'ar' ? 'طلبات الرسومات الهندسية' : 'Drawing Requests'}</span>
              </h2>
              <span className="px-2.5 py-0.5 rounded-full bg-info-container text-on-info-container font-label text-label-sm tabular-nums">
                {fmtNum(state.drawingRequests.length)}
              </span>
            </div>
            <div className="flex flex-col gap-2.5">
              {state.drawingRequests.map((req) => (
                <div
                  key={req.id}
                  className="p-3.5 rounded border border-outline-variant bg-surface-container-low flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-mono-sm text-accent">{req.id}</span>
                    <span className="font-mono text-mono-sm text-on-surface-variant">
                      {fmtDate(req.requestedAt)}
                    </span>
                  </div>
                  <h3 className="font-label text-label-lg text-primary">
                    {lang === 'ar' ? req.arClient : req.enClient}
                  </h3>
                  <p className="font-body text-body-sm text-on-surface-variant">
                    {lang === 'ar' ? req.arLoc : req.enLoc}
                  </p>
                  <p className="font-label text-label-sm text-on-surface">
                    {req.types.join(' · ')}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-surface border border-outline-variant rounded-md p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between border-b border-outline-variant pb-3">
              <h2 className="font-headline text-title-lg text-primary">
                {lang === 'ar' ? 'طلبات خامات الموقع (MR)' : 'Site Material Requests (MR)'}
              </h2>
              <span className="px-2.5 py-0.5 rounded-full bg-warning-container text-on-warning-container font-label text-label-sm tabular-nums">
                {fmtNum(state.materialRequests.length)}
              </span>
            </div>
            <div className="flex flex-col gap-2.5">
              {state.materialRequests.map((mr) => (
                <div
                  key={mr.id}
                  className="p-3.5 rounded border border-outline-variant bg-surface-container-low flex items-center justify-between gap-3"
                >
                  <div>
                    <span className="font-mono text-mono-sm text-primary">{mr.id}</span>
                    <h3 className="font-label text-label-lg text-on-surface">{mr.material}</h3>
                    <p className="font-body text-body-sm text-on-surface-variant">
                      {lang === 'ar' ? mr.arProj : mr.enProj} · {fmtNum(mr.qty)}{' '}
                      {lang === 'ar' ? 'وحدة' : 'units'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      showToast(
                        lang === 'ar'
                          ? `تمت مراجعة ${mr.id} بالمقايسة`
                          : `${mr.id} verified against BOQ`
                      )
                    }
                    className="px-3 py-1.5 rounded bg-success-container text-on-success-container font-label text-label-sm shrink-0"
                  >
                    {lang === 'ar' ? 'اعتماد بالمقايسة' : 'Verify BOQ'}
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    );
  }

  if (moduleId === 'projects') {
    return (
      <div className="flex flex-col gap-6">
        <section className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-headline text-headline-lg text-primary">
              {lang === 'ar' ? 'المشاريع والمواقع النشطة' : 'Projects & Site Execution'}
            </h1>
            <p className="font-body text-body-md text-on-surface-variant">
              {lang === 'ar'
                ? 'متابعة التنفيذ الميداني والتقارير اليومية وحالة الإنجاز'
                : 'Live project portfolio, completion tracking, and daily site reports'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveModule('field')}
            className="px-4 py-2 rounded bg-accent text-on-accent font-label text-label-md"
          >
            {lang === 'ar' ? 'فتح تطبيق الموقع الميداني' : 'Open Mobile Site Field'}
          </button>
        </section>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {state.projects.map((p) => (
            <article
              key={p.id}
              className="bg-surface border border-outline-variant rounded-md p-5 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-mono-sm text-accent">{p.id}</span>
                <span className="font-label text-label-sm text-on-surface-variant tabular-nums">
                  {fmtDate(p.deadline)}
                </span>
              </div>
              <h2 className="font-headline text-title-md text-primary">
                {lang === 'ar' ? p.arName : p.enName}
              </h2>
              <p className="font-body text-body-sm text-on-surface-variant">
                {lang === 'ar' ? p.arClient : p.enClient} · {lang === 'ar' ? p.arPm : p.enPm}
              </p>
              <div className="flex items-center gap-2 pt-1">
                <div className="flex-1 h-2 rounded-full bg-surface-container-high overflow-hidden">
                  <div className="h-full bg-accent rounded-full" style={{ width: `${p.completion}%` }} />
                </div>
                <span className="font-label text-label-md tabular-nums text-primary">
                  {fmtNum(p.completion)}%
                </span>
              </div>
              <div className="pt-2 border-t border-outline-variant/40 flex items-center justify-between text-body-sm">
                <span className="text-on-surface-variant">
                  {lang === 'ar' ? 'قيمة التعاقد' : 'Contract'}
                </span>
                <span className="font-headline text-primary tabular-nums">
                  {fmtCurrency(p.contract)}
                </span>
              </div>
            </article>
          ))}
        </div>

        <section className="bg-surface border border-outline-variant rounded-md p-5 flex flex-col gap-3">
          <h2 className="font-headline text-title-lg text-primary">
            {lang === 'ar' ? 'التقارير اليومية للمواقع (DSR)' : 'Daily Site Reports (DSR)'}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {state.dailyReports.map((dsr) => (
              <div
                key={dsr.id}
                className="p-4 rounded border border-outline-variant bg-surface-container-low flex flex-col gap-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-mono-sm text-primary">{dsr.id}</span>
                  <span className="font-label text-label-sm text-on-surface-variant">
                    {fmtNum(dsr.workers)} {lang === 'ar' ? 'عامل' : 'workers'} · {dsr.weather}
                  </span>
                </div>
                <h3 className="font-label text-label-lg text-primary">
                  {lang === 'ar' ? dsr.arProj : dsr.enProj}
                </h3>
                <p className="font-body text-body-sm text-on-surface">{dsr.activities}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  if (moduleId === 'contractors') {
    return (
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-headline text-headline-lg text-primary">
              {lang === 'ar' ? 'المقاولين والمستخلصات (QC Locked)' : 'Contractors & QC-Locked Settlements'}
            </h1>
            <p className="font-body text-body-md text-on-surface-variant">
              {lang === 'ar'
                ? 'حالة صرف المستخلصات مرتبطة مباشرة باعتماد طلبات الاستلام (IR) في وحدة مراقبة الجودة'
                : 'Settlement eligibility is governed in real time by QC Inspection Request approvals'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveModule('qc')}
            className="px-4 py-2 rounded bg-primary text-on-primary font-label text-label-md"
          >
            {lang === 'ar' ? 'مراجعة طلبات الاستلام' : 'Open QC Approvals'}
          </button>
        </div>

        <section className="bg-surface border border-outline-variant rounded-md overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse">
              <thead className="bg-surface-container-low border-b border-outline-variant">
                <tr>
                  {(lang === 'ar'
                    ? ['طلب الاستلام', 'المشروع', 'البند', 'قفل الصرف (QC Lock)', 'إجراء']
                    : ['Linked IR', 'Project', 'Work Package', 'Payment Lock', 'Action']
                  ).map((c) => (
                    <th
                      key={c}
                      className="px-4 py-3 text-start font-label text-label-md text-on-surface-variant whitespace-nowrap"
                    >
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {state.irs.map((ir) => {
                  const unlocked = ir.status === 'approved' && ir.signedScan;
                  return (
                    <tr key={ir.id} className="hover:bg-surface-container-low">
                      <td className="px-4 py-3.5 font-mono text-mono-sm text-primary whitespace-nowrap">
                        {ir.id}
                      </td>
                      <td className="px-4 py-3.5 font-label text-label-md text-on-surface whitespace-nowrap">
                        {lang === 'ar' ? ir.arProj : ir.enProj}
                      </td>
                      <td className="px-4 py-3.5 font-body text-body-sm text-on-surface-variant">
                        {lang === 'ar' ? ir.arItem : ir.enItem}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {unlocked ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-sm">
                            <LockOpen className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'متاح للصرف' : 'Eligible'}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-danger-container text-on-danger-container font-label text-label-sm">
                            <Lock className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'مقفل لحين اعتماد QC' : 'Locked by QC'}</span>
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <button
                          type="button"
                          disabled={!unlocked}
                          onClick={() =>
                            showToast(
                              lang === 'ar'
                                ? `تم إصدار إذن صرف للمستخلص المرتبط بـ ${ir.id}`
                                : `Settlement payment released for ${ir.id}`
                            )
                          }
                          className="px-3 py-1 rounded bg-primary text-on-primary font-label text-label-sm disabled:opacity-40"
                        >
                          {lang === 'ar' ? 'صرف المستخلص' : 'Release Payment'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    );
  }

  if (moduleId === 'tasks') {
    return (
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-headline text-headline-lg text-primary">
              {lang === 'ar' ? 'المهام والتقويم الهندسي' : 'Tasks & Engineering Calendar'}
            </h1>
            <p className="font-body text-body-md text-on-surface-variant">
              {lang === 'ar'
                ? 'متابعة تكليفات المهندسين والمواعيد النهائية للتسليم'
                : 'Engineer assignments and milestone deadlines synced with HR'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveModule('hr')}
            className="px-4 py-2 rounded bg-accent text-on-accent font-label text-label-md"
          >
            {lang === 'ar' ? 'إسناد مهمة في HR' : 'Assign Task in HR'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {state.tasks.map((tsk) => {
            const emp = state.staff.find((s) => s.id === tsk.empId);
            return (
              <article
                key={tsk.id}
                className="bg-surface border border-outline-variant rounded-md p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-mono-sm text-primary">{tsk.id}</span>
                  <span className="font-mono text-mono-sm text-on-surface-variant">
                    {fmtDate(tsk.deadline)}
                  </span>
                </div>
                <div>
                  <h2 className="font-headline text-title-md text-primary">
                    {lang === 'ar' ? tsk.arTitle : tsk.enTitle}
                  </h2>
                  <p className="font-body text-body-sm text-on-surface-variant">
                    {lang === 'ar' ? tsk.arProj : tsk.enProj} ·{' '}
                    {emp ? (lang === 'ar' ? emp.arName : emp.enName) : ''}
                  </p>
                </div>
                {tsk.status === 'done' ? (
                  <span className="inline-flex items-center gap-1.5 text-label-md text-on-success-container">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{lang === 'ar' ? 'مكتمل' : 'Completed'}</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => completeTask(tsk.id)}
                    className="self-start px-3 py-1.5 rounded bg-primary text-on-primary font-label text-label-sm"
                  >
                    {lang === 'ar' ? 'تحديد كمكتمل' : 'Mark Completed'}
                  </button>
                )}
              </article>
            );
          })}
        </div>
      </div>
    );
  }

  if (moduleId === 'settings') {
    return (
      <div className="flex flex-col gap-6 max-w-2xl">
        <div>
          <h1 className="font-headline text-headline-lg text-primary">
            {lang === 'ar' ? 'إعدادات النظام' : 'System Settings'}
          </h1>
          <p className="font-body text-body-md text-on-surface-variant">
            {lang === 'ar'
              ? 'إدارة تفضيلات العرض واستعادة البيانات التشغيلية الافتراضية'
              : 'Manage workspace preferences and restore default operational data'}
          </p>
        </div>

        <div className="bg-surface border border-outline-variant rounded-md p-5 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-headline text-title-md text-primary">
              {lang === 'ar' ? 'استعادة البيانات التجريبية الافتراضية' : 'Restore Default ERP Data'}
            </h2>
            <p className="font-body text-body-sm text-on-surface-variant">
              {lang === 'ar'
                ? 'إعادة ضبط الاعتمادات والعملاء وطلبات الاستلام لحالتها الأولية'
                : 'Reset approvals, leads, IRs, and tasks back to initial sample records'}
            </p>
          </div>
          <button
            type="button"
            onClick={resetDemoData}
            className="inline-flex items-center gap-2 px-4 py-2 rounded border border-outline-variant bg-surface hover:bg-surface-container font-label text-label-md text-primary shrink-0"
          >
            <RotateCcw className="w-4 h-4 text-accent" />
            <span>{lang === 'ar' ? 'إعادة ضبط' : 'Reset Data'}</span>
          </button>
        </div>
      </div>
    );
  }

  const moduleMeta: Record<string, { arTitle: string; enTitle: string; Icon: React.ComponentType<{ className?: string }> }> = {
    portal: { arTitle: 'بوابة العميل ومتابعة التقدم', enTitle: 'Client Portal & Live Progress', Icon: Building2 },
    procurement: { arTitle: 'إدارة المشتريات وأوامر التوريد', enTitle: 'Procurement & Purchase Orders', Icon: ShoppingCart },
    warehouse: { arTitle: 'المخازن وصرف الخامات', enTitle: 'Warehouses & Stock Control', Icon: Warehouse },
    accounting: { arTitle: 'المحاسبة والمالية والتدفق النقدي', enTitle: 'Accounting, Ledger & Cash Flow', Icon: Landmark },
    reports: { arTitle: 'التقارير والتحليلات المالية', enTitle: 'Enterprise Reports & Analytics', Icon: HardHat },
  };
  const meta = moduleMeta[moduleId] || moduleMeta.portal;
  const Icon = meta.Icon;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="w-11 h-11 rounded-md bg-primary text-on-primary flex items-center justify-center">
            <Icon className="w-5 h-5 text-accent" />
          </span>
          <div>
            <h1 className="font-headline text-headline-lg text-primary">
              {lang === 'ar' ? meta.arTitle : meta.enTitle}
            </h1>
            <p className="font-body text-body-md text-on-surface-variant">
              {lang === 'ar'
                ? 'بيانات متزامنة مباشرة مع المشاريع النشطة وطلبات الاستلام المعتمدة'
                : 'Synchronized directly with active projects, purchase orders, and approved IRs'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setActiveModule('overview')}
          className="px-4 py-2 rounded bg-primary text-on-primary font-label text-label-md"
        >
          {lang === 'ar' ? 'العودة للوحة التنفيذية' : 'Back to Executive Dashboard'}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {state.projects.slice(0, 3).map((p) => (
          <article
            key={p.id}
            className="bg-surface border border-outline-variant rounded-md p-5 flex flex-col gap-2"
          >
            <span className="font-mono text-mono-sm text-accent">{p.id}</span>
            <h2 className="font-headline text-title-md text-primary">
              {lang === 'ar' ? p.arName : p.enName}
            </h2>
            <p className="font-body text-body-sm text-on-surface-variant">
              {lang === 'ar' ? p.arClient : p.enClient}
            </p>
            <div className="pt-2 border-t border-outline-variant/40 flex items-center justify-between font-label text-label-md">
              <span>{lang === 'ar' ? 'التكلفة الحالية' : 'Current Cost'}</span>
              <span className="tabular-nums text-primary">{fmtCurrency(p.cost)}</span>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
