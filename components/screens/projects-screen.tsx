'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { useDyar } from '@/lib/dyar-context';
import { ProjectStatus } from '@/lib/dyar-types';

const STATUS_LABELS: Record<ProjectStatus, { ar: string; en: string; cls: string }> = {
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

const DEFAULT_PMS = [
  { ar: 'م. أحمد سليم', en: 'Eng. Ahmed Selim' },
  { ar: 'م. سارة نبيل', en: 'Eng. Sara Nabil' },
  { ar: 'م. محمود فتحي', en: 'Eng. Mahmoud Fathy' },
  { ar: 'م. عمر حسن', en: 'Eng. Omar Hassan' },
];

function joinName(name: string, location: string) {
  const title = name.trim();
  const loc = location.trim();
  return loc ? `${title} — ${loc}` : title;
}

export function ProjectsScreen({
  initialCreateOpen = false,
  onClearCreateFlag,
}: {
  initialCreateOpen?: boolean;
  onClearCreateFlag?: () => void;
}) {
  const {
    lang,
    state,
    fmtNum,
    fmtCurrency,
    fmtDate,
    setActiveModule,
    addProject,
  } = useDyar();

  const [open, setOpen] = useState(initialCreateOpen);

  useEffect(() => {
    if (initialCreateOpen) {
      setOpen(true);
    }
  }, [initialCreateOpen]);
  const [arName, setArName] = useState('');
  const [enName, setEnName] = useState('');
  const [arLocation, setArLocation] = useState('');
  const [enLocation, setEnLocation] = useState('');
  const [arClient, setArClient] = useState('');
  const [enClient, setEnClient] = useState('');
  const [pmKey, setPmKey] = useState(`${DEFAULT_PMS[0].ar}|${DEFAULT_PMS[0].en}`);
  const [customArPm, setCustomArPm] = useState('');
  const [customEnPm, setCustomEnPm] = useState('');
  const [contract, setContract] = useState('5000000');
  const [cost, setCost] = useState('3500000');
  const [profit, setProfit] = useState('');
  const [completion, setCompletion] = useState('0');
  const [status, setStatus] = useState<ProjectStatus>('onTrack');
  const [deadline, setDeadline] = useState('2027-12-31');

  const pmOptions = useMemo(() => {
    const seen = new Set<string>();
    const options = [...DEFAULT_PMS];
    state.projects.forEach((project) => {
      const key = `${project.arPm}|${project.enPm}`;
      if (!seen.has(key)) {
        seen.add(key);
        if (!options.some((item) => `${item.ar}|${item.en}` === key)) {
          options.push({ ar: project.arPm, en: project.enPm });
        }
      }
    });
    return options;
  }, [state.projects]);

  const contractVal = Number(contract) || 0;
  const costVal = Number(cost) || 0;
  const profitVal = profit.trim() === '' ? Math.max(0, contractVal - costVal) : Number(profit) || 0;

  const resetForm = () => {
    setArName('');
    setEnName('');
    setArLocation('');
    setEnLocation('');
    setArClient('');
    setEnClient('');
    setPmKey(`${DEFAULT_PMS[0].ar}|${DEFAULT_PMS[0].en}`);
    setCustomArPm('');
    setCustomEnPm('');
    setContract('5000000');
    setCost('3500000');
    setProfit('');
    setCompletion('0');
    setStatus('onTrack');
    setDeadline('2027-12-31');
  };

  const closeModal = () => {
    setOpen(false);
    onClearCreateFlag?.();
  };

  const handleCreate = (event: React.FormEvent) => {
    event.preventDefault();
    const arabicName = joinName(arName || enName, arLocation || enLocation);
    const englishName = joinName(enName || arName, enLocation || arLocation);
    if (!arabicName || !englishName || (!arClient.trim() && !enClient.trim())) {
      return;
    }
    const [dropdownAr, dropdownEn] = pmKey.split('|');
    const arPm = pmKey === 'custom' ? customArPm.trim() || customEnPm.trim() : dropdownAr;
    const enPm = pmKey === 'custom' ? customEnPm.trim() || customArPm.trim() : dropdownEn;
    addProject({
      arName: arabicName,
      enName: englishName,
      arClient: arClient.trim() || enClient.trim(),
      enClient: enClient.trim() || arClient.trim(),
      arPm,
      enPm,
      contract: contractVal,
      cost: costVal,
      profit: profitVal,
      completion: Number(completion) || 0,
      status,
      deadline,
    });
    resetForm();
    closeModal();
  };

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
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-accent text-on-accent font-label text-label-md"
          >
            <Plus className="w-4 h-4" />
            {lang === 'ar' ? 'إنشاء مشروع جديد' : 'Create New Project'}
          </button>
          <button
            type="button"
            onClick={() => setActiveModule('field')}
            className="px-4 py-2 rounded border border-outline-variant bg-surface text-primary font-label text-label-md"
          >
            {lang === 'ar' ? 'فتح تطبيق الموقع الميداني' : 'Open Mobile Site Field'}
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {state.projects.map((p) => {
          const statusMeta = STATUS_LABELS[p.status];
          return (
            <article
              key={p.id}
              className="bg-surface border border-outline-variant rounded-md p-5 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-mono-sm text-accent">{p.id}</span>
                <span className={`px-2 py-0.5 rounded font-label text-label-sm ${statusMeta.cls}`}>
                  {lang === 'ar' ? statusMeta.ar : statusMeta.en}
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
              <div className="pt-2 border-t border-outline-variant/40 grid grid-cols-2 gap-2 text-body-sm">
                <div className="flex flex-col">
                  <span className="text-on-surface-variant">
                    {lang === 'ar' ? 'قيمة التعاقد' : 'Contract'}
                  </span>
                  <span className="font-headline text-primary tabular-nums">{fmtCurrency(p.contract)}</span>
                </div>
                <div className="flex flex-col items-end">
                  <span className="text-on-surface-variant">
                    {lang === 'ar' ? 'تاريخ التسليم' : 'Deadline'}
                  </span>
                  <span className="font-label text-primary tabular-nums">{fmtDate(p.deadline)}</span>
                </div>
                <div className="flex flex-col">
                  <span className="text-on-surface-variant">{lang === 'ar' ? 'التكلفة' : 'Cost'}</span>
                  <span className="font-label text-primary tabular-nums">{fmtCurrency(p.cost)}</span>
                </div>
                <div className="flex flex-col items-end">
                  <span className="text-on-surface-variant">{lang === 'ar' ? 'الربح' : 'Profit'}</span>
                  <span className="font-label text-primary tabular-nums">{fmtCurrency(p.profit)}</span>
                </div>
              </div>
            </article>
          );
        })}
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

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary/50 p-4">
          <form
            onSubmit={handleCreate}
            className="bg-surface border border-outline-variant rounded-md max-w-2xl w-full p-6 shadow-xl flex flex-col gap-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-headline text-headline-md text-primary">
                {lang === 'ar' ? 'إنشاء مشروع جديد' : 'Create New Project'}
              </h3>
              <button type="button" onClick={closeModal} className="p-1.5 rounded hover:bg-surface-container">
                <X className="w-5 h-5 text-on-surface-variant" />
              </button>
            </div>
            <p className="font-body text-body-sm text-on-surface-variant">
              {lang === 'ar'
                ? 'يسجّل المشروع في لوحة التحكم، التقارير، المهام، الجودة، والموقع الميداني'
                : 'The project is added to dashboard, reports, tasks, QC, and the field app'}
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-on-surface">
                  {lang === 'ar' ? 'اسم المشروع (عربي)' : 'Project name (Arabic)'}
                </span>
                <input
                  required
                  value={arName}
                  onChange={(e) => setArName(e.target.value)}
                  placeholder="فيلا ميفيدا 42"
                  className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-on-surface">
                  {lang === 'ar' ? 'اسم المشروع (إنجليزي)' : 'Project name (English)'}
                </span>
                <input
                  required
                  value={enName}
                  onChange={(e) => setEnName(e.target.value)}
                  placeholder="Mivida Villa 42"
                  className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-on-surface">
                  {lang === 'ar' ? 'الموقع / الكمبوند (عربي)' : 'Location (Arabic)'}
                </span>
                <input
                  value={arLocation}
                  onChange={(e) => setArLocation(e.target.value)}
                  placeholder="التجمع الخامس"
                  className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-on-surface">
                  {lang === 'ar' ? 'الموقع (إنجليزي)' : 'Location (English)'}
                </span>
                <input
                  value={enLocation}
                  onChange={(e) => setEnLocation(e.target.value)}
                  placeholder="Fifth Settlement"
                  className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-on-surface">
                  {lang === 'ar' ? 'العميل (عربي)' : 'Client (Arabic)'}
                </span>
                <input
                  required
                  value={arClient}
                  onChange={(e) => setArClient(e.target.value)}
                  placeholder="د. طارق المصري"
                  className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-on-surface">
                  {lang === 'ar' ? 'العميل (إنجليزي)' : 'Client (English)'}
                </span>
                <input
                  required
                  value={enClient}
                  onChange={(e) => setEnClient(e.target.value)}
                  placeholder="Dr. Tarek El-Masry"
                  className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface"
                />
              </label>
            </div>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-on-surface">
                {lang === 'ar' ? 'مدير المشروع' : 'Project Manager'}
              </span>
              <select
                value={pmKey}
                onChange={(e) => setPmKey(e.target.value)}
                className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface"
              >
                {pmOptions.map((pm) => (
                  <option key={`${pm.ar}|${pm.en}`} value={`${pm.ar}|${pm.en}`}>
                    {pm.ar} / {pm.en}
                  </option>
                ))}
                <option value="custom">{lang === 'ar' ? 'مدير آخر...' : 'Other manager...'}</option>
              </select>
            </label>
            {pmKey === 'custom' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  required
                  value={customArPm}
                  onChange={(e) => setCustomArPm(e.target.value)}
                  placeholder={lang === 'ar' ? 'اسم المدير بالعربي' : 'PM name in Arabic'}
                  className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface"
                />
                <input
                  required
                  value={customEnPm}
                  onChange={(e) => setCustomEnPm(e.target.value)}
                  placeholder={lang === 'ar' ? 'اسم المدير بالإنجليزي' : 'PM name in English'}
                  className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface"
                />
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-on-surface">
                  {lang === 'ar' ? 'قيمة التعاقد (ج.م)' : 'Contract (EGP)'}
                </span>
                <input
                  type="number"
                  min={0}
                  value={contract}
                  onChange={(e) => setContract(e.target.value)}
                  className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-on-surface">
                  {lang === 'ar' ? 'التكلفة (ج.م)' : 'Cost (EGP)'}
                </span>
                <input
                  type="number"
                  min={0}
                  value={cost}
                  onChange={(e) => setCost(e.target.value)}
                  className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-on-surface">
                  {lang === 'ar' ? 'الربح (ج.م)' : 'Profit (EGP)'}
                </span>
                <input
                  type="number"
                  min={0}
                  value={profit}
                  onChange={(e) => setProfit(e.target.value)}
                  placeholder={String(profitVal)}
                  className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-on-surface">
                  {lang === 'ar' ? 'نسبة الإنجاز %' : 'Completion %'}
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={completion}
                  onChange={(e) => setCompletion(e.target.value)}
                  className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-on-surface">
                  {lang === 'ar' ? 'حالة المشروع' : 'Project status'}
                </span>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                  className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface"
                >
                  {(Object.keys(STATUS_LABELS) as ProjectStatus[]).map((key) => (
                    <option key={key} value={key}>
                      {STATUS_LABELS[key].ar} / {STATUS_LABELS[key].en}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-on-surface">
                  {lang === 'ar' ? 'تاريخ التسليم' : 'Deadline'}
                </span>
                <input
                  type="date"
                  required
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                  className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface"
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={closeModal}
                className="px-4 py-2 rounded border border-outline-variant bg-surface text-on-surface font-label text-label-md"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded bg-accent text-on-accent font-label text-label-md"
              >
                {lang === 'ar' ? 'حفظ المشروع' : 'Save Project'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
