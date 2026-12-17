import React, { useEffect, useState } from 'react';
import { AppShell } from './components/AppShell';
import { AuditModule } from './components/AuditModule';
import { AuthScreen } from './components/AuthScreen';
import { CaisseModule } from './components/CaisseModule';
import { CongesModule } from './components/CongesModule';
import { DashboardModule } from './components/DashboardModule';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FormationsEvaluationsModule } from './components/FormationsEvaluationsModule';
import { GueriteModule } from './components/GueriteModule';
import { PaieModule } from './components/PaieModule';
import { PresencesModule } from './components/PresencesModule';
import { RecrutementModule } from './components/RecrutementModule';
import { SalariesModule } from './components/SalariesModule';
import { SettingsModule } from './components/SettingsModule';
import { TiersModule } from './components/TiersModule';
import { UsersModule } from './components/UsersModule';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ModuleId, ROLE_PERMISSIONS } from './types';

function WorkspaceRouter() {
  const { authReady, firebaseUser, session, loadingSession } = useAuth();
  const [activeModule, setActiveModule] = useState<ModuleId>('dashboard');
  const [settingsInitialTab, setSettingsInitialTab] = useState<'general' | 'departements'>('general');

  useEffect(() => {
    if (!session) return;
    const role = session.utilisateur.role;
    if (role === 'guerite') {
      setActiveModule('guerite');
      return;
    }
    const perms = ROLE_PERMISSIONS[role];
    if (perms[activeModule] === 'none') {
      setActiveModule('dashboard');
    }
  }, [session, activeModule]);

  const handleSelectModule = (id: ModuleId) => {
    if (id === 'parametres') {
      setSettingsInitialTab('general');
    }
    setActiveModule(id);
  };

  const openDepartementsSettings = () => {
    setSettingsInitialTab('departements');
    setActiveModule('parametres');
  };

  if (!authReady || loadingSession) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 text-sm">
        Chargement de votre espace sécurisé S.I.G.R.H...
      </div>
    );
  }

  if (!firebaseUser || !session) {
    return <AuthScreen />;
  }

  const renderModule = () => {
    switch (activeModule) {
      case 'dashboard':
        return <DashboardModule onNavigate={handleSelectModule} />;
      case 'salaries':
        return <SalariesModule onOpenDepartementsSettings={openDepartementsSettings} />;
      case 'conges':
        return <CongesModule />;
      case 'presences':
        return <PresencesModule />;
      case 'formations_evaluations':
        return <FormationsEvaluationsModule />;
      case 'recrutement':
        return <RecrutementModule onOpenDepartementsSettings={openDepartementsSettings} />;
      case 'paie':
        return <PaieModule />;
      case 'tiers':
        return <TiersModule />;
      case 'caisse':
        return <CaisseModule />;
      case 'guerite':
        return <GueriteModule />;
      case 'utilisateurs':
        return <UsersModule />;
      case 'audit':
        return <AuditModule />;
      case 'parametres':
        return <SettingsModule initialTab={settingsInitialTab} />;
      default:
        return <DashboardModule onNavigate={handleSelectModule} />;
    }
  };

  return (
    <AppShell activeModule={activeModule} onSelectModule={handleSelectModule}>
      {renderModule()}
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <WorkspaceRouter />
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
