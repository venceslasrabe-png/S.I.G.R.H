import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Download, FileText, Plus, Trash2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BRAND_COLORS, STATUT_CONGE_COLOR } from '../lib/colorCodes';
import { exportToCsv, generateTitreCongePdf } from '../services/pdfService';
import { createConge, decideConge, deleteConge, listConges } from '../services/rhOperationsService';
import { listSalaries } from '../services/salarieService';
import {
  calculateWorkingDays,
  Conge,
  formatDateFR,
  getTodayISO,
  ROLE_PERMISSIONS,
  SalarieComplet,
  TypeConge,
} from '../types';

const TYPES_CONGE: TypeConge[] = ['Annuel', 'Maladie', 'Maternité/Paternité', 'Permission', 'Sans solde'];
const DROIT_ANNUEL_DEFAUT = 30;

export function CongesModule() {
  const { session } = useAuth();
  const [conges, setConges] = useState<Conge[]>([]);
  const [salaries, setSalaries] = useState<SalarieComplet[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [tab, setTab] = useState<'demandes' | 'soldes'>('demandes');
  const [statutFilter, setStatutFilter] = useState('ALL');

  const [showCreate, setShowCreate] = useState(false);
  const [salarieId, setSalarieId] = useState('');
  const [type, setType] = useState<TypeConge>('Annuel');
  const [dateDebut, setDateDebut] = useState(getTodayISO());
  const [dateFin, setDateFin] = useState(getTodayISO());
  const [motif, setMotif] = useState('');
  const [saving, setSaving] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState<Conge | null>(null);
  const [decisionTarget, setDecisionTarget] = useState<{ conge: Conge; statut: 'Approuvé' | 'Refusé' } | null>(null);
  const [decisionComment, setDecisionComment] = useState('');
  const [deciding, setDeciding] = useState(false);

  const role = session?.utilisateur.role;
  const access = role ? ROLE_PERMISSIONS[role].conges : 'none';
  const canWrite = access === 'write';

  const loadData = useCallback(async () => {
    if (!session || access === 'none') return;
    setLoading(true);
    setError(null);
    try {
      const [cList, sList] = await Promise.all([
        listConges(session.entreprise.id),
        listSalaries(session.entreprise.id, false),
      ]);
      setConges(cList);
      setSalaries(sList.filter((s) => s.statut !== 'Sorti'));
      if (sList.length > 0 && !salarieId) {
        setSalarieId(sList[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement des congés.');
    } finally {
      setLoading(false);
    }
  }, [session, access, salarieId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const joursCalcules = useMemo(() => calculateWorkingDays(dateDebut, dateFin), [dateDebut, dateFin]);

  const filtered = useMemo(() => {
    return conges.filter((c) => statutFilter === 'ALL' || c.statut === statutFilter);
  }, [conges, statutFilter]);

  const soldes = useMemo(() => {
    const currentYear = String(new Date().getFullYear());
    return salaries.map((s) => {
      const prisAnnuel = conges
        .filter(
          (c) =>
            c.salarieId === s.id &&
            c.statut === 'Approuvé' &&
            c.type === 'Annuel' &&
            c.dateDebut.startsWith(currentYear)
        )
        .reduce((sum, c) => sum + c.joursOuvres, 0);
      const autresPris = conges
        .filter(
          (c) =>
            c.salarieId === s.id &&
            c.statut === 'Approuvé' &&
            c.type !== 'Annuel' &&
            c.dateDebut.startsWith(currentYear)
        )
        .reduce((sum, c) => sum + c.joursOuvres, 0);
      return {
        salarieId: s.id,
        matricule: s.matricule,
        nomComplet: `${s.prenoms} ${s.nom}`,
        departement: s.departement,
        droitAnnuel: DROIT_ANNUEL_DEFAUT,
        prisAnnuel,
        restant: Math.max(0, DROIT_ANNUEL_DEFAUT - prisAnnuel),
        autresPris,
      };
    });
  }, [salaries, conges]);

  if (!session || access === 'none') {
    return (
      <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm">
        Vous n’avez pas accès au module Congés.
      </div>
    );
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    const sal = salaries.find((s) => s.id === salarieId);
    if (!sal || joursCalcules <= 0) {
      setError('Sélectionnez un salarié et des dates valides (au moins 1 jour ouvré).');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await createConge({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        salarieId: sal.id,
        matricule: sal.matricule,
        nomComplet: `${sal.prenoms} ${sal.nom}`,
        departement: sal.departement,
        type,
        dateDebut,
        dateFin,
        joursOuvres: joursCalcules,
        motif,
      });
      setShowCreate(false);
      setMotif('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’enregistrement.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || !decisionTarget) return;
    setDeciding(true);
    setError(null);
    try {
      await decideConge({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        conge: decisionTarget.conge,
        statut: decisionTarget.statut,
        commentaireDecision: decisionComment.trim(),
      });
      setDecisionTarget(null);
      setDecisionComment('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la décision.');
    } finally {
      setDeciding(false);
    }
  };

  const handleDelete = async () => {
    if (!canWrite || !confirmDelete) return;
    try {
      await deleteConge({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        conge: confirmDelete,
      });
      setConfirmDelete(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Suppression impossible.');
    }
  };

  const handleExportCsv = () => {
    if (tab === 'demandes') {
      exportToCsv(
        `conges_demandes_${new Date().toISOString().slice(0, 10)}.csv`,
        ['Matricule', 'Salarié', 'Département', 'Type', 'Début', 'Fin', 'Jours ouvrés', 'Motif', 'Statut', 'Décideur', 'Commentaire'],
        filtered.map((c) => [
          c.matricule,
          c.nomComplet,
          c.departement,
          c.type,
          formatDateFR(c.dateDebut),
          formatDateFR(c.dateFin),
          c.joursOuvres,
          c.motif || '',
          c.statut,
          c.decideurNom || '',
          c.commentaireDecision || '',
        ])
      );
    } else {
      exportToCsv(
        `conges_soldes_${new Date().getFullYear()}.csv`,
        ['Matricule', 'Salarié', 'Département', 'Droit annuel (j)', 'Pris annuel (j)', 'Solde restant (j)', 'Autres absences (j)'],
        soldes.map((s) => [s.matricule, s.nomComplet, s.departement, s.droitAnnuel, s.prisAnnuel, s.restant, s.autresPris])
      );
    }
  };

  const showActionsColumn = canWrite || filtered.some((c) => c.statut === 'Approuvé');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Congés &amp; soldes annuels
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Calcul automatique des jours ouvrés, circuit d’approbation et suivi des soldes par salarié.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={tab === 'demandes' ? filtered.length === 0 : soldes.length === 0}
            className="min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>Exporter CSV</span>
          </button>

          {canWrite && (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setShowCreate(true);
              }}
              className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-2 ${BRAND_COLORS.primaryBtn}`}
            >
              <Plus className="w-4 h-4" />
              <span>Nouvelle demande</span>
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 justify-between">
        <div className="flex p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setTab('demandes')}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
              tab === 'demandes'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Demandes ({conges.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('soldes')}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
              tab === 'soldes'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Soldes par salarié
          </button>
        </div>

        {tab === 'demandes' && (
          <select
            value={statutFilter}
            onChange={(e) => setStatutFilter(e.target.value)}
            className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
          >
            <option value="ALL">Tous les statuts</option>
            <option value="En attente">En attente</option>
            <option value="Approuvé">Approuvé</option>
            <option value="Refusé">Refusé</option>
          </select>
        )}
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-200">
          {error}
        </div>
      )}

      {tab === 'demandes' ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {loading ? (
            <div className="py-8 text-center text-sm text-slate-500">Chargement...</div>
          ) : filtered.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500">Aucune demande de congé.</div>
          ) : (
            <>
              {/* Cartes mobiles */}
              <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((c) => (
                  <div key={c.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                          {c.nomComplet}
                        </p>
                        <p className="text-xs text-slate-500">
                          {c.matricule} · {c.departement}
                        </p>
                      </div>
                      <span className={`text-xs font-semibold shrink-0 ${STATUT_CONGE_COLOR[c.statut]}`}>
                        {c.statut}
                      </span>
                    </div>
                    <div className="text-xs space-y-0.5 text-slate-600 dark:text-slate-300">
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        {c.type} · <span className="font-mono">{c.joursOuvres} j</span>
                      </p>
                      <p className="font-mono tabular-nums">
                        {formatDateFR(c.dateDebut)} → {formatDateFR(c.dateFin)}
                      </p>
                      {c.motif && <p className="text-slate-500">{c.motif}</p>}
                      {c.decideurNom && (
                        <p className="text-[11px] text-slate-400">
                          Par {c.decideurNom}
                          {c.commentaireDecision ? ` — « ${c.commentaireDecision} »` : ''}
                        </p>
                      )}
                    </div>
                    {showActionsColumn && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {c.statut === 'Approuvé' && (
                          <button
                            type="button"
                            onClick={() => generateTitreCongePdf(session.entreprise, c)}
                            className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-[#c94705] dark:text-[#ff9254] inline-flex items-center gap-1.5"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>Titre PDF</span>
                          </button>
                        )}
                        {canWrite && c.statut === 'En attente' && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setDecisionComment('');
                                setDecisionTarget({ conge: c, statut: 'Approuvé' });
                              }}
                              className="min-h-[40px] px-3 rounded-lg border border-emerald-200 dark:border-emerald-900/50 text-emerald-700 dark:text-emerald-400 text-xs font-medium inline-flex items-center gap-1"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Approuver</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDecisionComment('');
                                setDecisionTarget({ conge: c, statut: 'Refusé' });
                              }}
                              className="min-h-[40px] px-3 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 text-xs font-medium inline-flex items-center gap-1"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>Refuser</span>
                            </button>
                          </>
                        )}
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(c)}
                            aria-label="Supprimer"
                            className="min-h-[40px] min-w-[40px] px-2 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 inline-flex items-center justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Tableau desktop */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-4">Salarié</th>
                      <th className="py-3 px-4">Type &amp; Motif</th>
                      <th className="py-3 px-4">Période</th>
                      <th className="py-3 px-4 text-right">Jours ouvrés</th>
                      <th className="py-3 px-4">Statut</th>
                      {showActionsColumn && <th className="py-3 px-4 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                    {filtered.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4">
                          <div className="font-medium">{c.nomComplet}</div>
                          <div className="text-xs text-slate-500">
                            {c.matricule} · {c.departement}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium">{c.type}</div>
                          <div className="text-xs text-slate-500">{c.motif || '—'}</div>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums whitespace-nowrap">
                          {formatDateFR(c.dateDebut)} → {formatDateFR(c.dateFin)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-medium">
                          {c.joursOuvres} j
                        </td>
                        <td className="py-3 px-4">
                          <span className={`text-xs font-semibold ${STATUT_CONGE_COLOR[c.statut]}`}>
                            {c.statut}
                          </span>
                          {c.decideurNom && (
                            <div className="text-[11px] text-slate-400">Par {c.decideurNom}</div>
                          )}
                          {c.commentaireDecision && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 italic">
                              « {c.commentaireDecision} »
                            </div>
                          )}
                        </td>
                        {showActionsColumn && (
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {c.statut === 'Approuvé' && (
                                <button
                                  type="button"
                                  onClick={() => generateTitreCongePdf(session.entreprise, c)}
                                  aria-label="Télécharger titre de congé PDF"
                                  className="min-h-[40px] px-2.5 rounded-lg text-[#c94705] dark:text-[#ff9254] hover:bg-orange-50 dark:hover:bg-orange-950/40 inline-flex items-center gap-1 text-xs font-medium"
                                >
                                  <FileText className="w-4 h-4" />
                                  <span>Titre PDF</span>
                                </button>
                              )}
                              {canWrite && c.statut === 'En attente' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDecisionComment('');
                                      setDecisionTarget({ conge: c, statut: 'Approuvé' });
                                    }}
                                    aria-label="Approuver"
                                    className="min-h-[40px] px-2.5 rounded-lg text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 inline-flex items-center gap-1 text-xs font-medium"
                                  >
                                    <Check className="w-4 h-4" />
                                    <span>Approuver</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDecisionComment('');
                                      setDecisionTarget({ conge: c, statut: 'Refusé' });
                                    }}
                                    aria-label="Refuser"
                                    className="min-h-[40px] px-2.5 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center gap-1 text-xs font-medium"
                                  >
                                    <X className="w-4 h-4" />
                                    <span>Refuser</span>
                                  </button>
                                </>
                              )}
                              {canWrite && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDelete(c)}
                                  aria-label="Supprimer"
                                  className="min-h-[40px] min-w-[40px] px-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center justify-center"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
            {soldes.map((s) => (
              <div key={s.salarieId} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                      {s.nomComplet}
                    </p>
                    <p className="text-xs text-slate-500">
                      <span className="font-mono">{s.matricule}</span> · {s.departement}
                    </p>
                  </div>
                  <span
                    className={`font-mono tabular-nums text-sm font-bold shrink-0 ${
                      s.restant === 0
                        ? 'text-red-600 dark:text-red-400'
                        : s.restant <= 5
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {s.restant} j restants
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs text-slate-500">
                  <div>Droit : <strong className="font-mono text-slate-800 dark:text-slate-200">{s.droitAnnuel} j</strong></div>
                  <div>Pris : <strong className="font-mono text-slate-800 dark:text-slate-200">{s.prisAnnuel} j</strong></div>
                  <div>Autres : <strong className="font-mono text-slate-800 dark:text-slate-200">{s.autresPris} j</strong></div>
                </div>
              </div>
            ))}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Salarié</th>
                  <th className="py-3 px-4">Département</th>
                  <th className="py-3 px-4 text-right">Droit annuel</th>
                  <th className="py-3 px-4 text-right">Pris (Annuel)</th>
                  <th className="py-3 px-4 text-right">Solde restant</th>
                  <th className="py-3 px-4 text-right">Autres absences</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {soldes.map((s) => (
                  <tr key={s.salarieId}>
                    <td className="py-3 px-4">
                      <div className="font-medium">{s.nomComplet}</div>
                      <div className="text-xs font-mono text-slate-500">{s.matricule}</div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">{s.departement}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{s.droitAnnuel} j</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{s.prisAnnuel} j</td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-bold ${
                        s.restant === 0
                          ? 'text-red-600 dark:text-red-400'
                          : s.restant <= 5
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {s.restant} j
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500">
                      {s.autresPris} j
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showCreate && canWrite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">Nouvelle demande de congé</h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium">Salarié *</label>
                <select
                  required
                  value={salarieId}
                  onChange={(e) => setSalarieId(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {salaries.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.matricule} — {s.prenoms} {s.nom}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium">Type de congé *</label>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as TypeConge)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {TYPES_CONGE.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Date de début *</label>
                  <input
                    type="date"
                    required
                    value={dateDebut}
                    onChange={(e) => setDateDebut(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Date de fin *</label>
                  <input
                    type="date"
                    required
                    value={dateFin}
                    onChange={(e) => setDateFin(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex justify-between text-sm">
                <span>Jours ouvrés calculés (lun-ven)</span>
                <strong className="font-mono tabular-nums">{joursCalcules} jour(s)</strong>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium">Motif / Observations</label>
                <input
                  type="text"
                  value={motif}
                  onChange={(e) => setMotif(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving || joursCalcules <= 0}
                  className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50 ${BRAND_COLORS.primaryBtn}`}
                >
                  {saving ? 'Envoi...' : 'Enregistrer la demande'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {decisionTarget && canWrite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <h3 className="text-lg font-semibold">
              {decisionTarget.statut === 'Approuvé'
                ? 'Approuver la demande de congé'
                : 'Refuser la demande de congé'}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {decisionTarget.conge.nomComplet} — {decisionTarget.conge.type} ({decisionTarget.conge.joursOuvres} j ouvrés, du{' '}
              {formatDateFR(decisionTarget.conge.dateDebut)} au {formatDateFR(decisionTarget.conge.dateFin)}).
            </p>
            <form onSubmit={handleConfirmDecision} className="space-y-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium">
                  Commentaire / motif de décision (optionnel)
                </label>
                <textarea
                  rows={3}
                  value={decisionComment}
                  onChange={(e) => setDecisionComment(e.target.value)}
                  placeholder="Ex. Intérim assuré, bon repos ou motif du refus..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDecisionTarget(null)}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={deciding}
                  className={`min-h-[44px] px-4 py-2 rounded-lg text-white text-sm font-medium disabled:opacity-50 ${
                    decisionTarget.statut === 'Approuvé'
                      ? 'bg-emerald-700 hover:bg-emerald-800'
                      : 'bg-red-600 hover:bg-red-700'
                  }`}
                >
                  {deciding
                    ? 'Validation...'
                    : decisionTarget.statut === 'Approuvé'
                      ? 'Confirmer l’approbation'
                      : 'Confirmer le refus'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {confirmDelete && canWrite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <h3 className="text-lg font-semibold">Supprimer cette demande ?</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {confirmDelete.nomComplet} — {confirmDelete.type} ({formatDateFR(confirmDelete.dateDebut)}).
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
