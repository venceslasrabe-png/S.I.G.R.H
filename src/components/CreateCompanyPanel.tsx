import React, { useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  LogOut,
  Mail,
  Phone,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BRAND_COLORS } from '../lib/colorCodes';
import {
  loginWithGoogle,
  PLATFORM_CREATOR_EMAIL,
  registerCompanyAsCreator,
  resendVerificationEmail,
  translateAuthError,
} from '../services/authService';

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

interface CreateCompanyPanelProps {
  hasExistingSession?: boolean;
  onSuccessSelf?: () => void;
}

export function CreateCompanyPanel({
  hasExistingSession = false,
  onSuccessSelf,
}: CreateCompanyPanelProps) {
  const { firebaseUser, setSessionDirect, logout } = useAuth();

  const [targetMode, setTargetMode] = useState<'self' | 'client'>(
    hasExistingSession ? 'client' : 'self'
  );
  const [entrepriseNom, setEntrepriseNom] = useState('');
  const [secteur, setSecteur] = useState(SECTEURS[0]);
  const [telephone, setTelephone] = useState('');
  const [adminNom, setAdminNom] = useState(firebaseUser?.displayName || '');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regPasswordConfirm, setRegPasswordConfirm] = useState('');
  const [includeDemoData, setIncludeDemoData] = useState(true);
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<{
    entrepriseNom: string;
    adminEmail: string;
  } | null>(null);
  const [verificationSent, setVerificationSent] = useState(false);

  const isVerified = Boolean(firebaseUser?.emailVerified);

  const handleVerifyViaGoogle = async () => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const session = await loginWithGoogle();
      if (session) {
        setSessionDirect(session);
      }
    } catch (err) {
      setErrorMsg(translateAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    setErrorMsg(null);
    try {
      await resendVerificationEmail();
      setVerificationSent(true);
    } catch (err) {
      setErrorMsg(translateAuthError(err));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessInfo(null);

    if (entrepriseNom.trim().length < 2) {
      setErrorMsg('Le nom de l’entreprise doit contenir au moins 2 caractères.');
      return;
    }
    if (adminNom.trim().length < 2) {
      setErrorMsg('Veuillez saisir le nom complet de l’administrateur.');
      return;
    }

    if (targetMode === 'client') {
      if (!regEmail.trim().includes('@')) {
        setErrorMsg('Veuillez saisir une adresse e-mail professionnelle valide.');
        return;
      }
      if (regPassword.length < 6) {
        setErrorMsg('Le mot de passe provisoire doit comporter au moins 6 caractères.');
        return;
      }
      if (regPassword !== regPasswordConfirm) {
        setErrorMsg('Les deux mots de passe ne correspondent pas.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await registerCompanyAsCreator({
        targetMode,
        entrepriseNom,
        secteur,
        telephone,
        adminNom,
        email: regEmail,
        password: regPassword,
        includeDemoData,
      });

      if (res.session) {
        setSessionDirect(res.session);
        onSuccessSelf?.();
      } else {
        setSuccessInfo({
          entrepriseNom: res.entrepriseNom,
          adminEmail: res.adminEmail,
        });
        setEntrepriseNom('');
        setTelephone('');
        setRegEmail('');
        setRegPassword('');
        setRegPasswordConfirm('');
      }
    } catch (err) {
      setErrorMsg(translateAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="p-3.5 rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/80 dark:bg-blue-950/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-[#1c355e] dark:text-blue-200 min-w-0">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span className="truncate">
            Accès créateur autorisé : <strong>{firebaseUser?.email || PLATFORM_CREATOR_EMAIL}</strong>
          </span>
        </div>
        {!hasExistingSession && (
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white font-medium self-start sm:self-auto shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Changer de compte</span>
          </button>
        )}
      </div>

      {!isVerified && (
        <div className="p-4 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 text-xs space-y-2.5">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <span>
              Pour finaliser la création d’une entreprise, votre adresse doit être vérifiée (connexion Google ou lien de validation e-mail).
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleVerifyViaGoogle()}
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#275195] text-white font-medium"
            >
              Valider via Google (1 clic)
            </button>
            <button
              type="button"
              onClick={() => void handleResendVerification()}
              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 font-medium"
            >
              {verificationSent ? 'E-mail envoyé ✓' : 'Renvoyer l’e-mail de vérification'}
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="p-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200 text-sm leading-relaxed"
        >
          {errorMsg}
        </div>
      )}

      {successInfo && (
        <div className="p-4 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 text-sm flex items-start gap-2.5">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">
              Entreprise « {successInfo.entrepriseNom} » créée avec succès.
            </p>
            <p className="text-xs mt-1">
              L’administrateur ({successInfo.adminEmail}) peut désormais se connecter à son espace isolé.
            </p>
          </div>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="space-y-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6"
      >
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
            Créer une entreprise
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Provisionnez un nouvel espace cloud isolé et son administrateur principal.
          </p>
        </div>

        {!hasExistingSession && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
            <button
              type="button"
              onClick={() => setTargetMode('self')}
              className={`min-h-[40px] px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                targetMode === 'self'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Pour mon compte ({PLATFORM_CREATOR_EMAIL})
            </button>
            <button
              type="button"
              onClick={() => setTargetMode('client')}
              className={`min-h-[40px] px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                targetMode === 'client'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Pour un client (autre e-mail)
            </button>
          </div>
        )}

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
              placeholder="Ex. Venceslas Rabe"
              className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#275195]"
            />
          </div>
        </div>

        {targetMode === 'client' && (
          <>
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
                  Mot de passe provisoire *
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

            <label className="inline-flex items-center gap-2 text-xs text-slate-500 cursor-pointer">
              <input
                type="checkbox"
                checked={showPassword}
                onChange={(e) => setShowPassword(e.target.checked)}
                className="w-4 h-4 accent-[#275195]"
              />
              <span>Afficher les mots de passe</span>
            </label>
          </>
        )}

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
          disabled={submitting || !isVerified}
          className={`w-full min-h-[44px] px-4 py-2.5 rounded-lg disabled:opacity-60 font-medium text-sm transition-colors ${BRAND_COLORS.primaryBtn}`}
        >
          {submitting ? 'Création de l’espace...' : 'Créer l’espace entreprise'}
        </button>
      </form>
    </div>
  );
}
