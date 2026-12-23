'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { INITIAL_STATE, ROLES } from './dyar-data';
import { moneyFormat } from './money';
import { API_URL, DyarApiError, dyarFetch, dyarRequest, setMemorySessionToken } from './dyar-api';
import {
  AppAccount,
  AuthSessionUser,
  CheckVal,
  DyarBackup,
  DyarErpState,
  IRStatus,
  Lang,
  Lead,
  ModuleId,
  NewProjectInput,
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
  showToast: (msg: string) => void;
  fmtNum: (val: number) => string;
  fmtCurrency: (val: number | string | null | undefined) => string;
  fmtDate: (iso: string) => string;
  fmtTime: (iso: string) => string;
  fmtDateTime: (iso: string) => string;
  apiLoading: boolean;
  apiError: string | null;
  retryApi: () => void;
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
  assignTask: (empId: string, title: string, arProj: string, enProj: string) => void;
  completeTask: (taskId: string) => void;
  submitFieldIR: (workItem: string, drawingRef: string, arProj?: string, enProj?: string) => void;
  submitDailyReport: (
    workers: number,
    weather: string,
    activities: string,
    arProj?: string,
    enProj?: string
  ) => void;
  resolveSnag: (snagId: string) => void;
  submitMaterialRequest: (material: string, qty: number, arProj?: string, enProj?: string) => void;
  markAllNotificationsRead: () => void;
  resetDemoData: () => void;
  accounts: AppAccount[];
  activeAccount: AppAccount | null;
  setActiveAccountId: (id: string) => void;
  createAccount: (input: {
    username: string;
    password: string;
    arName: string;
    enName: string;
    email?: string;
    phone?: string;
    role: RoleId;
    modules: ModuleId[];
    initialsAr?: string;
    initialsEn?: string;
  }) => void;
  updateAccount: (id: string, input: Record<string, unknown>) => void;
  deleteAccount: (id: string) => void;
  exportBackup: () => Promise<DyarBackup>;
  importBackup: (backup: DyarBackup) => void;
  wipeOperationalData: () => void;
  session: AuthSessionUser | null;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  hasPermission: (code: string) => boolean;
}

const STORAGE_KEY_LANG = 'dyar_lang';
const STORAGE_KEY_ROLE = 'dyar_role';
const STORAGE_KEY_ACCOUNT = 'dyar_account';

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

function readStoredAccount(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(STORAGE_KEY_ACCOUNT);
  } catch {
    return null;
  }
}

const DyarContext = createContext<DyarContextValue | null>(null);

