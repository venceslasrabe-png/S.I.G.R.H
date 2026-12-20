import React, { useState } from 'react';
import {
  Award,
  BookOpen,
  Boxes,
  Briefcase,
  Building2,
  CalendarDays,
  Clock,
  FileSpreadsheet,
  FileText,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PlusCircle,
  Settings,
  Shield,
  Sun,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { BRAND_COLORS, ROLE_COLOR_CLASSES } from '../lib/colorCodes';
import { isPlatformCreatorEmail } from '../services/authService';
import { ModuleId, ROLE_META, ROLE_PERMISSIONS } from '../types';
import { CompanyLogo } from './CompanyLogo';

export interface NavItemConfig {
  id: ModuleId;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  implemented: boolean;
}

export const NAV_ITEMS: NavItemConfig[] = [
  { id: 'dashboard', label: 'Tableau de bord', shortLabel: 'Accueil', icon: LayoutDashboard, implemented: true },
  { id: 'salaries', label: 'Salariés', shortLabel: 'Salariés', icon: Users, implemented: true },
  { id: 'conges', label: 'Congés', shortLabel: 'Congés', icon: CalendarDays, implemented: true },
  { id: 'presences', label: 'Présences', shortLabel: 'Présences', icon: Clock, implemented: true },
  { id: 'formations_evaluations', label: 'Formations & Éval.', shortLabel: 'Formations', icon: Award, implemented: true },
  { id: 'recrutement', label: 'Recrutement', shortLabel: 'Recrut.', icon: Briefcase, implemented: true },
  { id: 'paie', label: 'Paie & Bulletins', shortLabel: 'Paie', icon: FileSpreadsheet, implemented: true },
  { id: 'tiers', label: 'Clients & Fournisseurs', shortLabel: 'Tiers', icon: Building2, implemented: true },
  { id: 'ventes_achats', label: 'Ventes, Achats & TVA', shortLabel: 'Ventes/TVA', icon: FileText, implemented: true },
  { id: 'stock', label: 'Stock & Inventaire', shortLabel: 'Stock', icon: Boxes, implemented: true },
  { id: 'caisse', label: 'Caisse & Trésorerie', shortLabel: 'Caisse', icon: Wallet, implemented: true },
  { id: 'comptabilite', label: 'Compta SYSCOHADA', shortLabel: 'Compta', icon: BookOpen, implemented: true },
  { id: 'guerite', label: 'Guérite', shortLabel: 'Guérite', icon: Shield, implemented: true },
  { id: 'utilisateurs', label: 'Utilisateurs & Rôles', shortLabel: 'Utilisateurs', icon: UserCheck, implemented: true },
  { id: 'audit', label: 'Journal d’audit', shortLabel: 'Audit', icon: History, implemented: true },
  { id: 'parametres', label: 'Paramètres', shortLabel: 'Paramètres', icon: Settings, implemented: true },
];

interface AppShellProps {
  activeModule: ModuleId;
  createCompanyActive?: boolean;
  onSelectModule: (id: ModuleId) => void;
  onOpenCreateCompany?: () => void;
  children: React.ReactNode;
}

export function AppShell({
  activeModule,
  createCompanyActive = false,
  onSelectModule,
  onOpenCreateCompany,
  children,
}: AppShellProps) {
  const { firebaseUser, session, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  if (!session) return null;

  const { utilisateur, entreprise } = session;
  const roleMeta = ROLE_META[utilisateur.role];
  const permissions = ROLE_PERMISSIONS[utilisateur.role];
  const canCreateCompany =
    isPlatformCreatorEmail(utilisateur.email) && isPlatformCreatorEmail(firebaseUser?.email);

  const allowedNavItems = NAV_ITEMS.filter((item) => permissions[item.id] !== 'none');
  const activeItem = NAV_ITEMS.find((item) => item.id === activeModule) || allowedNavItems[0];

  // Mode plein écran dédié exclusivement au rôle Guérite (mobile-first, ultra simple)
  if (utilisateur.role === 'guerite') {
    return (
      <div className={`min-h-screen overflow-x-hidden ${BRAND_COLORS.canvasBg} text-slate-900 dark:text-slate-100 flex flex-col`}>
        <header className="sticky top-0 z-30 h-14 px-4 bg-[#1c355e] dark:bg-[#0f1f3a] text-white border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <CompanyLogo
              logoDataUrl={entreprise.logoDataUrl}
              companyName={entreprise.nom}
              fallbackLetter="G"
              className="w-8 h-8 rounded-lg"
              fallbackClassName="bg-[#c2410c] text-white font-bold text-sm"
            />
            <div className="min-w-0">
              <p className="text-sm font-semibold truncate text-white">{entreprise.nom}</p>
              <p className="text-xs text-blue-200/80 truncate">
                <span className="font-semibold text-orange-300">Guérite</span> · {utilisateur.nom}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <img
              src="/assets/aistudio/SIGRH_logo_fond_sombre_5ce4d962.png"
              alt="S.I.G.R.H"
              className="hidden sm:block h-7 w-auto object-contain mr-1"
            />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Thème clair' : 'Thème sombre'}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-blue-100 hover:bg-white/10"
            >
              {theme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="min-h-[44px] px-3 rounded-lg text-sm font-medium text-white bg-white/10 hover:bg-white/15 border border-white/15 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <LogOut className="w-4 h-4" />
              <span>Quitter</span>
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-5xl mx-auto p-4 sm:p-6">
          {children}
        </main>
      </div>
    );
  }

  // Rôles standards (Admin, Comptable, RH, DG, DT)
  const mobileQuickItems = allowedNavItems.slice(0, 4);

  const handleSelect = (id: ModuleId) => {
    onSelectModule(id);
    setMobileMenuOpen(false);
  };

  return (
    <div className={`min-h-screen overflow-x-hidden ${BRAND_COLORS.canvasBg} text-slate-900 dark:text-slate-100 flex`}>
      {/* Barre latérale Desktop — Bleu Marine fidèle au modèle */}
      <aside className={`hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 ${BRAND_COLORS.sidebarBg} border-r border-[#162b4d] dark:border-slate-800`}>
        <div className="px-4 py-3.5 border-b border-white/10 space-y-3">
          <img
            src="/assets/aistudio/SIGRH_logo_fond_sombre_5ce4d962.png"
            alt="S.I.G.R.H — Solution Intégrée de Gestion des Ressources Humaines"
            className="h-9 w-auto max-w-full object-contain"
          />
          <div className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg bg-white/10 border border-white/10 min-w-0">
            <CompanyLogo
              logoDataUrl={entreprise.logoDataUrl}
              companyName={entreprise.nom}
              fallbackLetter="S"
              className="w-7 h-7 rounded-md"
              fallbackClassName="bg-white/15 border border-white/15 text-white font-bold text-xs"
            />
            <p className="text-xs font-semibold text-white/95 uppercase tracking-wider truncate">
              {entreprise.nom}
            </p>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1" aria-label="Navigation principale">
          {allowedNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = !createCompanyActive && activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`w-full min-h-[42px] px-3 py-2 rounded-lg text-sm font-medium flex items-center justify-between gap-2 transition-colors text-left ${
                  isActive
                    ? BRAND_COLORS.sidebarActiveNav
                    : BRAND_COLORS.sidebarInactiveNav
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0 opacity-90" />
                  <span className="truncate">{item.label}</span>
                </span>
                {!item.implemented && (
                  <span className="text-[11px] text-blue-200/60 shrink-0">
                    Bientôt
                  </span>
                )}
              </button>
            );
          })}

          {canCreateCompany && onOpenCreateCompany && (
            <div className="pt-2 mt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => {
                  onOpenCreateCompany();
                  setMobileMenuOpen(false);
                }}
                className={`w-full min-h-[42px] px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-2.5 transition-colors text-left ${
                  createCompanyActive
                    ? BRAND_COLORS.sidebarActiveNav
                    : BRAND_COLORS.sidebarInactiveNav
                }`}
              >
                <PlusCircle className="w-4 h-4 shrink-0 opacity-90" />
                <span className="truncate">Gestion des entreprises</span>
              </button>
            </div>
          )}
        </nav>

        <div className="p-3.5 border-t border-white/10 space-y-2.5">
          <div className="px-1 min-w-0">
            <p className="text-sm font-medium text-white truncate">{utilisateur.nom}</p>
            <p className="text-xs text-blue-200/75 truncate">
              {roleMeta.label} · {utilisateur.email}
            </p>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            className="w-full min-h-[40px] px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-sm font-medium text-white flex items-center justify-center gap-2 transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span>{theme === 'dark' ? 'Thème clair' : 'Thème sombre'}</span>
          </button>
          <button
            type="button"
            onClick={() => void logout()}
            className="w-full min-h-[40px] px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-sm font-medium text-white flex items-center justify-center gap-2 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Déconnexion</span>
          </button>
        </div>
      </aside>

      {/* Tiroir mobile */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className={`relative z-10 w-72 max-w-[85vw] ${BRAND_COLORS.sidebarBg} h-full flex flex-col border-r border-white/10`}>
            <div className="px-4 py-3 border-b border-white/10 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <img
                  src="/assets/aistudio/SIGRH_logo_fond_sombre_5ce4d962.png"
                  alt="S.I.G.R.H"
                  className="h-8 w-auto max-w-[190px] object-contain"
                />
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Fermer le menu"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-blue-100 hover:bg-white/10 shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white/10 border border-white/10 min-w-0">
                <CompanyLogo
                  logoDataUrl={entreprise.logoDataUrl}
                  companyName={entreprise.nom}
                  fallbackLetter="S"
                  className="w-6 h-6 rounded-md"
                  fallbackClassName="bg-white/15 border border-white/15 text-white font-bold text-xs"
                />
                <p className="text-xs font-semibold text-white/95 truncate">{entreprise.nom}</p>
              </div>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {allowedNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = !createCompanyActive && activeModule === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelect(item.id)}
                    className={`w-full min-h-[44px] px-3 py-2 rounded-lg text-sm font-medium flex items-center justify-between gap-2 text-left ${
                      isActive
                        ? BRAND_COLORS.sidebarActiveNav
                        : BRAND_COLORS.sidebarInactiveNav
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {!item.implemented && (
                      <span className="text-[11px] text-blue-200/60">Bientôt</span>
                    )}
                  </button>
                );
              })}

              {canCreateCompany && onOpenCreateCompany && (
                <div className="pt-2 mt-2 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => {
                      onOpenCreateCompany();
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full min-h-[44px] px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-3 text-left ${
                      createCompanyActive
                        ? BRAND_COLORS.sidebarActiveNav
                        : BRAND_COLORS.sidebarInactiveNav
                    }`}
                  >
                    <PlusCircle className="w-4 h-4 shrink-0" />
                    <span className="truncate">Gestion des entreprises</span>
                  </button>
                </div>
              )}
            </nav>
            <div className="p-4 border-t border-white/10 space-y-2.5">
              <div className="text-xs text-blue-200/80">
                <p className="font-medium text-white text-sm">{utilisateur.nom}</p>
                <p>{roleMeta.label}</p>
              </div>
              <button
                type="button"
                onClick={() => void logout()}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-sm font-medium text-white flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                <span>Déconnexion</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Colonne principale */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-13 lg:h-14 px-3 sm:px-4 lg:px-8 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Ouvrir la navigation"
              className="lg:hidden min-h-[44px] min-w-[44px] -ml-1.5 flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <CompanyLogo
              logoDataUrl={entreprise.logoDataUrl}
              companyName={entreprise.nom}
              fallbackLetter="S"
              className="lg:hidden w-7 h-7 rounded-md"
              fallbackClassName="bg-[#1c355e] text-white font-bold text-xs"
            />
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-500 dark:text-slate-400 truncate">
                {entreprise.nom}
              </span>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-700" aria-hidden="true">
                /
              </span>
              <h1 className="font-semibold text-slate-900 dark:text-white truncate">
                {createCompanyActive ? 'Gestion des entreprises' : activeItem?.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
              <span className={`font-semibold ${ROLE_COLOR_CLASSES[utilisateur.role]}`}>
                {roleMeta.label}
              </span>{' '}
              · {utilisateur.nom}
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre'}
              className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {roleMeta.isReadOnlyGlobal && (
          <div className={`px-4 lg:px-8 py-2 text-xs font-medium ${BRAND_COLORS.readOnlyBanner}`}>
            {utilisateur.role === 'dt'
              ? 'Profil Directeur Technique : consultation en lecture seule, sans accès aux rémunérations.'
              : utilisateur.role === 'auditeur'
                ? 'Profil Auditeur / Expert-Comptable : révision comptable en lecture seule, exports et journal d’audit autorisés.'
                : 'Profil Directeur Général : consultation en lecture seule sur l’ensemble des modules.'}
          </div>
        )}

        <main className="flex-1 p-3.5 sm:p-6 lg:p-8 pb-20 lg:pb-8 max-w-7xl w-full mx-auto min-w-0">
          {children}
        </main>

        {/* Barre de navigation rapide mobile */}
        <nav
          aria-label="Accès rapide mobile"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5"
        >
          {mobileQuickItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium px-1 ${
                  isActive
                    ? BRAND_COLORS.activeMobileNav
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate max-w-[60px]">{item.shortLabel}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium px-1 text-slate-500 dark:text-slate-400"
          >
            <Menu className="w-4 h-4 shrink-0" />
            <span>Menu</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
