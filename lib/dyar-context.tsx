'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { hrefForModule, parseAppLocation } from '@/lib/nav/routes';
import {
  broadcastLogout,
  setSyncAuthHandler,
  setSyncCatchupPolicy,
  startSyncCoordinator,
  stopSyncCoordinator,
  subscribeSyncApply,
} from '@/lib/sync/coordinator';
import { resetNetworkSafety } from '@/lib/net/safety';
import { sessionCacheIdentity } from '@/lib/sync/correlation';
import { AuthSplash } from '@/components/screens/module-skeleton';
import { Button, ErrorState, type ToastTone } from '@/components/ui';
import { EMPTY_ERP_STATE, ROLES } from './dyar-data';
import { isAbortError, moduleNeedsErpState } from './erp-state';
import { BUSINESS_TZ, cairoBusinessDate } from './business-time';
import { moneyFormat } from './money';
import type { CoreValuesPayload } from './core-values';
import { resolveApiOrigin, DyarApiError, dyarFetch, dyarRequest, setApiCacheIdentity, setCoreValuesRequiredListener, setMemorySessionToken } from './dyar-api';
import {
  AuthSessionUser,
  CheckVal,
  DyarBackup,
  DyarErpState,
  IRStatus,
  Lang,
  Lead,
  ModuleId,
  NewProjectInput,
  NewStaffInput,
  RoleId,
} from './dyar-types';

interface DyarContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
  role: RoleId;
  setRole: (role: RoleId) => void;
  activeModule: ModuleId;
  setActiveModule: (module: ModuleId) => void;
  state: DyarErpState;
  toast: string | null;
  toastTone: ToastTone;
  showToast: (msg: string, tone?: ToastTone) => void;
  fmtNum: (val: number) => string;
  fmtCurrency: (val: number | string | null | undefined) => string;
  fmtDate: (iso: string) => string;
  fmtTime: (iso: string) => string;
  fmtDateTime: (iso: string) => string;
  apiLoading: boolean;
  apiError: string | null;
  retryApi: () => void;
  stateReady: boolean;
  stateError: string | null;
  decideApproval: (id: string, action: 'approve' | 'modify' | 'reject' | 'info') => void;
  addLead: (lead: Omit<Lead, 'id'>) => void;
  sendDrawingRequest: (leadId: string, types: string[]) => void;
  addLeadFollowUp: (leadId: string, note: string) => void;
  convertLeadToProject: (leadId: string, managerUserId: string) => void;
  addProject: (project: NewProjectInput) => void;
  updateIRChecklist: (irId: string, index: number, val: CheckVal) => void;
  decideIR: (irId: string, decision: IRStatus, snagReason?: string, reinspectionDate?: string) => void;
  toggleIRSignedScan: (irId: string) => void;
  toggleAttendance: (staffId: string) => void;
  approvePayroll: (staffId: string) => void;
  createStaff: (input: NewStaffInput) => void;
  assignTask: (empId: string, title: string, projectId: string) => void;
  completeTask: (taskId: string) => void;
  submitFieldIR: (workItem: string, drawingRef: string, projectId: string) => void;
  submitDailyReport: (workers: number, weather: string, activities: string, projectId: string) => void;
  resolveSnag: (snagId: string) => void;
  submitMaterialRequest: (material: string, qty: number, projectId: string) => void;
  markAllNotificationsRead: () => void;
  resetDemoData: () => void;
  exportBackup: () => Promise<DyarBackup>;
  importBackup: (backup: DyarBackup) => void;
  wipeOperationalData: () => void;
  session: AuthSessionUser | null;
  coreValues: CoreValuesPayload | null;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  acknowledgeCoreValues: (keys: string[]) => Promise<void>;
  hasPermission: (code: string) => boolean;
}

const STORAGE_KEY_LANG = 'dyar_lang';
const STORAGE_KEY_ROLE = 'dyar_role';

