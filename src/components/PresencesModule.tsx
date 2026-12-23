import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Edit2, FileText, Plus, Search, Trash2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BRAND_COLORS, STATUT_PRESENCE_COLOR } from '../lib/colorCodes';
import { exportToCsv, generatePresencesPdf } from '../services/pdfService';
import { deletePresence, listPresences, savePresenceManuelle } from '../services/presenceService';
import { listSalaries } from '../services/salarieService';
import {
  formatDateFR,
  getCurrentMonthISO,
  getMonthLabelFR,
  getTodayISO,
  Presence,
  ROLE_PERMISSIONS,
  SalarieComplet,
  StatutPresence,
} from '../types';

const STATUTS: StatutPresence[] = ['Présent', 'Retard', 'Absent', 'Congé', 'Mission'];

export function PresencesModule() {
  const { session } = useAuth();
  const [presences, setPresences] = useState<Presence[]>([]);
  const [salaries, setSalaries] = useState<SalarieComplet[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [tab, setTab] = useState<'synthese' | 'pointages'>('synthese');
  const [mois, setMois] = useState(getCurrentMonthISO());
  const [search, setSearch] = useState('');

  // Formulaire pointage manuel (Admin & RH uniquement)
  const [showForm, setShowForm] = useState(false);
  const [isNew, setIsNew] = useState(true);
  const [salarieId, setSalarieId] = useState('');
  const [dateJour, setDateJour] = useState(getTodayISO());
  const [statut, setStatut] = useState<StatutPresence>('Présent');
  const [heureArrivee, setHeureArrivee] = useState('08:00');
  const [heureSortie, setHeureSortie] = useState('17:00');
  const [retardMinutes, setRetardMinutes] = useState(0);
  const [heuresSup, setHeuresSup] = useState(0);
  const [observations, setObservations] = useState('');
  const [saving, setSaving] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState<Presence | null>(null);

  const role = session?.utilisateur.role;
  const access = role ? ROLE_PERMISSIONS[role].presences : 'none';
  const canWrite = access === 'write';

  const loadData = useCallback(async () => {
    if (!session || access === 'none') return;
    setLoading(true);
    setError(null);
    try {
      const [pList, sList] = await Promise.all([
        listPresences(session.entreprise.id),
        listSalaries(session.entreprise.id, false),
      ]);
      setPresences(pList);
      setSalaries(sList.filter((s) => s.statut !== 'Sorti'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de chargement des présences.');
    } finally {
      setLoading(false);
    }
  }, [session, access]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const monthPresences = useMemo(() => {
    return presences.filter((p) => {
      if (mois && p.mois !== mois) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        p.nomComplet.toLowerCase().includes(q) ||
        p.matricule.toLowerCase().includes(q) ||
        p.departement.toLowerCase().includes(q)
      );
    });
  }, [presences, mois, search]);

  const syntheseParSalarie = useMemo(() => {
    const map = new Map<
      string,
      {
        salarieId: string;
        matricule: string;
        nomComplet: string;
        departement: string;
        presents: number;
        retardsCount: number;
        retardsMin: number;
        absences: number;
        conges: number;
        heuresSup: number;
      }
    >();

    for (const s of salaries) {
      map.set(s.id, {
        salarieId: s.id,
        matricule: s.matricule,
        nomComplet: `${s.prenoms} ${s.nom}`,
        departement: s.departement,
        presents: 0,
        retardsCount: 0,
        retardsMin: 0,
        absences: 0,
        conges: 0,
        heuresSup: 0,
      });
    }

    for (const p of presences) {
      if (mois && p.mois !== mois) continue;
      const row = map.get(p.salarieId) || {
        salarieId: p.salarieId,
        matricule: p.matricule,
        nomComplet: p.nomComplet,
        departement: p.departement,
        presents: 0,
        retardsCount: 0,
        retardsMin: 0,
        absences: 0,
        conges: 0,
        heuresSup: 0,
      };
      if (p.statut === 'Présent' || p.statut === 'Mission') row.presents += 1;
      if (p.statut === 'Retard') {
        row.presents += 1;
        row.retardsCount += 1;
      }
      if (p.statut === 'Absent') row.absences += 1;
      if (p.statut === 'Congé') row.conges += 1;
      row.retardsMin += p.retardMinutes || 0;
      row.heuresSup += p.heuresSup || 0;
      map.set(p.salarieId, row);
    }

    return Array.from(map.values()).filter((r) => {
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        r.nomComplet.toLowerCase().includes(q) ||
        r.matricule.toLowerCase().includes(q) ||
        r.departement.toLowerCase().includes(q)
      );
    });
  }, [salaries, presences, mois, search]);

  if (!session || access === 'none') {
    return (
      <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm">
        Vous n’avez pas accès au module Présences.
      </div>
    );
  }

  const openCreate = () => {
    if (!canWrite) return;
    setIsNew(true);
    setSalarieId(salaries[0]?.id || '');
    setDateJour(getTodayISO());
    setStatut('Présent');
    setHeureArrivee(session.entreprise.parametres.heureArriveeAttendue);
    setHeureSortie('17:00');
    setRetardMinutes(0);
    setHeuresSup(0);
    setObservations('');
    setShowForm(true);
  };

  const openEdit = (p: Presence) => {
    if (!canWrite) return;
    setIsNew(false);
    setSalarieId(p.salarieId);
    setDateJour(p.dateJour);
    setStatut(p.statut);
    setHeureArrivee(p.heureArrivee || '');
    setHeureSortie(p.heureSortie || '');
    setRetardMinutes(p.retardMinutes);
    setHeuresSup(p.heuresSup);
    setObservations(p.observations || '');
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    const sal = salaries.find((s) => s.id === salarieId);
    if (!sal || !dateJour) return;

    setSaving(true);
    try {
      await savePresenceManuelle({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        salarieId: sal.id,
        matricule: sal.matricule,
        nomComplet: `${sal.prenoms} ${sal.nom}`,
        departement: sal.departement,
        dateJour,
        statut,
        heureArrivee,
        heureSortie,
        retardMinutes,
        heuresSup,
        observations,
        isNew,
      });
      setShowForm(false);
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
      await deletePresence({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        presence: confirmDelete,
      });
      setConfirmDelete(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Suppression impossible.');
    }
  };

  const handleExport = () => {
    exportToCsv(
      `presences_${mois}.csv`,
      ['Matricule', 'Salarié', 'Département', 'Jours présents', 'Nb retards', 'Retards (min)', 'Absences (j)', 'Heures sup (h)'],
      syntheseParSalarie.map((r) => [
        r.matricule,
        r.nomComplet,
        r.departement,
        r.presents,
        r.retardsCount,
        r.retardsMin,
        r.absences,
        r.heuresSup,
      ])
    );
  };

  const handleExportPdf = () => {
    generatePresencesPdf(
      session.entreprise,
      syntheseParSalarie.map((r) => ({
        matricule: r.matricule,
        nomComplet: r.nomComplet,
        departement: r.departement,
        presents: r.presents,
        retards: r.retardsCount,
        retardMinutes: r.retardsMin,
        absents: r.absences,
        heuresSup: r.heuresSup,
      })),
      mois
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Présences, retards &amp; heures supplémentaires
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Alimenté automatiquement par les passages de la guérite et ajustable par les RH.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={syntheseParSalarie.length === 0}
            className="min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50"
          >
            <FileText className="w-4 h-4" />
            <span>PDF</span>
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={syntheseParSalarie.length === 0}
            className="min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>CSV</span>
          </button>
          {canWrite && (
            <button
              type="button"
              onClick={openCreate}
              className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-2 ${BRAND_COLORS.primaryBtn}`}
            >
              <Plus className="w-4 h-4" />
              <span>Saisir un pointage</span>
            </button>
          )}
        </div>
      </div>

      {/* Onglets & Filtres */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="flex p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setTab('synthese')}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
              tab === 'synthese'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Synthèse mensuelle
          </button>
          <button
            type="button"
            onClick={() => setTab('pointages')}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
              tab === 'pointages'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Détail des pointages
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="month"
            value={mois}
            onChange={(e) => setMois(e.target.value)}
            className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
          />
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher salarié..."
              className="w-full sm:w-56 min-h-[44px] pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
            />
          </div>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-200">
          {error}
        </div>
      )}

      {tab === 'synthese' ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500">
            Synthèse — {getMonthLabelFR(mois)}
          </div>
          {loading ? (
            <div className="py-8 text-center text-sm text-slate-500">Chargement...</div>
          ) : syntheseParSalarie.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500">Aucun salarié actif.</div>
          ) : (
            <>
              <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                {syntheseParSalarie.map((r) => (
                  <div key={r.salarieId} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                          {r.nomComplet}
                        </p>
                        <p className="text-xs text-slate-500">
                          <span className="font-mono">{r.matricule}</span> · {r.departement}
                        </p>
                      </div>
                      <span className="font-mono tabular-nums text-xs font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                        {r.presents} j présents
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                      <div>
                        Retards :{' '}
                        <strong className={r.retardsCount > 0 ? 'text-amber-700 dark:text-amber-400' : ''}>
                          {r.retardsCount > 0 ? `${r.retardsCount} (${r.retardsMin} min)` : '0'}
                        </strong>
                      </div>
                      <div>
                        Absences :{' '}
                        <strong className={r.absences > 0 ? 'text-red-600 dark:text-red-400' : ''}>
                          {r.absences} j
                        </strong>
                      </div>
                      <div>Congés : <strong className="font-mono">{r.conges} j</strong></div>
                      <div>H. Sup : <strong className="font-mono text-[#c94705] dark:text-[#ff9254]">{r.heuresSup} h</strong></div>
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
                      <th className="py-3 px-4 text-right">Présences (j)</th>
                      <th className="py-3 px-4 text-right">Retards</th>
                      <th className="py-3 px-4 text-right">Absences (j)</th>
                      <th className="py-3 px-4 text-right">Congés (j)</th>
                      <th className="py-3 px-4 text-right">H. Sup. (h)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                    {syntheseParSalarie.map((r) => (
                      <tr key={r.salarieId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4">
                          <div className="font-medium">{r.nomComplet}</div>
                          <div className="text-xs font-mono text-slate-500">{r.matricule}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                          {r.departement}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-emerald-700 dark:text-emerald-400">
                          {r.presents}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono tabular-nums ${
                            r.retardsCount > 0
                              ? 'text-amber-700 dark:text-amber-400 font-medium'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {r.retardsCount > 0 ? `${r.retardsCount} (${r.retardsMin} min)` : '0'}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono tabular-nums ${
                            r.absences > 0
                              ? 'text-red-600 dark:text-red-400 font-medium'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {r.absences}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono tabular-nums ${
                            r.conges > 0
                              ? 'text-sky-700 dark:text-sky-400 font-medium'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {r.conges}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono tabular-nums ${
                            r.heuresSup > 0
                              ? 'text-[#c94705] dark:text-[#ff9254] font-medium'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {r.heuresSup}
                        </td>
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
          {monthPresences.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500">
              Aucun pointage enregistré pour {getMonthLabelFR(mois)}.
            </div>
          ) : (
            <>
              <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                {monthPresences.map((p) => (
                  <div key={p.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] font-mono text-slate-500">
                          {formatDateFR(p.dateJour)} · {p.matricule}
                        </p>
                        <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                          {p.nomComplet}
                        </p>
                      </div>
                      <span className={`text-xs font-semibold shrink-0 ${STATUT_PRESENCE_COLOR[p.statut]}`}>
                        {p.statut}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300 font-mono">
                      <span>{p.heureArrivee || '—'} → {p.heureSortie || '—'}</span>
                      <span>
                        {p.retardMinutes > 0 ? `${p.retardMinutes} min ret.` : 'À l’heure'} · {p.heuresSup || 0} h sup
                      </span>
                    </div>
                    {canWrite && (
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] text-slate-400">
                          {p.source === 'guerite' ? 'Guérite (auto)' : 'Saisie RH'}
                        </span>
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(p)}
                            aria-label="Modifier"
                            className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center justify-center"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(p)}
                            aria-label="Supprimer"
                            className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 inline-flex items-center justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Salarié</th>
                      <th className="py-3 px-4">Statut</th>
                      <th className="py-3 px-4">Arrivée / Sortie</th>
                      <th className="py-3 px-4 text-right">Retard · H. Sup</th>
                      <th className="py-3 px-4">Source</th>
                      {canWrite && <th className="py-3 px-4 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                    {monthPresences.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-mono text-xs tabular-nums whitespace-nowrap">
                          {formatDateFR(p.dateJour)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium">{p.nomComplet}</div>
                          <div className="text-xs font-mono text-slate-500">{p.matricule}</div>
                        </td>
                        <td className="py-3 px-4 text-xs font-semibold">
                          <span className={STATUT_PRESENCE_COLOR[p.statut]}>
                            {p.statut}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums">
                          {p.heureArrivee || '—'} → {p.heureSortie || '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                          {p.retardMinutes > 0 ? `${p.retardMinutes} min` : '0'} · {p.heuresSup || 0} h
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-500">
                          {p.source === 'guerite' ? 'Guérite (auto)' : 'Saisie RH'}
                        </td>
                        {canWrite && (
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEdit(p)}
                                aria-label="Modifier"
                                className="min-h-[40px] min-w-[40px] px-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDelete(p)}
                                aria-label="Supprimer"
                                className="min-h-[40px] min-w-[40px] px-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center justify-center"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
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
      )}

      {/* Modale Pointage Manuel (Admin & RH) */}
      {showForm && canWrite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">
                {isNew ? 'Nouveau pointage' : 'Modifier le pointage'}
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
              <div className="space-y-1">
                <label className="block text-xs font-medium">Salarié *</label>
                <select
                  required
                  disabled={!isNew}
                  value={salarieId}
                  onChange={(e) => setSalarieId(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm disabled:opacity-60"
                >
                  {salaries.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.matricule} — {s.prenoms} {s.nom}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Date *</label>
                  <input
                    type="date"
                    required
                    disabled={!isNew}
                    value={dateJour}
                    onChange={(e) => setDateJour(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm disabled:opacity-60"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Statut *</label>
                  <select
                    value={statut}
                    onChange={(e) => setStatut(e.target.value as StatutPresence)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {STATUTS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Arrivée</label>
                  <input
                    type="time"
                    value={heureArrivee}
                    onChange={(e) => setHeureArrivee(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Sortie</label>
                  <input
                    type="time"
                    value={heureSortie}
                    onChange={(e) => setHeureSortie(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Retard (minutes)</label>
                  <input
                    type="number"
                    min={0}
                    value={retardMinutes}
                    onChange={(e) => setRetardMinutes(Number(e.target.value) || 0)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Heures sup.</label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={heuresSup}
                    onChange={(e) => setHeuresSup(Number(e.target.value) || 0)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium">Observations</label>
                <input
                  type="text"
                  value={observations}
                  onChange={(e) => setObservations(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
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

      {confirmDelete && canWrite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h3 className="text-lg font-semibold">Supprimer ce pointage ?</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {confirmDelete.nomComplet} — {formatDateFR(confirmDelete.dateJour)}.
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
