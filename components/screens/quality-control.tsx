'use client';

import React, { useMemo, useState } from 'react';
import { FileCheck2, Lock, LockOpen, Search } from 'lucide-react';
import { useDyar } from '@/lib/dyar-context';
import { CheckVal, IRStatus } from '@/lib/dyar-types';

export function QualityControlScreen() {
  const {
    lang,
    state,
    fmtNum,
    updateIRChecklist,
    decideIR,
    toggleIRSignedScan,
    showToast,
  } = useDyar();

  const [search, setSearch] = useState('');
  const [selectedIrId, setSelectedIrId] = useState<string>(state.irs[0]?.id || 'IR-2026-0842');
  const [showSnagBox, setShowSnagBox] = useState(false);
  const [snagReason, setSnagReason] = useState('');
  const [snagDate, setSnagDate] = useState('2026-12-12');

  const checklistLabels =
    lang === 'ar'
      ? [
          'الاستقامة الرأسية (Vertical Alignment)',
          'الاستقامة الأفقية (Horizontal Alignment)',
          'دقة المناسيب (Level Accuracy)',
          'جودة الخامات (Material Quality)',
          'مطابقة الرسومات (Drawing Compliance)',
          'جودة المصنعية (Workmanship)',
          'اشتراطات السلامة (Safety)',
        ]
      : [
          'Vertical Alignment',
          'Horizontal Alignment',
          'Level Accuracy',
          'Material Quality',
          'Drawing Compliance',
          'Workmanship',
          'Safety Requirements',
        ];

  const statusConfig: Record<IRStatus, { ar: string; en: string; cls: string }> = {
    pending: {
      ar: 'قيد الانتظار',
      en: 'Pending',
      cls: 'bg-info-container text-on-info-container',
    },
    approved: {
      ar: 'معتمد',
      en: 'Approved',
      cls: 'bg-success-container text-on-success-container',
    },
    comments: {
      ar: 'معتمد بملاحظات',
      en: 'Approved w/ Comments',
      cls: 'bg-warning-container text-on-warning-container',
    },
    rejected: {
      ar: 'مرفوض',
      en: 'Rejected',
      cls: 'bg-danger-container text-on-danger-container',
    },
  };

  const filteredIrs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.irs.filter(
      (ir) =>
        !q ||
        ir.id.toLowerCase().includes(q) ||
        ir.arProj.toLowerCase().includes(q) ||
        ir.enProj.toLowerCase().includes(q) ||
        ir.arItem.toLowerCase().includes(q) ||
        ir.enItem.toLowerCase().includes(q)
    );
  }, [state.irs, search]);

  const activeIr = state.irs.find((i) => i.id === selectedIrId) || state.irs[0];

  const kpis = [
    {
      label: lang === 'ar' ? 'إجمالي الطلبات' : 'Total IRs',
      val: fmtNum(137 + state.irs.length),
    },
    {
      label: lang === 'ar' ? 'قيد الانتظار' : 'Pending',
      val: fmtNum(12 + state.irs.filter((i) => i.status === 'pending').length),
    },
    {
      label: lang === 'ar' ? 'معتمد' : 'Approved',
      val: fmtNum(107 + state.irs.filter((i) => i.status === 'approved').length),
    },
    {
      label: lang === 'ar' ? 'معتمد بملاحظات' : 'With Comments',
      val: fmtNum(11 + state.irs.filter((i) => i.status === 'comments').length),
    },
    {
      label: lang === 'ar' ? 'مرفوض' : 'Rejected',
      val: fmtNum(7 + state.irs.filter((i) => i.status === 'rejected').length),
    },
    {
      label: lang === 'ar' ? 'إعادة استلام' : 'Re-inspections',
      val: fmtNum(8),
    },
  ];

  const handleDecision = (decision: IRStatus) => {
    if (!activeIr) return;
    if (decision === 'rejected') {
      setShowSnagBox(true);
      if (!snagReason.trim()) {
        showToast(
          lang === 'ar'
            ? 'يرجى إدخال سبب الرفض والملاحظات قبل الرفض'
            : 'Please enter rejection reason & snag items first'
        );
        return;
      }
    }
    decideIR(activeIr.id, decision, snagReason.trim(), snagDate);
    if (decision !== 'rejected') {
      setShowSnagBox(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Title & QC Payment Lock Alert */}
      <section className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="font-headline text-headline-lg text-primary">
            {lang === 'ar'
              ? 'مراقبة الجودة وطلبات الاستلام (QC & IR)'
              : 'Quality Control & Inspection Requests (QC & IR)'}
          </h1>
          <p className="font-body text-body-md text-on-surface-variant">
            {lang === 'ar'
              ? 'فحص البنود الفنية، قوائم الملاحظات (Snag List)، وأرشيف طلبات الاستلام المعتمدة'
              : 'Technical checklists, snag lists, re-inspections, and signed IR archive'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-outline absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                lang === 'ar'
                  ? 'ابحث برقم طلب الاستلام (IR)، المشروع، أو البند...'
                  : 'Search by IR number, project, or work item...'
              }
              className="rounded border border-outline-variant bg-surface ps-9 pe-3 py-2 text-body-sm text-on-surface placeholder:text-outline focus:border-accent focus:outline-none w-64"
            />
          </div>

          <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md bg-warning-container text-on-warning-container border border-warning/30 font-label text-label-md">
            <Lock className="w-4 h-4 shrink-0" />
            <span>
              {lang === 'ar'
                ? 'قفل الصرف: لا يُصرف أي مستخلص مقاول إلا بعد اعتماد طلب الاستلام وإرفاق النسخة الموقعة'
                : 'QC Payment Lock: Contractor settlements stay locked until IR is Approved with signed scan'}
            </span>
          </div>
        </div>
      </section>

      {/* QC Metrics Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {kpis.map((k) => (
          <article
            key={k.label}
            className="bg-surface border border-outline-variant rounded-md p-3.5 flex flex-col gap-1"
          >
            <span className="font-label text-label-md text-on-surface-variant">{k.label}</span>
            <span className="font-headline text-title-lg text-primary tabular-nums">{k.val}</span>
          </article>
        ))}
      </section>

      {/* Split Workspace: IR Queue (7 cols) + Technical Checklist & Decision Panel (5 cols) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Queue Table */}
        <div className="lg:col-span-7 bg-surface border border-outline-variant rounded-md overflow-hidden">
          <header className="p-4 border-b border-outline-variant flex items-center justify-between">
            <h2 className="font-headline text-title-lg text-primary">
              {lang === 'ar' ? 'قائمة انتظار طلبات الاستلام (IR Queue)' : 'Inspection Request Queue'}
            </h2>
            <span className="px-2.5 py-0.5 rounded-full bg-info-container text-on-info-container font-label text-label-md tabular-nums">
              {fmtNum(filteredIrs.length)}
            </span>
          </header>

          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse">
              <thead className="bg-surface-container-low border-b border-outline-variant">
                <tr>
                  {(lang === 'ar'
                    ? ['رقم الطلب', 'المشروع والمهندس', 'البند / الموقع', 'الحالة']
                    : ['IR Number', 'Project & Engineer', 'Work Item', 'Status']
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
                {filteredIrs.map((ir) => {
                  const st = statusConfig[ir.status];
                  const isSelected = activeIr?.id === ir.id;
                  return (
                    <tr
                      key={ir.id}
                      onClick={() => {
                        setSelectedIrId(ir.id);
                        setShowSnagBox(ir.status === 'rejected');
                        setSnagReason(ir.snagReason || '');
                      }}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-accent-container/40' : 'hover:bg-surface-container-low'
                      }`}
                    >
                      <td className="px-4 py-4 font-mono text-mono-sm text-primary whitespace-nowrap">
                        {ir.id}
                      </td>
                      <td className="px-4 py-4">
                        <div className="font-label text-label-md text-on-surface">
                          {lang === 'ar' ? ir.arProj : ir.enProj}
                        </div>
                        <div className="font-body text-body-sm text-on-surface-variant">
                          {lang === 'ar' ? ir.arEng : ir.enEng}
                        </div>
                      </td>
                      <td className="px-4 py-4 font-body text-body-sm text-on-surface-variant">
                        {lang === 'ar' ? ir.arItem : ir.enItem}
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full font-label text-label-sm whitespace-nowrap ${st.cls}`}
                        >
                          {lang === 'ar' ? st.ar : st.en}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Active IR Inspection Checklist & Decision Panel */}
        {activeIr && (
          <article className="lg:col-span-5 bg-surface border border-outline-variant rounded-md p-card-pad flex flex-col gap-4">
            <header className="flex items-start justify-between gap-2 pb-3 border-b border-outline-variant">
              <div>
                <span className="font-mono text-mono-sm text-on-accent-container">
                  {activeIr.id}
                </span>
                <h2 className="font-headline text-title-lg text-primary">
                  {lang === 'ar' ? activeIr.arItem : activeIr.enItem}
                </h2>
                <p className="font-body text-body-sm text-on-surface-variant">
                  {`${lang === 'ar' ? activeIr.arProj : activeIr.enProj} • ${
                    lang === 'ar' ? activeIr.arEng : activeIr.enEng
                  }`}
                </p>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full font-label text-label-md whitespace-nowrap ${
                  statusConfig[activeIr.status].cls
                }`}
              >
                {lang === 'ar'
                  ? statusConfig[activeIr.status].ar
                  : statusConfig[activeIr.status].en}
              </span>
            </header>

            {/* Technical Checklist */}
            <div className="flex flex-col gap-2">
              <h3 className="font-label text-label-lg text-primary">
                {lang === 'ar'
                  ? 'قائمة الفحص الفني (Technical Checklist)'
                  : 'Technical Checklist'}
              </h3>
              <div className="flex flex-col gap-2">
                {checklistLabels.map((label, idx) => {
                  const val = activeIr.checklist[idx] || 'pass';
                  return (
                    <div
                      key={label}
                      className="flex flex-col gap-2 p-3 rounded bg-surface-container-low border border-outline-variant"
                    >
                      <span className="font-label text-label-md text-on-surface">{label}</span>
                      <div className="inline-flex self-start rounded border border-outline-variant bg-surface overflow-hidden shrink-0">
                        {(
                          [
                            {
                              k: 'pass' as CheckVal,
                              label: lang === 'ar' ? 'مطابق' : 'Pass',
                              activeCls: 'bg-success-container text-on-success-container',
                            },
                            {
                              k: 'fail' as CheckVal,
                              label: lang === 'ar' ? 'مرفوض' : 'Fail',
                              activeCls: 'bg-danger-container text-on-danger-container',
                            },
                            {
                              k: 'na' as CheckVal,
                              label: lang === 'ar' ? 'غير منطبق' : 'N/A',
                              activeCls: 'bg-surface-container text-on-surface',
                            },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.k}
                            type="button"
                            onClick={() => {
                              updateIRChecklist(activeIr.id, idx, opt.k);
                              if (opt.k === 'fail') setShowSnagBox(true);
                            }}
                            className={`px-3 py-1 text-label-sm font-label whitespace-nowrap transition-colors ${
                              val === opt.k ? opt.activeCls : 'text-on-surface-variant'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Rejection / Snag Section */}
            {showSnagBox && (
              <div className="bg-danger-container/50 border border-danger/30 rounded p-3 flex flex-col gap-2.5">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md text-on-danger-container">
                    {lang === 'ar'
                      ? 'سبب الرفض والملاحظات (Snag Items) *'
                      : 'Rejection Reason & Snag Items *'}
                  </span>
                  <textarea
                    rows={2}
                    value={snagReason}
                    onChange={(e) => setSnagReason(e.target.value)}
                    placeholder="..."
                    className="rounded border border-outline-variant bg-surface px-3 py-1.5 text-body-sm text-on-surface"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md text-on-danger-container">
                    {lang === 'ar' ? 'تاريخ إعادة الاستلام *' : 'Re-inspection Date *'}
                  </span>
                  <input
                    type="date"
                    value={snagDate}
                    onChange={(e) => setSnagDate(e.target.value)}
                    className="rounded border border-outline-variant bg-surface px-3 py-1.5 text-body-sm text-on-surface"
                  />
                </label>
              </div>
            )}

            {/* Signed Scan Attachment Toggle + QC Payment Lock Status */}
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => toggleIRSignedScan(activeIr.id)}
                className="w-full py-2 px-3 rounded border border-outline-variant bg-surface-container-low hover:bg-surface-container flex items-center justify-between text-label-md font-label text-primary transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <FileCheck2 className="w-4 h-4 text-accent" />
                  <span>
                    {lang === 'ar' ? 'نسخة المسح الضوئي الموقعة (IR Scan)' : 'Signed IR Scan Attachment'}
                  </span>
                </span>
                <span
                  className={
                    activeIr.signedScan ? 'text-on-success-container' : 'text-on-surface-variant'
                  }
                >
                  {activeIr.signedScan
                    ? lang === 'ar'
                      ? 'مرفق ✓'
                      : 'Attached ✓'
                    : lang === 'ar'
                      ? 'إرفاق النسخة'
                      : 'Attach Scan'}
                </span>
              </button>

              {activeIr.status === 'approved' && activeIr.signedScan ? (
                <div className="rounded p-3 border border-success/30 bg-success-container/50 text-on-success-container flex items-center gap-2.5 font-label text-label-md">
                  <LockOpen className="w-4.5 h-4.5 shrink-0" />
                  <span>
                    {lang === 'ar'
                      ? 'صرف المقاول متاح: الطلب معتمد ومرفق به المسح الضوئي الموقع.'
                      : 'Contractor payment eligible: IR Approved & signed scan attached.'}
                  </span>
                </div>
              ) : (
                <div className="rounded p-3 border border-danger/30 bg-danger-container/50 text-on-danger-container flex items-center gap-2.5 font-label text-label-md">
                  <Lock className="w-4.5 h-4.5 shrink-0" />
                  <span>
                    {lang === 'ar'
                      ? 'صرف المقاول مقفل: يتطلب اعتماد الطلب وإرفاق نموذج IR الموقع.'
                      : 'Contractor payment LOCKED: Requires Approved IR & signed scan attachment.'}
                  </span>
                </div>
              )}
            </div>

            {/* Decision Actions */}
            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-outline-variant">
              <button
                type="button"
                onClick={() => handleDecision('approved')}
                className="py-2 px-2 rounded bg-success-container text-on-success-container font-label text-label-md hover:opacity-90"
              >
                {lang === 'ar' ? 'معتمد' : 'Approved'}
              </button>
              <button
                type="button"
                onClick={() => handleDecision('comments')}
                className="py-2 px-2 rounded bg-warning-container text-on-warning-container font-label text-label-md hover:opacity-90"
              >
                {lang === 'ar' ? 'معتمد بملاحظات' : 'With Comments'}
              </button>
              <button
                type="button"
                onClick={() => handleDecision('rejected')}
                className="py-2 px-2 rounded bg-danger-container text-on-danger-container font-label text-label-md hover:opacity-90"
              >
                {lang === 'ar' ? 'مرفوض' : 'Rejected'}
              </button>
            </div>
          </article>
        )}
      </section>
    </div>
  );
}
