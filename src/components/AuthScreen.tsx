import React, { useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Moon,
  Phone,
  ShieldCheck,
  Sun,
  User,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import {
  loginWithEmail,
  registerCompanyAndAdmin,
  sendPasswordReset,
  translateAuthError,
} from '../services/authService';

type AuthMode = 'login' | 'register' | 'reset';

const SECTEURS = [
  'Commerce & Distribution',
  'Services & Conseil',
  'BTP & Immobilier',
  'Industrie & Transformation',
  'Transport & Logistique',
  'Agroalimentaire',
  'Santé & Pharmacie',
  'Autre',
];

export function AuthScreen() {
  const { theme, toggleTheme } = useTheme();
  const { authError, clearAuthError, setSessionDirect } = useAuth();

  const [mode, setMode] = useState<AuthMode>('login');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resetSentMsg, setResetSentMsg] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  // Formulaire connexion
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Formulaire réinitialisation
  const [resetEmail, setResetEmail] = useState('');

  // Formulaire inscription entreprise
  const [entrepriseNom, setEntrepriseNom] = useState('');
  const [secteur, setSecteur] = useState(SECTEURS[0]);
  const [telephone, setTelephone] = useState('');
  const [adminNom, setAdminNom] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regPasswordConfirm, setRegPasswordConfirm] = useState('');
  const [includeDemoData, setIncludeDemoData] = useState(true);

  const displayedError = errorMsg || authError;

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setErrorMsg(null);
    setResetSentMsg(null);
    clearAuthError();
    if (next === 'reset' && loginEmail.trim() && !resetEmail) {
      setResetEmail(loginEmail.trim());
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    clearAuthError();

    if (!loginEmail.trim() || !loginPassword) {
      setErrorMsg('Veuillez renseigner votre adresse e-mail et votre mot de passe.');
      return;
    }

    setSubmitting(true);
    try {
      const session = await loginWithEmail(loginEmail, loginPassword);
      setSessionDirect(session);
    } catch (err) {
      setErrorMsg(translateAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setResetSentMsg(null);
    clearAuthError();

    if (!resetEmail.trim().includes('@')) {
      setErrorMsg('Veuillez saisir une adresse e-mail valide.');
      return;
    }

    setSubmitting(true);
    try {
      await sendPasswordReset(resetEmail);
      setResetSentMsg(
        `Un lien de réinitialisation vient d’être envoyé à ${resetEmail.trim()} (pensez à vérifier vos courriers indésirables).`
      );
    } catch (err) {
      setErrorMsg(translateAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    clearAuthError();

    if (entrepriseNom.trim().length < 2) {
      setErrorMsg('Le nom de l’entreprise doit contenir au moins 2 caractères.');
      return;
    }
    if (adminNom.trim().length < 2) {
      setErrorMsg('Veuillez saisir le nom complet de l’administrateur.');
      return;
    }
    if (!regEmail.trim().includes('@')) {
      setErrorMsg('Veuillez saisir une adresse e-mail professionnelle valide.');
      return;
    }
    if (regPassword.length < 6) {
      setErrorMsg('Le mot de passe doit comporter au moins 6 caractères.');
      return;
    }
    if (regPassword !== regPasswordConfirm) {
      setErrorMsg('Les deux mots de passe ne correspondent pas.');
      return;
    }

    setSubmitting(true);
    try {
      const session = await registerCompanyAndAdmin({
        entrepriseNom,
        secteur,
        telephone,
        adminNom,
        email: regEmail,
        password: regPassword,
        includeDemoData,
      });
      setSessionDirect(session);
    } catch (err) {
      setErrorMsg(translateAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      {/* Panneau gauche : compact sur mobile, complet sur desktop */}
      <div className="lg:w-[44%] bg-[#1c355e] dark:bg-[#0f1f3a] text-slate-100 px-5 py-4 sm:p-8 lg:p-12 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-[#162b4d]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-[#275195] border border-white/15 flex items-center justify-center text-white font-bold text-base sm:text-lg">
              S
            </div>
            <div>
              <span className="text-lg sm:text-xl font-bold tracking-tight text-white block leading-tight">
                S.I.G.R.H
              </span>
              <span className="lg:hidden text-[11px] text-blue-200/80 block">
                RH, Paie FCFA &amp; Guérite
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre'}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg border border-white/15 text-blue-100 hover:text-white hover:bg-white/10 transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </button>
        </div>

        <div className="hidden lg:block space-y-6 max-w-md">
          <p className="text-xs font-medium text-blue-200 tracking-wide">
            Solution Intégrée de Gestion des Ressources Humaines · Zone FCFA
          </p>
          <h1 className="text-3xl lg:text-4xl font-bold tracking-tight text-white leading-tight [text-wrap:balance]">
            Gestion RH, paie, caisse et contrôle d’accès pour votre entreprise.
          </h1>
          <p className="text-sm text-blue-100/85 leading-relaxed">
            Chaque entreprise dispose de son espace cloud strictement isolé, d’une gestion des
            habilitations par rôle métier et d’une interface guérite conçue pour une saisie rapide
            sur téléphone ou tablette.
          </p>

          <div className="pt-4 border-t border-white/15 space-y-3 text-sm text-blue-100/90">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-blue-300 shrink-0 mt-0.5" />
              <span>Isolation stricte des données par entreprise et contrôle d’accès par rôle (Admin, Comptable, RH, DG, DT, Guérite).</span>
            </div>
            <div className="flex items-start gap-3">
              <Building2 className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" />
              <span>Devise FCFA, dates JJ/MM/AAAA, journaux d’audit immuables et séparation confidentielle des rémunérations.</span>
            </div>
          </div>
        </div>

        <div className="hidden lg:flex text-xs text-slate-400 items-center gap-2">
          <span>S.I.G.R.H</span>
          <span aria-hidden="true">·</span>
          <span>Afrique francophone</span>
          <span aria-hidden="true">·</span>
          <span>FCFA</span>
        </div>
      </div>

      {/* Panneau droit : connexion / création d'entreprise / réinitialisation */}
      <div className="flex-1 flex items-center justify-center p-4 sm:p-8 lg:p-10">
        <div className="w-full max-w-md space-y-5">
          {mode !== 'reset' && (
            <div className="flex p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`flex-1 min-h-[44px] px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'login'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Connexion
              </button>
              <button
                type="button"
                onClick={() => switchMode('register')}
                className={`flex-1 min-h-[44px] px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'register'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Créer une entreprise
              </button>
            </div>
          )}

          {displayedError && (
            <div
              role="alert"
              className="p-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200 text-sm leading-relaxed"
            >
              {displayedError}
            </div>
          )}

          {resetSentMsg && (
            <div className="p-4 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 text-sm flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{resetSentMsg}</span>
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6">
              <div>
                <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
                  Accéder à votre espace
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  Connectez-vous avec les identifiants fournis lors de l’inscription ou par votre administrateur.
                </p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="login-email" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                  Adresse e-mail
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="nom@entreprise.com"
                    className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#275195]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="login-password" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                    Mot de passe
                  </label>
                  <button
                    type="button"
                    onClick={() => switchMode('reset')}
                    className="text-xs font-medium text-[#275195] dark:text-blue-400 hover:underline py-1"
                  >
                    Mot de passe oublié ?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full min-h-[44px] pl-10 pr-11 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#275195]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-[#275195] hover:bg-[#1c3e75] dark:bg-[#3664b0] dark:hover:bg-[#4677c7] disabled:opacity-60 text-white font-medium text-sm transition-colors"
              >
                {submitting ? 'Connexion en cours...' : 'Se connecter'}
              </button>
            </form>
          )}

          {mode === 'reset' && (
            <form onSubmit={handleResetPassword} className="space-y-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="min-h-[36px] inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Retour à la connexion</span>
              </button>

              <div>
                <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
                  Réinitialiser le mot de passe
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  Saisissez votre adresse e-mail professionnelle pour recevoir un lien de réinitialisation sécurisé.
                </p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reset-email" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                  Adresse e-mail
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="reset-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    placeholder="nom@entreprise.com"
                    className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#275195]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-[#275195] hover:bg-[#1c3e75] dark:bg-[#3664b0] dark:hover:bg-[#4677c7] disabled:opacity-60 text-white font-medium text-sm transition-colors"
              >
                {submitting ? 'Envoi en cours...' : 'Envoyer le lien de réinitialisation'}
              </button>
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={handleRegister} className="space-y-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6">
              <div>
                <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
                  Inscrire votre entreprise
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  Créez votre espace isolé et le compte Administrateur principal.
                </p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-company" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                  Raison sociale / Nom de l’entreprise *
                </label>
                <div className="relative">
                  <Building2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="reg-company"
                    type="text"
                    required
                    value={entrepriseNom}
                    onChange={(e) => setEntrepriseNom(e.target.value)}
                    placeholder="Ex. Sahel Distribution SARL"
                    className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#275195]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="reg-sector" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                    Secteur d’activité
                  </label>
                  <select
                    id="reg-sector"
                    value={secteur}
                    onChange={(e) => setSecteur(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#275195]"
                  >
                    {SECTEURS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="reg-phone" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                    Téléphone
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="reg-phone"
                      type="tel"
                      value={telephone}
                      onChange={(e) => setTelephone(e.target.value)}
                      placeholder="+225 07..."
                      className="w-full min-h-[44px] pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#275195]"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-admin" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                  Nom complet de l’administrateur *
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="reg-admin"
                    type="text"
                    required
                    value={adminNom}
                    onChange={(e) => setAdminNom(e.target.value)}
                    placeholder="Ex. Amadou Koné"
                    className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#275195]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-email" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                  E-mail administrateur *
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="reg-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="admin@entreprise.com"
                    className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#275195]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="reg-pass" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                    Mot de passe *
                  </label>
                  <input
                    id="reg-pass"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="6 car. min."
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#275195]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="reg-pass-confirm" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                    Confirmation *
                  </label>
                  <input
                    id="reg-pass-confirm"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={regPasswordConfirm}
                    onChange={(e) => setRegPasswordConfirm(e.target.value)}
                    placeholder="Répéter"
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#275195]"
                  />
                </div>
              </div>

              <label className="flex items-start gap-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer min-h-[44px]">
                <input
                  type="checkbox"
                  checked={includeDemoData}
                  onChange={(e) => setIncludeDemoData(e.target.checked)}
                  className="mt-1 w-4 h-4 accent-[#275195]"
                />
                <span className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Inclure des données de démonstration facultatives (5 fiches salariés fictives avec rémunérations en FCFA).
                </span>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-[#275195] hover:bg-[#1c3e75] dark:bg-[#3664b0] dark:hover:bg-[#4677c7] disabled:opacity-60 text-white font-medium text-sm transition-colors"
              >
                {submitting ? 'Création de l’espace...' : 'Créer l’espace entreprise'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
