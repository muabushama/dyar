'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  CheckCircle2,
  Languages,
  Menu,
  PanelLeftClose,
  FolderPlus,
  Plus,
  Search,
  ShieldCheck,
  UserPlus,
  BadgeCheck,
  ClipboardPlus,
  PackagePlus,
  X,
} from 'lucide-react';
import { useDyar } from '@/lib/dyar-context';
import { NAV_MODULES, ROLES } from '@/lib/dyar-data';
import { ModuleId } from '@/lib/dyar-types';
import { DyarLogo } from './dyar-logo';
import { DyarFooter } from './dyar-footer';
import { DyarIcon } from './dyar-icon';

interface SearchResultItem {
  id: string;
  label: string;
  typeLabel: string;
  module: ModuleId;
}

export function DyarShell({
  children,
  onQuickAction,
}: {
  children: React.ReactNode;
  onQuickAction?: (action: 'newLead' | 'newTask' | 'newIR' | 'newMR' | 'newProject') => void;
}) {
  const {
    lang,
    toggleLang,
    role,
    activeModule,
    setActiveModule,
    state,
    toast,
    fmtNum,
    markAllNotificationsRead,
    accounts,
    activeAccount,
    setActiveAccountId,
    session,
    logout,
    hasPermission,
  } = useDyar();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const searchRef = useRef<HTMLDivElement>(null);
  const quickRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (searchRef.current && !searchRef.current.contains(target)) setSearchOpen(false);
      if (quickRef.current && !quickRef.current.contains(target)) setQuickMenuOpen(false);
      if (notifRef.current && !notifRef.current.contains(target)) setNotifOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const visibleModules = useMemo(() => {
    const base = activeAccount?.modules?.length
      ? NAV_MODULES.filter((m) => activeAccount.modules.includes(m.id) || m.id === 'admin')
      : NAV_MODULES.filter((m) => m.roles.includes('all') || m.roles.includes(role) || m.id === 'admin');
    return base.filter((m) => {
      if (m.id === 'admin') {
        return hasPermission('users.read') || hasPermission('roles.manage') || hasPermission('audit.read');
      }
      if (m.id === 'accounting') return hasPermission('accounting.read') || hasPermission('finance.reports.read');
      return true;
    });
  }, [activeAccount, role, hasPermission]);

  // If role changes and activeModule isn't accessible, move to overview
  useEffect(() => {
    const allowed = visibleModules.some((m) => m.id === activeModule);
    if (!allowed) {
      setActiveModule('overview');
    }
  }, [activeModule, visibleModules, setActiveModule]);

  const activeRole = ROLES.find((r) => r.id === (activeAccount?.role || role)) || ROLES[0];
  const roleLabel = lang === 'ar' ? activeRole.ar : activeRole.en;
  const roleScope = lang === 'ar' ? activeRole.scopeAr : activeRole.scopeEn;
  const userInitials = activeAccount
    ? lang === 'ar'
      ? activeAccount.initialsAr
      : activeAccount.initialsEn
    : lang === 'ar'
      ? activeRole.initialsAr
      : activeRole.initialsEn;
  const userName = activeAccount
    ? lang === 'ar'
      ? activeAccount.arName
      : activeAccount.enName
    : lang === 'ar'
      ? 'م. محمد فوزي'
      : 'Eng. Mohamed Fawzy';

  const searchResults = useMemo<SearchResultItem[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: SearchResultItem[] = [];

    state.leads.forEach((l) => {
      if (
        l.arName.toLowerCase().includes(q) ||
        l.enName.toLowerCase().includes(q) ||
        l.arLoc.toLowerCase().includes(q) ||
        l.enLoc.toLowerCase().includes(q) ||
        l.id.toLowerCase().includes(q)
      ) {
        results.push({
          id: l.id,
          label: `${lang === 'ar' ? l.arName : l.enName} — ${lang === 'ar' ? l.arLoc : l.enLoc}`,
          typeLabel: lang === 'ar' ? 'عميل' : 'Client',
          module: 'sales',
        });
      }
    });

    state.projects.forEach((p) => {
      if (
        p.arName.toLowerCase().includes(q) ||
        p.enName.toLowerCase().includes(q) ||
        p.arClient.toLowerCase().includes(q) ||
        p.enClient.toLowerCase().includes(q)
      ) {
        results.push({
          id: p.id,
          label: lang === 'ar' ? p.arName : p.enName,
          typeLabel: lang === 'ar' ? 'مشروع' : 'Project',
          module: 'projects',
        });
      }
    });

    state.irs.forEach((ir) => {
      if (
        ir.id.toLowerCase().includes(q) ||
        ir.arItem.toLowerCase().includes(q) ||
        ir.enItem.toLowerCase().includes(q) ||
        ir.arProj.toLowerCase().includes(q)
      ) {
        results.push({
          id: ir.id,
          label: `${ir.id} — ${lang === 'ar' ? ir.arItem : ir.enItem}`,
          typeLabel: lang === 'ar' ? 'طلب استلام' : 'Inspection Request',
          module: 'qc',
        });
      }
    });

    state.staff.forEach((s) => {
      if (s.arName.toLowerCase().includes(q) || s.enName.toLowerCase().includes(q)) {
        results.push({
          id: s.id,
          label: `${lang === 'ar' ? s.arName : s.enName} — ${lang === 'ar' ? s.arTitle : s.enTitle}`,
          typeLabel: lang === 'ar' ? 'مهندس / موظف' : 'Staff',
          module: 'hr',
        });
      }
    });

    state.approvals.forEach((a) => {
      if (a.arTitle.toLowerCase().includes(q) || a.enTitle.toLowerCase().includes(q) || a.id.toLowerCase().includes(q)) {
        results.push({
          id: a.id,
          label: lang === 'ar' ? a.arTitle : a.enTitle,
          typeLabel: lang === 'ar' ? 'اعتماد' : 'Approval',
          module: 'overview',
        });
      }
    });

    return results.slice(0, 8);
  }, [searchQuery, state, lang]);

  const unreadCount = state.notifications.filter((n) => !n.read).length;

  return (
    <div className="min-h-screen w-full flex bg-background overflow-x-hidden">
      {/* Mobile Sidebar Backdrop */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 bg-primary/50 z-40 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Persistent Collapsible Sidebar */}
      <aside
        className={`${
          sidebarCollapsed ? 'lg:w-20' : 'lg:w-64'
        } fixed inset-y-0 start-0 z-50 w-64 shrink-0 bg-primary text-on-primary min-h-screen flex flex-col border-e border-secondary transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileNavOpen
            ? 'translate-x-0'
            : lang === 'ar'
              ? 'translate-x-full lg:translate-x-0'
              : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Brand Header */}
        <div className="h-16 px-4 flex items-center justify-between border-b border-secondary">
          <div className="flex items-center gap-2.5 min-w-0">
            <DyarLogo />
            {!sidebarCollapsed && (
              <div className="flex flex-col min-w-0">
                <span className="font-headline text-title-md text-on-primary leading-tight truncate">
                  {lang === 'ar' ? 'ديار' : 'DYAR'}
                </span>
                <span className="font-label text-label-sm text-accent-container opacity-90 truncate">
                  {lang === 'ar' ? 'إدارة الإنشاءات والتشطيبات' : 'Construction & Finishing ERP'}
                </span>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label="Toggle Sidebar"
            className="hidden lg:inline-flex p-1.5 rounded hover:bg-secondary text-on-primary/80 hover:text-on-primary transition-colors"
          >
            <PanelLeftClose className="w-5 h-5 flip-rtl" />
          </button>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close Menu"
            className="lg:hidden p-1.5 rounded hover:bg-secondary text-on-primary/80 hover:text-on-primary"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Modules */}
        <nav className="flex-1 overflow-y-auto py-3 px-2.5 flex flex-col gap-1" aria-label="Main Navigation">
          {visibleModules.map((m) => {
            const isActive = activeModule === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setActiveModule(m.id);
                  setMobileNavOpen(false);
                }}
                title={sidebarCollapsed ? (lang === 'ar' ? m.ar : m.en) : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded text-start transition-colors duration-150 whitespace-nowrap ${
                  isActive
                    ? 'bg-accent text-on-accent font-semibold'
                    : 'text-on-primary/80 hover:bg-secondary hover:text-on-primary'
                }`}
              >
                <DyarIcon name={m.icon} className="w-5 h-5 shrink-0" />
                {!sidebarCollapsed && (
                  <span className="font-label text-label-lg truncate">
                    {lang === 'ar' ? m.ar : m.en}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Sidebar Footer */}
        <div className="p-3 border-t border-secondary">
          <div className="flex items-center gap-2.5 px-2 py-2 rounded bg-secondary/60">
            <ShieldCheck className="w-4.5 h-4.5 text-accent shrink-0" />
            {!sidebarCollapsed && (
              <div className="flex flex-col min-w-0">
                <span className="font-label text-label-md text-on-primary truncate">{roleLabel}</span>
                <span className="font-label text-label-sm text-on-primary/70 truncate">{roleScope}</span>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Global Topbar */}
        <header className="h-16 bg-surface border-b border-outline-variant px-4 lg:px-6 flex items-center justify-between gap-3 sticky top-0 z-20">
          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            <DyarLogo size="sm" />
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open Navigation"
              className="lg:hidden p-2 rounded border border-outline-variant text-primary hover:bg-surface-container shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>

            {/* Global Search */}
            <div ref={searchRef} className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-outline absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchOpen(true);
                }}
                placeholder={
                  lang === 'ar'
                    ? 'ابحث في العملاء، المشاريع، طلبات الاستلام، أوامر الشراء...'
                    : 'Search clients, projects, IRs, purchase orders...'
                }
                className="w-full rounded border border-outline-variant bg-surface-subtle ps-9 pe-3 py-2 text-body-sm text-on-surface placeholder:text-outline focus:border-accent focus:bg-surface focus:outline-none focus:ring-1 focus:ring-accent"
              />

              {searchOpen && searchQuery.trim().length > 0 && (
                <div className="absolute top-full start-0 end-0 mt-1.5 bg-surface border border-outline-variant rounded-md shadow-lg z-30 max-h-96 overflow-y-auto p-2">
                  {searchResults.length > 0 ? (
                    searchResults.map((res) => (
                      <button
                        key={`${res.module}-${res.id}`}
                        type="button"
                        onClick={() => {
                          setActiveModule(res.module);
                          setSearchOpen(false);
                          setSearchQuery('');
                        }}
                        className="w-full px-3 py-2 rounded hover:bg-surface-container-low cursor-pointer flex items-center justify-between gap-2 text-start"
                      >
                        <span className="font-body text-body-md text-on-surface truncate">
                          {res.label}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-info-container text-on-info-container font-label text-label-sm shrink-0">
                          {res.typeLabel}
                        </span>
                      </button>
                    ))
                  ) : (
                    <div className="px-3 py-4 text-center text-body-sm text-on-surface-variant">
                      {lang === 'ar' ? 'لا توجد نتائج مطابقة' : 'No matching records'}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Topbar Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden md:flex items-center gap-1.5 bg-surface-container-low border border-outline-variant rounded px-2.5 py-1.5 max-w-56">
              <ShieldCheck className="w-4 h-4 text-primary shrink-0" />
              <span className="text-label-md font-label text-on-surface truncate">
                {session ? (lang === 'ar' ? session.arName : session.enName) : (activeAccount ? (lang === 'ar' ? activeAccount.arName : activeAccount.enName) : '')}
              </span>
              <button
                type="button"
                onClick={() => void logout()}
                className="font-label text-label-sm text-accent shrink-0"
              >
                {lang === 'ar' ? 'خروج' : 'Logout'}
              </button>
              <select
                value={activeAccount?.id || ''}
                onChange={(e) => setActiveAccountId(e.target.value)}
                aria-label={lang === 'ar' ? 'تفضيل العرض فقط' : 'Display preference only'}
                className="hidden"
              >
                {accounts
                  .filter((account) => account.isActive)
                  .map((account) => (
                    <option key={account.id} value={account.id}>
                      {lang === 'ar' ? account.arName : account.enName} —{' '}
                      {lang === 'ar'
                        ? ROLES.find((r) => r.id === account.role)?.ar
                        : ROLES.find((r) => r.id === account.role)?.en}
                    </option>
                  ))}
              </select>
            </div>

            {/* Quick Create */}
            <div ref={quickRef} className="relative">
              <button
                type="button"
                onClick={() => setQuickMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-accent text-on-accent font-label text-label-md hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span className="hidden sm:inline">
                  {lang === 'ar' ? 'إنشاء سريع' : 'Quick Create'}
                </span>
              </button>

              {quickMenuOpen && (
                <div className="absolute end-0 top-full mt-1.5 w-60 bg-surface border border-outline-variant rounded-md shadow-lg z-30 py-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      onQuickAction?.('newProject');
                    }}
                    className="w-full px-3.5 py-2 text-start flex items-center gap-2.5 hover:bg-surface-container-low text-body-sm text-on-surface"
                  >
                    <FolderPlus className="w-4 h-4 text-accent" />
                    <span>{lang === 'ar' ? 'مشروع جديد' : 'New Project'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      onQuickAction?.('newLead');
                    }}
                    className="w-full px-3.5 py-2 text-start flex items-center gap-2.5 hover:bg-surface-container-low text-body-sm text-on-surface"
                  >
                    <UserPlus className="w-4 h-4 text-accent" />
                    <span>{lang === 'ar' ? 'عميل محتمل جديد (CRM)' : 'New CRM Lead'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      onQuickAction?.('newIR');
                    }}
                    className="w-full px-3.5 py-2 text-start flex items-center gap-2.5 hover:bg-surface-container-low text-body-sm text-on-surface"
                  >
                    <BadgeCheck className="w-4 h-4 text-primary" />
                    <span>{lang === 'ar' ? 'طلب استلام جديد (IR)' : 'New Inspection Request'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      onQuickAction?.('newTask');
                    }}
                    className="w-full px-3.5 py-2 text-start flex items-center gap-2.5 hover:bg-surface-container-low text-body-sm text-on-surface"
                  >
                    <ClipboardPlus className="w-4 h-4 text-info" />
                    <span>{lang === 'ar' ? 'تكليف مهندس بمهمة' : 'Assign Engineer Task'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      onQuickAction?.('newMR');
                    }}
                    className="w-full px-3.5 py-2 text-start flex items-center gap-2.5 hover:bg-surface-container-low text-body-sm text-on-surface"
                  >
                    <PackagePlus className="w-4 h-4 text-warning" />
                    <span>{lang === 'ar' ? 'طلب خامات موقع (MR)' : 'Site Material Request'}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Notifications */}
            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notifications"
                className="relative inline-flex items-center justify-center w-9 h-9 rounded border border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-container shrink-0"
              >
                <Bell className="w-4.5 h-4.5" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -end-1 min-w-4 h-4 px-1 rounded-full bg-danger text-on-danger text-label-sm font-label flex items-center justify-center tabular-nums">
                    {fmtNum(unreadCount)}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute end-0 top-full mt-1.5 w-80 bg-surface border border-outline-variant rounded-md shadow-lg z-30 p-3 flex flex-col gap-2">
                  <div className="flex items-center justify-between pb-2 border-b border-outline-variant/40">
                    <span className="font-headline text-title-md text-primary">
                      {lang === 'ar' ? 'الإشعارات' : 'Notifications'}
                    </span>
                    <button
                      type="button"
                      onClick={markAllNotificationsRead}
                      className="text-label-sm font-label text-accent hover:underline"
                    >
                      {lang === 'ar' ? 'تحديد الكل كمقروء' : 'Mark all read'}
                    </button>
                  </div>
                  <div className="flex flex-col gap-1.5 max-h-72 overflow-y-auto">
                    {state.notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          setActiveModule(n.module);
                          setNotifOpen(false);
                        }}
                        className={`p-2 rounded text-start hover:bg-surface-container-low transition-colors ${
                          n.read ? 'opacity-70' : 'bg-surface-container-low'
                        }`}
                      >
                        <p className="font-body text-body-sm text-on-surface">
                          {lang === 'ar' ? n.arText : n.enText}
                        </p>
                        <span className="font-label text-label-sm text-on-surface-variant">
                          {lang === 'ar' ? n.timeAr : n.timeEn}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Language Switcher */}
            <button
              type="button"
              onClick={toggleLang}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-outline-variant bg-surface text-primary hover:bg-surface-container font-label text-label-md transition-colors whitespace-nowrap shrink-0"
            >
              <Languages className="w-4 h-4 text-accent" />
              <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
            </button>

            {/* User Profile */}
            <div className="flex items-center gap-2 ps-2 border-s border-outline-variant">
              <div className="w-8 h-8 rounded-full bg-primary text-on-primary flex items-center justify-center font-label text-label-md font-bold shrink-0">
                {userInitials}
              </div>
              <div className="hidden xl:flex flex-col">
                <span className="font-label text-label-md text-on-surface leading-tight whitespace-nowrap">
                  {userName}
                </span>
                <span className="font-label text-label-sm text-on-surface-variant whitespace-nowrap">
                  {roleLabel}
                </span>
              </div>
            </div>
          </div>
        </header>

        {/* Main Workspace Content */}
        <main className="flex-1 p-4 lg:p-page-margin pb-24 flex flex-col gap-6">
          {children}
          <DyarFooter />
        </main>
      </div>

      {/* Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.16 }}
            className="fixed bottom-6 end-6 z-50 bg-primary text-on-primary px-4 py-3 rounded-md shadow-lg flex items-center gap-2.5 text-label-md font-label"
          >
            <CheckCircle2 className="w-4.5 h-4.5 text-accent shrink-0" />
            <span>{toast}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