function readStoredLang(): Lang {
  if (typeof window === 'undefined') return 'ar';
  try {
    const saved = localStorage.getItem(STORAGE_KEY_LANG);
    if (saved === 'ar' || saved === 'en') return saved;
  } catch {
    // Ignore storage failures
  }
  return 'ar';
}

function readStoredRole(): RoleId {
  if (typeof window === 'undefined') return 'ceo';
  try {
    const saved = localStorage.getItem(STORAGE_KEY_ROLE) as RoleId | null;
    if (saved && ROLES.some((role) => role.id === saved)) return saved;
  } catch {
    // Ignore storage failures
  }
  return 'ceo';
}

const preferenceListeners = new Set<() => void>();

function subscribePreferences(onStoreChange: () => void): () => void {
  preferenceListeners.add(onStoreChange);
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStoreChange);
  }
  return () => {
    preferenceListeners.delete(onStoreChange);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStoreChange);
    }
  };
}

function emitPreferences(): void {
  preferenceListeners.forEach((listener) => listener());
}

function getServerLang(): Lang {
  return 'ar';
}

function getServerRole(): RoleId {
  return 'ceo';
}

const DyarContext = createContext<DyarContextValue | null>(null);

export function DyarProvider({ children }: { children: React.ReactNode }) {
  const lang = useSyncExternalStore(subscribePreferences, readStoredLang, getServerLang);
  const role = useSyncExternalStore(subscribePreferences, readStoredRole, getServerRole);
  const pathname = usePathname() || '/';
  const router = useRouter();
  const activeModule = parseAppLocation(pathname).module;
  const setActiveModule = useCallback(
    (module: ModuleId) => {
      if (parseAppLocation(pathname).module === module) return;
      router.push(hrefForModule(module));
    },
    [pathname, router]
  );
  const [state, setState] = useState<DyarErpState>(EMPTY_ERP_STATE);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<ToastTone>('success');
  const [apiLoading, setApiLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);
  const [authNonce, setAuthNonce] = useState(0);
  const [session, setSession] = useState<AuthSessionUser | null>(null);
  const [coreValues, setCoreValues] = useState<CoreValuesPayload | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [stateReady, setStateReady] = useState(false);
  const [stateError, setStateError] = useState<string | null>(null);
  const [stateEpoch, setStateEpoch] = useState(0);
  const langRef = useRef(lang);
  const stateReadyRef = useRef(false);
  const lastLoadedEpoch = useRef(-1);
  const needsErpState = moduleNeedsErpState(activeModule);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  const loadSession = useCallback(async (opts?: { splash?: boolean }) => {
    if (opts?.splash !== false) setApiLoading(true);
    setApiError(null);
    try {
      const me = await dyarRequest<{ user: AuthSessionUser; coreValues?: CoreValuesPayload }>('/api/auth/me', { skipCache: true });
      const identity = sessionCacheIdentity(me.user);
      setApiCacheIdentity(identity);
      setSession(me.user);
      setCoreValues(me.coreValues || null);
      setAuthChecked(true);
      const code = me.user.roles[0]?.code;
      if (code && ROLES.some((item) => item.id === code)) {
        try {
          localStorage.setItem(STORAGE_KEY_ROLE, code);
        } catch {
          // Ignore storage failures
        }
        emitPreferences();
      }
    } catch (error) {
      stopSyncCoordinator();
      setApiCacheIdentity(null);
      setSession(null);
      setCoreValues(null);
      setAuthChecked(true);
      setState(EMPTY_ERP_STATE);
      setStateReady(false);
      stateReadyRef.current = false;
      lastLoadedEpoch.current = -1;
      if (error instanceof DyarApiError && (error.status === 401 || error.status === 403)) {
        setApiLoading(false);
        return;
      }
      setApiError(
        langRef.current === 'ar'
          ? resolveApiOrigin()
            ? `تعذر الاتصال بخادم ديار على ${resolveApiOrigin()}. شغّل الـ API ثم أعد المحاولة.`
            : 'تعذر الاتصال بخادم ديار. شغّل الـ API ثم أعد المحاولة.'
          : resolveApiOrigin()
            ? `Cannot reach the DYAR API at ${resolveApiOrigin()}. Start the API server and retry.`
            : 'Cannot reach the DYAR API. Start the API server and retry.'
      );
    } finally {
      setApiLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (cancelled) return;
      await loadSession();
    })();
    return () => {
      cancelled = true;
    };
  }, [loadSession, authNonce]);

  useEffect(() => {
    setSyncAuthHandler((reason) => {
      if (reason === 'expired' || reason === 'logout') {
        stopSyncCoordinator();
        setMemorySessionToken(null);
        setApiCacheIdentity(null);
        setSession(null);
        setCoreValues(null);
        setState(EMPTY_ERP_STATE);
        setStateReady(false);
        stateReadyRef.current = false;
        lastLoadedEpoch.current = -1;
        if (reason === 'expired') return;
        return;
      }
      void loadSession({ splash: false });
    });
    return () => setSyncAuthHandler(null);
  }, [loadSession]);

  useEffect(() => {
    if (!session?.id || coreValues?.required) {
      stopSyncCoordinator();
      return;
    }
    startSyncCoordinator(session.id);
    return () => stopSyncCoordinator();
  }, [session?.id, coreValues?.required]);

  useEffect(() => {
    if (!session) return;
    const unrestricted = (session.scopes || []).some((scope) => scope.scopeType === 'all_resources');
    setSyncCatchupPolicy(!unrestricted);
  }, [session]);

  useEffect(() => {
    return subscribeSyncApply((event) => {
      if (!needsErpState) return;
      if (event.families.includes('/api/state') || event.families.includes('/api/auth')) {
        lastLoadedEpoch.current = -1;
        setStateEpoch((value) => value + 1);
      }
    });
  }, [needsErpState]);

  useEffect(() => {
    if (!session || !needsErpState || coreValues?.required) return;
    if (lastLoadedEpoch.current === stateEpoch && stateReadyRef.current) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const next = await dyarFetch('/api/state', { skipCache: true, signal: controller.signal });
        if (controller.signal.aborted) return;
        setState(next);
        setStateReady(true);
        stateReadyRef.current = true;
        lastLoadedEpoch.current = stateEpoch;
        setStateError(null);
      } catch (error) {
        if (controller.signal.aborted || isAbortError(error)) return;
        setStateError(
          langRef.current === 'ar'
            ? `تعذر تحميل بيانات التشغيل من ${resolveApiOrigin()}.`
            : `Could not load operational data from ${resolveApiOrigin()}.`
        );
      }
    })();
    return () => controller.abort();
  }, [session, needsErpState, stateEpoch, coreValues?.required]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    try {
      localStorage.setItem(STORAGE_KEY_LANG, next);
    } catch {
      // Ignore storage failures
    }
    emitPreferences();
  }, []);

  const toggleLang = useCallback(() => {
    setLang(lang === 'ar' ? 'en' : 'ar');
  }, [lang, setLang]);

  const setRole = useCallback((next: RoleId) => {
    try {
      localStorage.setItem(STORAGE_KEY_ROLE, next);
    } catch {
      // Ignore storage failures
    }
    emitPreferences();
  }, []);

  const showToast = useCallback((msg: string, tone: ToastTone = 'success') => {
    setToastTone(tone);
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2800);
    return () => clearTimeout(timer);
  }, [toast]);

  const fmtNum = useCallback(
    (val: number) => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-US').format(val),
    [lang]
  );

  const fmtCurrency = useCallback(
    (val: number | string | null | undefined) =>
      `${moneyFormat(val, lang === 'ar' ? 'ar-EG' : 'en-US')} ${lang === 'ar' ? 'ج.م' : 'EGP'}`,
    [lang]
  );

  const parseStamp = useCallback((value: string) => {
    if (!value) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const [year, month, day] = value.split('-').map(Number);
      return new Date(year, month - 1, day);
    }
    if (/^\d{1,2}:\d{2}/.test(value)) {
      const [hours, minutes] = value.split(':').map(Number);
      const next = new Date();
      next.setHours(hours, minutes, 0, 0);
      return next;
    }
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }, []);

  const fmtDate = useCallback(
    (iso: string) => {
      const parsed = parseStamp(iso);
      if (!parsed) return iso || '—';
      return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).format(parsed);
    },
    [lang, parseStamp]
  );

  const fmtTime = useCallback(
    (iso: string) => {
      if (!iso) return '—';
      if (/^\d{1,2}:\d{2}/.test(iso)) return iso.slice(0, 5);
      const parsed = parseStamp(iso);
      if (!parsed) return '—';
      if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '—';
      return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
        timeZone: BUSINESS_TZ,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).format(parsed);
    },
    [lang, parseStamp]
  );

  const fmtDateTime = useCallback(
    (iso: string) => {
      if (!iso) return '—';
      const parsed = parseStamp(iso);
      if (!parsed) return iso;
      if (/^\d{4}-\d{2}-\d{2}$/.test(iso) || /^\d{1,2}:\d{2}/.test(iso)) {
        return `${fmtDate(iso)}${/^\d{1,2}:\d{2}/.test(iso) ? ` ${iso.slice(0, 5)}` : ''}`;
      }
      return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
        timeZone: BUSINESS_TZ,
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).format(parsed);
    },
    [fmtDate, lang, parseStamp]
  );

  const failToast = useCallback(() => {
    showToast(lang === 'ar' ? 'تعذر حفظ التغيير على الخادم' : 'Could not save the change to the server', 'danger');
  }, [lang, showToast]);

  const runMutation = useCallback(
    async (request: Promise<DyarErpState>, successMessage: string) => {
      try {
        const next = await request;
        setState(next);
        setStateReady(true);
        stateReadyRef.current = true;
        showToast(successMessage);
      } catch {
        failToast();
      }
    },
    [failToast, showToast]
  );

  const decideApproval = useCallback(
    (id: string, action: 'approve' | 'modify' | 'reject' | 'info') => {
      void runMutation(
        dyarFetch(`/api/approvals/${encodeURIComponent(id)}/decide`, {
          method: 'POST',
          body: JSON.stringify({ action }),
        }),
        lang === 'ar'
          ? action === 'info'
            ? `تم طلب معلومات إضافية: ${id}`
            : `تم تسجيل القرار (${action}) بنجاح: ${id}`
          : action === 'info'
            ? `More information requested: ${id}`
            : `Executive decision (${action}) recorded: ${id}`
      );
    },
    [lang, runMutation]
  );

  const addLead = useCallback(
    (lead: Omit<Lead, 'id'>) => {
      void runMutation(
        dyarFetch('/api/leads', { method: 'POST', body: JSON.stringify(lead) }),
        lang === 'ar' ? 'تمت إضافة العميل المحتمل بنجاح' : 'New lead added to CRM pipeline'
      );
    },
    [lang, runMutation]
  );

  const sendDrawingRequest = useCallback(
    (leadId: string, types: string[]) => {
      void runMutation(
        dyarFetch(`/api/leads/${encodeURIComponent(leadId)}/drawing-requests`, {
          method: 'POST',
          body: JSON.stringify({ types }),
        }),
        lang === 'ar'
          ? 'تم إرسال طلب الرسومات إلى المكتب الفني بنجاح'
          : 'Drawing request sent to Technical Office'
      );
    },
    [lang, runMutation]
  );

  const addLeadFollowUp = useCallback(
    (leadId: string, note: string) => {
      if (!note.trim()) return;
      void runMutation(
        dyarFetch(`/api/leads/${encodeURIComponent(leadId)}/follow-ups`, {
          method: 'POST',
          body: JSON.stringify({ note }),
        }),
        lang === 'ar' ? 'تم تسجيل المتابعة بنجاح' : 'Follow-up note logged'
      );
    },
    [lang, runMutation]
  );

  const convertLeadToProject = useCallback(
    (leadId: string, managerUserId: string) => {
      void (async () => {
        try {
          await dyarRequest(`/api/crm/leads/${encodeURIComponent(leadId)}/initialize-project`, {
            method: 'POST',
            body: JSON.stringify({ managerUserId }),
          });
          lastLoadedEpoch.current = -1;
          setStateEpoch((value) => value + 1);
          showToast(
            lang === 'ar'
              ? 'تم إنشاء مشروع تمهيدي دون تحويل العميل'
              : 'Preliminary project created without converting the customer'
          );
        } catch {
          failToast();
        }
      })();
    },
    [failToast, lang, showToast]
  );

  const addProject = useCallback(
    (project: NewProjectInput) => {
      const { profit: _profit, ...rest } = project;
      void runMutation(
        dyarFetch('/api/projects', {
          method: 'POST',
          body: JSON.stringify({ ...rest, profit: null }),
        }),
        lang === 'ar' ? 'تم إنشاء مشروع تمهيدي' : 'Preliminary project created'
      );
    },
    [lang, runMutation]
  );

  const updateIRChecklist = useCallback((irId: string, index: number, val: CheckVal) => {
    void dyarFetch(`/api/irs/${encodeURIComponent(irId)}/checklist`, {
      method: 'PATCH',
      body: JSON.stringify({ index, val }),
    })
      .then(setState)
      .catch(failToast);
  }, [failToast]);

  const decideIR = useCallback(
    (irId: string, decision: IRStatus, snagReason?: string, reinspectionDate?: string) => {
      void runMutation(
        dyarFetch(`/api/irs/${encodeURIComponent(irId)}/decide`, {
          method: 'POST',
          body: JSON.stringify({ decision, snagReason, reinspectionDate }),
        }),
        lang === 'ar'
          ? `تم تحديث قرار مراقبة الجودة لطلب الاستلام: ${irId}`
          : `QC decision saved for: ${irId}`
      );
    },
    [lang, runMutation]
  );

  const toggleIRSignedScan = useCallback(
    (irId: string) => {
      void dyarFetch(`/api/irs/${encodeURIComponent(irId)}/signed-scan`, { method: 'PATCH' })
        .then(setState)
        .catch(failToast);
    },
    [failToast]
  );

  const toggleAttendance = useCallback(
    (staffId: string) => {
      void runMutation(
        dyarFetch(`/api/staff/${encodeURIComponent(staffId)}/attendance`, { method: 'PATCH' }),
        lang === 'ar' ? 'تم تحديث سجل الحضور والانصراف' : 'Attendance log updated'
      );
    },
    [lang, runMutation]
  );

  const createStaff = useCallback(
    (input: NewStaffInput) => {
      void runMutation(
        dyarFetch('/api/staff', { method: 'POST', body: JSON.stringify(input) }),
        lang === 'ar' ? 'تم إضافة المهندس / الموظف بنجاح' : 'Engineer / staff member added'
      );
    },
    [lang, runMutation]
  );

  const approvePayroll = useCallback(
    (staffId: string) => {
      void runMutation(
        dyarFetch(`/api/staff/${encodeURIComponent(staffId)}/payroll`, { method: 'PATCH' }),
        lang === 'ar' ? 'تم اعتماد مسير الراتب بنجاح' : 'Payroll entry approved'
      );
    },
    [lang, runMutation]
  );

  const assignTask = useCallback(
    (empId: string, title: string, projectId: string) => {
      void runMutation(
        dyarFetch('/api/tasks', {
          method: 'POST',
          body: JSON.stringify({ empId, title, projectId }),
        }),
        lang === 'ar' ? 'تم إسناد المهمة الجديدة بنجاح' : 'New task assigned successfully'
      );
    },
    [lang, runMutation]
  );

  const completeTask = useCallback(
    (taskId: string) => {
      void runMutation(
        dyarFetch(`/api/tasks/${encodeURIComponent(taskId)}/complete`, { method: 'PATCH' }),
        lang === 'ar' ? 'تم إتمام المهمة' : 'Task marked completed'
      );
    },
    [lang, runMutation]
  );

  const submitFieldIR = useCallback(
    (workItem: string, drawingRef: string, projectId: string) => {
      void runMutation(
        dyarFetch('/api/irs', {
          method: 'POST',
          body: JSON.stringify({ workItem, drawingRef, projectId }),
        }),
        lang === 'ar' ? 'تم إرسال طلب الاستلام لمهندس الجودة' : 'IR submitted to QC Engineer'
      );
    },
    [lang, runMutation]
  );

  const submitDailyReport = useCallback(
    (workers: number, weather: string, activities: string, projectId: string) => {
      void runMutation(
        dyarFetch('/api/daily-reports', {
          method: 'POST',
          body: JSON.stringify({ workers, weather, activities, projectId }),
        }),
        lang === 'ar' ? 'تم إرسال التقرير اليومي' : 'Daily Site Report submitted'
      );
    },
    [lang, runMutation]
  );

  const resolveSnag = useCallback(
    (snagId: string) => {
      void runMutation(
        dyarFetch(`/api/snags/${encodeURIComponent(snagId)}/resolve`, { method: 'PATCH' }),
        lang === 'ar' ? 'تم طلب إعادة الاستلام' : 'Re-inspection requested'
      );
    },
    [lang, runMutation]
  );

  const submitMaterialRequest = useCallback(
    (material: string, qty: number, projectId: string) => {
      void runMutation(
        dyarFetch('/api/material-requests', {
          method: 'POST',
          body: JSON.stringify({ material, qty, projectId }),
        }),
        lang === 'ar'
          ? 'تم إرسال طلب الخامات للمكتب الفني'
          : 'Material Request sent to Technical Office'
      );
    },
    [lang, runMutation]
  );

  const markAllNotificationsRead = useCallback(() => {
    void dyarFetch('/api/notifications/read-all', { method: 'POST' }).then(setState).catch(failToast);
  }, [failToast]);

  const resetDemoData = useCallback(() => {
    void runMutation(
      dyarFetch('/api/reset-demo', { method: 'POST' }),
      lang === 'ar' ? 'تمت استعادة البيانات الافتراضية' : 'Default ERP data restored'
    );
  }, [lang, runMutation]);

  const exportBackup = useCallback(async () => {
    return dyarRequest<DyarBackup>('/api/backup');
  }, []);

  const importBackup = useCallback(
    (backup: DyarBackup) => {
      void dyarFetch('/api/backup/import', {
        method: 'POST',
        body: JSON.stringify(backup),
      })
        .then((next) => {
          setState(next);
          setStateReady(true);
          stateReadyRef.current = true;
          showToast(lang === 'ar' ? 'تم استيراد النسخة الاحتياطية' : 'Backup imported successfully');
        })
        .catch(failToast);
    },
    [failToast, lang, showToast]
  );

  const wipeOperationalData = useCallback(() => {
    void runMutation(
      dyarFetch('/api/data/wipe', { method: 'POST' }),
      lang === 'ar' ? 'تم مسح البيانات التشغيلية' : 'Operational data wiped'
    );
  }, [lang, runMutation]);

  const retryApi = useCallback(() => {
    resetNetworkSafety();
    if (!session) {
      setAuthNonce((value) => value + 1);
      return;
    }
    lastLoadedEpoch.current = -1;
    setStateEpoch((value) => value + 1);
  }, [session]);

  const login = useCallback(async (username: string, password: string) => {
    const result = await dyarRequest<{ user: AuthSessionUser; token: string; coreValues?: CoreValuesPayload }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    resetNetworkSafety();
    setMemorySessionToken(result.token);
    setApiCacheIdentity(sessionCacheIdentity(result.user));
    setSession(result.user);
    setCoreValues(result.coreValues || null);
    setAuthChecked(true);
    setApiError(null);
    setApiLoading(false);
    lastLoadedEpoch.current = -1;
    setStateReady(false);
    stateReadyRef.current = false;
    setState(EMPTY_ERP_STATE);
    if (!result.coreValues?.required) {
      setStateEpoch((value) => value + 1);
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await dyarRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network failures on logout
    }
    broadcastLogout();
    stopSyncCoordinator();
    setMemorySessionToken(null);
    setApiCacheIdentity(null);
    setSession(null);
    setCoreValues(null);
    setState(EMPTY_ERP_STATE);
    setStateReady(false);
    stateReadyRef.current = false;
    lastLoadedEpoch.current = -1;
    setStateError(null);
  }, []);

  const acknowledgeCoreValues = useCallback(async (keys: string[]) => {
    const result = await dyarRequest<{ ok: boolean; coreValues: CoreValuesPayload }>(
      '/api/auth/core-values/acknowledge',
      { method: 'POST', body: JSON.stringify({ keys, valuesVersion: coreValues?.valuesVersion }) }
    );
    setCoreValues(result.coreValues);
    if (!result.coreValues.required) {
      lastLoadedEpoch.current = -1;
      setStateEpoch((value) => value + 1);
    }
  }, [coreValues?.valuesVersion]);

  useEffect(() => {
    setCoreValuesRequiredListener((details) => {
      const items = Array.isArray(details.items) ? (details.items as CoreValuesPayload['items']) : coreValues?.items || [];
      setCoreValues({
        required: true,
        businessDate: String(details.businessDate || coreValues?.businessDate || ''),
        valuesVersion: String(details.valuesVersion || coreValues?.valuesVersion || ''),
        acknowledgedAt: null,
        items,
      });
      stopSyncCoordinator();
    });
    return () => setCoreValuesRequiredListener(null);
  }, [coreValues?.businessDate, coreValues?.items, coreValues?.valuesVersion]);

  useEffect(() => {
    if (!session) return;
    const rollIfNewCairoDay = () => {
      const today = cairoBusinessDate();
      setCoreValues((current) => {
        if (!current || current.required || !current.businessDate || current.businessDate === today) {
          return current;
        }
        stopSyncCoordinator();
        return { ...current, required: true, businessDate: today, acknowledgedAt: null };
      });
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') rollIfNewCairoDay();
    };
    window.addEventListener('focus', rollIfNewCairoDay);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', rollIfNewCairoDay);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [session]);

  const hasPermission = useCallback(
    (code: string) => Boolean(session?.isRoot || session?.permissions.includes(code)),
    [session]
  );

  return (
    <DyarContext.Provider
      value={{
        lang,
        setLang,
        toggleLang,
        role,
        setRole,
        activeModule,
        setActiveModule,
        state,
        toast,
        toastTone,
        showToast,
        fmtNum,
        fmtCurrency,
        fmtDate,
        fmtTime,
        fmtDateTime,
        apiLoading,
        apiError,
        retryApi,
        stateReady,
        stateError,
        decideApproval,
        addLead,
        sendDrawingRequest,
        addLeadFollowUp,
        convertLeadToProject,
        addProject,
        updateIRChecklist,
        decideIR,
        toggleIRSignedScan,
        toggleAttendance,
        createStaff,
        approvePayroll,
        assignTask,
        completeTask,
        submitFieldIR,
        submitDailyReport,
        resolveSnag,
        submitMaterialRequest,
        markAllNotificationsRead,
        resetDemoData,
        exportBackup,
        importBackup,
        wipeOperationalData,
        session,
        coreValues,
        login,
        logout,
        acknowledgeCoreValues,
        hasPermission,
      }}
    >
      {!authChecked || (apiLoading && !session) ? (
        <AuthSplash message="جاري التحقق من الجلسة... / Checking session..." />
      ) : apiError ? (
        <div className="min-h-screen flex items-center justify-center bg-background text-on-background p-6">
          <div className="max-w-lg flex flex-col gap-4 text-center">
            <ErrorState message={apiError} className="text-center text-body-lg" />
            <Button type="button" onClick={retryApi} className="self-center">
              {lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}
            </Button>
          </div>
        </div>
      ) : (
        children
      )}
    </DyarContext.Provider>
  );
}

export function useDyar() {
  const ctx = useContext(DyarContext);
  if (!ctx) {
    throw new Error('useDyar must be used within DyarProvider');
  }
  return ctx;
}
