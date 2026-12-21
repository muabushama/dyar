'use client';

import React, { useMemo, useState } from 'react';
import { Download, Home, CheckCircle2 } from 'lucide-react';
import { useDyar } from '@/lib/dyar-context';
import { moneyAdd, moneyFromInput, moneyMul, moneySub } from '@/lib/money';
import { MONTHLY_CHART_12M } from '@/lib/dyar-data';
import { DyarIcon } from '../dyar-icon';

export function ExecutiveDashboardScreen() {
  const { lang, state, fmtNum, fmtCurrency, fmtDate, decideApproval, showToast, setActiveModule, activeAccount } =
    useDyar();

  const [dateRange, setDateRange] = useState<'q4' | 'ytd' | 'month'>('q4');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [chartWindow, setChartWindow] = useState<'3m' | '6m' | '12m'>('6m');
  const [tableSearch, setTableSearch] = useState('');

  const scaleFactor = dateRange === 'month' ? 0.34 : dateRange === 'q4' ? 1 : 1.45;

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
    let totalContract = baseProjects.reduce((acc, p) => moneyAdd(acc, asMoney(p.contract)), '0');
    if (projectFilter === 'all') totalContract = moneyAdd(totalContract, '29550000');
    const actualExpenses = baseProjects.reduce((acc, p) => moneyAdd(acc, asMoney(p.cost)), '0');
    const realizedProfit = baseProjects.reduce((acc, p) => moneyAdd(acc, asMoney(p.profit)), '0');
    const collected = moneyMul(totalContract, '0.634');
    const outstanding = moneySub(totalContract, collected);
    const scale = dateRange === 'month' ? '0.25' : '1';
    const delayedCount = baseProjects.filter((p) => p.status === 'delayed').length;
    return {
      contract: moneyMul(totalContract, scale),
      collected: moneyMul(collected, scale),
      outstanding: moneyMul(outstanding, scale),
      expenses: moneyMul(actualExpenses, scale),
      profit: moneyMul(realizedProfit, scale),
      activeCount: baseProjects.length + (projectFilter === 'all' ? 7 : 0),
      delayedCount,
    };
  }, [state.projects, projectFilter, dateRange]);

  const qcStats = useMemo(() => {
    const pending = state.irs.filter((i) => i.status === 'pending').length;
    const approved = state.irs.filter((i) => i.status === 'approved' || i.status === 'comments').length;
    const rejected = state.irs.filter((i) => i.status === 'rejected').length;
    const total = 137 + state.irs.length;
    const rejRate = (((11 + rejected) / total) * 100).toFixed(1);
    return {
      total,
      pending: 12 + pending,
      approved: 106 + approved,
      rejected: 11 + rejected,
      reinspections: 8,
      rejRate,
    };
  }, [state.irs]);

  const salesStats = useMemo(() => {
    const totalLeads = state.leads.length;
    const contracted = state.leads.filter((l) => l.status === 'contracted').length;
    return {
      newLeads: 10 + totalLeads,
      scheduledVisits: 8 + state.leads.filter((l) => l.status === 'visit').length,
      completedVisits: 11,
      quotationsSent: 7 + state.leads.filter((l) => l.status === 'negotiation').length,
      contractsWon: 3 + contracted,
      pipelineValue: 38400000,
    };
  }, [state.leads]);

  const chartData = useMemo(() => {
    const sliceCount = chartWindow === '3m' ? 3 : chartWindow === '6m' ? 6 : 12;
    return MONTHLY_CHART_12M.slice(-sliceCount).map((m) => ({
      ...m,
      planned: Number((m.planned * (dateRange === 'ytd' ? 1.08 : 1)).toFixed(1)),
      actual: Number((m.actual * (dateRange === 'ytd' ? 1.06 : 1)).toFixed(1)),
    }));
  }, [chartWindow, dateRange]);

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
      val: fmtCurrency(totals.contract),
      icon: 'contract',
      tone: 'bg-accent-container text-on-accent-container',
      trend: lang === 'ar' ? '▲ +12.4% عن الربع السابق' : '▲ +12.4% vs last quarter',
      trendColor: 'text-on-success-container',
      wide: false,
    },
    {
      key: 'collected',
      label: lang === 'ar' ? 'إجمالي المتحصلات' : 'Collected Payments',
      val: fmtCurrency(totals.collected),
      icon: 'payments',
      tone: 'bg-success-container text-on-success-container',
      trend: lang === 'ar' ? '▲ +8.2% نسبة التحصيل 63%' : '▲ +8.2% (63% collected)',
      trendColor: 'text-on-success-container',
      wide: false,
    },
    {
      key: 'outstanding',
      label: lang === 'ar' ? 'مستحقات لدى العملاء' : 'Outstanding Payments',
      val: fmtCurrency(totals.outstanding),
      icon: 'pending_actions',
      tone: 'bg-warning-container text-on-warning-container',
      trend: lang === 'ar' ? '▼ -3.1% عن الشهر الماضي' : '▼ -3.1% vs last month',
      trendColor: 'text-accent',
      wide: false,
    },
    {
      key: 'expenses',
      label: lang === 'ar' ? 'المصروفات الفعلية' : 'Actual Expenses',
      val: fmtCurrency(totals.expenses),
      icon: 'receipt_long',
      tone: 'bg-info-container text-on-info-container',
      trend: lang === 'ar' ? '▲ +4.5% ضمن الميزانية' : '▲ +4.5% within budget',
      trendColor: 'text-on-success-container',
      wide: false,
    },
    {
      key: 'actProfit',
      label: lang === 'ar' ? 'الربح الفعلي المحقق' : 'Actual Realized Profit',
      val: fmtCurrency(totals.profit),
      icon: 'trending_up',
      tone: 'bg-success-container text-on-success-container',
      trend:
        lang === 'ar'
          ? 'الربح المتوقع: 34,200,000 ج.م • هامش ربح 23.8%'
          : 'Expected Profit: 34,200,000 EGP • 23.8% Margin',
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
                ? `مرحباً، ${activeAccount?.arName || 'م. محمد فوزي'} — لوحة التحكم التنفيذية`
                : `Welcome, ${activeAccount?.enName || 'Eng. Mohamed Fawzy'} — Executive Dashboard`}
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
              aria-label="Date Range"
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
                  ? `جميع المشاريع (${fmtNum(state.projects.length + 7)})`
                  : `All Projects (${state.projects.length + 7})`}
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
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-primary text-on-primary hover:bg-secondary font-label text-label-md transition-colors whitespace-nowrap"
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
            <div className="flex items-center gap-3">
              <div className="inline-flex rounded-full border border-outline-variant bg-surface-container-low p-0.5 text-label-sm font-label">
                {(['3m', '6m', '12m'] as const).map((win) => (
                  <button
                    key={win}
                    type="button"
                    onClick={() => setChartWindow(win)}
                    className={`px-2.5 py-1 rounded-full uppercase transition-colors ${
                      chartWindow === win
                        ? 'bg-accent text-on-accent'
                        : 'text-on-surface-variant hover:text-primary'
                    }`}
                  >
                    {win}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-3 text-label-md font-label">
                <span className="inline-flex items-center gap-1.5 text-on-surface">
                  <span className="w-2.5 h-2.5 rounded-full bg-primary" />
                  <span>{lang === 'ar' ? 'المخطط' : 'Planned'}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-on-surface">
                  <span className="w-2.5 h-2.5 rounded-full bg-accent" />
                  <span>{lang === 'ar' ? 'الفعلي' : 'Actual'}</span>
                </span>
              </div>
            </div>
          </header>

          {/* Bar Comparison Chart with Y-Axis */}
          <div className="w-full pt-2 flex gap-3">
            <div className="flex flex-col justify-between text-label-sm font-mono text-on-surface-variant pb-7 select-none">
              <span>20M</span>
              <span>15M</span>
              <span>10M</span>
              <span>5M</span>
              <span>0</span>
            </div>
            <div className="flex-1 min-w-0">
              <div className="w-full h-56 flex items-end justify-between gap-2 sm:gap-3 border-b border-outline-variant pb-2 px-1 sm:px-2">
                {chartData.map((item) => {
                  const maxVal = 18;
                  const hPlanned = Math.min(100, Math.round((item.planned / maxVal) * 100));
                  const hActual = Math.min(100, Math.round((item.actual / maxVal) * 100));
                  return (
                    <div
                      key={item.en}
                      className="flex-1 h-full flex items-end justify-center gap-1 sm:gap-1.5 group relative"
                    >
                      <div
                        className="w-3.5 sm:w-5 bg-primary rounded-t transition-all duration-150 group-hover:opacity-85"
                        style={{ height: `${hPlanned}%` }}
                        title={`${lang === 'ar' ? 'المخطط' : 'Planned'}: ${item.planned}M`}
                      />
                      <div
                        className="w-3.5 sm:w-5 bg-accent rounded-t transition-all duration-150 group-hover:opacity-85"
                        style={{ height: `${hActual}%` }}
                        title={`${lang === 'ar' ? 'الفعلي' : 'Actual'}: ${item.actual}M`}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="w-full flex items-center justify-between gap-2 sm:gap-3 pt-2 px-1 sm:px-2 text-label-md text-on-surface-variant">
                {chartData.map((item) => (
                  <div key={item.en} className="flex-1 text-center font-label text-label-sm sm:text-label-md truncate">
                    {lang === 'ar' ? item.ar : item.en}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* AR / AP Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-outline-variant">
            <div className="flex items-center justify-between bg-surface-container-low border border-outline-variant/40 rounded p-3 gap-2">
              <span className="font-body text-body-sm text-on-surface-variant">
                {lang === 'ar' ? 'حسابات العملاء المستحقة' : 'Accounts Receivable'}
              </span>
              <span className="font-headline text-title-md text-primary tabular-nums whitespace-nowrap">
                {fmtCurrency(Math.round(18420000 * scaleFactor))}
              </span>
            </div>
            <div className="flex items-center justify-between bg-surface-container-low border border-outline-variant/40 rounded p-3 gap-2">
              <span className="font-body text-body-sm text-on-surface-variant">
                {lang === 'ar'
                  ? 'حسابات الدفع (الموردين والمقاولين)'
                  : 'Accounts Payable'}
              </span>
              <span className="font-headline text-title-md text-on-danger-container tabular-nums whitespace-nowrap">
                {fmtCurrency(Math.round(7150000 * scaleFactor))}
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
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-info-container text-on-info-container font-label text-label-sm whitespace-nowrap">
              {lang === 'ar' ? 'متوسط الاعتماد: 4.2 ساعة' : 'Avg Approval: 4.2 hrs'}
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
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-sm tabular-nums whitespace-nowrap">
              {lang === 'ar' ? 'معدل التحويل: 26.7%' : 'Conversion Rate: 26.7%'}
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
                val: fmtNum(salesStats.completedVisits),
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
                val: fmtCurrency(salesStats.pipelineValue),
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
          <div className="flex items-center justify-between gap-4 my-auto">
            <div className="relative w-32 h-32 shrink-0 flex items-center justify-center">
              <svg viewBox="0 0 36 36" className="w-full h-full -rotate-90">
                <circle cx="18" cy="18" r="14" fill="none" stroke="#ECEEF2" strokeWidth="4.5" />
                <circle
                  cx="18"
                  cy="18"
                  r="14"
                  fill="none"
                  stroke="#C8191E"
                  strokeWidth="4.5"
                  strokeDasharray="52 100"
                  strokeLinecap="round"
                />
                <circle
                  cx="18"
                  cy="18"
                  r="14"
                  fill="none"
                  stroke="#121417"
                  strokeWidth="4.5"
                  strokeDasharray="30 100"
                  strokeDashoffset="-55"
                  strokeLinecap="round"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-headline text-title-md text-primary tabular-nums">148.5M</span>
                <span className="font-label text-label-sm text-on-surface-variant">
                  {lang === 'ar' ? 'ج.م' : 'EGP'}
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-2.5 flex-1 text-body-sm font-body">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-accent" />
                  <span>{lang === 'ar' ? 'تشطيبات سكنية' : 'Residential Finishing'}</span>
                </span>
                <span className="font-label tabular-nums">52%</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-primary" />
                  <span>{lang === 'ar' ? 'مشاريع تجارية' : 'Commercial Projects'}</span>
                </span>
                <span className="font-label tabular-nums">30%</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-surface-container-high" />
                  <span>{lang === 'ar' ? 'مكاتب إدارية' : 'Admin Offices'}</span>
                </span>
                <span className="font-label tabular-nums">18%</span>
              </div>
            </div>
          </div>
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
