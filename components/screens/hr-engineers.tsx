'use client';

import React, { useMemo, useState } from 'react';
import { ClipboardPlus, Search } from 'lucide-react';
import { useDyar } from '@/lib/dyar-context';
import { DeptId } from '@/lib/dyar-types';
import { DyarIcon } from '../dyar-icon';

type HrTab = 'directory' | 'attendance' | 'payroll' | 'tasks' | 'kpis';

export function HrEngineersScreen({
  initialTaskModal = false,
  onClearModalFlag,
}: {
  initialTaskModal?: boolean;
  onClearModalFlag?: () => void;
}) {
  const {
    lang,
    state,
    fmtNum,
    fmtCurrency,
    fmtDate,
    toggleAttendance,
    approvePayroll,
    assignTask,
    completeTask,
  } = useDyar();

  const [activeTab, setActiveTab] = useState<HrTab>('directory');
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState<'all' | DeptId>('all');
  const [taskModalOpen, setTaskModalOpen] = useState(initialTaskModal);

  const [modalEmpId, setModalEmpId] = useState(state.staff[0]?.id || 'EMP-101');
  const [modalTaskTitle, setModalTaskTitle] = useState('');
  const [modalProject, setModalProject] = useState('فيلا ميفيدا 42|Mivida Villa 42');

  const deptNames: Record<DeptId, { ar: string; en: string }> = {
    site: { ar: 'إدارة المواقع', en: 'Site Management' },
    tech: { ar: 'المكتب الفني', en: 'Technical Office' },
    qc: { ar: 'مراقبة الجودة', en: 'Quality Control' },
    sales: { ar: 'المبيعات', en: 'Sales & CRM' },
  };

  const filteredStaff = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.staff.filter((s) => {
      const matchQ =
        !q ||
        s.arName.toLowerCase().includes(q) ||
        s.enName.toLowerCase().includes(q) ||
        s.arProj.toLowerCase().includes(q) ||
        s.enProj.toLowerCase().includes(q);
      const matchD = deptFilter === 'all' || s.dept === deptFilter;
      return matchQ && matchD;
    });
  }, [state.staff, search, deptFilter]);

  const totalNet = state.staff.reduce(
    (acc, s) => acc + (s.basic + s.siteAllow + s.incentive + s.bonus - s.deduct),
    0
  );
  const avgKpi = Math.round(
    state.staff.reduce(
      (acc, s) => acc + Math.round((s.kpiAtt + s.kpiQc + s.kpiTask) / 3),
      0
    ) / Math.max(1, state.staff.length)
  );

  const kpiCards = [
    {
      label: lang === 'ar' ? 'إجمالي المهندسين والموظفين' : 'Total Engineers & Staff',
      val: fmtNum(48),
      icon: 'groups',
      tone: 'bg-surface-container text-primary',
    },
    {
      label: lang === 'ar' ? 'الحاضرون اليوم' : 'Present Today',
      val: fmtNum(44),
      icon: 'how_to_reg',
      tone: 'bg-success-container text-on-success-container',
    },
    {
      label: lang === 'ar' ? 'إجمالي الرواتب الصافية' : 'Monthly Net Payroll',
      val: fmtCurrency(totalNet * 6),
      icon: 'payments',
      tone: 'bg-accent-container text-on-accent-container',
    },
    {
      label: lang === 'ar' ? 'المهام الجارية' : 'Active Tasks',
      val: fmtNum(state.tasks.filter((x) => x.status === 'inProgress').length + 18),
      icon: 'assignment',
      tone: 'bg-info-container text-on-info-container',
    },
    {
      label: lang === 'ar' ? 'متوسط مؤشر الأداء' : 'Avg KPI Score',
      val: `${fmtNum(avgKpi)}%`,
      icon: 'speed',
      tone: 'bg-success-container text-on-success-container',
    },
  ];

  const tabs: { id: HrTab; ar: string; en: string }[] = [
    { id: 'directory', ar: 'المهندسين والموظفين', en: 'Engineers & Staff' },
    { id: 'attendance', ar: 'الحضور والانصراف', en: 'Attendance & Logs' },
    { id: 'payroll', ar: 'الرواتب والمستحقات', en: 'Payroll & Allowances' },
    { id: 'tasks', ar: 'المهام والتكليفات', en: 'Assigned Tasks' },
    { id: 'kpis', ar: 'مؤشرات الأداء (KPIs)', en: 'Performance KPIs' },
  ];

  const tableHeaders: Record<HrTab, { ar: string[]; en: string[] }> = {
    directory: {
      ar: ['الكود', 'الاسم', 'المسمى الوظيفي', 'القسم', 'المشروع المسند', 'الحالة'],
      en: ['ID', 'Name', 'Job Title', 'Department', 'Assigned Project', 'Status'],
    },
    attendance: {
      ar: ['الاسم', 'موقع العمل', 'وقت الحضور', 'وقت الانصراف', 'ساعات العمل', 'الحالة', 'إجراء'],
      en: ['Employee', 'Work Location', 'Check-in', 'Check-out', 'Hours', 'Status', 'Action'],
    },
    payroll: {
      ar: ['الاسم', 'الراتب الأساسي', 'بدل موقع', 'حافز جودة / عمولة', 'مكافآت', 'خصومات', 'صافي الراتب', 'الحالة'],
      en: ['Employee', 'Basic Salary', 'Site Allowance', 'QC / Commission', 'Bonuses', 'Deductions', 'Net Salary', 'Status'],
    },
    tasks: {
      ar: ['الكود', 'المهمة', 'المهندس المسؤول', 'المشروع', 'الموعد النهائي', 'الحالة', 'إجراء'],
      en: ['Task ID', 'Task Title', 'Assigned Engineer', 'Project', 'Deadline', 'Status', 'Action'],
    },
    kpis: {
      ar: ['المهندس / الموظف', 'القسم', 'نسبة الحضور', 'نجاح استلامات QC', 'إنجاز المهام بالموعد', 'التقييم العام'],
      en: ['Engineer / Staff', 'Department', 'Attendance %', 'QC Pass Rate', 'On-Time Tasks', 'Overall KPI'],
    },
  };

  const handleSaveTask = () => {
    const title =
      modalTaskTitle.trim() ||
      (lang === 'ar' ? 'متابعة أعمال الموقع' : 'Site Inspection Follow-up');
    const [arProj, enProj] = modalProject.split('|');
    assignTask(modalEmpId, title, arProj, enProj);
    setModalTaskTitle('');
    setTaskModalOpen(false);
    setActiveTab('tasks');
    onClearModalFlag?.();
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Page Header */}
      <section className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="font-headline text-headline-lg text-primary">
            {lang === 'ar'
              ? 'إدارة الموارد البشرية والمهندسين (HR)'
              : 'HR, Engineers & Performance (HR)'}
          </h1>
          <p className="font-body text-body-md text-on-surface-variant">
            {lang === 'ar'
              ? 'دليل المهندسين، سجل الحضور والانصراف، مسيرات الرواتب، المهام، ومؤشرات الأداء (KPIs)'
              : 'Engineers directory, attendance logs, monthly payroll, assigned tasks, and employee KPIs'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-outline absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                lang === 'ar'
                  ? 'ابحث باسم المهندس، القسم، أو المشروع...'
                  : 'Search by engineer, department, or project...'
              }
              className="rounded border border-outline-variant bg-surface ps-9 pe-3 py-2 text-body-sm text-on-surface placeholder:text-outline focus:border-accent focus:outline-none"
            />
          </div>

          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value as 'all' | DeptId)}
            aria-label="Department Filter"
            className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-sm text-on-surface focus:border-accent focus:outline-none"
          >
            <option value="all">{lang === 'ar' ? 'جميع الأقسام' : 'All Departments'}</option>
            {(['site', 'tech', 'qc', 'sales'] as DeptId[]).map((d) => (
              <option key={d} value={d}>
                {lang === 'ar' ? deptNames[d].ar : deptNames[d].en}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setTaskModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-accent text-on-accent font-label text-label-md hover:opacity-90 whitespace-nowrap"
          >
            <ClipboardPlus className="w-4 h-4" />
            <span>{lang === 'ar' ? 'تكليف بمهمة' : 'Assign Task'}</span>
          </button>
        </div>
      </section>

      {/* HR Executive KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {kpiCards.map((k) => (
          <article
            key={k.label}
            className="bg-surface border border-outline-variant rounded-md p-4 flex flex-col justify-between gap-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-label text-label-md text-on-surface-variant">{k.label}</span>
              <span className={`w-8 h-8 rounded flex items-center justify-center shrink-0 ${k.tone}`}>
                <DyarIcon name={k.icon} className="w-4.5 h-4.5" />
              </span>
            </div>
            <p className="font-headline text-title-lg text-primary tabular-nums">{k.val}</p>
          </article>
        ))}
      </section>

      {/* HR Sub-Module Navigation Tabs & Table */}
      <section className="bg-surface border border-outline-variant rounded-md overflow-hidden">
        <div className="px-5 border-b border-outline-variant flex flex-wrap items-center gap-2 bg-surface-container-low">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-3.5 px-3 border-b-2 font-label text-label-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'border-accent text-primary'
                    : 'border-transparent text-on-surface-variant hover:text-primary'
                }`}
              >
                {lang === 'ar' ? tab.ar : tab.en}
              </button>
            );
          })}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-start border-collapse">
            <thead className="bg-surface-container-low border-b border-outline-variant">
              <tr>
                {(lang === 'ar'
                  ? tableHeaders[activeTab].ar
                  : tableHeaders[activeTab].en
                ).map((col) => (
                  <th
                    key={col}
                    scope="col"
                    className="px-4 py-3 text-start font-label text-label-md text-on-surface-variant whitespace-nowrap"
                  >
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {activeTab === 'directory' &&
                filteredStaff.map((s) => (
                  <tr key={s.id} className="hover:bg-surface-container-low transition-colors">
                    <td className="px-4 py-3.5 font-mono text-mono-sm text-primary whitespace-nowrap">
                      {s.id}
                    </td>
                    <td className="px-4 py-3.5 font-label text-label-lg text-on-surface whitespace-nowrap">
                      {lang === 'ar' ? s.arName : s.enName}
                    </td>
                    <td className="px-4 py-3.5 font-body text-body-md text-on-surface-variant whitespace-nowrap">
                      {lang === 'ar' ? s.arTitle : s.enTitle}
                    </td>
                    <td className="px-4 py-3.5 font-body text-body-md text-on-surface whitespace-nowrap">
                      {lang === 'ar' ? deptNames[s.dept].ar : deptNames[s.dept].en}
                    </td>
                    <td className="px-4 py-3.5 font-body text-body-md text-on-surface whitespace-nowrap">
                      {lang === 'ar' ? s.arProj : s.enProj}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-sm">
                        {lang === 'ar' ? 'نشط' : 'Active'}
                      </span>
                    </td>
                  </tr>
                ))}

              {activeTab === 'attendance' &&
                filteredStaff.map((s) => (
                  <tr key={s.id} className="hover:bg-surface-container-low transition-colors">
                    <td className="px-4 py-3.5 font-label text-label-lg text-primary whitespace-nowrap">
                      {lang === 'ar' ? s.arName : s.enName}
                    </td>
                    <td className="px-4 py-3.5 font-body text-body-md text-on-surface whitespace-nowrap">
                      {lang === 'ar' ? s.arProj : s.enProj}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-mono-sm text-on-surface tabular-nums whitespace-nowrap">
                      {s.checkIn}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-mono-sm text-on-surface tabular-nums whitespace-nowrap">
                      {s.checkOut}
                    </td>
                    <td className="px-4 py-3.5 font-body text-body-md text-on-surface tabular-nums whitespace-nowrap">
                      {fmtNum(s.hours)}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span
                        className={`px-2.5 py-0.5 rounded-full font-label text-label-sm ${
                          s.attStatus === 'present'
                            ? 'bg-success-container text-on-success-container'
                            : 'bg-warning-container text-on-warning-container'
                        }`}
                      >
                        {s.attStatus === 'present'
                          ? lang === 'ar'
                            ? 'حاضر'
                            : 'Present'
                          : lang === 'ar'
                            ? 'تأخير'
                            : 'Late'}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleAttendance(s.id)}
                        className="px-3 py-1 rounded border border-outline-variant bg-surface text-primary hover:bg-surface-container font-label text-label-sm"
                      >
                        {lang === 'ar' ? 'تسجيل حضور' : 'Check In'}
                      </button>
                    </td>
                  </tr>
                ))}

              {activeTab === 'payroll' &&
                filteredStaff.map((s) => {
                  const net = s.basic + s.siteAllow + s.incentive + s.bonus - s.deduct;
                  return (
                    <tr key={s.id} className="hover:bg-surface-container-low transition-colors">
                      <td className="px-4 py-3.5 font-label text-label-lg text-primary whitespace-nowrap">
                        {lang === 'ar' ? s.arName : s.enName}
                      </td>
                      <td className="px-4 py-3.5 font-body text-body-sm tabular-nums whitespace-nowrap">
                        {fmtCurrency(s.basic)}
                      </td>
                      <td className="px-4 py-3.5 font-body text-body-sm tabular-nums whitespace-nowrap">
                        {fmtCurrency(s.siteAllow)}
                      </td>
                      <td className="px-4 py-3.5 font-body text-body-sm tabular-nums whitespace-nowrap">
                        {fmtCurrency(s.incentive)}
                      </td>
                      <td className="px-4 py-3.5 font-body text-body-sm tabular-nums whitespace-nowrap">
                        {fmtCurrency(s.bonus)}
                      </td>
                      <td className="px-4 py-3.5 font-body text-body-sm text-on-danger-container tabular-nums whitespace-nowrap">
                        {fmtCurrency(s.deduct)}
                      </td>
                      <td className="px-4 py-3.5 font-headline text-title-md text-primary tabular-nums whitespace-nowrap">
                        {fmtCurrency(net)}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {s.payStatus === 'paid' ? (
                          <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-sm">
                            {lang === 'ar' ? 'تم الاعتماد' : 'Approved'}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => approvePayroll(s.id)}
                            className="px-3 py-1 rounded bg-accent text-on-accent font-label text-label-sm hover:opacity-90"
                          >
                            {lang === 'ar' ? 'اعتماد الصرف' : 'Approve'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}

              {activeTab === 'tasks' &&
                state.tasks.map((tsk) => {
                  const emp = state.staff.find((s) => s.id === tsk.empId) || state.staff[0];
                  return (
                    <tr key={tsk.id} className="hover:bg-surface-container-low transition-colors">
                      <td className="px-4 py-3.5 font-mono text-mono-sm text-primary whitespace-nowrap">
                        {tsk.id}
                      </td>
                      <td className="px-4 py-3.5 font-label text-label-lg text-on-surface">
                        {lang === 'ar' ? tsk.arTitle : tsk.enTitle}
                      </td>
                      <td className="px-4 py-3.5 font-body text-body-md text-on-surface whitespace-nowrap">
                        {emp ? (lang === 'ar' ? emp.arName : emp.enName) : ''}
                      </td>
                      <td className="px-4 py-3.5 font-body text-body-md text-on-surface-variant whitespace-nowrap">
                        {lang === 'ar' ? tsk.arProj : tsk.enProj}
                      </td>
                      <td className="px-4 py-3.5 font-body text-body-sm tabular-nums whitespace-nowrap">
                        {fmtDate(tsk.deadline)}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span
                          className={`px-2.5 py-0.5 rounded-full font-label text-label-sm ${
                            tsk.status === 'done'
                              ? 'bg-success-container text-on-success-container'
                              : 'bg-info-container text-on-info-container'
                          }`}
                        >
                          {tsk.status === 'done'
                            ? lang === 'ar'
                              ? 'مكتمل'
                              : 'Completed'
                            : lang === 'ar'
                              ? 'قيد التنفيذ'
                              : 'In Progress'}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {tsk.status !== 'done' ? (
                          <button
                            type="button"
                            onClick={() => completeTask(tsk.id)}
                            className="px-3 py-1 rounded border border-outline-variant bg-surface text-primary hover:bg-surface-container font-label text-label-sm"
                          >
                            {lang === 'ar' ? 'إتمام' : 'Complete'}
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })}

              {activeTab === 'kpis' &&
                filteredStaff.map((s) => {
                  const overall = Math.round((s.kpiAtt + s.kpiQc + s.kpiTask) / 3);
                  return (
                    <tr key={s.id} className="hover:bg-surface-container-low transition-colors">
                      <td className="px-4 py-3.5 font-label text-label-lg text-primary whitespace-nowrap">
                        {lang === 'ar' ? s.arName : s.enName}
                      </td>
                      <td className="px-4 py-3.5 font-body text-body-md text-on-surface-variant whitespace-nowrap">
                        {lang === 'ar' ? deptNames[s.dept].ar : deptNames[s.dept].en}
                      </td>
                      <td className="px-4 py-3.5 font-label text-label-md tabular-nums whitespace-nowrap">
                        {fmtNum(s.kpiAtt)}%
                      </td>
                      <td className="px-4 py-3.5 font-label text-label-md tabular-nums whitespace-nowrap">
                        {fmtNum(s.kpiQc)}%
                      </td>
                      <td className="px-4 py-3.5 font-label text-label-md tabular-nums whitespace-nowrap">
                        {fmtNum(s.kpiTask)}%
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <div className="w-20 h-2 rounded-full bg-surface-container-high overflow-hidden">
                            <div
                              className="h-full bg-accent rounded-full"
                              style={{ width: `${overall}%` }}
                            />
                          </div>
                          <span className="font-headline text-label-lg text-primary tabular-nums">
                            {fmtNum(overall)}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Assign Task Modal */}
      {taskModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary/50 p-4">
          <div className="bg-surface border border-outline-variant rounded-md max-w-md w-full p-6 shadow-xl flex flex-col gap-4">
            <h3 className="font-headline text-headline-md text-primary">
              {lang === 'ar' ? 'تكليف مهندس بمهمة جديدة' : 'Assign New Engineer Task'}
            </h3>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-on-surface">
                {lang === 'ar' ? 'المهندس / الموظف' : 'Engineer / Employee'}
              </span>
              <select
                value={modalEmpId}
                onChange={(e) => setModalEmpId(e.target.value)}
                className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface"
              >
                {state.staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {lang === 'ar' ? s.arName : s.enName}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-on-surface">
                {lang === 'ar' ? 'عنوان المهمة' : 'Task Title'}
              </span>
              <input
                type="text"
                value={modalTaskTitle}
                onChange={(e) => setModalTaskTitle(e.target.value)}
                placeholder="..."
                className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-on-surface">
                {lang === 'ar' ? 'المشروع المرتبط' : 'Related Project'}
              </span>
              <select
                value={modalProject}
                onChange={(e) => setModalProject(e.target.value)}
                className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface"
              >
                <option value="فيلا ميفيدا 42|Mivida Villa 42">
                  فيلا ميفيدا 42 / Mivida Villa 42
                </option>
                <option value="بالم هيلز 18|Palm Hills 18">
                  بالم هيلز 18 / Palm Hills 18
                </option>
                <option value="برج العاصمة الإدارية B|New Capital Tower B">
                  برج العاصمة الإدارية B / New Capital Tower B
                </option>
              </select>
            </label>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setTaskModalOpen(false);
                  onClearModalFlag?.();
                }}
                className="px-4 py-2 rounded border border-outline-variant bg-surface text-on-surface font-label text-label-md"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleSaveTask}
                className="px-4 py-2 rounded bg-accent text-on-accent font-label text-label-md"
              >
                {lang === 'ar' ? 'حفظ وإسناد المهمة' : 'Save & Assign Task'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
