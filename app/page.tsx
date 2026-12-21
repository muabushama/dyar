'use client';

import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { DyarProvider, useDyar } from '@/lib/dyar-context';
import { DyarShell } from '@/components/dyar-shell';
import { ExecutiveDashboardScreen } from '@/components/screens/executive-dashboard';
import { SalesCrmScreen } from '@/components/screens/sales-crm';
import { QualityControlScreen } from '@/components/screens/quality-control';
import { HrEngineersScreen } from '@/components/screens/hr-engineers';
import { MobileFieldScreen } from '@/components/screens/mobile-field';
import { ErpModuleView } from '@/components/screens/erp-modules';
import { SettingsScreen } from '@/components/screens/settings-screen';
import { ReportsScreen } from '@/components/screens/reports-screen';
import { ProjectsScreen } from '@/components/screens/projects-screen';
import { LoginScreen } from '@/components/screens/login-screen';
import { AdminScreen } from '@/components/screens/admin-screen';

function DyarWorkspace() {
  const { activeModule, setActiveModule, session, login, lang, toggleLang } = useDyar();
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginBusy, setLoginBusy] = useState(false);
  const [openNewLeadFlag, setOpenNewLeadFlag] = useState(false);
  const [openNewTaskFlag, setOpenNewTaskFlag] = useState(false);
  const [openNewProjectFlag, setOpenNewProjectFlag] = useState(false);
  const [mobileInitialTab, setMobileInitialTab] = useState<'ir' | 'dsr' | 'snag' | 'mr'>('ir');

  const handleQuickAction = (action: 'newLead' | 'newTask' | 'newIR' | 'newMR' | 'newProject') => {
    if (action === 'newLead') {
      setOpenNewLeadFlag(true);
      setActiveModule('sales');
    } else if (action === 'newTask') {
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

  return (
    <DyarShell onQuickAction={handleQuickAction}>
      <AnimatePresence mode="wait">
        <motion.div
          key={activeModule}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.15 }}
        >
          {activeModule === 'overview' && <ExecutiveDashboardScreen />}
          {activeModule === 'sales' && (
            <SalesCrmScreen
              initialNewLeadModal={openNewLeadFlag}
              onClearModalFlag={() => setOpenNewLeadFlag(false)}
            />
          )}
          {activeModule === 'qc' && <QualityControlScreen />}
          {activeModule === 'hr' && (
            <HrEngineersScreen
              initialTaskModal={openNewTaskFlag}
              onClearModalFlag={() => setOpenNewTaskFlag(false)}
            />
          )}
          {activeModule === 'field' && <MobileFieldScreen initialTab={mobileInitialTab} />}
          {activeModule === 'admin' && <AdminScreen />}
          {activeModule === 'settings' && <SettingsScreen />}
          {activeModule === 'reports' && <ReportsScreen />}
          {activeModule === 'projects' && (
            <ProjectsScreen
              initialCreateOpen={openNewProjectFlag}
              onClearCreateFlag={() => setOpenNewProjectFlag(false)}
            />
          )}
          {activeModule !== 'overview' &&
            activeModule !== 'sales' &&
            activeModule !== 'qc' &&
            activeModule !== 'hr' &&
            activeModule !== 'field' &&
            activeModule !== 'settings' &&
            activeModule !== 'admin' &&
            activeModule !== 'reports' &&
            activeModule !== 'projects' && <ErpModuleView moduleId={activeModule} />}
        </motion.div>
      </AnimatePresence>
    </DyarShell>
  );
}

export default function HomePage() {
  return (
    <DyarProvider>
      <DyarWorkspace />
    </DyarProvider>
  );
}
