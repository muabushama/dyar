'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Camera,
  CheckCircle2,
  ClipboardList,
  FileCheck2,
  Monitor,
  Package,
  Smartphone,
} from 'lucide-react';
import { useDyar } from '@/lib/dyar-context';
import { DyarLogo } from '../dyar-logo';

type FieldTab = 'ir' | 'dsr' | 'snag' | 'mr';

export function MobileFieldScreen({ initialTab = 'ir' }: { initialTab?: FieldTab }) {
  const {
    lang,
    toggleLang,
    state,
    fmtNum,
    submitFieldIR,
    submitDailyReport,
    resolveSnag,
    submitMaterialRequest,
    showToast,
  } = useDyar();

  const [tab, setTab] = useState<FieldTab>(initialTab);
  const [frameMode, setFrameMode] = useState<'mobile' | 'expanded'>('mobile');

  // Form states matching Stitch HTML defaults
  const [irWorkItem, setIrWorkItem] = useState(
    lang === 'ar'
      ? 'استلام أعمال الجبس بورد — الدور الأول'
      : 'Gypsum Board Framing — Floor 1'
  );
  const [irDrawing, setIrDrawing] = useState('DWG-ARC-104 (Rev 03 — Approved)');
  const [photoCount, setPhotoCount] = useState(3);

  const [dsrWorkers, setDsrWorkers] = useState('24');
  const [dsrWeather, setDsrWeather] = useState(lang === 'ar' ? 'مشمس 23°م' : 'Sunny 23°C');
  const [dsrActivities, setDsrActivities] = useState(
    lang === 'ar'
      ? 'استكمال تركيب شاسيهات الجبس بورد بالصالة الرئيسية وتوريد خامات البورسلين.'
      : 'Continued gypsum board framing in main hall and received porcelain tile shipment.'
  );

  const [mrMaterial, setMrMaterial] = useState(
    lang === 'ar'
      ? 'ألواح جبس بورد مقاوم للرطوبة (أخضر)'
      : 'Moisture-Resistant Gypsum Boards (Green)'
  );
  const [mrQty, setMrQty] = useState('65');
  const [selectedProjectId, setSelectedProjectId] = useState(state.projects[0]?.id || '');
  const selectedProject =
    state.projects.find((project) => project.id === selectedProjectId) || state.projects[0];

  const projectSelect = (
    <label className="flex flex-col gap-1">
      <span className="font-label text-label-md text-on-surface">
        {lang === 'ar' ? 'المشروع / الموقع' : 'Project / Site'}
      </span>
      <select
        value={selectedProject?.id || ''}
        onChange={(e) => setSelectedProjectId(e.target.value)}
        className="rounded border border-outline-variant bg-surface-subtle px-3 py-2 text-body-sm text-on-surface"
      >
        {state.projects.map((project) => (
          <option key={project.id} value={project.id}>
            {project.id} — {lang === 'ar' ? project.arName : project.enName}
          </option>
        ))}
      </select>
    </label>
  );

  const openSnagsCount = state.snags.filter((s) => s.status === 'open').length;

  return (
    <div className="flex flex-col gap-5">
      {/* Desktop Mode Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-headline text-headline-lg text-primary">
            {lang === 'ar'
              ? 'تطبيق الموقع ومراقبة الجودة الميداني'
              : 'DYAR Mobile — Site & QC Field'}
          </h1>
          <p className="font-body text-body-md text-on-surface-variant">
            {lang === 'ar'
              ? 'واجهة مهندس الموقع الميدانية: طلبات الاستلام السريعة (IR)، التقرير اليومي، الملاحظات، وطلبات الخامات — متزامنة مباشرة مع النظام'
              : 'Field engineer interface synced live with QC queue, site reports, snags, and material requests'}
          </p>
        </div>

        <div className="hidden md:inline-flex rounded border border-outline-variant bg-surface p-0.5">
          <button
            type="button"
            onClick={() => setFrameMode('mobile')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-label-md font-label transition-colors ${
              frameMode === 'mobile'
                ? 'bg-primary text-on-primary'
                : 'text-on-surface-variant hover:text-primary'
            }`}
          >
            <Smartphone className="w-4 h-4" />
            <span>{lang === 'ar' ? 'عرض الموبايل' : 'Mobile Frame'}</span>
          </button>
          <button
            type="button"
            onClick={() => setFrameMode('expanded')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-label-md font-label transition-colors ${
              frameMode === 'expanded'
                ? 'bg-primary text-on-primary'
                : 'text-on-surface-variant hover:text-primary'
            }`}
          >
            <Monitor className="w-4 h-4" />
            <span>{lang === 'ar' ? 'عرض موسع' : 'Expanded View'}</span>
          </button>
        </div>
      </div>

      {/* Mobile Field App Container */}
      <div className="flex justify-center">
        <div
          className={`w-full ${
            frameMode === 'mobile'
              ? 'max-w-[390px] rounded-xl border-2 border-primary shadow-xl overflow-hidden'
              : 'max-w-3xl rounded-md border border-outline-variant shadow-sm overflow-hidden'
          } bg-background flex flex-col`}
        >
          {/* Mobile Field Header */}
          <header className="bg-primary text-on-primary px-4 py-3.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <DyarLogo size="sm" />
              <div className="flex flex-col">
                <span className="font-headline text-title-md text-on-primary leading-tight">
                  {lang === 'ar' ? 'ديار الميداني' : 'DYAR Field'}
                </span>
                <span className="font-label text-label-sm text-accent-container opacity-90">
                  {lang === 'ar'
                    ? 'مهندس موقع • فيلا ميفيدا 42'
                    : 'Site Engineer • Mivida Villa 42'}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleLang}
                className="px-2.5 py-1 rounded bg-secondary text-on-secondary font-label text-label-sm"
              >
                {lang === 'ar' ? 'EN' : 'عربي'}
              </button>
              <button
                type="button"
                onClick={() =>
                  showToast(
                    lang === 'ar'
                      ? `لديك ${fmtNum(openSnagsCount)} ملاحظات موقع مفتوحة`
                      : `You have ${openSnagsCount} open site snags`
                  )
                }
                aria-label="Notifications"
                className="relative w-8 h-8 rounded bg-secondary text-on-secondary flex items-center justify-center"
              >
                <Bell className="w-4 h-4" />
                <span className="absolute -top-1 -end-1 w-4 h-4 rounded-full bg-danger text-on-danger text-label-sm flex items-center justify-center tabular-nums">
                  {fmtNum(openSnagsCount)}
                </span>
              </button>
            </div>
          </header>

          {/* Main Mobile Scroll Area */}
          <div className="p-4 flex flex-col gap-4">
            {/* Quick Field Actions Grid */}
            <section className="grid grid-cols-2 gap-2.5" aria-label="Field Quick Actions">
              <button
                type="button"
                onClick={() => setTab('ir')}
                className={`p-3 rounded-md flex flex-col items-start gap-1.5 text-start transition-colors ${
                  tab === 'ir'
                    ? 'bg-primary text-on-primary'
                    : 'bg-surface border border-outline-variant text-on-surface'
                }`}
              >
                <FileCheck2 className="w-5 h-5 text-accent" />
                <span className="font-label text-label-md">
                  {lang === 'ar' ? 'طلب استلام سريع (IR)' : 'Quick IR Request'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setTab('dsr')}
                className={`p-3 rounded-md flex flex-col items-start gap-1.5 text-start transition-colors ${
                  tab === 'dsr'
                    ? 'bg-primary text-on-primary'
                    : 'bg-surface border border-outline-variant text-on-surface'
                }`}
              >
                <ClipboardList
                  className={`w-5 h-5 ${tab === 'dsr' ? 'text-accent' : 'text-primary'}`}
                />
                <span className="font-label text-label-md">
                  {lang === 'ar' ? 'تقرير يومي للموقع' : 'Daily Site Report'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setTab('snag')}
                className={`p-3 rounded-md flex flex-col items-start gap-1.5 text-start transition-colors ${
                  tab === 'snag'
                    ? 'bg-primary text-on-primary'
                    : 'bg-surface border border-outline-variant text-on-surface'
                }`}
              >
                <AlertTriangle className="w-5 h-5 text-danger" />
                <span className="font-label text-label-md">
                  {lang === 'ar' ? 'قائمة الملاحظات الميدانية' : 'Snag List'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setTab('mr')}
                className={`p-3 rounded-md flex flex-col items-start gap-1.5 text-start transition-colors ${
                  tab === 'mr'
                    ? 'bg-primary text-on-primary'
                    : 'bg-surface border border-outline-variant text-on-surface'
                }`}
              >
                <Package className="w-5 h-5 text-accent" />
                <span className="font-label text-label-md">
                  {lang === 'ar' ? 'طلب خامات (MR)' : 'Material Request'}
                </span>
              </button>
            </section>

            {/* Tab Panel: Quick Inspection Request */}
            {tab === 'ir' && (
              <section className="bg-surface border border-outline-variant rounded-md p-4 flex flex-col gap-3">
                <h2 className="font-headline text-title-md text-primary">
                  {lang === 'ar'
                    ? 'إرسال طلب استلام جديد (IR)'
                    : 'Submit Quick Inspection Request'}
                </h2>
                {projectSelect}
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md text-on-surface">
                    {lang === 'ar' ? 'البند المطلوب استلامه' : 'Work Item'}
                  </span>
                  <input
                    type="text"
                    value={irWorkItem}
                    onChange={(e) => setIrWorkItem(e.target.value)}
                    className="rounded border border-outline-variant bg-surface-subtle px-3 py-2 text-body-sm text-on-surface"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md text-on-surface">
                    {lang === 'ar' ? 'اللوحة المرجعية' : 'Reference Drawing'}
                  </span>
                  <select
                    dir="ltr"
                    value={irDrawing}
                    onChange={(e) => setIrDrawing(e.target.value)}
                    className="rounded border border-outline-variant bg-surface-subtle ps-3 pe-8 py-2 text-body-sm text-on-surface text-start"
                  >
                    <option value="DWG-ARC-104 (Rev 03 — Approved)">
                      DWG-ARC-104 (Rev 03 — Approved)
                    </option>
                    <option value="DWG-ELC-202 (Rev 02 — Approved)">
                      DWG-ELC-202 (Rev 02 — Approved)
                    </option>
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setPhotoCount((c) => c + 1);
                    showToast(
                      lang === 'ar'
                        ? `تم إرفاق ${fmtNum(photoCount + 1)} صور بنجاح`
                        : `${photoCount + 1} site photos attached`
                    );
                  }}
                  className="w-full py-2.5 px-3 rounded border border-dashed border-accent bg-accent-container/40 text-on-accent-container flex items-center justify-center gap-2 font-label text-label-md"
                >
                  <Camera className="w-4.5 h-4.5" />
                  <span>
                    {lang === 'ar'
                      ? `إرفاق صور من الكاميرا (${fmtNum(photoCount)} صور)`
                      : `Attach Camera Photos (${photoCount})`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    submitFieldIR(
                      irWorkItem,
                      irDrawing,
                      selectedProject?.arName,
                      selectedProject?.enName
                    )
                  }
                  className="w-full py-2.5 rounded bg-accent text-on-accent font-label text-label-lg hover:opacity-90"
                >
                  {lang === 'ar' ? 'إرسال لمهندس الجودة' : 'Submit to QC Engineer'}
                </button>
              </section>
            )}

            {/* Tab Panel: Daily Site Report */}
            {tab === 'dsr' && (
              <section className="bg-surface border border-outline-variant rounded-md p-4 flex flex-col gap-3">
                <h2 className="font-headline text-title-md text-primary">
                  {lang === 'ar' ? 'التقرير اليومي للموقع' : 'Daily Site Report'}
                </h2>
                {projectSelect}
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-sm text-on-surface-variant">
                      {lang === 'ar' ? 'عدد العمالة' : 'Workers Count'}
                    </span>
                    <input
                      type="number"
                      value={dsrWorkers}
                      onChange={(e) => setDsrWorkers(e.target.value)}
                      className="rounded border border-outline-variant bg-surface-subtle px-3 py-1.5 text-body-sm tabular-nums"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-sm text-on-surface-variant">
                      {lang === 'ar' ? 'الطقس' : 'Weather'}
                    </span>
                    <input
                      type="text"
                      value={dsrWeather}
                      onChange={(e) => setDsrWeather(e.target.value)}
                      className="rounded border border-outline-variant bg-surface-subtle px-3 py-1.5 text-body-sm"
                    />
                  </label>
                </div>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md text-on-surface">
                    {lang === 'ar' ? 'الأعمال المنجزة اليوم' : 'Completed Activities Today'}
                  </span>
                  <textarea
                    rows={3}
                    value={dsrActivities}
                    onChange={(e) => setDsrActivities(e.target.value)}
                    className="rounded border border-outline-variant bg-surface-subtle px-3 py-2 text-body-sm"
                  />
                </label>
                <button
                  type="button"
                  onClick={() =>
                    submitDailyReport(
                      Number(dsrWorkers) || 20,
                      dsrWeather,
                      dsrActivities,
                      selectedProject?.arName,
                      selectedProject?.enName
                    )
                  }
                  className="w-full py-2.5 rounded bg-primary text-on-primary font-label text-label-lg"
                >
                  {lang === 'ar' ? 'حفظ وإرسال التقرير' : 'Save & Submit Report'}
                </button>
              </section>
            )}

            {/* Tab Panel: Snag List */}
            {tab === 'snag' && (
              <section className="flex flex-col gap-2.5">
                <h2 className="font-headline text-title-md text-primary">
                  {lang === 'ar'
                    ? `قائمة الملاحظات المفتوحة (${fmtNum(openSnagsCount)})`
                    : `Open Snag Items (${openSnagsCount})`}
                </h2>
                {state.snags.map((snag) => (
                  <div
                    key={snag.id}
                    className="bg-surface border border-outline-variant rounded-md p-3.5 flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-mono-sm text-primary">{snag.id}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full font-label text-label-sm ${
                          snag.status === 'open'
                            ? 'bg-danger-container text-on-danger-container'
                            : 'bg-success-container text-on-success-container'
                        }`}
                      >
                        {snag.status === 'open'
                          ? lang === 'ar'
                            ? 'مفتوح'
                            : 'Open'
                          : lang === 'ar'
                            ? 'تم الإصلاح'
                            : 'Resolved'}
                      </span>
                    </div>
                    <p className="font-body text-body-sm text-on-surface">
                      {lang === 'ar' ? snag.arTitle : snag.enTitle}
                    </p>
                    {snag.status === 'open' ? (
                      <button
                        type="button"
                        onClick={() => resolveSnag(snag.id)}
                        className="self-start px-3 py-1 rounded bg-success-container text-on-success-container font-label text-label-sm"
                      >
                        {lang === 'ar'
                          ? 'تأكيد الإصلاح وإعادة الاستلام'
                          : 'Mark Fixed & Request Re-inspection'}
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-label-sm text-on-success-container">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>
                          {lang === 'ar' ? 'بانتظار مراجعة الجودة' : 'Sent for QC re-inspection'}
                        </span>
                      </span>
                    )}
                  </div>
                ))}
              </section>
            )}

            {/* Tab Panel: Material Request */}
            {tab === 'mr' && (
              <section className="bg-surface border border-outline-variant rounded-md p-4 flex flex-col gap-3">
                <h2 className="font-headline text-title-md text-primary">
                  {lang === 'ar' ? 'طلب خامات موقع (MR)' : 'Site Material Request (MR)'}
                </h2>
                {projectSelect}
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md text-on-surface">
                    {lang === 'ar' ? 'الخامة المطلوبة' : 'Material'}
                  </span>
                  <input
                    type="text"
                    value={mrMaterial}
                    onChange={(e) => setMrMaterial(e.target.value)}
                    className="rounded border border-outline-variant bg-surface-subtle px-3 py-2 text-body-sm"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md text-on-surface">
                    {lang === 'ar'
                      ? 'الكمية (متاح بالمقايسة: 180 لوح)'
                      : 'Quantity (BOQ Available: 180)'}
                  </span>
                  <input
                    type="number"
                    value={mrQty}
                    onChange={(e) => setMrQty(e.target.value)}
                    className="rounded border border-outline-variant bg-surface-subtle px-3 py-2 text-body-sm tabular-nums"
                  />
                </label>
                <button
                  type="button"
                  onClick={() =>
                    submitMaterialRequest(
                      mrMaterial,
                      Number(mrQty) || 50,
                      selectedProject?.arName,
                      selectedProject?.enName
                    )
                  }
                  className="w-full py-2.5 rounded bg-accent text-on-accent font-label text-label-lg"
                >
                  {lang === 'ar' ? 'إرسال للمكتب الفني' : 'Send to Technical Office'}
                </button>
              </section>
            )}
          </div>

          {/* Mobile Bottom Navigation */}
          <nav
            className="bg-surface border-t border-outline-variant px-4 py-2.5 flex items-center justify-around mt-auto"
            aria-label="Mobile Navigation"
          >
            {(
              [
                {
                  id: 'ir' as FieldTab,
                  ar: 'الاستلامات',
                  en: 'IRs',
                  Icon: FileCheck2,
                },
                {
                  id: 'dsr' as FieldTab,
                  ar: 'التقرير',
                  en: 'Report',
                  Icon: ClipboardList,
                },
                {
                  id: 'snag' as FieldTab,
                  ar: 'الملاحظات',
                  en: 'Snags',
                  Icon: AlertTriangle,
                },
                {
                  id: 'mr' as FieldTab,
                  ar: 'الخامات',
                  en: 'Materials',
                  Icon: Package,
                },
              ] as const
            ).map((item) => {
              const Icon = item.Icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex flex-col items-center gap-0.5 transition-colors ${
                    active ? 'text-primary font-semibold' : 'text-on-surface-variant'
                  }`}
                >
                  <Icon className={`w-5 h-5 ${active ? 'text-accent' : ''}`} />
                  <span className="font-label text-label-sm">
                    {lang === 'ar' ? item.ar : item.en}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>
      </div>
    </div>
  );
}