export function DyarProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(readStoredLang);
  const [role, setRoleState] = useState<RoleId>(readStoredRole);
  const [activeModule, setActiveModule] = useState<ModuleId>('overview');
  const [state, setState] = useState<DyarErpState>(INITIAL_STATE);
  const [toast, setToast] = useState<string | null>(null);
  const [apiLoading, setApiLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);
  const [loadNonce, setLoadNonce] = useState(0);
  const [accounts, setAccounts] = useState<AppAccount[]>([]);
  const [activeAccountId, setActiveAccountIdState] = useState<string | null>(readStoredAccount);
  const [session, setSession] = useState<AuthSessionUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const loadState = useCallback(async () => {
    await Promise.resolve();
    setApiLoading(true);
    setApiError(null);
    try {
      try {
        const me = await dyarRequest<{ user: AuthSessionUser }>('/api/auth/me');
        setSession(me.user);
        setAuthChecked(true);
      } catch (error) {
        setSession(null);
        setAuthChecked(true);
        if (error instanceof DyarApiError && (error.status === 401 || error.status === 403)) {
          setApiLoading(false);
          return;
        }
        throw error;
      }
      const next = await dyarFetch('/api/state');
      setState(next);
      try {
        const nextAccounts = await dyarRequest<AppAccount[]>('/api/accounts');
        setAccounts(nextAccounts);
        setActiveAccountIdState((current) => {
          const saved =
            current || (typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY_ACCOUNT) : null);
          const chosen =
            saved && nextAccounts.some((account) => account.id === saved && account.isActive)
              ? saved
              : nextAccounts.find(
                  (account) => account.isActive && (account.role === 'ceo' || account.role === 'superadmin')
                )?.id ||
                nextAccounts.find((account) => account.isActive)?.id ||
                null;
          if (chosen) {
            try {
              localStorage.setItem(STORAGE_KEY_ACCOUNT, chosen);
            } catch {
              // Ignore storage failures
            }
            const account = nextAccounts.find((item) => item.id === chosen);
            if (account) {
              setRoleState(account.role);
            }
          }
          return chosen;
        });
      } catch {
        setAccounts([]);
      }
    } catch {
      setApiError(
        lang === 'ar'
          ? `تعذر الاتصال بخادم ديار على ${API_URL}. شغّل الـ API ثم أعد المحاولة.`
          : `Cannot reach the DYAR API at ${API_URL}. Start the API server and retry.`
      );
    } finally {
      setApiLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      await loadState();
    })();
    return () => {
      cancelled = true;
    };
  }, [loadState, loadNonce]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      localStorage.setItem(STORAGE_KEY_LANG, next);
    } catch {
      // Ignore storage failures
    }
  }, []);

  const toggleLang = useCallback(() => {
    setLang(lang === 'ar' ? 'en' : 'ar');
  }, [lang, setLang]);

  const setRole = useCallback((next: RoleId) => {
    setRoleState(next);
    try {
      localStorage.setItem(STORAGE_KEY_ROLE, next);
    } catch {
      // Ignore storage failures
    }
  }, []);

  const showToast = useCallback((msg: string) => {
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
    showToast(lang === 'ar' ? 'تعذر حفظ التغيير على الخادم' : 'Could not save the change to the server');
  }, [lang, showToast]);

  const runMutation = useCallback(
    async (request: Promise<DyarErpState>, successMessage: string) => {
      try {
        const next = await request;
        setState(next);
        showToast(successMessage);
      } catch {
        failToast();
      }
    },
    [failToast, showToast]
  );

  const decideApproval = useCallback(
    (id: string) => {
      void runMutation(
        dyarFetch(`/api/approvals/${encodeURIComponent(id)}/decide`, { method: 'POST' }),
        lang === 'ar' ? `تم تسجيل القرار بنجاح: ${id}` : `Executive decision recorded: ${id}`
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
      void runMutation(
        dyarRequest(`/api/crm/leads/${encodeURIComponent(leadId)}/initialize-project`, {
          method: 'POST',
          body: JSON.stringify({ managerUserId }),
        }).then(() => dyarFetch('/api/state')),
        lang === 'ar'
          ? 'تم إنشاء مشروع تمهيدي دون تحويل العميل'
          : 'Preliminary project created without converting the customer'
      );
    },
    [lang, runMutation]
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
    (empId: string, title: string, arProj: string, enProj: string) => {
      void runMutation(
        dyarFetch('/api/tasks', {
          method: 'POST',
          body: JSON.stringify({ empId, title, arProj, enProj }),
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
    (workItem: string, drawingRef: string, arProj?: string, enProj?: string) => {
      void runMutation(
        dyarFetch('/api/irs', {
          method: 'POST',
          body: JSON.stringify({ workItem, drawingRef, arProj, enProj }),
        }),
        lang === 'ar' ? 'تم إرسال طلب الاستلام لمهندس الجودة' : 'IR submitted to QC Engineer'
      );
    },
    [lang, runMutation]
  );

  const submitDailyReport = useCallback(
    (workers: number, weather: string, activities: string, arProj?: string, enProj?: string) => {
      void runMutation(
        dyarFetch('/api/daily-reports', {
          method: 'POST',
          body: JSON.stringify({ workers, weather, activities, arProj, enProj }),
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
    (material: string, qty: number, arProj?: string, enProj?: string) => {
      void runMutation(
        dyarFetch('/api/material-requests', {
          method: 'POST',
          body: JSON.stringify({ material, qty, arProj, enProj }),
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

  const activeAccount = accounts.find((account) => account.id === activeAccountId) || null;

  const setActiveAccountId = useCallback(
    (id: string) => {
      const account = accounts.find((item) => item.id === id);
      setActiveAccountIdState(id);
      try {
        localStorage.setItem(STORAGE_KEY_ACCOUNT, id);
      } catch {
        // Ignore storage failures
      }
      if (account) {
        setRole(account.role);
      }
    },
    [accounts, setRole]
  );

  const createAccount = useCallback(
    (input: {
      username: string;
      password: string;
      arName: string;
      enName: string;
      email?: string;
      phone?: string;
      role: RoleId;
      modules: ModuleId[];
      initialsAr?: string;
      initialsEn?: string;
    }) => {
      void dyarRequest<AppAccount[]>('/api/accounts', {
        method: 'POST',
        body: JSON.stringify(input),
      })
        .then((next) => {
          setAccounts(next);
          showToast(lang === 'ar' ? 'تم إنشاء الحساب بنجاح' : 'Account created successfully');
        })
        .catch(failToast);
    },
    [failToast, lang, showToast]
  );

  const updateAccount = useCallback(
    (id: string, input: Record<string, unknown>) => {
      void dyarRequest<AppAccount[]>(`/api/accounts/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      })
        .then((next) => {
          setAccounts(next);
          showToast(lang === 'ar' ? 'تم تحديث الحساب' : 'Account updated');
        })
        .catch(failToast);
    },
    [failToast, lang, showToast]
  );

  const deleteAccount = useCallback(
    (id: string) => {
      void dyarRequest<AppAccount[]>(`/api/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' })
        .then((next) => {
          setAccounts(next);
          showToast(lang === 'ar' ? 'تم حذف الحساب' : 'Account deleted');
        })
        .catch(failToast);
    },
    [failToast, lang, showToast]
  );

  const exportBackup = useCallback(async () => {
    return dyarRequest<DyarBackup>('/api/backup');
  }, []);

  const importBackup = useCallback(
    (backup: DyarBackup) => {
      void dyarFetch('/api/backup/import', {
        method: 'POST',
        body: JSON.stringify(backup),
      })
        .then(async (next) => {
          setState(next);
          const nextAccounts = await dyarRequest<AppAccount[]>('/api/accounts');
          setAccounts(nextAccounts);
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
    setLoadNonce((value) => value + 1);
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const result = await dyarRequest<{ user: AuthSessionUser; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    setMemorySessionToken(result.token);
    setSession(result.user);
    setLoadNonce((value) => value + 1);
  }, []);

  const logout = useCallback(async () => {
    try {
      await dyarRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network failures on logout
    }
    setMemorySessionToken(null);
    setSession(null);
  }, []);

  const hasPermission = useCallback(
    (code: string) => Boolean(session?.permissions.includes(code)),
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
        showToast,
        fmtNum,
        fmtCurrency,
        fmtDate,
        fmtTime,
        fmtDateTime,
        apiLoading,
        apiError,
        retryApi,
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
        approvePayroll,
        assignTask,
        completeTask,
        submitFieldIR,
        submitDailyReport,
        resolveSnag,
        submitMaterialRequest,
        markAllNotificationsRead,
        resetDemoData,
        accounts,
        activeAccount,
        setActiveAccountId,
        createAccount,
        updateAccount,
        deleteAccount,
        exportBackup,
        importBackup,
        wipeOperationalData,
        session,
        login,
        logout,
        hasPermission,
      }}
    >
      {!authChecked || (session && apiLoading) ? (
        <div className="min-h-screen flex items-center justify-center bg-background text-on-background">
          <p className="font-body text-body-lg">
            {lang === 'ar' ? 'جاري تحميل بيانات ديار...' : 'Loading DYAR data...'}
          </p>
        </div>
      ) : apiError ? (
        <div className="min-h-screen flex items-center justify-center bg-background text-on-background p-6">
          <div className="max-w-lg flex flex-col gap-4 text-center">
            <p className="font-body text-body-lg">{apiError}</p>
            <button
              type="button"
              onClick={retryApi}
              className="px-4 py-2 rounded bg-primary text-on-primary font-label text-label-md self-center"
            >
              {lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}
            </button>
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
