'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { DyarShell } from '@/components/dyar-shell';
import { ExecutiveDashboardScreen } from '@/components/screens/executive-dashboard';
import { CrmShell } from '@/components/screens/crm-shell';
import { QualityControlScreen } from '@/components/screens/quality-control';
import { HrEngineersScreen } from '@/components/screens/hr-engineers';
import { MobileFieldScreen } from '@/components/screens/mobile-field';
import { ErpModuleView } from '@/components/screens/erp-modules';
import { TechShell } from '@/components/screens/tech-shell';
import { QuotesShell } from '@/components/screens/quotes-shell';
import { SettingsScreen } from '@/components/screens/settings-screen';
import { ReportsScreen } from '@/components/screens/reports-screen';
import { ProjectsScreen } from '@/components/screens/projects-screen';
import { LoginScreen } from '@/components/screens/login-screen';
import { CoreValuesScreen } from '@/components/screens/core-values-screen';
import { AdminScreen } from '@/components/screens/admin-screen';
import { ModuleSkeleton } from '@/components/screens/module-skeleton';
import { Button, ErrorState, Page } from '@/components/ui';
import { useDyar } from '@/lib/dyar-context';
import { moduleNeedsErpState } from '@/lib/erp-state';
import { hrefForModule, parseAppLocation } from '@/lib/nav/routes';
import { SyncConnectionDot } from '@/components/sync-connection-dot';

function ModuleOutlet() {
  const { activeModule, setActiveModule, session, lang, stateReady, stateError, retryApi } = useDyar();
  const pathname = usePathname() || '/';
  const searchParams = useSearchParams();
  const router = useRouter();
  const location = parseAppLocation(pathname, searchParams.toString());
  const [openNewTaskFlag, setOpenNewTaskFlag] = useState(false);
  const [openNewProjectFlag, setOpenNewProjectFlag] = useState(false);
  const [mobileInitialTab, setMobileInitialTab] = useState<'ir' | 'dsr' | 'snag' | 'mr'>('ir');

  const handleQuickAction = (action: 'newLead' | 'newTask' | 'newIR' | 'newMR' | 'newProject') => {
    if (action === 'newLead') setActiveModule('sales');
    else if (action === 'newTask') {
      setOpenNewTaskFlag(true);
      setActiveModule('hr');
    } else if (action === 'newIR') {
      setMobileInitialTab('ir');
      setActiveModule('field');
    } else if (action === 'newMR') {
      setMobileInitialTab('mr');
      setActiveModule('field');
    } else if (action === 'newProject') {
      setOpenNewProjectFlag(true);
      setActiveModule('projects');
    }
  };

  useEffect(() => {
    if (!location.valid) router.replace(hrefForModule(location.module));
  }, [location.valid, location.module, router]);

  const waitingForState = moduleNeedsErpState(activeModule) && !stateReady;

  const renderModule = () => {
    if (waitingForState) {
      if (stateError) {
        return (
          <Page>
            <ErrorState message={stateError} />
            <Button type="button" onClick={retryApi} className="self-start">
              {lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}
            </Button>
          </Page>
        );
      }
      return <ModuleSkeleton />;
    }
    if (activeModule === 'overview') return <ExecutiveDashboardScreen />;
    if (activeModule === 'sales') return <CrmShell />;
    if (activeModule === 'tech') return <TechShell />;
    if (activeModule === 'quotes') return <QuotesShell />;
    if (activeModule === 'qc') return <QualityControlScreen />;
    if (activeModule === 'hr') {
      return <HrEngineersScreen initialTaskModal={openNewTaskFlag} onClearModalFlag={() => setOpenNewTaskFlag(false)} />;
    }
    if (activeModule === 'field') return <MobileFieldScreen initialTab={location.view === 'dsr' || location.view === 'snag' || location.view === 'mr' ? location.view : mobileInitialTab} />;
    if (activeModule === 'admin') return <AdminScreen />;
    if (activeModule === 'settings') return <SettingsScreen />;
    if (activeModule === 'reports') return <ReportsScreen />;
    if (activeModule === 'projects') {
      return (
        <ProjectsScreen
          initialCreateOpen={openNewProjectFlag}
          onClearCreateFlag={() => setOpenNewProjectFlag(false)}
          recordId={location.recordId}
          view={location.view}
        />
      );
    }
    return <ErpModuleView moduleId={activeModule} />;
  };

  if (!session) return null;

  return (
    <DyarShell onQuickAction={handleQuickAction} syncSlot={<SyncConnectionDot />}>
      <AnimatePresence initial={false}>
        <motion.div
          key={activeModule}
          initial={false}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
        >
          {renderModule()}
        </motion.div>
      </AnimatePresence>
    </DyarShell>
  );
}

export function DyarWorkspace() {
  const { session, login, logout, lang, toggleLang, coreValues, acknowledgeCoreValues } = useDyar();
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginBusy, setLoginBusy] = useState(false);
  const [ackError, setAckError] = useState<string | null>(null);
  const [ackBusy, setAckBusy] = useState(false);

  if (!session) {
    return (
      <LoginScreen
        lang={lang}
        onToggleLang={toggleLang}
        error={loginError}
        busy={loginBusy}
        onSubmit={async (username, password) => {
          setLoginBusy(true);
          setLoginError(null);
          try {
            await login(username, password);
          } catch (error) {
            setLoginError(error instanceof Error ? error.message : 'Invalid credentials');
          } finally {
            setLoginBusy(false);
          }
        }}
      />
    );
  }

  if (coreValues?.required) {
    return (
      <CoreValuesScreen
        lang={lang}
        payload={coreValues}
        busy={ackBusy}
        error={ackError}
        onToggleLang={toggleLang}
        onLogout={logout}
        onAcknowledge={async (keys) => {
          setAckBusy(true);
          setAckError(null);
          try {
            await acknowledgeCoreValues(keys);
          } catch (error) {
            setAckError(error instanceof Error ? error.message : lang === 'ar' ? 'تعذر حفظ الإقرار' : 'Could not save acknowledgement');
          } finally {
            setAckBusy(false);
          }
        }}
      />
    );
  }

  return (
    <Suspense fallback={<ModuleSkeleton />}>
      <ModuleOutlet />
    </Suspense>
  );
}
