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

function DyarWorkspace() {
  const { activeModule, setActiveModule } = useDyar();
  const [openNewLeadFlag, setOpenNewLeadFlag] = useState(false);
  const [openNewTaskFlag, setOpenNewTaskFlag] = useState(false);
  const [mobileInitialTab, setMobileInitialTab] = useState<'ir' | 'dsr' | 'snag' | 'mr'>('ir');

  const handleQuickAction = (action: 'newLead' | 'newTask' | 'newIR' | 'newMR') => {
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
    }
  };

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
          {activeModule === 'settings' && <SettingsScreen />}
          {activeModule === 'reports' && <ReportsScreen />}
          {activeModule !== 'overview' &&
            activeModule !== 'sales' &&
            activeModule !== 'qc' &&
            activeModule !== 'hr' &&
            activeModule !== 'field' &&
            activeModule !== 'settings' &&
            activeModule !== 'reports' && <ErpModuleView moduleId={activeModule} />}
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
