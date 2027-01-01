'use client';

import React, { useMemo, useState } from 'react';
import { Download, Home, CheckCircle2 } from 'lucide-react';
import { useDyar } from '@/lib/dyar-context';
import { moneyAdd, moneyFromInput } from '@/lib/money';
import { DyarIcon } from '../dyar-icon';
import { unavailableLabel, UnavailableNote } from './gated';

export function ExecutiveDashboardScreen() {
  const { lang, state, session, fmtNum, fmtCurrency, fmtDate, decideApproval, showToast, setActiveModule } =
    useDyar();

  const [dateRange, setDateRange] = useState<'q4' | 'ytd' | 'month'>('q4');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [tableSearch, setTableSearch] = useState('');

  const filteredProjects = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    return state.projects.filter((p) => {
      const matchDropdown = projectFilter === 'all' || p.id === projectFilter;
      const matchSearch =
        !q ||
        p.arName.toLowerCase().includes(q) ||
        p.enName.toLowerCase().includes(q) ||
        p.arClient.toLowerCase().includes(q) ||
        p.enClient.toLowerCase().includes(q);
      return matchDropdown && matchSearch;
    });
  }, [state.projects, projectFilter, tableSearch]);

  const totals = useMemo(() => {
    const baseProjects =
      projectFilter === 'all'
        ? state.projects
        : state.projects.filter((p) => p.id === projectFilter);
    const asMoney = (value: string | number | null | undefined) => {
      if (value === null || value === undefined || value === '') return '0';
      try {
        return moneyFromInput(value);
      } catch {
        return '0';
      }
    };
    const hasContract = baseProjects.some((p) => p.contract != null && p.contract !== '');
    const hasRevised = baseProjects.some((p) => p.revisedContract != null && p.revisedContract !== '');
    const hasCost = baseProjects.some((p) => p.cost != null && p.cost !== '');
    const hasProfit = baseProjects.some((p) => p.profit != null && p.profit !== '');
    const totalContract = baseProjects.reduce((acc, p) => moneyAdd(acc, asMoney(p.contract)), '0');
    const totalRevised = baseProjects.reduce((acc, p) => moneyAdd(acc, asMoney(p.revisedContract ?? p.contract)), '0');
    const actualExpenses = baseProjects.reduce((acc, p) => moneyAdd(acc, asMoney(p.cost)), '0');
    const realizedProfit = baseProjects.reduce((acc, p) => moneyAdd(acc, asMoney(p.profit)), '0');
    const delayedCount = baseProjects.filter((p) => p.status === 'delayed').length;
    return {
      contract: hasContract ? totalContract : null,
      revised: hasRevised || hasContract ? totalRevised : null,
      collected: null as string | null,
      outstanding: null as string | null,
      expenses: hasCost ? actualExpenses : null,
      profit: hasProfit ? realizedProfit : null,
      activeCount: baseProjects.length,
      delayedCount,
    };
  }, [state.projects, projectFilter]);

  const qcStats = useMemo(() => {
    const pending = state.irs.filter((i) => i.status === 'pending').length;
    const approved = state.irs.filter((i) => i.status === 'approved').length;
    const comments = state.irs.filter((i) => i.status === 'comments').length;
    const rejected = state.irs.filter((i) => i.status === 'rejected').length;
    const total = state.irs.length;
    const rejRate = total ? ((rejected / total) * 100).toFixed(1) : '0.0';
    return {
      total,
      pending,
      approved: approved + comments,
      rejected,
      reinspections: state.irs.filter((i) => Boolean(i.reinspectionDate)).length,
      rejRate,
    };
  }, [state.irs]);

  const salesStats = useMemo(() => {
    return {
      newLeads: state.leads.length,
      scheduledVisits: state.leads.filter((l) => l.status === 'visit').length,
      completedVisits: null as number | null,
      quotationsSent: state.leads.filter((l) => l.status === 'negotiation').length,
      contractsWon: state.leads.filter((l) => l.status === 'contracted').length,
      pipelineValue: null as number | null,
    };
  }, [state.leads]);

  const handleExportCsv = () => {
    const headers = ['Project ID', 'Project Name', 'Client', 'PM', 'Contract Value', 'Actual Cost', 'Profit', 'Completion %', 'Status', 'Deadline'];
    const rows = filteredProjects.map((p) => [
      p.id,
      lang === 'ar' ? p.arName : p.enName,
      lang === 'ar' ? p.arClient : p.enClient,
      lang === 'ar' ? p.arPm : p.enPm,
      p.contract,
      p.cost,
      p.profit,
      p.completion,
      p.status,
      p.deadline,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.map((v) => `"${v}"`).join(','))].join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dyar-executive-report-${dateRange}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(
      lang === 'ar'
        ? 'تم تجهيز وتصدير التقرير التنفيذي بنجاح'
        : 'Executive report generated and ready for export'
    );
  };

  const kpiCards = [
    {
      key: 'contract',
      label: lang === 'ar' ? 'إجمالي قيمة التعاقدات' : 'Total Contract Value',
      val: totals.contract == null ? unavailableLabel(lang) : fmtCurrency(totals.contract),
      icon: 'contract',
      tone: 'bg-accent-container text-on-accent-container',
      trend:
        lang === 'ar' ? 'القيمة الأصلية المعتمدة للعقد، دون الملاحق' : 'Original confirmed contractual amount, excluding addenda',
      trendColor: 'text-on-success-container',
      wide: false,
    },
    {
      key: 'revised',
      label: lang === 'ar' ? 'القيمة المعدّلة بعد الملاحق' : 'Revised contract value',
      val: totals.revised == null ? unavailableLabel(lang) : fmtCurrency(totals.revised),
      icon: 'contract',
      tone: 'bg-primary-container text-on-primary-container',
      trend:
        lang === 'ar'
          ? 'الأصل مضافًا إليه الملاحق المقبولة فقط. ليس إيرادًا ولا تحصيلًا ولا ربحًا'
          : 'Original plus accepted addenda only. Not revenue, collections, or profit',
      trendColor: 'text-on-surface-variant',
      wide: false,
    },
    {
      key: 'collected',
      label: lang === 'ar' ? 'إجمالي المتحصلات' : 'Collected Payments',
      val: unavailableLabel(lang),
      icon: 'payments',
      tone: 'bg-success-container text-on-success-container',
      trend:
        lang === 'ar'
          ? 'لا توجد واجهة متحصلات في هذه المرحلة'
          : 'No collections API in this phase',
      trendColor: 'text-on-success-container',
      wide: false,
    },
    {
      key: 'outstanding',
      label: lang === 'ar' ? 'مستحقات لدى العملاء' : 'Outstanding Payments',
      val: unavailableLabel(lang),
      icon: 'pending_actions',
      tone: 'bg-warning-container text-on-warning-container',
      trend:
        lang === 'ar' ? 'لا توجد واجهة مستحقات في هذه المرحلة' : 'No receivables API in this phase',
      trendColor: 'text-accent',
      wide: false,
    },
    {
      key: 'expenses',
      label: lang === 'ar' ? 'المصروفات الفعلية' : 'Actual Expenses',
      val: totals.expenses == null ? unavailableLabel(lang) : fmtCurrency(totals.expenses),
      icon: 'receipt_long',
      tone: 'bg-info-container text-on-info-container',
      trend:
        lang === 'ar'
          ? 'من تكلفة المشاريع الظاهرة — بدون نسبة تقديرية'
          : 'From visible project costs — no estimated variance',
      trendColor: 'text-on-surface-variant',
      wide: false,
    },
    {
      key: 'actProfit',
      label: lang === 'ar' ? 'الربح الفعلي المحقق' : 'Actual Realized Profit',
      val: totals.profit == null ? unavailableLabel(lang) : fmtCurrency(totals.profit),
      icon: 'trending_up',
      tone: 'bg-success-container text-on-success-container',
      trend:
        lang === 'ar'
          ? 'من المشاريع الظاهرة فقط — بدون أرقام تقديرية'
          : 'From visible projects only — no estimated figures',
      trendColor: 'text-on-surface-variant',
      wide: true,
    },
    {
      key: 'activeProj',
      label: lang === 'ar' ? 'المشاريع النشطة والتشغيل' : 'Active Projects & Operations',
      val: fmtNum(totals.activeCount),
      icon: 'apartment',
      tone: 'bg-accent-container text-on-accent-container',
      trend:
        lang === 'ar'
          ? `${fmtNum(totals.delayedCount)} مشاريع متأخرة • ${fmtNum(state.approvals.length)} اعتمادات معلقة • نسبة رفض الجودة ${qcStats.rejRate}%`
          : `${totals.delayedCount} Delayed • ${state.approvals.length} Pending Approvals • QC Rejection ${qcStats.rejRate}%`,
      trendColor: 'text-on-surface-variant',
      wide: true,
    },
  ];

  const statusLabels = {
    onTrack: {
      ar: 'منتظم',
      en: 'On Track',
      cls: 'bg-success-container text-on-success-container',
    },
    delayed: {
      ar: 'متأخر',
      en: 'Delayed',
      cls: 'bg-danger-container text-on-danger-container',
    },
    atRisk: {
      ar: 'معرّض للخطر',
      en: 'At Risk',
      cls: 'bg-warning-container text-on-warning-container',
    },
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Breadcrumb & Executive Header */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center gap-1.5 text-label-md font-label text-on-surface-variant">
          <Home className="w-4 h-4" />
          <span>{lang === 'ar' ? 'ديار' : 'DYAR'}</span>
          <span>/</span>
          <span className="text-primary">
            {lang === 'ar' ? 'لوحة التحكم التنفيذية' : 'Executive Dashboard'}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <h1 className="font-headline text-headline-lg text-primary">
              {lang === 'ar'
                ? `مرحباً${session?.arName ? `، ${session.arName}` : ''} — لوحة التحكم التنفيذية`
                : `Welcome${session?.enName ? `, ${session.enName}` : ''} — Executive Dashboard`}
            </h1>
            <p className="font-body text-body-md text-on-surface-variant">
              {lang === 'ar'
                ? 'نظرة شاملة على الأداء المالي، تقدم المشاريع، ومؤشرات الجودة والمبيعات'
                : 'Enterprise overview of financial performance, site progress, QC, and sales pipeline'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value as 'q4' | 'ytd' | 'month')}
              aria-label={
                lang === 'ar'
                  ? 'تسمية فترة التصدير فقط — لا تُصفّى الأرقام هنا'
                  : 'Export period label only — figures are not filtered here'
              }
              title={
                lang === 'ar'
                  ? 'يُستخدم في اسم ملف التصدير فقط. لا توجد واجهة سلسلة زمنية لتصفية هذه المؤشرات.'
                  : 'Used in the export filename only. No time-series API filters these KPIs.'
              }
              className="rounded-full border border-outline-variant bg-surface px-4 py-2 text-body-sm text-on-surface focus:border-accent focus:outline-none"
            >
              <option value="q4">{lang === 'ar' ? 'الربع الرابع 2026' : 'Q4 2026'}</option>
              <option value="ytd">
                {lang === 'ar' ? 'منذ بداية العام 2026' : 'Year to Date 2026'}
              </option>
              <option value="month">{lang === 'ar' ? 'ديسمبر 2026' : 'December 2026'}</option>
            </select>

            <select
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              aria-label="Project Filter"
              className="rounded-full border border-outline-variant bg-surface px-4 py-2 text-body-sm text-on-surface focus:border-accent focus:outline-none"
            >
              <option value="all">
                {lang === 'ar'
                  ? `جميع المشاريع (${fmtNum(state.projects.length)})`
                  : `All Projects (${state.projects.length})`}
              </option>
              {state.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {lang === 'ar' ? p.arName : p.enName}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-accent text-on-accent hover:bg-accent-hover font-label text-label-md transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>{lang === 'ar' ? 'عرض التقرير' : 'Export Report'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Primary KPI Cards Grid */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" aria-label="Executive KPIs">
        {kpiCards.map((k) => (
          <article
            key={k.key}
            className={`${
              k.wide ? 'sm:col-span-2 lg:col-span-2' : ''
            } bg-surface border border-outline-variant rounded-md p-4 shadow-sm flex flex-col justify-between gap-2.5`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-label text-label-md text-on-surface-variant">{k.label}</span>
              <span
                className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${k.tone}`}
              >
                <DyarIcon name={k.icon} className="w-4.5 h-4.5" />
              </span>
            </div>
            <p className="font-headline text-title-lg text-primary tabular-nums">{k.val}</p>
            <p className={`font-label text-label-sm ${k.trendColor} truncate`}>{k.trend}</p>
          </article>
        ))}
      </section>

      {/* Analytics Row: Financial Chart (7 cols) + Pending Executive Approvals (5 cols) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <article className="lg:col-span-7 bg-surface border border-outline-variant rounded-md p-card-pad shadow-sm flex flex-col gap-4">
          <header className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-title-lg text-primary">
                {lang === 'ar'
                  ? 'المصروفات المخططة مقابل الفعلية والتدفق النقدي'
                  : 'Planned vs Actual Expenses & Cash Flow'}
              </h2>
              <p className="font-body text-body-sm text-on-surface-variant">
                {lang === 'ar'
                  ? 'مقارنة شهرية بالمليون جنيه مصري (ج.م)'
                  : 'Monthly comparison in Million EGP'}
              </p>
            </div>
          </header>
          <UnavailableNote
            lang={lang}
            ar="لا سلسلة زمنية شهرية للمصروفات في واجهات هذه المرحلة"
            en="No monthly expense time-series API in this phase"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-outline-variant">
            <div className="flex items-center justify-between bg-surface-container-low border border-outline-variant/40 rounded p-3 gap-2">
              <span className="font-body text-body-sm text-on-surface-variant">
                {lang === 'ar' ? 'حسابات العملاء المستحقة' : 'Accounts Receivable'}
              </span>
              <span className="font-headline text-title-md text-primary tabular-nums whitespace-nowrap">
                {unavailableLabel(lang)}
              </span>
            </div>
            <div className="flex items-center justify-between bg-surface-container-low border border-outline-variant/40 rounded p-3 gap-2">
              <span className="font-body text-body-sm text-on-surface-variant">
                {lang === 'ar'
                  ? 'حسابات الدفع (الموردين والمقاولين)'
                  : 'Accounts Payable'}
              </span>
              <span className="font-headline text-title-md text-on-danger-container tabular-nums whitespace-nowrap">
                {unavailableLabel(lang)}
              </span>
            </div>
          </div>
        </article>

        {/* Pending Executive Approvals (5 cols) */}
        <article className="lg:col-span-5 bg-surface border border-outline-variant rounded-md p-card-pad shadow-sm flex flex-col gap-4">
          <header className="flex items-center justify-between gap-2 pb-2 border-b border-outline-variant/40">
            <div>
              <h2 className="font-headline text-title-lg text-primary">
                {lang === 'ar'
                  ? 'اعتمادات الإدارة التنفيذية المعلقة'
                  : 'Pending Executive Approvals'}
              </h2>
              <p className="font-body text-body-sm text-on-surface-variant">
                {lang === 'ar'
                  ? 'أوامر تغيير، مستخلصات مقاولين، وميزانيات'
                  : 'Variation orders, contractor settlements & budgets'}
              </p>
            </div>
            <span className="inline-flex items-center justify-center px-2.5 py-1 rounded-full bg-warning-container text-on-warning-container font-label text-label-md tabular-nums">
              {fmtNum(state.approvals.length)}
            </span>
          </header>

          <div className="flex flex-col gap-3 flex-1">
            {state.approvals.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center py-8 text-center text-on-surface-variant gap-2">
                <CheckCircle2 className="w-8 h-8 text-success" />
                <span className="font-body text-body-md">
                  {lang === 'ar'
                    ? 'لا توجد اعتمادات معلقة حالياً'
                    : 'All executive approvals are up to date'}
                </span>
              </div>
            ) : (
              state.approvals.map((a) => (
                <div
                  key={a.id}
                  className="border border-outline-variant rounded p-3 bg-surface-container-low flex flex-col gap-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-label text-label-lg text-primary">
                        {lang === 'ar' ? a.arTitle : a.enTitle}
                      </h3>
                      <p className="font-body text-body-sm text-on-surface-variant">
                        {lang === 'ar' ? a.arDesc : a.enDesc}
                      </p>
                    </div>
                    <span className="font-mono text-mono-sm text-primary tabular-nums shrink-0">
                      {fmtCurrency(a.amount)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => decideApproval(a.id, 'approve')}
                      className="px-2.5 py-1 rounded bg-success-container text-on-success-container font-label text-label-sm hover:opacity-90"
                    >
                      {lang === 'ar' ? 'اعتماد' : 'Approve'}
                    </button>
                    <button
                      type="button"
                      onClick={() => decideApproval(a.id, 'modify')}
                      className="px-2.5 py-1 rounded bg-info-container text-on-info-container font-label text-label-sm hover:opacity-90"
                    >
                      {lang === 'ar' ? 'اعتماد بتعديل' : 'Approve w/ Mod'}
                    </button>
                    <button
                      type="button"
                      onClick={() => decideApproval(a.id, 'reject')}
                      className="px-2.5 py-1 rounded bg-danger-container text-on-danger-container font-label text-label-sm hover:opacity-90"
                    >
                      {lang === 'ar' ? 'رفض بتعديل' : 'Reject w/ Mod'}
                    </button>
                    <button
                      type="button"
                      onClick={() => decideApproval(a.id, 'info')}
                      className="px-2.5 py-1 rounded bg-surface border border-outline-variant text-on-surface font-label text-label-sm hover:bg-surface-container"
                    >
                      {lang === 'ar' ? 'طلب معلومات' : 'Request Info'}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </article>
      </section>

      {/* 3-Column Analytics Strip */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* QC Analytics */}
        <article className="bg-surface border border-outline-variant rounded-md p-card-pad shadow-sm flex flex-col gap-4">
          <header className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setActiveModule('qc')}
              className="font-headline text-title-md text-primary hover:text-accent transition-colors text-start"
            >
              {lang === 'ar' ? 'تحليلات مراقبة الجودة' : 'Quality Control Analytics'}
            </button>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-info-container text-on-info-container font-label text-label-sm whitespace-nowrap tabular-nums">
              {fmtNum(qcStats.total)}
            </span>
          </header>
          <div className="grid grid-cols-2 gap-2.5">
            {[
              {
                label: lang === 'ar' ? 'إجمالي طلبات الاستلام' : 'Total IRs',
                val: fmtNum(qcStats.total),
                tone: 'text-primary',
              },
              {
                label: lang === 'ar' ? 'قيد الانتظار' : 'Pending',
                val: fmtNum(qcStats.pending),
                tone: 'text-on-warning-container',
              },
              {
                label: lang === 'ar' ? 'معتمد' : 'Approved',
                val: fmtNum(qcStats.approved),
                tone: 'text-on-success-container',
              },
              {
                label: lang === 'ar' ? 'مرفوض' : 'Rejected',
                val: fmtNum(qcStats.rejected),
                tone: 'text-on-danger-container',
              },
              {
                label: lang === 'ar' ? 'إعادة استلام' : 'Re-inspections',
                val: fmtNum(qcStats.reinspections),
                tone: 'text-on-info-container',
              },
              {
                label: lang === 'ar' ? 'نسبة الرفض' : 'Rejection Rate',
                val: `${qcStats.rejRate}%`,
                tone: 'text-on-danger-container',
              },
            ].map((item) => (
              <div key={item.label} className="bg-surface-container-low rounded p-3 flex flex-col gap-1">
                <span className="font-label text-label-md text-on-surface-variant">{item.label}</span>
                <span className={`font-headline text-title-lg tabular-nums ${item.tone}`}>
                  {item.val}
                </span>
              </div>
            ))}
          </div>
        </article>

        {/* Sales Analytics */}
        <article className="bg-surface border border-outline-variant rounded-md p-card-pad shadow-sm flex flex-col gap-4">
          <header className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setActiveModule('sales')}
              className="font-headline text-title-md text-primary hover:text-accent transition-colors text-start"
            >
              {lang === 'ar' ? 'تحليلات المبيعات وخط الأنابيب' : 'Sales & Pipeline Analytics'}
            </button>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface-container text-on-surface-variant font-label text-label-sm whitespace-nowrap tabular-nums">
              {fmtNum(salesStats.newLeads)}
            </span>
          </header>
          <div className="grid grid-cols-2 gap-2.5">
            {[
              {
                label: lang === 'ar' ? 'عملاء جدد' : 'New Leads',
                val: fmtNum(salesStats.newLeads),
                tone: 'text-primary',
              },
              {
                label: lang === 'ar' ? 'معاينات مجدولة' : 'Scheduled Visits',
                val: fmtNum(salesStats.scheduledVisits),
                tone: 'text-on-info-container',
              },
              {
                label: lang === 'ar' ? 'معاينات مكتملة' : 'Completed Visits',
                val: unavailableLabel(lang),
                tone: 'text-primary',
              },
              {
                label: lang === 'ar' ? 'عروض أسعار مرسلة' : 'Quotations Sent',
                val: fmtNum(salesStats.quotationsSent),
                tone: 'text-on-warning-container',
              },
              {
                label: lang === 'ar' ? 'عقود مبرمة' : 'Contracts Won',
                val: fmtNum(salesStats.contractsWon),
                tone: 'text-on-success-container',
              },
              {
                label: lang === 'ar' ? 'قيمة الفرص' : 'Pipeline Value',
                val: unavailableLabel(lang),
                tone: 'text-primary',
              },
            ].map((item) => (
              <div key={item.label} className="bg-surface-container-low rounded p-3 flex flex-col gap-1">
                <span className="font-label text-label-md text-on-surface-variant">{item.label}</span>
                <span className={`font-headline text-title-md tabular-nums ${item.tone}`}>
                  {item.val}
                </span>
              </div>
            ))}
          </div>
        </article>

        {/* Contract Breakdown Donut Chart */}
        <article className="bg-surface border border-outline-variant rounded-md p-card-pad shadow-sm flex flex-col justify-between gap-4">
          <header className="flex items-center justify-between">
            <h2 className="font-headline text-title-md text-primary">
              {lang === 'ar' ? 'توزيع التعاقدات حسب القطاع' : 'Contracts by Sector'}
            </h2>
          </header>
          <UnavailableNote
            lang={lang}
            ar="لا تصنيف قطاعي للتعاقدات في واجهات هذه المرحلة"
            en="No contract-by-sector API in this phase"
          />
        </article>
      </section>

      {/* Project Performance Table */}
      <section className="bg-surface border border-outline-variant rounded-md overflow-hidden">
        <header className="p-card-pad border-b border-outline-variant flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-headline text-title-lg text-primary">
              {lang === 'ar' ? 'أداء المشاريع النشطة' : 'Active Project Performance'}
            </h2>
            <p className="font-body text-body-sm text-on-surface-variant">
              {lang === 'ar'
                ? 'مقارنة قيمة التعاقد، التكلفة الفعلية، والربحية المتوقعة'
                : 'Contract value, actual cost, profitability, and delivery schedule'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="search"
              value={tableSearch}
              onChange={(e) => setTableSearch(e.target.value)}
              placeholder={lang === 'ar' ? 'تصفية المشاريع...' : 'Filter projects...'}
              className="rounded border border-outline-variant bg-surface-subtle px-3 py-1.5 text-body-sm text-on-surface placeholder:text-outline focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
            />
          </div>
        </header>

        <div className="overflow-x-auto">
          <table className="w-full text-start border-collapse">
            <thead className="bg-surface-container-low border-b border-outline-variant">
              <tr>
                {(lang === 'ar'
                  ? [
                      'المشروع',
                      'العميل',
                      'مدير المشروع',
                      'قيمة التعاقد',
                      'التكلفة الفعلية',
                      'الربح الفعلي',
                      'نسبة الإنجاز',
                      'الحالة',
                      'تاريخ التسليم',
                    ]
                  : [
                      'Project',
                      'Client',
                      'Project Manager',
                      'Contract Value',
                      'Actual Cost',
                      'Actual Profit',
                      'Completion',
                      'Status',
                      'Deadline',
                    ]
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
              {filteredProjects.map((p) => {
                const st = statusLabels[p.status];
                return (
                  <tr key={p.id} className="hover:bg-surface-container-low transition-colors">
                    <td className="px-4 py-4 font-label text-label-lg text-primary whitespace-nowrap">
                      {lang === 'ar' ? p.arName : p.enName}
                    </td>
                    <td className="px-4 py-4 font-body text-body-md text-on-surface whitespace-nowrap">
                      {lang === 'ar' ? p.arClient : p.enClient}
                    </td>
                    <td className="px-4 py-4 font-body text-body-md text-on-surface-variant whitespace-nowrap">
                      {lang === 'ar' ? p.arPm : p.enPm}
                    </td>
                    <td className="px-4 py-4 font-body text-body-md text-on-surface tabular-nums whitespace-nowrap">
                      {fmtCurrency(p.contract)}
                    </td>
                    <td className="px-4 py-4 font-body text-body-md text-on-surface tabular-nums whitespace-nowrap">
                      {fmtCurrency(p.cost)}
                    </td>
                    <td className="px-4 py-4 font-label text-label-md text-on-success-container tabular-nums whitespace-nowrap">
                      {fmtCurrency(p.profit)}
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <div className="w-16 h-2 rounded-full bg-surface-container-high overflow-hidden">
                          <div
                            className="h-full bg-accent rounded-full"
                            style={{ width: `${p.completion}%` }}
                          />
                        </div>
                        <span className="font-label text-label-md tabular-nums text-on-surface">
                          {fmtNum(p.completion)}%
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full font-label text-label-md whitespace-nowrap ${st.cls}`}
                      >
                        {lang === 'ar' ? st.ar : st.en}
                      </span>
                    </td>
                    <td className="px-4 py-4 font-body text-body-sm text-on-surface-variant tabular-nums whitespace-nowrap">
                      {fmtDate(p.deadline)}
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
