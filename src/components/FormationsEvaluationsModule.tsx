import React, { useCallback, useEffect, useState } from 'react';
import { Edit2, Plus, Trash2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  BRAND_COLORS,
  getEvaluationScoreColor,
  STATUT_FORMATION_COLOR,
} from '../lib/colorCodes';
import { validateMontantFCFA } from '../lib/fcfa';
import { MontantFcfaInput } from './MontantFcfaInput';
import {
  createEvaluation,
  deleteEvaluation,
  deleteFormation,
  listEvaluations,
  listFormations,
  saveFormation,
} from '../services/rhOperationsService';
import { listSalaries } from '../services/salarieService';
import {
  CriteresEvaluation,
  Evaluation,
  Formation,
  formatDateFR,
  formatFCFA,
  getTodayISO,
  ROLE_PERMISSIONS,
  SalarieComplet,
  StatutFormation,
} from '../types';

const STATUTS_FORMATION: StatutFormation[] = ['Planifiée', 'En cours', 'Terminée', 'Annulée'];

export function FormationsEvaluationsModule() {
  const { session } = useAuth();
  const [tab, setTab] = useState<'formations' | 'evaluations'>('formations');
  const [formations, setFormations] = useState<Formation[]>([]);
  const [evaluations, setEvaluations] = useState<Evaluation[]>([]);
  const [salaries, setSalaries] = useState<SalarieComplet[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Formulaire Formation
  const [showFormationForm, setShowFormationForm] = useState(false);
  const [fId, setFId] = useState<string | undefined>(undefined);
  const [fTitre, setFTitre] = useState('');
  const [fOrganisme, setFOrganisme] = useState('');
  const [fFormateur, setFFormateur] = useState('');
  const [fDebut, setFDebut] = useState(getTodayISO());
  const [fFin, setFFin] = useState(getTodayISO());
  const [fBudgetStr, setFBudgetStr] = useState('0');
  const [fStatut, setFStatut] = useState<StatutFormation>('Planifiée');
  const [fParticipants, setFParticipants] = useState<string[]>([]);
  const [fObs, setFObs] = useState('');

  // Formulaire Évaluation
  const [showEvalForm, setShowEvalForm] = useState(false);
  const [eSalarieId, setESalarieId] = useState('');
  const [ePeriode, setEPeriode] = useState(`${new Date().getFullYear()} - S2`);
  const [eCriteres, setECriteres] = useState<CriteresEvaluation>({
    competenceTechnique: 4,
    ponctualiteAssiduite: 4,
    qualiteTravail: 4,
    espritEquipe: 4,
    initiativeAutonomie: 4,
  });
  const [eCommentaires, setECommentaires] = useState('');

  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<{ type: 'formation'; item: Formation } | { type: 'evaluation'; item: Evaluation } | null>(null);

  const role = session?.utilisateur.role;
  const access = role ? ROLE_PERMISSIONS[role].formations_evaluations : 'none';
  const canWrite = access === 'write';

  const loadData = useCallback(async () => {
    if (!session || access === 'none') return;
    setLoading(true);
    setError(null);
    try {
      const [fList, eList, sList] = await Promise.all([
        listFormations(session.entreprise.id),
        listEvaluations(session.entreprise.id),
        listSalaries(session.entreprise.id, false),
      ]);
      setFormations(fList);
      setEvaluations(eList);
      const actifs = sList.filter((s) => s.statut !== 'Sorti');
      setSalaries(actifs);
      if (actifs.length > 0 && !eSalarieId) setESalarieId(actifs[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement.');
    } finally {
      setLoading(false);
    }
  }, [session, access, eSalarieId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  if (!session || access === 'none') {
    return (
      <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm">
        Vous n’avez pas accès aux Formations et Évaluations.
      </div>
    );
  }

  const openNewFormation = () => {
    if (!canWrite) return;
    setFId(undefined);
    setFTitre('');
    setFOrganisme('');
    setFFormateur('');
    setFDebut(getTodayISO());
    setFFin(getTodayISO());
    setFBudgetStr('0');
    setFStatut('Planifiée');
    setFParticipants([]);
    setFObs('');
    setShowFormationForm(true);
  };

  const openEditFormation = (f: Formation) => {
    if (!canWrite) return;
    setFId(f.id);
    setFTitre(f.titre);
    setFOrganisme(f.organisme);
    setFFormateur(f.formateur || '');
    setFDebut(f.dateDebut);
    setFFin(f.dateFin);
    setFBudgetStr(String(f.budget || 0));
    setFStatut(f.statut);
    setFParticipants(f.participantsIds || []);
    setFObs(f.observations || '');
    setShowFormationForm(true);
  };

  const handleSaveFormation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    const budgetCheck = validateMontantFCFA(fBudgetStr, { allowZero: true });
    if (!budgetCheck.valid) {
      setError(budgetCheck.error || 'Le montant doit être un entier positif ou nul en FCFA');
      return;
    }
    setSaving(true);
    try {
      const noms = fParticipants
        .map((id) => salaries.find((s) => s.id === id))
        .filter((s): s is SalarieComplet => Boolean(s))
        .map((s) => `${s.prenoms} ${s.nom}`);
      await saveFormation({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        id: fId,
        titre: fTitre,
        organisme: fOrganisme,
        formateur: fFormateur,
        dateDebut: fDebut,
        dateFin: fFin,
        budget: budgetCheck.value,
        participantsIds: fParticipants,
        participantsNoms: noms,
        statut: fStatut,
        observations: fObs,
      });
      setShowFormationForm(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateEvaluation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    const sal = salaries.find((s) => s.id === eSalarieId);
    if (!sal) return;
    setSaving(true);
    try {
      await createEvaluation({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        salarieId: sal.id,
        matricule: sal.matricule,
        nomComplet: `${sal.prenoms} ${sal.nom}`,
        poste: sal.poste,
        periode: ePeriode,
        criteres: eCriteres,
        commentaires: eCommentaires,
      });
      setShowEvalForm(false);
      setECommentaires('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!canWrite || !confirmDelete) return;
    try {
      if (confirmDelete.type === 'formation') {
        await deleteFormation({
          entrepriseId: session.entreprise.id,
          actor: session.utilisateur,
          formation: confirmDelete.item,
        });
      } else {
        await deleteEvaluation({
          entrepriseId: session.entreprise.id,
          actor: session.utilisateur,
          evaluation: confirmDelete.item,
        });
      }
      setConfirmDelete(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Suppression impossible.');
    }
  };

  const avgLive = (
    (eCriteres.competenceTechnique +
      eCriteres.ponctualiteAssiduite +
      eCriteres.qualiteTravail +
      eCriteres.espritEquipe +
      eCriteres.initiativeAutonomie) /
    5
  ).toFixed(2);

  const toggleParticipant = (id: string) => {
    setFParticipants((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Formations &amp; Évaluations du personnel
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Plan de formation budgété en FCFA et grille d’évaluation sur 5 critères.
          </p>
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={() => (tab === 'formations' ? openNewFormation() : setShowEvalForm(true))}
            className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-2 self-start sm:self-auto ${BRAND_COLORS.primaryBtn}`}
          >
            <Plus className="w-4 h-4" />
            <span>{tab === 'formations' ? 'Nouvelle formation' : 'Nouvelle évaluation'}</span>
          </button>
        )}
      </div>

      <div className="flex p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg self-start max-w-full overflow-x-auto">
        <button
          type="button"
          onClick={() => setTab('formations')}
          className={`min-h-[40px] px-4 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
            tab === 'formations'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          Plan de formation ({formations.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('evaluations')}
          className={`min-h-[40px] px-4 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
            tab === 'evaluations'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          Évaluations ({evaluations.length})
        </button>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-200">
          {error}
        </div>
      )}

      {tab === 'formations' ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {/* Vue mobile formations */}
          <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
            {loading ? (
              <div className="p-6 text-center text-sm text-slate-500">Chargement...</div>
            ) : formations.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                Aucune action de formation enregistrée.
              </div>
            ) : (
              formations.map((f) => (
                <div key={f.id} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-sm text-slate-900 dark:text-white">{f.titre}</p>
                      <p className="text-xs text-slate-500">
                        {f.organisme} {f.formateur ? `· ${f.formateur}` : ''}
                      </p>
                    </div>
                    <span className={`text-xs font-semibold shrink-0 ${STATUT_FORMATION_COLOR[f.statut]}`}>
                      {f.statut}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <span className="font-mono tabular-nums">
                      {formatDateFR(f.dateDebut)} → {formatDateFR(f.dateFin)}
                    </span>
                    <span className="font-mono tabular-nums font-semibold">{formatFCFA(f.budget)}</span>
                  </div>
                  <p className="text-xs text-slate-500">
                    {f.participantsNoms?.length
                      ? `${f.participantsNoms.length} participant(s) : ${f.participantsNoms.join(', ')}`
                      : 'Participants non assignés'}
                  </p>
                  {canWrite && (
                    <div className="flex items-center justify-end gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => openEditFormation(f)}
                        aria-label="Modifier la formation"
                        className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete({ type: 'formation', item: f })}
                        aria-label="Supprimer la formation"
                        className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 inline-flex items-center justify-center"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Vue bureau formations */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Intitulé &amp; Organisme</th>
                  <th className="py-3 px-4">Période</th>
                  <th className="py-3 px-4">Participants</th>
                  <th className="py-3 px-4 text-right">Budget (FCFA)</th>
                  <th className="py-3 px-4">Statut</th>
                  {canWrite && <th className="py-3 px-4 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      Chargement...
                    </td>
                  </tr>
                ) : formations.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      Aucune action de formation enregistrée.
                    </td>
                  </tr>
                ) : (
                  formations.map((f) => (
                    <tr key={f.id}>
                      <td className="py-3 px-4">
                        <div className="font-medium">{f.titre}</div>
                        <div className="text-xs text-slate-500">
                          {f.organisme} {f.formateur ? `· ${f.formateur}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums whitespace-nowrap">
                        {formatDateFR(f.dateDebut)} → {formatDateFR(f.dateFin)}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 max-w-xs">
                        {f.participantsNoms?.length
                          ? `${f.participantsNoms.length} salarié(s) : ${f.participantsNoms.join(', ')}`
                          : 'Non assignés'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatFCFA(f.budget)}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold">
                        <span className={STATUT_FORMATION_COLOR[f.statut]}>
                          {f.statut}
                        </span>
                      </td>
                      {canWrite && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditFormation(f)}
                              className="min-h-[40px] min-w-[40px] px-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDelete({ type: 'formation', item: f })}
                              className="min-h-[40px] min-w-[40px] px-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center justify-center"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {evaluations.length === 0 ? (
            <div className="col-span-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm text-slate-500">
              Aucune évaluation enregistrée.
            </div>
          ) : (
            evaluations.map((ev) => (
              <div
                key={ev.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-base">{ev.nomComplet}</p>
                    <p className="text-xs text-slate-500">
                      {ev.matricule} · {ev.poste} · Période : {ev.periode}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className={`text-lg font-bold font-mono tabular-nums ${getEvaluationScoreColor(ev.moyenne)}`}>
                      {ev.moyenne} / 5
                    </p>
                    <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      {ev.appreciation}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Compétence technique</span>
                    <strong className="font-mono">{ev.criteres.competenceTechnique}/5</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Ponctualité &amp; assiduité</span>
                    <strong className="font-mono">{ev.criteres.ponctualiteAssiduite}/5</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Qualité du travail</span>
                    <strong className="font-mono">{ev.criteres.qualiteTravail}/5</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Esprit d’équipe</span>
                    <strong className="font-mono">{ev.criteres.espritEquipe}/5</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Initiative &amp; autonomie</span>
                    <strong className="font-mono">{ev.criteres.initiativeAutonomie}/5</strong>
                  </div>
                </div>

                {ev.commentaires && (
                  <p className="text-xs text-slate-600 dark:text-slate-300 pt-1">
                    {ev.commentaires}
                  </p>
                )}

                <div className="flex items-center justify-between pt-2 text-[11px] text-slate-400">
                  <span>Évaluateur : {ev.evaluateurNom}</span>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete({ type: 'evaluation', item: ev })}
                      className="text-red-600 dark:text-red-400 hover:underline"
                    >
                      Supprimer
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Modale Formation */}
      {showFormationForm && canWrite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">
                {fId ? 'Modifier la formation' : 'Planifier une formation'}
              </h3>
              <button
                type="button"
                onClick={() => setShowFormationForm(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveFormation} className="space-y-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium">Intitulé de la formation *</label>
                <input
                  type="text"
                  required
                  value={fTitre}
                  onChange={(e) => setFTitre(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Organisme / Cabinet *</label>
                  <input
                    type="text"
                    required
                    value={fOrganisme}
                    onChange={(e) => setFOrganisme(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Formateur</label>
                  <input
                    type="text"
                    value={fFormateur}
                    onChange={(e) => setFFormateur(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Date début *</label>
                  <input
                    type="date"
                    required
                    value={fDebut}
                    onChange={(e) => setFDebut(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Date fin *</label>
                  <input
                    type="date"
                    required
                    value={fFin}
                    onChange={(e) => setFFin(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Budget (FCFA)</label>
                  <MontantFcfaInput
                    allowZero
                    value={fBudgetStr}
                    onChange={setFBudgetStr}
                    className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Statut</label>
                  <select
                    value={fStatut}
                    onChange={(e) => setFStatut(e.target.value as StatutFormation)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {STATUTS_FORMATION.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium">Participants ({fParticipants.length})</label>
                <div className="max-h-36 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-lg p-2 space-y-1">
                  {salaries.map((s) => (
                    <label key={s.id} className="flex items-center gap-2 text-xs cursor-pointer py-1">
                      <input
                        type="checkbox"
                        checked={fParticipants.includes(s.id)}
                        onChange={() => toggleParticipant(s.id)}
                        className={BRAND_COLORS.checkboxAccent}
                      />
                      <span>
                        {s.prenoms} {s.nom} ({s.departement})
                      </span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowFormationForm(false)}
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

      {/* Modale Évaluation 5 critères */}
      {showEvalForm && canWrite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">Nouvelle évaluation (5 critères)</h3>
              <button
                type="button"
                onClick={() => setShowEvalForm(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateEvaluation} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Salarié *</label>
                  <select
                    required
                    value={eSalarieId}
                    onChange={(e) => setESalarieId(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {salaries.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.prenoms} {s.nom}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Période *</label>
                  <input
                    type="text"
                    required
                    value={ePeriode}
                    onChange={(e) => setEPeriode(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
              </div>

              {(
                [
                  ['competenceTechnique', '1. Compétence technique'],
                  ['ponctualiteAssiduite', '2. Ponctualité et assiduité'],
                  ['qualiteTravail', '3. Qualité du travail'],
                  ['espritEquipe', '4. Esprit d’équipe'],
                  ['initiativeAutonomie', '5. Initiative et autonomie'],
                ] as const
              ).map(([key, label]) => (
                <div key={key} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-1.5">
                  <span className="text-sm">{label}</span>
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map((score) => (
                      <button
                        key={score}
                        type="button"
                        onClick={() => setECriteres((c) => ({ ...c, [key]: score }))}
                        className={`w-10 h-10 rounded-lg text-sm font-mono font-semibold border ${
                          eCriteres[key] === score
                            ? 'bg-[#275195] dark:bg-[#3664b0] text-white border-[#275195] dark:border-[#3664b0]'
                            : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        {score}
                      </button>
                    ))}
                  </div>
                </div>
              ))}

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex justify-between text-sm">
                <span>Moyenne calculée</span>
                <strong className={`font-mono ${getEvaluationScoreColor(Number(avgLive))}`}>
                  {avgLive} / 5
                </strong>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium">Commentaires &amp; objectifs</label>
                <textarea
                  rows={3}
                  value={eCommentaires}
                  onChange={(e) => setECommentaires(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowEvalForm(false)}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium ${BRAND_COLORS.primaryBtn}`}
                >
                  {saving ? 'Enregistrement...' : 'Enregistrer l’évaluation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {confirmDelete && canWrite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <h3 className="text-lg font-semibold">Confirmer la suppression</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Cette suppression sera tracée dans le journal d’audit.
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
