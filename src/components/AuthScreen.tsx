import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import {
  isPlatformCreatorEmail,
  loginWithEmail,
  loginWithGoogle,
  sendPasswordReset,
  translateAuthError,
} from '../services/authService';
import { CreateCompanyPanel } from './CreateCompanyPanel';

type AuthMode = 'login' | 'register' | 'reset';

export function AuthScreen() {
  const { theme, toggleTheme } = useTheme();
  const { firebaseUser, authError, clearAuthError, setSessionDirect } = useAuth();

  const isCreatorSignedIn = Boolean(firebaseUser && isPlatformCreatorEmail(firebaseUser.email));

  const [mode, setMode] = useState<AuthMode>(isCreatorSignedIn ? 'register' : 'login');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resetSentMsg, setResetSentMsg] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  // Formulaire connexion
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Formulaire réinitialisation
  const [resetEmail, setResetEmail] = useState('');

  useEffect(() => {
    if (isCreatorSignedIn) {
      setMode('register');
    } else if (mode === 'register') {
      setMode('login');
    }
  }, [isCreatorSignedIn, mode]);

  const displayedError = errorMsg || authError;

  const switchMode = (next: AuthMode) => {
    if (next === 'register' && !isCreatorSignedIn) return;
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
      if (session) {
        setSessionDirect(session);
      } else {
        setMode('register');
      }
    } catch (err) {
      setErrorMsg(translateAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    setErrorMsg(null);
    clearAuthError();
    setSubmitting(true);
    try {
      const session = await loginWithGoogle();
      if (session) {
        setSessionDirect(session);
      } else {
        setMode('register');
      }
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

  const typedCreatorEmail = isPlatformCreatorEmail(loginEmail);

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

      {/* Panneau droit : connexion / création d'entreprise (créateur uniquement) / réinitialisation */}
      <div className="flex-1 flex items-center justify-center p-4 sm:p-8 lg:p-10">
        <div className="w-full max-w-md space-y-5">
          {mode !== 'reset' && isCreatorSignedIn && (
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
            <div className="space-y-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6">
              <div>
                <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
                  Accéder à votre espace
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  Connectez-vous avec votre compte Google ou les identifiants fournis par votre administrateur.
                </p>
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleGoogleLogin()}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 text-slate-800 dark:text-slate-100 font-medium text-sm inline-flex items-center justify-center gap-2.5 transition-colors"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                <span>Se connecter avec Google (sans mot de passe)</span>
              </button>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                <span className="shrink-0 mx-3 text-xs text-slate-400">ou par e-mail</span>
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
              </div>

              <form onSubmit={handleLogin} className="space-y-4">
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

                {typedCreatorEmail && (
                  <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/60 text-xs text-[#1c355e] dark:text-blue-200">
                    Compte créateur reconnu : utilisez le bouton <strong>« Se connecter avec Google »</strong> ci-dessus pour accéder directement sans mot de passe à votre espace et à la rubrique <em>Créer une entreprise</em>.
                  </div>
                )}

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
            </div>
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

          {mode === 'register' && isCreatorSignedIn && (
            <CreateCompanyPanel hasExistingSession={false} />
          )}
        </div>
      </div>
    </div>
  );
}
