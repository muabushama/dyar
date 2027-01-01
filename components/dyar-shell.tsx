'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  ChevronDown,
  Languages,
  LogOut,
  Menu,
  PanelLeftClose,
  FolderPlus,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  UserPlus,
  BadgeCheck,
  ClipboardPlus,
  PackagePlus,
  X,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { ThemeSwitcher } from '@/components/theme-switcher';
import { listCustomers } from '@/lib/crm-api';
import { hrefForCrmTab } from '@/lib/nav/routes';
import { useDyar } from '@/lib/dyar-context';
import { NAV_MODULES, ROLES } from '@/lib/dyar-data';
import { ModuleId } from '@/lib/dyar-types';
import { ToastViewport } from '@/components/ui';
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
  syncSlot,
}: {
  children: React.ReactNode;
  onQuickAction?: (action: 'newLead' | 'newTask' | 'newIR' | 'newMR' | 'newProject') => void;
  syncSlot?: React.ReactNode;
}) {
  const {
    lang,
    toggleLang,
    role,
    activeModule,
    setActiveModule,
    state,
    toast,
    toastTone,
    fmtNum,
    markAllNotificationsRead,
    session,
    logout,
    hasPermission,
  } = useDyar();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [customerHits, setCustomerHits] = useState<SearchResultItem[]>([]);
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const searchRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const quickRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (searchRef.current && !searchRef.current.contains(target)) setSearchOpen(false);
      if (quickRef.current && !quickRef.current.contains(target)) setQuickMenuOpen(false);
      if (notifRef.current && !notifRef.current.contains(target)) setNotifOpen(false);
      if (profileRef.current && !profileRef.current.contains(target)) setProfileOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInputRef.current?.focus();
        setSearchOpen(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const sessionRoleCodes = useMemo(
    () => new Set((session?.roles || []).map((item) => item.code)),
    [session]
  );

  const visibleModules = useMemo(() => {
    return NAV_MODULES.filter((m) => {
      if (m.id === 'admin') {
        return hasPermission('users.read') || hasPermission('roles.manage') || hasPermission('audit.read');
      }
      if (m.id === 'accounting') return hasPermission('accounting.read') || hasPermission('finance.reports.read');
      if (m.id === 'settings') {
        return (
          hasPermission('backups.export') ||
          hasPermission('backups.restore') ||
          hasPermission('users.read') ||
          Boolean(session?.isRoot)
        );
      }
      if (session?.isRoot) return true;
      return m.roles.includes('all') || m.roles.some((item) => item !== 'all' && sessionRoleCodes.has(item));
    });
  }, [hasPermission, session, sessionRoleCodes]);

  const moduleAllowed = visibleModules.some((m) => m.id === activeModule);
  useEffect(() => {
    if (!moduleAllowed && activeModule !== 'overview') {
      setActiveModule('overview');
    }
  }, [moduleAllowed, activeModule, setActiveModule]);

  const sessionRole = session?.roles[0];
  const catalogRole = ROLES.find((r) => r.id === role) || ROLES[0];
  const roleLabel = sessionRole
    ? lang === 'ar'
      ? sessionRole.arName
      : sessionRole.enName
    : lang === 'ar'
      ? catalogRole.ar
      : catalogRole.en;
  const roleScope = lang === 'ar' ? catalogRole.scopeAr : catalogRole.scopeEn;
  const userName = session
    ? lang === 'ar'
      ? session.arName
      : session.enName
    : '';
  const userInitials = userName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();

  useEffect(() => {
    const q = searchQuery.trim();
    if (!searchOpen || q.length < 2 || !hasPermission('customers.read')) {
      setCustomerHits([]);
      return;
    }
    const handle = window.setTimeout(() => {
      void listCustomers({ q, limit: 8 })
        .then((page) => {
          setCustomerHits(
            (page.items || []).map((item) => ({
              id: item.id,
              label: `${item.code} — ${item.fullName}`,
              typeLabel: lang === 'ar' ? 'عميل' : 'Customer',
              module: 'sales' as const,
            }))
          );
        })
        .catch(() => setCustomerHits([]));
    }, 250);
    return () => window.clearTimeout(handle);
  }, [hasPermission, lang, searchOpen, searchQuery]);

  const searchResults = useMemo<SearchResultItem[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: SearchResultItem[] = [...customerHits];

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
  }, [customerHits, searchQuery, state, lang]);

  const unreadCount = state.notifications.filter((n) => !n.read).length;

  return (
    <div className="min-h-screen w-full flex bg-background overflow-x-hidden">
      {/* Mobile Sidebar Backdrop */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 bg-overlay z-40 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Persistent Collapsible Sidebar */}
      <aside
        className={`${
          sidebarCollapsed ? 'lg:w-20' : 'lg:w-64'
        } fixed inset-y-0 start-0 z-50 w-64 shrink-0 bg-sidebar text-on-sidebar min-h-screen flex flex-col border-e border-sidebar-border transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileNavOpen
            ? 'translate-x-0'
            : lang === 'ar'
              ? 'translate-x-full lg:translate-x-0'
              : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Brand Header */}
        <div className="h-16 px-4 flex items-center justify-between border-b border-sidebar-border">
          <div className="flex items-center gap-2.5 min-w-0">
            <DyarLogo />
            {!sidebarCollapsed && (
              <div className="flex flex-col min-w-0">
                <span className="font-headline text-title-md text-on-sidebar leading-tight truncate">
                  {lang === 'ar' ? 'ديار' : 'DYAR'}
                </span>
                <span className="font-label text-label-sm text-sidebar-muted truncate">
                  {lang === 'ar' ? 'إدارة الإنشاءات والتشطيبات' : 'Construction & Finishing ERP'}
                </span>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label="Toggle Sidebar"
            className="hidden lg:inline-flex p-1.5 rounded hover:bg-sidebar-hover text-on-sidebar/80 hover:text-on-sidebar transition-colors"
          >
            <PanelLeftClose className="w-5 h-5 flip-rtl" />
          </button>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close Menu"
            className="lg:hidden p-1.5 rounded hover:bg-sidebar-hover text-on-sidebar/80 hover:text-on-sidebar"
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
                    : 'text-on-sidebar/80 hover:bg-sidebar-hover hover:text-on-sidebar'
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
        <div className="p-3 border-t border-sidebar-border">
          <div className="flex items-center gap-2.5 px-2 py-2 rounded bg-sidebar-hover">
            <ShieldCheck className="w-4.5 h-4.5 text-accent shrink-0" />
            {!sidebarCollapsed && (
              <div className="flex flex-col min-w-0">
                <span className="font-label text-label-md text-on-sidebar truncate">{roleLabel}</span>
                <span className="font-label text-label-sm text-sidebar-muted truncate">{roleScope}</span>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        <header className="h-14 bg-surface/95 backdrop-blur-sm border-b border-outline-variant px-3 lg:px-5 flex items-center justify-between gap-3 sticky top-0 z-20">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <span className="lg:hidden">
              <DyarLogo size="sm" />
            </span>
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label={lang === 'ar' ? 'فتح القائمة' : 'Open navigation'}
              className="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-md text-on-surface hover:bg-surface-container shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div ref={searchRef} className="relative flex-1 max-w-lg">
              <Search className="w-4 h-4 text-on-surface-variant absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchOpen(true);
                }}
                placeholder={
                  lang === 'ar'
                    ? 'بحث في العملاء والمشاريع والطلبات...'
                    : 'Search clients, projects, requests...'
                }
                className="w-full h-9 rounded-md border border-transparent bg-input ps-9 pe-14 text-body-sm text-on-surface placeholder:text-on-surface-variant focus:border-ring focus:bg-surface focus:outline-none"
              />
              <kbd className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2 hidden sm:inline-flex h-6 items-center rounded border border-outline-variant bg-surface px-1.5 font-mono text-[10px] text-on-surface-variant">
                ⌘K
              </kbd>

              {searchOpen && searchQuery.trim().length > 0 && (
                <div className="absolute top-full start-0 end-0 mt-1.5 bg-popover border border-outline-variant rounded-md shadow-md z-30 max-h-96 overflow-y-auto p-1.5">
                  {searchResults.length > 0 ? (
                    searchResults.map((res) => (
                      <button
                        key={`${res.module}-${res.id}`}
                        type="button"
                        onClick={() => {
                          if (res.module === 'sales' && res.label.includes('CUS-')) {
                            router.push(hrefForCrmTab('profile', res.id));
                          } else {
                            setActiveModule(res.module);
                          }
                          setSearchOpen(false);
                          setSearchQuery('');
                        }}
                        className="w-full px-3 py-2 rounded-md hover:bg-surface-container cursor-pointer flex items-center justify-between gap-2 text-start"
                      >
                        <span className="font-body text-body-md text-on-surface truncate">{res.label}</span>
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

          <div className="flex items-center gap-1 shrink-0">
            <div ref={quickRef} className="relative">
              <button
                type="button"
                onClick={() => setQuickMenuOpen((v) => !v)}
                className="inline-flex h-9 items-center gap-1.5 px-3 rounded-md bg-accent text-on-accent font-label text-label-md hover:bg-accent-hover transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span className="hidden sm:inline">{lang === 'ar' ? 'إنشاء' : 'Create'}</span>
              </button>
              {quickMenuOpen && (
                <div className="absolute end-0 top-full mt-1.5 w-60 bg-popover border border-outline-variant rounded-md shadow-md z-30 py-1">
                  <button type="button" onClick={() => { setQuickMenuOpen(false); onQuickAction?.('newProject'); }} className="w-full px-3.5 py-2 text-start flex items-center gap-2.5 hover:bg-surface-container text-body-sm text-on-surface">
                    <FolderPlus className="w-4 h-4 text-accent" />
                    <span>{lang === 'ar' ? 'مشروع جديد' : 'New Project'}</span>
                  </button>
                  <button type="button" onClick={() => { setQuickMenuOpen(false); onQuickAction?.('newLead'); }} className="w-full px-3.5 py-2 text-start flex items-center gap-2.5 hover:bg-surface-container text-body-sm text-on-surface">
                    <UserPlus className="w-4 h-4 text-accent" />
                    <span>{lang === 'ar' ? 'عميل محتمل جديد (CRM)' : 'New CRM Lead'}</span>
                  </button>
                  <button type="button" onClick={() => { setQuickMenuOpen(false); onQuickAction?.('newIR'); }} className="w-full px-3.5 py-2 text-start flex items-center gap-2.5 hover:bg-surface-container text-body-sm text-on-surface">
                    <BadgeCheck className="w-4 h-4 text-info" />
                    <span>{lang === 'ar' ? 'طلب استلام جديد (IR)' : 'New Inspection Request'}</span>
                  </button>
                  <button type="button" onClick={() => { setQuickMenuOpen(false); onQuickAction?.('newTask'); }} className="w-full px-3.5 py-2 text-start flex items-center gap-2.5 hover:bg-surface-container text-body-sm text-on-surface">
                    <ClipboardPlus className="w-4 h-4 text-info" />
                    <span>{lang === 'ar' ? 'تكليف مهندس بمهمة' : 'Assign Engineer Task'}</span>
                  </button>
                  <button type="button" onClick={() => { setQuickMenuOpen(false); onQuickAction?.('newMR'); }} className="w-full px-3.5 py-2 text-start flex items-center gap-2.5 hover:bg-surface-container text-body-sm text-on-surface">
                    <PackagePlus className="w-4 h-4 text-warning" />
                    <span>{lang === 'ar' ? 'طلب خامات موقع (MR)' : 'Site Material Request'}</span>
                  </button>
                </div>
              )}
            </div>

            {syncSlot}
            <ThemeSwitcher lang={lang} compact />

            <button
              type="button"
              onClick={toggleLang}
              aria-label={lang === 'ar' ? 'Switch to English' : 'التبديل إلى العربية'}
              className="inline-flex h-9 items-center gap-1 rounded-md px-2 text-on-surface-variant hover:bg-surface-container hover:text-on-surface font-label text-label-sm"
            >
              <Languages className="w-4 h-4" />
              <span className="hidden sm:inline">{lang === 'ar' ? 'EN' : 'AR'}</span>
            </button>

            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label={lang === 'ar' ? 'الإشعارات' : 'Notifications'}
                className="relative inline-flex h-9 w-9 items-center justify-center rounded-md text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
              >
                <Bell className="w-4.5 h-4.5" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 end-1 min-w-4 h-4 px-1 rounded-full bg-accent text-on-accent text-[10px] font-label flex items-center justify-center tabular-nums">
                    {fmtNum(unreadCount)}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute end-0 top-full mt-1.5 w-80 bg-popover border border-outline-variant rounded-md shadow-md z-30 p-3 flex flex-col gap-2">
                  <div className="flex items-center justify-between pb-2 border-b border-outline-variant">
                    <span className="font-headline text-title-md text-on-surface">
                      {lang === 'ar' ? 'الإشعارات' : 'Notifications'}
                    </span>
                    {state.notifications.length > 0 ? (
                      <button type="button" onClick={markAllNotificationsRead} className="text-label-sm font-label text-accent hover:underline">
                        {lang === 'ar' ? 'تحديد الكل كمقروء' : 'Mark all read'}
                      </button>
                    ) : null}
                  </div>
                  <div className="flex flex-col gap-1.5 max-h-72 overflow-y-auto">
                    {state.notifications.length === 0 ? (
                      <p className="px-1 py-6 text-center font-body text-body-sm text-on-surface-variant">
                        {lang === 'ar' ? 'لا توجد إشعارات' : 'No notifications'}
                      </p>
                    ) : (
                      state.notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            setActiveModule(n.module);
                            setNotifOpen(false);
                          }}
                          className={`p-2 rounded-md text-start hover:bg-surface-container transition-colors ${
                            n.read ? 'text-on-surface-variant' : 'bg-surface-container text-on-surface'
                          }`}
                        >
                          <p className="font-body text-body-sm">{lang === 'ar' ? n.arText : n.enText}</p>
                          <span className="font-label text-label-sm text-on-surface-variant">{lang === 'ar' ? n.timeAr : n.timeEn}</span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <div ref={profileRef} className="relative ps-1">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={profileOpen}
                onClick={() => setProfileOpen((v) => !v)}
                className="inline-flex h-9 items-center gap-2 rounded-md px-1.5 hover:bg-surface-container"
              >
                <span className="w-8 h-8 rounded-full bg-accent-container text-on-accent-container flex items-center justify-center font-label text-label-md font-bold shrink-0">
                  {userInitials}
                </span>
                <span className="hidden xl:flex flex-col items-start min-w-0">
                  <span className="font-label text-label-md text-on-surface leading-tight truncate max-w-36">{userName}</span>
                  <span className="font-label text-label-sm text-on-surface-variant leading-tight truncate max-w-36">{roleLabel}</span>
                </span>
                <ChevronDown className="hidden md:block w-4 h-4 text-on-surface-variant" />
              </button>
              {profileOpen ? (
                <div role="menu" className="absolute end-0 top-full mt-1.5 w-56 bg-popover border border-outline-variant rounded-md shadow-md z-30 p-1">
                  <div className="px-3 py-2 border-b border-outline-variant mb-1">
                    <p className="font-label text-label-md text-on-surface truncate">{userName}</p>
                    <p className="font-label text-label-sm text-on-surface-variant truncate">{roleLabel}</p>
                  </div>
                  {(hasPermission('backups.export') || hasPermission('backups.restore') || hasPermission('users.read') || Boolean(session?.isRoot)) ? (
                    <button
                      type="button"
                      role="menuitem"
                      className="flex w-full items-center gap-2 rounded px-3 py-2 text-start font-body text-body-sm text-on-surface hover:bg-surface-container"
                      onClick={() => {
                        setProfileOpen(false);
                        setActiveModule('settings');
                      }}
                    >
                      <Settings className="w-4 h-4 text-on-surface-variant" />
                      {lang === 'ar' ? 'الإعدادات' : 'Settings'}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full items-center gap-2 rounded px-3 py-2 text-start font-body text-body-sm text-danger hover:bg-danger-container"
                    onClick={() => {
                      setProfileOpen(false);
                      void logout();
                    }}
                  >
                    <LogOut className="w-4 h-4" />
                    {lang === 'ar' ? 'تسجيل الخروج' : 'Sign out'}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        {/* Main Workspace Content */}
        <main className="flex-1 p-4 lg:p-page-margin pb-24 flex flex-col gap-6">
          {children}
          <DyarFooter />
        </main>
      </div>

      <ToastViewport message={toast} tone={toastTone} />
    </div>
  );
}
