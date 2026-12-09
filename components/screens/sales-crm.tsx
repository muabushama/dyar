'use client';

import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { BadgeCheck, Calendar, Plus, Search, Send, UserPlus, X } from 'lucide-react';
import { useDyar } from '@/lib/dyar-context';
import { LeadStatus } from '@/lib/dyar-types';

const STAGES: LeadStatus[] = ['new', 'visit', 'drawings', 'negotiation', 'contracted'];

export function SalesCrmScreen({
  initialNewLeadModal = false,
  onClearModalFlag,
}: {
  initialNewLeadModal?: boolean;
  onClearModalFlag?: () => void;
}) {
  const {
    lang,
    state,
    fmtNum,
    addLead,
    sendDrawingRequest,
    addLeadFollowUp,
    convertLeadToProject,
  } = useDyar();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | LeadStatus>('all');
  const [viewMode, setViewMode] = useState<'table' | 'pipeline'>('table');
  const [activeLeadId, setActiveLeadId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<'overview' | 'followups'>('overview');
  const [selectedDrawings, setSelectedDrawings] = useState<string[]>([
    'Architectural 2D',
    '3D Interior Design',
  ]);
  const [followUpNote, setFollowUpNote] = useState('');
  const [convertModalOpen, setConvertModalOpen] = useState(false);
  const [selectedPm, setSelectedPm] = useState('ahmed');

  const [newLeadOpen, setNewLeadOpen] = useState(initialNewLeadModal);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newLoc, setNewLoc] = useState('');
  const [newArea, setNewArea] = useState('350');
  const [newFinish, setNewFinish] = useState('الترا سوبر لوكس');

  const statusLabels: Record<LeadStatus, { ar: string; en: string; cls: string }> = {
    new: {
      ar: 'عميل جديد',
      en: 'New Lead',
      cls: 'bg-info-container text-on-info-container',
    },
    visit: {
      ar: 'معاينة مجدولة',
      en: 'Visit Scheduled',
      cls: 'bg-warning-container text-on-warning-container',
    },
    drawings: {
      ar: 'تجهيز الرسومات',
      en: 'Drawings Prep',
      cls: 'bg-accent-container text-on-accent-container',
    },
    negotiation: {
      ar: 'تفاوض',
      en: 'Negotiation',
      cls: 'bg-warning-container text-on-warning-container',
    },
    contracted: {
      ar: 'تم التعاقد',
      en: 'Contracted',
      cls: 'bg-success-container text-on-success-container',
    },
  };

  const drawingTypeOptions = [
    { key: 'Architectural 2D', ar: 'معماري 2D', en: 'Architectural 2D' },
    { key: '3D Interior Design', ar: 'تصميم داخلي 3D', en: '3D Interior Design' },
    { key: 'Shop Drawings', ar: 'رسومات تنفيذية', en: 'Shop Drawings' },
    { key: 'Electrical Drawings', ar: 'رسومات كهرباء', en: 'Electrical Drawings' },
    { key: 'Plumbing Drawings', ar: 'رسومات سباكة', en: 'Plumbing Drawings' },
  ];

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.leads.filter((l) => {
      const matchQ =
        !q ||
        l.arName.toLowerCase().includes(q) ||
        l.enName.toLowerCase().includes(q) ||
        l.arLoc.toLowerCase().includes(q) ||
        l.enLoc.toLowerCase().includes(q) ||
        l.phone.includes(q);
      const matchS = statusFilter === 'all' || l.status === statusFilter;
      return matchQ && matchS;
    });
  }, [state.leads, search, statusFilter]);

  const activeLead = state.leads.find((l) => l.id === activeLeadId) || null;

  const kpis = [
    {
      label: lang === 'ar' ? 'عملاء جدد' : 'New Leads',
      val: fmtNum(10 + state.leads.length),
    },
    {
      label: lang === 'ar' ? 'معاينات مجدولة' : 'Scheduled Visits',
      val: fmtNum(8 + state.leads.filter((l) => l.status === 'visit').length),
    },
    {
      label: lang === 'ar' ? 'معاينات مكتملة' : 'Completed Visits',
      val: fmtNum(11),
    },
    {
      label: lang === 'ar' ? 'عروض أسعار' : 'Quotations Sent',
      val: fmtNum(7 + state.leads.filter((l) => l.status === 'negotiation').length),
    },
    {
      label: lang === 'ar' ? 'عقود مبرمة' : 'Contracts Won',
      val: fmtNum(3 + state.leads.filter((l) => l.status === 'contracted').length),
    },
    {
      label: lang === 'ar' ? 'معدل التحويل' : 'Conversion Rate',
      val: '26.7%',
    },
  ];

  const handleToggleDrawing = (key: string) => {
    setSelectedDrawings((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleCreateLead = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    addLead({
      arName: newName.trim(),
      enName: newName.trim(),
      phone: newPhone.trim() || '+20 100 555 0192',
      arLoc: newLoc.trim() || 'التجمع الخامس — القاهرة الجديدة',
      enLoc: newLoc.trim() || 'Fifth Settlement — New Cairo',
      area: Number(newArea) || 320,
      arFinish: newFinish,
      enFinish: newFinish === 'الترا سوبر لوكس' ? 'Ultra Super Lux' : 'Modern Finishing',
      arEmp: 'نور الهدى',
      enEmp: 'Nour El-Hoda',
      status: 'new',
      followUp: '2026-12-13',
    });
    setNewName('');
    setNewPhone('');
    setNewLoc('');
    setNewLeadOpen(false);
    onClearModalFlag?.();
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Page Header & Controls */}
      <section className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="font-headline text-headline-lg text-primary">
            {lang === 'ar' ? 'إدارة المبيعات والعملاء (CRM)' : 'Sales & CRM Pipeline'}
          </h1>
          <p className="font-body text-body-md text-on-surface-variant">
            {lang === 'ar'
              ? 'متابعة العملاء المحتملين، طلبات الرسومات الهندسية، وتحويل العقود إلى مشاريع'
              : 'Track leads, send technical drawing requests, and convert contracts into active projects'}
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
                  ? 'ابحث باسم العميل، الكمبوند، أو الهاتف...'
                  : 'Search by client, compound, or phone...'
              }
              className="rounded border border-outline-variant bg-surface ps-9 pe-3 py-2 text-body-sm text-on-surface placeholder:text-outline focus:border-accent focus:outline-none"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | LeadStatus)}
            aria-label="Filter by Status"
            className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-sm text-on-surface focus:border-accent focus:outline-none"
          >
            <option value="all">{lang === 'ar' ? 'جميع المراحل' : 'All Stages'}</option>
            {STAGES.map((st) => (
              <option key={st} value={st}>
                {lang === 'ar' ? statusLabels[st].ar : statusLabels[st].en}
              </option>
            ))}
          </select>

          <div className="inline-flex rounded border border-outline-variant bg-surface p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`px-3 py-1.5 rounded text-label-md font-label transition-colors ${
                viewMode === 'table'
                  ? 'bg-primary text-on-primary'
                  : 'text-on-surface-variant hover:text-primary'
              }`}
            >
              {lang === 'ar' ? 'جدول' : 'Table'}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('pipeline')}
              className={`px-3 py-1.5 rounded text-label-md font-label transition-colors ${
                viewMode === 'pipeline'
                  ? 'bg-primary text-on-primary'
                  : 'text-on-surface-variant hover:text-primary'
              }`}
            >
              {lang === 'ar' ? 'مراحل البيع' : 'Pipeline'}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setNewLeadOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-accent text-on-accent font-label text-label-md hover:opacity-90 whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" />
            <span>{lang === 'ar' ? 'عميل محتمل جديد' : 'New Lead'}</span>
          </button>
        </div>
      </section>

      {/* Sales KPI Strip */}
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

      {/* Table View */}
      {viewMode === 'table' ? (
        <section className="bg-surface border border-outline-variant rounded-md overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse">
              <thead className="bg-surface-container-low border-b border-outline-variant">
                <tr>
                  {(lang === 'ar'
                    ? ['الكود', 'العميل', 'الموقع والتشطيب', 'المساحة (م²)', 'المسؤول', 'الحالة', 'إجراء']
                    : ['Lead ID', 'Client', 'Location & Finishing', 'Area (m²)', 'Owner', 'Status', 'Action']
                  ).map((c) => (
                    <th
                      key={c}
                      scope="col"
                      className="px-4 py-3 text-start font-label text-label-md text-on-surface-variant whitespace-nowrap"
                    >
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {filteredLeads.map((l) => {
                  const st = statusLabels[l.status];
                  return (
                    <tr key={l.id} className="hover:bg-surface-container-low transition-colors">
                      <td className="px-4 py-4 font-mono text-mono-sm text-primary whitespace-nowrap">
                        {l.id}
                      </td>
                      <td className="px-4 py-4 font-label text-label-lg text-on-surface whitespace-nowrap">
                        {lang === 'ar' ? l.arName : l.enName}
                      </td>
                      <td className="px-4 py-4">
                        <div className="font-body text-body-md text-on-surface">
                          {lang === 'ar' ? l.arLoc : l.enLoc}
                        </div>
                        <div className="font-body text-body-sm text-on-surface-variant">
                          {lang === 'ar' ? l.arFinish : l.enFinish}
                        </div>
                      </td>
                      <td className="px-4 py-4 font-body text-body-md text-on-surface tabular-nums whitespace-nowrap">
                        {fmtNum(l.area)}
                      </td>
                      <td className="px-4 py-4 font-body text-body-md text-on-surface-variant whitespace-nowrap">
                        {lang === 'ar' ? l.arEmp : l.enEmp}
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full font-label text-label-md whitespace-nowrap ${st.cls}`}
                        >
                          {lang === 'ar' ? st.ar : st.en}
                        </span>
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveLeadId(l.id);
                            setDrawerTab('overview');
                          }}
                          className="px-3 py-1.5 rounded border border-outline-variant bg-surface text-primary hover:bg-surface-container font-label text-label-md whitespace-nowrap"
                        >
                          {lang === 'ar' ? 'عرض التفاصيل' : 'View Details'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        /* Pipeline Kanban View */
        <section className="grid grid-cols-1 md:grid-cols-5 gap-4 items-start">
          {STAGES.map((st) => {
            const items = filteredLeads.filter((l) => l.status === st);
            return (
              <div
                key={st}
                className="bg-surface-container-low border border-outline-variant rounded-md p-3 flex flex-col gap-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-label text-label-lg text-primary">
                    {lang === 'ar' ? statusLabels[st].ar : statusLabels[st].en}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-surface border border-outline-variant font-label text-label-sm text-on-surface-variant tabular-nums">
                    {fmtNum(items.length)}
                  </span>
                </div>
                {items.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => {
                      setActiveLeadId(l.id);
                      setDrawerTab('overview');
                    }}
                    className="bg-surface border border-outline-variant rounded p-3 hover:border-accent cursor-pointer flex flex-col gap-1.5 text-start transition-colors"
                  >
                    <span className="font-mono text-mono-sm text-accent">{l.id}</span>
                    <h4 className="font-label text-label-lg text-primary">
                      {lang === 'ar' ? l.arName : l.enName}
                    </h4>
                    <p className="font-body text-body-sm text-on-surface-variant">
                      {lang === 'ar' ? l.arLoc : l.enLoc}
                    </p>
                    <span className="font-label text-label-sm text-on-surface tabular-nums">
                      {fmtNum(l.area)} m²
                    </span>
                  </button>
                ))}
              </div>
            );
          })}
        </section>
      )}

      {/* Lead / Client Detail Drawer */}
      <AnimatePresence>
        {activeLead && (
          <div className="fixed inset-0 z-40 flex justify-end bg-primary/40">
            <motion.div
              initial={{ opacity: 0, x: lang === 'ar' ? -40 : 40 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: lang === 'ar' ? -40 : 40 }}
              transition={{ duration: 0.18 }}
              className="w-full max-w-xl bg-surface min-h-screen shadow-xl border-s border-outline-variant flex flex-col"
            >
              <header className="p-5 border-b border-outline-variant flex items-center justify-between gap-3">
                <div>
                  <span className="font-mono text-mono-sm text-accent">{activeLead.id}</span>
                  <h2 className="font-headline text-headline-md text-primary">
                    {lang === 'ar' ? activeLead.arName : activeLead.enName}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveLeadId(null)}
                  aria-label="Close"
                  className="w-9 h-9 rounded border border-outline-variant flex items-center justify-center text-on-surface-variant hover:bg-surface-container"
                >
                  <X className="w-5 h-5" />
                </button>
              </header>

              {/* Drawer Tabs */}
              <div className="px-5 border-b border-outline-variant flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => setDrawerTab('overview')}
                  className={`py-3 border-b-2 font-label text-label-lg transition-colors ${
                    drawerTab === 'overview'
                      ? 'border-accent text-primary'
                      : 'border-transparent text-on-surface-variant hover:text-primary'
                  }`}
                >
                  {lang === 'ar' ? 'نظرة عامة وطلب رسومات' : 'Overview & Drawing Request'}
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerTab('followups')}
                  className={`py-3 border-b-2 font-label text-label-lg transition-colors ${
                    drawerTab === 'followups'
                      ? 'border-accent text-primary'
                      : 'border-transparent text-on-surface-variant hover:text-primary'
                  }`}
                >
                  {lang === 'ar' ? 'المتابعات والمواعيد' : 'Follow-ups & Appointments'}
                </button>
              </div>

              <div className="p-5 flex-1 overflow-y-auto flex flex-col gap-5">
                {drawerTab === 'overview' ? (
                  <>
                    <div className="grid grid-cols-2 gap-3 bg-surface-container-low rounded p-4">
                      <div>
                        <span className="font-label text-label-sm text-on-surface-variant block">
                          {lang === 'ar' ? 'الهاتف' : 'Phone'}
                        </span>
                        <span className="font-mono text-mono-sm text-on-surface" dir="ltr">
                          {activeLead.phone}
                        </span>
                      </div>
                      <div>
                        <span className="font-label text-label-sm text-on-surface-variant block">
                          {lang === 'ar' ? 'الموقع' : 'Location'}
                        </span>
                        <span className="font-body text-body-md text-on-surface">
                          {lang === 'ar' ? activeLead.arLoc : activeLead.enLoc}
                        </span>
                      </div>
                      <div>
                        <span className="font-label text-label-sm text-on-surface-variant block">
                          {lang === 'ar' ? 'المساحة' : 'Unit Area'}
                        </span>
                        <span className="font-body text-body-md text-on-surface tabular-nums">
                          {fmtNum(activeLead.area)} m²
                        </span>
                      </div>
                      <div>
                        <span className="font-label text-label-sm text-on-surface-variant block">
                          {lang === 'ar' ? 'نوع التشطيب' : 'Finishing Type'}
                        </span>
                        <span className="font-body text-body-md text-on-surface">
                          {lang === 'ar' ? activeLead.arFinish : activeLead.enFinish}
                        </span>
                      </div>
                    </div>

                    {/* Drawing Requirements Sender */}
                    <div className="border border-outline-variant rounded-md p-4 flex flex-col gap-3">
                      <h3 className="font-headline text-title-md text-primary">
                        {lang === 'ar'
                          ? 'إرسال طلب رسومات إلى المكتب الفني'
                          : 'Send Drawing Request to Technical Office'}
                      </h3>
                      <div className="grid grid-cols-2 gap-2">
                        {drawingTypeOptions.map((dt) => (
                          <label
                            key={dt.key}
                            className="flex items-center gap-2 p-2 rounded border border-outline-variant bg-surface-container-low cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={selectedDrawings.includes(dt.key)}
                              onChange={() => handleToggleDrawing(dt.key)}
                              className="rounded border-outline text-accent focus:ring-accent"
                            />
                            <span className="font-body text-body-sm text-on-surface">
                              {lang === 'ar' ? dt.ar : dt.en}
                            </span>
                          </label>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => sendDrawingRequest(activeLead.id, selectedDrawings)}
                        className="mt-1 inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-secondary text-on-secondary font-label text-label-md hover:bg-primary transition-colors"
                      >
                        <Send className="w-4 h-4" />
                        <span>
                          {lang === 'ar' ? 'إرسال للمكتب الفني' : 'Send to Technical Office'}
                        </span>
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="flex flex-col gap-4">
                    <div className="flex items-center justify-between bg-surface-container-low border border-outline-variant rounded p-3">
                      <div className="flex items-center gap-2">
                        <Calendar className="w-4 h-4 text-accent" />
                        <span className="font-label text-label-md text-on-surface">
                          {lang === 'ar' ? 'موعد المتابعة القادم:' : 'Next Follow-up:'}
                        </span>
                      </div>
                      <span className="font-mono text-mono-sm text-primary tabular-nums">
                        {activeLead.followUp}
                      </span>
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={followUpNote}
                        onChange={(e) => setFollowUpNote(e.target.value)}
                        placeholder={
                          lang === 'ar'
                            ? 'أضف ملخص مكالمة أو موعد معاينة...'
                            : 'Add call summary or site visit note...'
                        }
                        className="flex-1 rounded border border-outline-variant bg-surface-subtle px-3 py-2 text-body-sm text-on-surface"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          addLeadFollowUp(activeLead.id, followUpNote);
                          setFollowUpNote('');
                        }}
                        className="px-3.5 py-2 rounded bg-primary text-on-primary font-label text-label-md inline-flex items-center gap-1"
                      >
                        <Plus className="w-4 h-4" />
                        <span>{lang === 'ar' ? 'تسجيل' : 'Log'}</span>
                      </button>
                    </div>

                    <div className="flex flex-col gap-2.5">
                      {(activeLead.followUps || []).length === 0 ? (
                        <p className="text-body-sm text-on-surface-variant py-6 text-center">
                          {lang === 'ar'
                            ? 'لا توجد متابعات مسجلة بعد'
                            : 'No follow-up notes logged yet'}
                        </p>
                      ) : (
                        activeLead.followUps?.map((fu) => (
                          <div
                            key={fu.id}
                            className="p-3 rounded border border-outline-variant bg-surface-container-low flex flex-col gap-1"
                          >
                            <div className="flex items-center justify-between text-label-sm text-on-surface-variant">
                              <span>{lang === 'ar' ? fu.byAr : fu.byEn}</span>
                              <span className="font-mono">{fu.date}</span>
                            </div>
                            <p className="font-body text-body-sm text-on-surface">
                              {lang === 'ar' ? fu.arNote : fu.enNote}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              <footer className="p-5 border-t border-outline-variant flex items-center justify-between gap-3 bg-surface-container-low">
                <button
                  type="button"
                  disabled={activeLead.status === 'contracted'}
                  onClick={() => setConvertModalOpen(true)}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-success-container text-on-success-container font-label text-label-lg hover:opacity-90 disabled:opacity-50"
                >
                  <BadgeCheck className="w-4.5 h-4.5" />
                  <span>
                    {activeLead.status === 'contracted'
                      ? lang === 'ar'
                        ? 'تم التحويل إلى مشروع بالفعل'
                        : 'Already Converted to Project'
                      : lang === 'ar'
                        ? 'تحويل إلى عقد ومشروع'
                        : 'Convert to Contract & Project'}
                  </span>
                </button>
              </footer>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Contract Conversion Modal */}
      {convertModalOpen && activeLead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary/50 p-4">
          <div className="bg-surface border border-outline-variant rounded-md max-w-md w-full p-6 shadow-xl flex flex-col gap-4">
            <h3 className="font-headline text-headline-md text-primary">
              {lang === 'ar'
                ? 'تأكيد التعاقد وإنشاء مشروع جديد'
                : 'Confirm Contract & Create Project'}
            </h3>
            <p className="font-body text-body-md text-on-surface-variant">
              {lang === 'ar'
                ? `سيتم تحويل "${activeLead.arName}" (${activeLead.arLoc}) إلى مشروع نشط في وحدة المشاريع.`
                : `Convert "${activeLead.enName}" (${activeLead.enLoc}) into an active project in the Projects module.`}
            </p>
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-md text-on-surface">
                {lang === 'ar' ? 'تعيين مدير المشروع' : 'Assign Project Manager'}
              </span>
              <select
                value={selectedPm}
                onChange={(e) => setSelectedPm(e.target.value)}
                className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface"
              >
                <option value="ahmed">م. أحمد سليم / Eng. Ahmed Selim</option>
                <option value="sara">م. سارة نبيل / Eng. Sara Nabil</option>
                <option value="mahmoud">م. محمود فتحي / Eng. Mahmoud Fathy</option>
              </select>
            </label>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConvertModalOpen(false)}
                className="px-4 py-2 rounded border border-outline-variant bg-surface text-on-surface font-label text-label-md"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => {
                  convertLeadToProject(activeLead.id, selectedPm);
                  setConvertModalOpen(false);
                  setActiveLeadId(null);
                }}
                className="px-4 py-2 rounded bg-primary text-on-primary font-label text-label-md"
              >
                {lang === 'ar' ? 'تأكيد وإنشاء المشروع' : 'Confirm & Create Project'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Lead Modal */}
      {newLeadOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary/50 p-4">
          <form
            onSubmit={handleCreateLead}
            className="bg-surface border border-outline-variant rounded-md max-w-md w-full p-6 shadow-xl flex flex-col gap-4"
          >
            <h3 className="font-headline text-headline-md text-primary">
              {lang === 'ar' ? 'إضافة عميل محتمل جديد' : 'Add New CRM Lead'}
            </h3>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-on-surface">
                {lang === 'ar' ? 'اسم العميل' : 'Client Name'}
              </span>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={lang === 'ar' ? 'م. كريم عبد العزيز' : 'Eng. Karim Abdelaziz'}
                className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-on-surface">
                  {lang === 'ar' ? 'رقم الهاتف' : 'Phone'}
                </span>
                <input
                  type="text"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="+20 100 555 0192"
                  className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-on-surface">
                  {lang === 'ar' ? 'المساحة (م²)' : 'Area (m²)'}
                </span>
                <input
                  type="number"
                  value={newArea}
                  onChange={(e) => setNewArea(e.target.value)}
                  className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface tabular-nums"
                />
              </label>
            </div>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-on-surface">
                {lang === 'ar' ? 'الكمبوند / الموقع' : 'Compound / Location'}
              </span>
              <input
                type="text"
                value={newLoc}
                onChange={(e) => setNewLoc(e.target.value)}
                placeholder={lang === 'ar' ? 'هايد بارك — التجمع الخامس' : 'Hyde Park — New Cairo'}
                className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-on-surface">
                {lang === 'ar' ? 'نوع التشطيب' : 'Finishing Type'}
              </span>
              <select
                value={newFinish}
                onChange={(e) => setNewFinish(e.target.value)}
                className="rounded border border-outline-variant bg-surface px-3 py-2 text-body-md text-on-surface"
              >
                <option value="الترا سوبر لوكس">الترا سوبر لوكس / Ultra Super Lux</option>
                <option value="تشطيب متكامل + ذكي">تشطيب متكامل + ذكي / Smart Finishing</option>
                <option value="تجهيز مكاتب إدارية">تجهيز مكاتب إدارية / Corporate Fit-out</option>
              </select>
            </label>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setNewLeadOpen(false);
                  onClearModalFlag?.();
                }}
                className="px-4 py-2 rounded border border-outline-variant bg-surface text-on-surface font-label text-label-md"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded bg-accent text-on-accent font-label text-label-md"
              >
                {lang === 'ar' ? 'حفظ العميل' : 'Save Lead'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
