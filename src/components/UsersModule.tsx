import React, { useCallback, useEffect, useState } from 'react';
import { Edit2, Plus, RefreshCw, UserCheck, UserX, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BRAND_COLORS, ROLE_COLOR_CLASSES } from '../lib/colorCodes';
import {
  createCollaboratorAccount,
  listCollaborateurs,
  translateAuthError,
  updateCollaboratorAccess,
} from '../services/authService';
import { formatDateTimeFR, ROLE_META, ROLE_PERMISSIONS, UserRole, UtilisateurEntreprise } from '../types';

const ROLES_LIST: UserRole[] = [
  'admin',
  'comptable',
  'caissier',
  'lecteur',
  'aide_comptable',
  'auditeur',
  'rh',
  'dg',
  'dt',
  'magasinier',
  'guerite',
];

export function UsersModule() {
  const { session } = useAuth();
  const [users, setUsers] = useState<UtilisateurEntreprise[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modale création
  const [showCreate, setShowCreate] = useState(false);
  const [newNom, setNewNom] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('rh');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Modale édition
  const [editingUser, setEditingUser] = useState<UtilisateurEntreprise | null>(null);
  const [editNom, setEditNom] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('rh');
  const [editActif, setEditActif] = useState(true);

  const loadUsers = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setError(null);
    try {
      const list = await listCollaborateurs(session.entreprise.id);
      setUsers(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement des utilisateurs.');
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  if (!session || session.utilisateur.role !== 'admin') {
    return (
      <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-slate-600 dark:text-slate-300">
        Accès réservé à l’administrateur de l’entreprise.
      </div>
    );
  }

  const { entreprise, utilisateur: currentAdmin } = session;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (newNom.trim().length < 2) {
      setFormError('Le nom complet doit comporter au moins 2 caractères.');
      return;
    }
    if (!newEmail.trim().includes('@')) {
      setFormError('Veuillez saisir une adresse e-mail valide.');
      return;
    }
    if (newPassword.length < 6) {
      setFormError('Le mot de passe provisoire doit comporter au moins 6 caractères.');
      return;
    }

    setSubmitting(true);
    try {
      await createCollaboratorAccount({
        entrepriseId: entreprise.id,
        actor: currentAdmin,
        nom: newNom,
        email: newEmail,
        password: newPassword,
        role: newRole,
      });
      setShowCreate(false);
      setNewNom('');
      setNewEmail('');
      setNewPassword('');
      setNewRole('rh');
      await loadUsers();
    } catch (err) {
      setFormError(translateAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const openEdit = (target: UtilisateurEntreprise) => {
    setEditingUser(target);
    setEditNom(target.nom);
    setEditRole(target.role);
    setEditActif(target.actif);
    setFormError(null);
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setFormError(null);
    if (editNom.trim().length < 2) {
      setFormError('Le nom doit comporter au moins 2 caractères.');
      return;
    }
    if (editingUser.uid === entreprise.ownerId && (editRole !== 'admin' || !editActif)) {
      setFormError('Le compte propriétaire principal doit rester Administrateur et actif.');
      return;
    }

    setSubmitting(true);
    try {
      await updateCollaboratorAccess({
        entrepriseId: entreprise.id,
        actor: currentAdmin,
        target: editingUser,
        role: editRole,
        nom: editNom,
        actif: editActif,
      });
      setEditingUser(null);
      await loadUsers();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erreur lors de la mise à jour.');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleActiveQuick = async (target: UtilisateurEntreprise) => {
    if (target.uid === entreprise.ownerId) return;
    setError(null);
    try {
      await updateCollaboratorAccess({
        entrepriseId: entreprise.id,
        actor: currentAdmin,
        target,
        role: target.role,
        nom: target.nom,
        actif: !target.actif,
      });
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de modifier le statut.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Gestion des utilisateurs et des rôles
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Créez les comptes de vos collaborateurs et attribuez leurs droits selon la matrice de sécurité.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadUsers()}
            aria-label="Actualiser la liste"
            className="min-h-[44px] min-w-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setShowCreate(true);
            }}
            className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap ${BRAND_COLORS.primaryBtn}`}
          >
            <Plus className="w-4 h-4" />
            <span>Nouvel utilisateur</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-200">
          {error}
        </div>
      )}

      {/* Tableau des utilisateurs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Chargement des comptes de l’entreprise...
          </div>
        ) : users.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Aucun utilisateur trouvé.
          </div>
        ) : (
          <>
            {/* Vue mobile */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {users.map((u) => {
                const isOwner = u.uid === entreprise.ownerId;
                return (
                  <div key={u.uid} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                          {u.nom} {isOwner ? '· Fondateur' : ''}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{u.email}</p>
                      </div>
                      <span
                        className={`text-xs font-medium shrink-0 ${
                          u.actif
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {u.actif ? 'Actif' : 'Désactivé'}
                      </span>
                    </div>
                    <div>
                      <p className={`text-xs font-semibold ${ROLE_COLOR_CLASSES[u.role]}`}>
                        {ROLE_META[u.role]?.label || u.role}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {ROLE_META[u.role]?.description}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] font-mono text-slate-400">
                        {formatDateTimeFR(u.createdAt)}
                      </span>
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(u)}
                          className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          <span>Modifier</span>
                        </button>
                        {!isOwner && (
                          <button
                            type="button"
                            onClick={() => void toggleActiveQuick(u)}
                            className={`min-h-[40px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${
                              u.actif
                                ? 'border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400'
                                : 'border-emerald-200 dark:border-emerald-900/50 text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {u.actif ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                            <span>{u.actif ? 'Désactiver' : 'Réactiver'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Vue bureau */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">Collaborateur</th>
                    <th className="py-3 px-4">Rôle</th>
                    <th className="py-3 px-4">Statut</th>
                    <th className="py-3 px-4 hidden md:table-cell">Créé le</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {users.map((u) => {
                    const isOwner = u.uid === entreprise.ownerId;
                    return (
                      <tr key={u.uid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {u.nom} {isOwner ? '· Fondateur' : ''}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">{u.email}</div>
                        </td>
                        <td className="py-3 px-4">
                          <div className={`font-semibold ${ROLE_COLOR_CLASSES[u.role]}`}>
                            {ROLE_META[u.role]?.label || u.role}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 max-w-xs truncate">
                            {ROLE_META[u.role]?.description}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                              u.actif
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400'
                            }`}
                          >
                            {u.actif ? 'Actif' : 'Désactivé'}
                          </span>
                        </td>
                        <td className="py-3 px-4 hidden md:table-cell text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          {formatDateTimeFR(u.createdAt)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEdit(u)}
                              className="min-h-[40px] px-3 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                              <span>Modifier</span>
                            </button>
                            {!isOwner && (
                              <button
                                type="button"
                                onClick={() => void toggleActiveQuick(u)}
                                className={`min-h-[40px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 ${
                                  u.actif
                                    ? 'text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40'
                                    : 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                                }`}
                              >
                                {u.actif ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                                <span>{u.actif ? 'Désactiver' : 'Réactiver'}</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Récapitulatif de la matrice des rôles */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          Référentiel des rôles appliqués par les règles Firestore
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
          {ROLES_LIST.map((r) => (
            <div key={r} className="py-2 border-b border-slate-100 dark:border-slate-800 last:border-b-0">
              <p className={`font-semibold ${ROLE_COLOR_CLASSES[r]}`}>{ROLE_META[r].label}</p>
              <p className="text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                {ROLE_META[r].description}
              </p>
            </div>
          ))}
        </div>

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            Séparation des accès : Caisse &amp; Trésorerie / Compta SYSCOHADA
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-3 font-medium">Rôle</th>
                  <th className="py-2 px-3 font-medium">Caisse &amp; Trésorerie</th>
                  <th className="py-2 pl-3 font-medium">Compta SYSCOHADA</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {ROLES_LIST.map((r) => {
                  const p = ROLE_PERMISSIONS[r];
                  const fmtAccess = (lvl: string) =>
                    lvl === 'write'
                      ? 'Complet'
                      : lvl === 'prepare'
                        ? 'Brouillons'
                        : lvl === 'read'
                          ? 'Lecture seule'
                          : 'Aucun accès';
                  return (
                    <tr key={r}>
                      <td className={`py-1.5 pr-3 font-medium ${ROLE_COLOR_CLASSES[r]}`}>
                        {ROLE_META[r].label}
                      </td>
                      <td className="py-1.5 px-3 text-slate-700 dark:text-slate-200">
                        {fmtAccess(p.caisse)}
                      </td>
                      <td className="py-1.5 pl-3 text-slate-700 dark:text-slate-200">
                        {fmtAccess(p.comptabilite)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Modale Création Utilisateur */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                Ajouter un collaborateur
              </h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                aria-label="Fermer"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-200">
                {formError}
              </div>
            )}

            <form onSubmit={handleCreate} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-sm font-medium">Nom complet *</label>
                <input
                  type="text"
                  required
                  value={newNom}
                  onChange={(e) => setNewNom(e.target.value)}
                  placeholder="Ex. Fatou Bamba"
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium">Adresse e-mail *</label>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="f.bamba@entreprise.com"
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium">Mot de passe provisoire *</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="6 caractères minimum"
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium">Rôle métier *</label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as UserRole)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {ROLES_LIST.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_META[r].label}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {ROLE_META[newRole].description}
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`min-h-[44px] px-4 py-2 rounded-lg disabled:opacity-60 text-sm font-medium ${BRAND_COLORS.primaryBtn}`}
                >
                  {submitting ? 'Création...' : 'Créer le compte'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modale Édition Utilisateur */}
      {editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                Modifier l’accès collaborateur
              </h3>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                aria-label="Fermer"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-200">
                {formError}
              </div>
            )}

            <form onSubmit={handleUpdate} className="space-y-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Compte : {editingUser.email}
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium">Nom complet *</label>
                <input
                  type="text"
                  required
                  value={editNom}
                  onChange={(e) => setEditNom(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium">Rôle métier *</label>
                <select
                  value={editRole}
                  disabled={editingUser.uid === entreprise.ownerId}
                  onChange={(e) => setEditRole(e.target.value as UserRole)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm disabled:opacity-60"
                >
                  {ROLES_LIST.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_META[r].label}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-center gap-3 min-h-[44px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={editActif}
                  disabled={editingUser.uid === entreprise.ownerId}
                  onChange={(e) => setEditActif(e.target.checked)}
                  className={`w-4 h-4 ${BRAND_COLORS.checkboxAccent}`}
                />
                <span className="text-sm">Compte actif (autorisé à se connecter)</span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`min-h-[44px] px-4 py-2 rounded-lg disabled:opacity-60 text-sm font-medium ${BRAND_COLORS.primaryBtn}`}
                >
                  {submitting ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
