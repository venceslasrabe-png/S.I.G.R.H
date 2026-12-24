import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  LogOut,
  Mail,
  Phone,
  RefreshCw,
  ShieldCheck,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BRAND_COLORS } from '../lib/colorCodes';
import {
  deleteEntrepriseAccountAsCreator,
  listAllEntreprisesForCreator,
  loginWithGoogle,
  PLATFORM_CREATOR_EMAIL,
  registerCompanyAsCreator,
  resendVerificationEmail,
  translateAuthError,
} from '../services/authService';
import { Entreprise } from '../types';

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
  currentEntrepriseId?: string;
  onSuccessSelf?: () => void;
  onActiveCompanyDeleted?: (hasNextSession: boolean) => void;
}

export function CreateCompanyPanel({
  hasExistingSession = false,
  currentEntrepriseId,
  onSuccessSelf,
  onActiveCompanyDeleted,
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

  // Liste & suppression des entreprises (créateur plateforme uniquement)
  const [entreprises, setEntreprises] = useState<Entreprise[]>([]);
  const [loadingCompanies, setLoadingCompanies] = useState(false);
  const [companiesError, setCompaniesError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Entreprise | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteSuccessMsg, setDeleteSuccessMsg] = useState<string | null>(null);

  const isVerified = Boolean(firebaseUser?.emailVerified);

  const loadCompanies = useCallback(async () => {
    if (!isVerified) return;
    setLoadingCompanies(true);
    setCompaniesError(null);
    try {
      const list = await listAllEntreprisesForCreator();
      setEntreprises(list);
    } catch (err) {
      setCompaniesError(translateAuthError(err));
    } finally {
      setLoadingCompanies(false);
    }
  }, [isVerified]);

  useEffect(() => {
    void loadCompanies();
  }, [loadCompanies]);

  const handleConfirmDeleteCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget) return;
    setDeleteError(null);
    setDeleteSuccessMsg(null);
    setDeleting(true);
    try {
      const targetName = deleteTarget.nom;
      const res = await deleteEntrepriseAccountAsCreator({
        entreprise: deleteTarget,
        confirmText: deleteConfirmText,
      });
      setDeleteTarget(null);
      setDeleteConfirmText('');

      if (res.affectedCurrentSession) {
        setSessionDirect(res.nextSession);
        onActiveCompanyDeleted?.(Boolean(res.nextSession));
        return;
      }

      setDeleteSuccessMsg(
        `Entreprise « ${targetName} » supprimée définitivement (${res.deletedDocsCount} document(s) Firestore purgé(s)).`
      );
      await loadCompanies();
    } catch (err) {
      setDeleteError(translateAuthError(err));
    } finally {
      setDeleting(false);
    }
  };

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
        void loadCompanies();
      }
    } catch (err) {
      setErrorMsg(translateAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="p-3.5 rounded-lg border border-orange-200 dark:border-orange-900/60 bg-orange-50/80 dark:bg-orange-950/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-[#111827] dark:text-orange-200 min-w-0">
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
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#e6590b] text-white font-medium"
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
            {hasExistingSession ? 'Nouveau dossier (mon compte)' : `Pour mon compte (${PLATFORM_CREATOR_EMAIL})`}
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
              className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#e6590b]"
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
              className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#e6590b]"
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
                className="w-full min-h-[44px] pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#e6590b]"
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
              className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#e6590b]"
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
                  className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#e6590b]"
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
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#e6590b]"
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
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-[#e6590b]"
                />
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-500 cursor-pointer">
              <input
                type="checkbox"
                checked={showPassword}
                onChange={(e) => setShowPassword(e.target.checked)}
                className="w-4 h-4 accent-[#e6590b]"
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
            className="mt-1 w-4 h-4 accent-[#e6590b]"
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

      {/* Gestion des entreprises existantes (suppression réservée à venceslasrabe@gmail.com) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Entreprises existantes ({entreprises.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Supprimez définitivement un compte entreprise et toutes ses données Firestore.
            </p>
          </div>
          <button
            type="button"
            disabled={!isVerified || loadingCompanies}
            onClick={() => void loadCompanies()}
            aria-label="Actualiser les entreprises"
            className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 self-start sm:self-auto disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingCompanies ? 'animate-spin' : ''}`} />
            <span>Actualiser</span>
          </button>
        </div>

        {deleteSuccessMsg && (
          <div className="p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{deleteSuccessMsg}</span>
          </div>
        )}

        {companiesError && (
          <div role="alert" className="p-3.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs text-red-800 dark:text-red-200">
            {companiesError}
          </div>
        )}

        {!isVerified ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Vérifiez votre adresse e-mail pour afficher et administrer les comptes entreprises existants.
          </p>
        ) : loadingCompanies && entreprises.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Chargement des entreprises...
          </p>
        ) : entreprises.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Aucune entreprise enregistrée pour le moment.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-800 rounded-lg overflow-hidden">
            {entreprises.map((ent) => {
              const isCurrent = Boolean(currentEntrepriseId && ent.id === currentEntrepriseId);
              return (
                <div
                  key={ent.id}
                  className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                        {ent.nom}
                      </span>
                      {isCurrent && (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-orange-50 dark:bg-orange-950/50 text-[#c94705] dark:text-[#ff9254] border border-orange-200/70 dark:border-orange-800/70">
                          Active
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {ent.secteur || 'Secteur non précisé'} · Admin : {ent.ownerEmail || '—'}
                    </p>
                    <p className="text-[11px] font-mono text-slate-400 dark:text-slate-500 truncate">
                      {ent.id}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteTarget(ent);
                      setDeleteConfirmText('');
                      setDeleteError(null);
                    }}
                    className="min-h-[40px] px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-medium inline-flex items-center justify-center gap-1.5 shrink-0 self-start sm:self-auto"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Supprimer</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modale de confirmation de suppression définitive */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 text-red-700 dark:text-red-400">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="text-base font-semibold">
                  Supprimer le compte entreprise
                </h3>
              </div>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                aria-label="Fermer"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-800 dark:text-red-200 space-y-1.5 leading-relaxed">
              <p>
                Cette action est <strong>irréversible</strong> et supprimera définitivement l’entreprise{' '}
                <strong>« {deleteTarget.nom} »</strong> ainsi que toutes ses données Firestore (salariés, paie,
                stock, caisse, comptabilité, tiers, factures, guérite, utilisateurs et audit).
              </p>
              <p className="text-[11px] opacity-90">
                Note : les identifiants de connexion Firebase Authentication des utilisateurs restent présents dans
                la console Firebase.
              </p>
            </div>

            {deleteError && (
              <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-200">
                {deleteError}
              </div>
            )}

            <form onSubmit={handleConfirmDeleteCompany} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="delete-company-confirm" className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Saisissez exactement <strong className="font-mono">{deleteTarget.nom}</strong> pour confirmer :
                </label>
                <input
                  id="delete-company-confirm"
                  type="text"
                  required
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder={deleteTarget.nom}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-red-600"
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeleteTarget(null)}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={deleting || deleteConfirmText.trim() !== deleteTarget.nom.trim()}
                  className="min-h-[44px] px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-sm font-medium"
                >
                  {deleting ? 'Suppression...' : 'Supprimer définitivement'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
