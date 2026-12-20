import React, { useEffect, useState } from 'react';
import { AppShell } from './components/AppShell';
import { AuditModule } from './components/AuditModule';
import { AuthScreen } from './components/AuthScreen';
import { CaisseModule } from './components/CaisseModule';
import { ComptabiliteModule } from './components/ComptabiliteModule';
import { CongesModule } from './components/CongesModule';
import { CreateCompanyPanel } from './components/CreateCompanyPanel';
import { DashboardModule } from './components/DashboardModule';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FormationsEvaluationsModule } from './components/FormationsEvaluationsModule';
import { GueriteModule } from './components/GueriteModule';
import { PaieModule } from './components/PaieModule';
import { PresencesModule } from './components/PresencesModule';
import { RecrutementModule } from './components/RecrutementModule';
import { SalariesModule } from './components/SalariesModule';
import { SettingsModule } from './components/SettingsModule';
import { StockModule } from './components/StockModule';
import { TiersModule } from './components/TiersModule';
import { UsersModule } from './components/UsersModule';
import { VentesAchatsTvaModule } from './components/VentesAchatsTvaModule';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { isPlatformCreatorEmail } from './services/authService';
import { ModuleId, ROLE_PERMISSIONS } from './types';

function WorkspaceRouter() {
  const { authReady, firebaseUser, session, loadingSession } = useAuth();
  const [activeModule, setActiveModule] = useState<ModuleId>('dashboard');
  const [createCompanyActive, setCreateCompanyActive] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<'general' | 'departements'>('general');

  const isPlatformCreator = Boolean(
    session &&
      firebaseUser &&
      isPlatformCreatorEmail(session.utilisateur.email) &&
      isPlatformCreatorEmail(firebaseUser.email)
  );

  useEffect(() => {
    if (!session) {
      setCreateCompanyActive(false);
      return;
    }
    const role = session.utilisateur.role;
    if (role === 'guerite') {
      setActiveModule('guerite');
      setCreateCompanyActive(false);
      return;
    }
    const perms = ROLE_PERMISSIONS[role];
    if (perms[activeModule] === 'none') {
      setActiveModule('dashboard');
    }
  }, [session, activeModule]);

  const handleSelectModule = (id: ModuleId) => {
    setCreateCompanyActive(false);
    if (id === 'parametres') {
      setSettingsInitialTab('general');
    }
    setActiveModule(id);
  };

  const openDepartementsSettings = () => {
    setCreateCompanyActive(false);
    setSettingsInitialTab('departements');
    setActiveModule('parametres');
  };

  const openCreateCompany = () => {
    if (!isPlatformCreator) return;
    setCreateCompanyActive(true);
  };

  if (!authReady || loadingSession) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="min-h-screen flex flex-col items-center justify-center gap-4 bg-[#f4f6fa] dark:bg-slate-950 text-slate-600 dark:text-slate-300 px-4"
      >
        <svg
          className="w-12 h-12 text-[#1f4e93] dark:text-blue-400 animate-spin"
          viewBox="0 0 48 48"
          fill="none"
          aria-hidden="true"
        >
          {Array.from({ length: 12 }).map((_, i) => {
            const angle = ((i * 30 - 90) * Math.PI) / 180;
            const cx = 24 + 16 * Math.cos(angle);
            const cy = 24 + 16 * Math.sin(angle);
            const opacity = 0.12 + ((i + 1) / 12) * 0.88;
            return (
              <circle
                key={i}
                cx={cx}
                cy={cy}
                r={2.5}
                fill="currentColor"
                fillOpacity={opacity}
              />
            );
          })}
        </svg>
        <span className="text-sm font-medium text-center">
          Chargement de votre espace sécurisé S.I.G.R.H...
        </span>
      </div>
    );
  }

  if (!firebaseUser || !session) {
    return <AuthScreen />;
  }

  const renderModule = () => {
    if (createCompanyActive && isPlatformCreator) {
      return (
        <div className="max-w-3xl">
          <CreateCompanyPanel
            hasExistingSession
            currentEntrepriseId={session.entreprise.id}
            onSuccessSelf={() => {
              setCreateCompanyActive(false);
              setActiveModule('comptabilite');
            }}
            onActiveCompanyDeleted={(hasNextSession) => {
              setCreateCompanyActive(false);
              if (hasNextSession) {
                setActiveModule('dashboard');
              }
            }}
          />
        </div>
      );
    }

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
      case 'ventes_achats':
        return <VentesAchatsTvaModule />;
      case 'stock':
        return <StockModule />;
      case 'caisse':
        return <CaisseModule />;
      case 'comptabilite':
        return <ComptabiliteModule />;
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
    <AppShell
      activeModule={activeModule}
      createCompanyActive={createCompanyActive && isPlatformCreator}
      onSelectModule={handleSelectModule}
      onOpenCreateCompany={isPlatformCreator ? openCreateCompany : undefined}
    >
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
