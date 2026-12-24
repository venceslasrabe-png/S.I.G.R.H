import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Edit2, Plus, Trash2, UserPlus, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BRAND_COLORS, KANBAN_ETAPE_STYLE } from '../lib/colorCodes';
import { validateMontantFCFA } from '../lib/fcfa';
import { listDepartements } from '../services/departementService';
import { MontantFcfaInput } from './MontantFcfaInput';
import {
  deleteCandidature,
  listCandidatures,
  moveCandidatureEtape,
  saveCandidature,
} from '../services/rhOperationsService';
import { listSalaries, SalarieFormPayload, saveSalarie } from '../services/salarieService';
import {
  Candidature,
  Departement,
  EtapeRecrutement,
  formatFCFA,
  getTodayISO,
  ModePaiement,
  ROLE_PERMISSIONS,
  TypeContrat,
} from '../types';

const ETAPES: EtapeRecrutement[] = [
  'Nouveau',
  'Présélection',
  'Entretien',
  'Offre',
  'Embauché',
  'Refusé',
];

interface RecrutementModuleProps {
  onOpenDepartementsSettings?: () => void;
}

export function RecrutementModule({ onOpenDepartementsSettings }: RecrutementModuleProps) {
  const { session } = useAuth();
  const [candidatures, setCandidatures] = useState<Candidature[]>([]);
  const [registeredDepartements, setRegisteredDepartements] = useState<Departement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [cId, setCId] = useState<string | undefined>(undefined);
  const [nomComplet, setNomComplet] = useState('');
  const [posteVise, setPosteVise] = useState('');
  const [departement, setDepartement] = useState('');
  const [telephone, setTelephone] = useState('');
  const [email, setEmail] = useState('');
  const [source, setSource] = useState('Cooptation / Annonce');
  const [pretentionSalarialeStr, setPretentionSalarialeStr] = useState('0');
  const [etape, setEtape] = useState<EtapeRecrutement>('Nouveau');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState<Candidature | null>(null);
  const [mobileEtape, setMobileEtape] = useState<'ALL' | EtapeRecrutement>('ALL');

  // Conversion candidat embauché -> fiche salarié
  const [convertTarget, setConvertTarget] = useState<Candidature | null>(null);
  const [convMatricule, setConvMatricule] = useState('');
  const [convNom, setConvNom] = useState('');
  const [convPrenoms, setConvPrenoms] = useState('');
  const [convSexe, setConvSexe] = useState<'M' | 'F'>('M');
  const [convContrat, setConvContrat] = useState<TypeContrat>('CDI');
  const [convDateEmbauche, setConvDateEmbauche] = useState(getTodayISO());
  const [convSalaireBaseStr, setConvSalaireBaseStr] = useState('150000');
  const [convModePaiement, setConvModePaiement] = useState<ModePaiement>('Virement');
  const [converting, setConverting] = useState(false);
  const [convertSuccess, setConvertSuccess] = useState<string | null>(null);
  const [convertedIds, setConvertedIds] = useState<Record<string, boolean>>({});

  const role = session?.utilisateur.role;
  const access = role ? ROLE_PERMISSIONS[role].recrutement : 'none';
  const canWrite = access === 'write';

  const loadData = useCallback(async () => {
    if (!session || access === 'none') return;
    setLoading(true);
    setError(null);
    try {
      const [list, depts] = await Promise.all([
        listCandidatures(session.entreprise.id),
        listDepartements(session.entreprise.id),
      ]);
      setCandidatures(list);
      setRegisteredDepartements(depts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement des candidatures.');
    } finally {
      setLoading(false);
    }
  }, [session, access]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  if (!session || access === 'none') {
    return (
      <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm">
        Vous n’avez pas accès au module Recrutement.
      </div>
    );
  }

  const openCreate = () => {
    if (!canWrite) return;
    setCId(undefined);
    setNomComplet('');
    setPosteVise('');
    setDepartement(registeredDepartements[0]?.nom || '');
    setTelephone('');
    setEmail('');
    setSource('Annonce locale');
    setPretentionSalarialeStr('0');
    setEtape('Nouveau');
    setNotes('');
    setShowForm(true);
  };

  const openEdit = (c: Candidature) => {
    if (!canWrite) return;
    setCId(c.id);
    setNomComplet(c.nomComplet);
    setPosteVise(c.posteVise);
    setDepartement(c.departement);
    setTelephone(c.telephone);
    setEmail(c.email || '');
    setSource(c.source || '');
    setPretentionSalarialeStr(String(c.pretentionSalariale || 0));
    setEtape(c.etape);
    setNotes(c.notes || '');
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    const pretCheck = validateMontantFCFA(pretentionSalarialeStr, { allowZero: true });
    if (!pretCheck.valid) {
      setError(pretCheck.error || 'Le montant doit être un entier positif ou nul en FCFA');
      return;
    }
    setSaving(true);
    try {
      await saveCandidature({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        id: cId,
        nomComplet,
        posteVise,
        departement,
        telephone,
        email,
        source,
        pretentionSalariale: pretCheck.value,
        etape,
        notes,
      });
      setShowForm(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
    } finally {
      setSaving(false);
    }
  };

  const handleMove = async (c: Candidature, nouvelleEtape: EtapeRecrutement) => {
    if (!canWrite || c.etape === nouvelleEtape) return;
    try {
      await moveCandidatureEtape({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        candidature: c,
        nouvelleEtape,
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de déplacer le candidat.');
    }
  };

  const handleDelete = async () => {
    if (!canWrite || !confirmDelete) return;
    try {
      await deleteCandidature({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        candidature: confirmDelete,
      });
      setConfirmDelete(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Suppression impossible.');
    }
  };

  const openConvertModal = async (c: Candidature) => {
    if (!canWrite) return;
    setError(null);
    setConvertSuccess(null);
    const parts = c.nomComplet.trim().split(/\s+/);
    const nom = parts[0] || c.nomComplet;
    const prenoms = parts.length > 1 ? parts.slice(1).join(' ') : c.nomComplet;
    setConvNom(nom);
    setConvPrenoms(prenoms);
    setConvSexe('M');
    setConvContrat('CDI');
    setConvDateEmbauche(getTodayISO());
    setConvSalaireBaseStr(
      String(c.pretentionSalariale && c.pretentionSalariale > 0 ? c.pretentionSalariale : 150000)
    );
    setConvModePaiement('Virement');
    try {
      const existing = await listSalaries(session.entreprise.id, false);
      setConvMatricule(`MAT-${String(existing.length + 1).padStart(3, '0')}`);
    } catch {
      setConvMatricule(`MAT-${String(Math.floor(100 + Math.random() * 899))}`);
    }
    setConvertTarget(c);
  };

  const handleConvertSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || !convertTarget) return;
    const salCheck = validateMontantFCFA(convSalaireBaseStr, {
      allowZero: convContrat === 'Stage',
    });
    if (!salCheck.valid) {
      setError(salCheck.error || 'Le montant doit être un entier supérieur ou égal à 1 FCFA');
      return;
    }
    setConverting(true);
    setError(null);
    try {
      const payload: SalarieFormPayload = {
        matricule: convMatricule.trim(),
        nom: convNom.trim(),
        prenoms: convPrenoms.trim(),
        sexe: convSexe,
        dateNaissance: '',
        lieuNaissance: '',
        nationalite: '',
        situationMatrimoniale: 'Célibataire',
        nombreEnfants: 0,
        poste: convertTarget.posteVise,
        departement: convertTarget.departement,
        typeContrat: convContrat,
        dateEmbauche: convDateEmbauche,
        dateFinContrat: '',
        statut: 'Actif',
        telephone: convertTarget.telephone || '',
        email: convertTarget.email || '',
        adresse: '',
        numeroCnss: '',
        personneContactUrgence: '',
        photoDataUrl: '',
        salaireBase: salCheck.value,
        indemniteLogement: 0,
        indemniteTransport: 25000,
        primeFonction: 0,
        modePaiement: convModePaiement,
        banque: '',
        rib: '',
        numeroMobileMoney: '',
      };
      await saveSalarie({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        form: payload,
      });
      setConvertedIds((prev) => ({ ...prev, [convertTarget.id]: true }));
      setConvertSuccess(
        `Fiche salarié créée pour ${convPrenoms} ${convNom} (${convMatricule}) dans le module Salariés.`
      );
      setConvertTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la création du salarié.');
    } finally {
      setConverting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Recrutement — Vue Kanban
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Suivi des candidatures par étape du processus d’embauche.
          </p>
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={openCreate}
            className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-2 self-start sm:self-auto ${BRAND_COLORS.primaryBtn}`}
          >
            <Plus className="w-4 h-4" />
            <span>Nouvelle candidature</span>
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-200">
          {error}
        </div>
      )}

      {convertSuccess && (
        <div className="p-4 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-sm text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{convertSuccess}</span>
        </div>
      )}

      {/* Filtre colonne mobile pour éviter de défiler 6 colonnes sur petit écran */}
      <div className="md:hidden">
        <label htmlFor="kanban-mobile-stage" className="block text-xs font-medium text-slate-500 mb-1">
          Filtrer par étape du pipeline
        </label>
        <select
          id="kanban-mobile-stage"
          value={mobileEtape}
          onChange={(e) => setMobileEtape(e.target.value as 'ALL' | EtapeRecrutement)}
          className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
        >
          <option value="ALL">Toutes les étapes ({candidatures.length})</option>
          {ETAPES.map((et) => (
            <option key={et} value={et}>
              {et} ({candidatures.filter((c) => c.etape === et).length})
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="p-8 text-center text-sm text-slate-500">Chargement du Kanban...</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6 gap-4">
          {ETAPES.map((colEtape) => {
            const colItems = candidatures.filter((c) => c.etape === colEtape);
            const stageStyle = KANBAN_ETAPE_STYLE[colEtape];
            const hiddenOnMobile = mobileEtape !== 'ALL' && mobileEtape !== colEtape;
            return (
              <div
                key={colEtape}
                className={`${hiddenOnMobile ? 'hidden md:flex' : 'flex'} bg-slate-100/70 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 ${stageStyle.columnTop} rounded-xl p-3 flex-col gap-3 min-h-[240px]`}
              >
                <div className="flex items-center justify-between px-1">
                  <h3 className={`text-xs font-bold ${stageStyle.headerText}`}>
                    {colEtape}
                  </h3>
                  <span className={`text-xs font-mono font-semibold tabular-nums ${stageStyle.countText}`}>
                    {colItems.length}
                  </span>
                </div>

                <div className="space-y-2.5 flex-1">
                  {colItems.length === 0 ? (
                    <p className="text-xs text-slate-400 px-1 py-4">Aucun candidat</p>
                  ) : (
                    colItems.map((c) => (
                      <div
                        key={c.id}
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-sm truncate">{c.nomComplet}</p>
                            <p className={`text-xs font-medium truncate ${stageStyle.jobText}`}>
                              {c.posteVise}
                            </p>
                          </div>
                          {canWrite && (
                            <div className="flex items-center shrink-0">
                              <button
                                type="button"
                                onClick={() => openEdit(c)}
                                aria-label="Modifier"
                                className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDelete(c)}
                                aria-label="Supprimer"
                                className="p-1.5 text-red-500 hover:text-red-700"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="text-xs text-slate-500 dark:text-slate-400 space-y-0.5">
                          <p>{c.departement}</p>
                          <p className="font-mono">{c.telephone}</p>
                          {c.pretentionSalariale ? (
                            <p className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              Prétention : {formatFCFA(c.pretentionSalariale)}
                            </p>
                          ) : null}
                        </div>

                        {canWrite && (
                          <div className="space-y-1.5">
                            <select
                              aria-label={`Étape pour ${c.nomComplet}`}
                              value={c.etape}
                              onChange={(e) => void handleMove(c, e.target.value as EtapeRecrutement)}
                              className="w-full min-h-[38px] px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                            >
                              {ETAPES.map((et) => (
                                <option key={et} value={et}>
                                  Étape : {et}
                                </option>
                              ))}
                            </select>
                            {c.etape === 'Embauché' && (
                              <button
                                type="button"
                                disabled={Boolean(convertedIds[c.id])}
                                onClick={() => void openConvertModal(c)}
                                className="w-full min-h-[38px] px-2.5 py-1.5 rounded bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
                              >
                                <UserPlus className="w-3.5 h-3.5" />
                                <span>
                                  {convertedIds[c.id] ? 'Fiche salarié créée' : 'Créer la fiche salarié'}
                                </span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showForm && canWrite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">
                {cId ? 'Modifier la candidature' : 'Nouvelle candidature'}
              </h3>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Nom complet *</label>
                  <input
                    type="text"
                    required
                    value={nomComplet}
                    onChange={(e) => setNomComplet(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Poste visé *</label>
                  <input
                    type="text"
                    required
                    value={posteVise}
                    onChange={(e) => setPosteVise(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-medium">Département *</label>
                    {role === 'admin' && onOpenDepartementsSettings && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowForm(false);
                          onOpenDepartementsSettings();
                        }}
                        className="text-[11px] font-medium text-[#e6590b] dark:text-[#ff8547] hover:underline"
                      >
                        Gérer
                      </button>
                    )}
                  </div>
                  <select
                    required
                    value={departement}
                    onChange={(e) => setDepartement(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {registeredDepartements.length === 0 ? (
                      <option value="">Aucun département enregistré</option>
                    ) : (
                      <option value="">Sélectionner un département...</option>
                    )}
                    {registeredDepartements.map((d) => (
                      <option key={d.id} value={d.nom}>
                        {d.code ? `${d.nom} (${d.code})` : d.nom}
                      </option>
                    ))}
                    {departement &&
                      !registeredDepartements.some((d) => d.nom === departement) && (
                        <option value={departement}>
                          {departement} (non répertorié)
                        </option>
                      )}
                  </select>
                  {registeredDepartements.length === 0 && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-300">
                      {role === 'admin'
                        ? 'Enregistrez d’abord les départements dans Paramètres.'
                        : 'Demandez à l’administrateur d’enregistrer les départements.'}
                    </p>
                  )}
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Téléphone *</label>
                  <input
                    type="tel"
                    required
                    value={telephone}
                    onChange={(e) => setTelephone(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">E-mail</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Prétention salariale (FCFA)</label>
                  <MontantFcfaInput
                    allowZero
                    value={pretentionSalarialeStr}
                    onChange={setPretentionSalarialeStr}
                    className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Source</label>
                  <input
                    type="text"
                    value={source}
                    onChange={(e) => setSource(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Étape</label>
                  <select
                    value={etape}
                    onChange={(e) => setEtape(e.target.value as EtapeRecrutement)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {ETAPES.map((et) => (
                      <option key={et} value={et}>
                        {et}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium">Notes d’entretien</label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium ${BRAND_COLORS.primaryBtn}`}
                >
                  {saving ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {convertTarget && canWrite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-semibold">Intégrer comme salarié</h3>
                <p className="text-xs text-slate-500">
                  {convertTarget.posteVise} · {convertTarget.departement}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConvertTarget(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConvertSubmit} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Matricule *</label>
                  <input
                    type="text"
                    required
                    value={convMatricule}
                    onChange={(e) => setConvMatricule(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Sexe *</label>
                  <select
                    value={convSexe}
                    onChange={(e) => setConvSexe(e.target.value as 'M' | 'F')}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="M">Masculin</option>
                    <option value="F">Féminin</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Nom *</label>
                  <input
                    type="text"
                    required
                    value={convNom}
                    onChange={(e) => setConvNom(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Prénoms *</label>
                  <input
                    type="text"
                    required
                    value={convPrenoms}
                    onChange={(e) => setConvPrenoms(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Type de contrat *</label>
                  <select
                    value={convContrat}
                    onChange={(e) => setConvContrat(e.target.value as TypeContrat)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {(['CDI', 'CDD', 'Stage', 'Prestation', 'Journalier'] as TypeContrat[]).map((ct) => (
                      <option key={ct} value={ct}>
                        {ct}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Date d’embauche *</label>
                  <input
                    type="date"
                    required
                    value={convDateEmbauche}
                    onChange={(e) => setConvDateEmbauche(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Salaire de base (FCFA) *</label>
                  <MontantFcfaInput
                    allowZero={convContrat === 'Stage'}
                    value={convSalaireBaseStr}
                    onChange={setConvSalaireBaseStr}
                    className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Mode de paiement *</label>
                  <select
                    value={convModePaiement}
                    onChange={(e) => setConvModePaiement(e.target.value as ModePaiement)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {(['Virement', 'Mobile Money', 'Espèces', 'Chèque'] as ModePaiement[]).map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConvertTarget(null)}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={converting}
                  className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium ${BRAND_COLORS.primaryBtn}`}
                >
                  {converting ? 'Création...' : 'Créer la fiche salarié'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {confirmDelete && canWrite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <h3 className="text-lg font-semibold">Supprimer cette candidature ?</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {confirmDelete.nomComplet} ({confirmDelete.posteVise}).
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => void handleDelete()}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium"
              >
                Supprimer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
