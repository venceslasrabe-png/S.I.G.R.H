import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Edit2,
  FileText,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  BRAND_COLORS,
  ECRITURE_TYPE_COLOR,
  MODE_PAIEMENT_COLOR,
} from '../lib/colorCodes';
import {
  CAISSE_CATEGORIE_COMPTES,
  resolveTresorerieMapping,
  resolveTvaFromTTC,
} from '../lib/syscohadaPlanComptable';
import { assertEcritureTiersCoherence } from '../lib/syscohadaUtils';
import { validateMontantFCFA } from '../lib/fcfa';
import {
  computeSoldesTresorerieFromCaisse,
  formatInsufficientBalanceError,
  getDisponibleForMode,
} from '../lib/tresorerieGuard';
import { isProductionEnvironment } from '../services/resetTestDataService';
import { formatReadableError } from '../lib/firebase';
import { CompteAutocompleteInput } from './CompteAutocompleteInput';
import { MontantFcfaInput } from './MontantFcfaInput';
import { ResetTestDataModal } from './ResetTestDataModal';
import { listComptesComptables } from '../services/comptabiliteService';
import {
  comptabiliserPaieDuMois,
  deleteEcriture,
  listEcritures,
  listTiers,
  saveEcriture,
} from '../services/financeService';
import { exportToCsv, generateCaisseJournalPdf, generateRecuPdf } from '../services/pdfService';
import {
  CompteComptable,
  EcritureComptable,
  formatDateFR,
  formatFCFA,
  getCurrentMonthISO,
  getMonthLabelFR,
  getTodayISO,
  ModePaiement,
  ROLE_PERMISSIONS,
  Tiers,
  TypeEcriture,
} from '../types';

const CATEGORIES_ENTREES = ['Ventes', 'Prestations de services', 'Encaissement client', 'Apport / Financement', 'Autres recettes'];
const CATEGORIES_SORTIES = ['Achats marchandises', 'Fournitures & Bureau', 'Loyer & Charges', 'Énergie & Télécom', 'Salaires & Paie', 'Impôts & CNSS', 'Transport & Logistique', 'Autres dépenses'];
const MODES: ModePaiement[] = ['Espèces', 'Mobile Money', 'Virement', 'Chèque'];

export function CaisseModule() {
  const { session } = useAuth();
  const [ecritures, setEcritures] = useState<EcritureComptable[]>([]);
  const [tiers, setTiers] = useState<Tiers[]>([]);
  const [comptesPlan, setComptesPlan] = useState<CompteComptable[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const [tab, setTab] = useState<'journal' | 'synthese'>('journal');
  const [moisFilter, setMoisFilter] = useState(getCurrentMonthISO());
  const [modeFilter, setModeFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  // Formulaire écriture
  const [showForm, setShowForm] = useState(false);
  const [eId, setEId] = useState<string | undefined>(undefined);
  const [eDate, setEDate] = useState(getTodayISO());
  const [eType, setEType] = useState<TypeEcriture>('Entrée');
  const [eCat, setECat] = useState(CATEGORIES_ENTREES[0]);
  const [eMode, setEMode] = useState<ModePaiement>('Espèces');
  const [ePiece, setEPiece] = useState('');
  const [eLibelle, setELibelle] = useState('');
  const [eMontantStr, setEMontantStr] = useState('');
  const [eTiersId, setETiersId] = useState('');
  const [eCompteContrepartie, setECompteContrepartie] = useState(
    CAISSE_CATEGORIE_COMPTES[CATEGORIES_ENTREES[0]]?.numero || '701'
  );
  const [eTauxTva, setETauxTva] = useState<number>(0);
  const [saving, setSaving] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState<EcritureComptable | null>(null);
  const [comptabilising, setComptabilising] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);

  const role = session?.utilisateur.role;
  const isAdmin = role === 'admin';
  const isProd = isProductionEnvironment();
  const access = role ? ROLE_PERMISSIONS[role].caisse : 'none';
  const canWrite = access === 'write';
  const canViewCompta = role ? ROLE_PERMISSIONS[role].comptabilite !== 'none' : false;
  const canSyncCompta = role ? ROLE_PERMISSIONS[role].comptabilite === 'write' : false;
  const canComptabiliserPaie = role
    ? ROLE_PERMISSIONS[role].paie === 'write' || ROLE_PERMISSIONS[role].paie === 'accountant'
    : false;
  const canDelete = isAdmin || role === 'comptable';

  const loadData = useCallback(async () => {
    if (!session || access === 'none') return;
    setLoading(true);
    setError(null);
    try {
      const [eList, tList, cptList] = await Promise.all([
        listEcritures(session.entreprise.id),
        listTiers(session.entreprise.id),
        canViewCompta
          ? listComptesComptables(session.entreprise.id).catch(() => [] as CompteComptable[])
          : Promise.resolve([] as CompteComptable[]),
      ]);
      setEcritures(eList);
      setTiers(tList);
      setComptesPlan(cptList.filter((c) => c.statut === 'Actif'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement de la caisse.');
    } finally {
      setLoading(false);
    }
  }, [session, access, canViewCompta]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Trésorerie globale (toutes périodes) + par mode + détection soldes négatifs
  const tresorerie = useMemo(
    () => computeSoldesTresorerieFromCaisse(ecritures),
    [ecritures]
  );

  // Disponible calculé en direct dans le formulaire (exclut la pièce en cours de modification)
  const formDisponibleInfo = useMemo(
    () => getDisponibleForMode(ecritures, eMode, eId),
    [ecritures, eMode, eId]
  );

  const filtered = useMemo(() => {
    return ecritures.filter((e) => {
      if (moisFilter && e.mois !== moisFilter) return false;
      if (modeFilter !== 'ALL' && e.modePaiement !== modeFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        e.libelle.toLowerCase().includes(q) ||
        e.numeroPiece.toLowerCase().includes(q) ||
        e.categorie.toLowerCase().includes(q) ||
        (e.tiersNom || '').toLowerCase().includes(q)
      );
    });
  }, [ecritures, moisFilter, modeFilter, search]);

  const monthSummary = useMemo(() => {
    const entrees = filtered.filter((e) => e.type === 'Entrée').reduce((s, e) => s + e.montant, 0);
    const sorties = filtered.filter((e) => e.type === 'Sortie').reduce((s, e) => s + e.montant, 0);

    const byCat = new Map<string, { categorie: string; type: TypeEcriture; total: number }>();
    for (const e of filtered) {
      const key = `${e.type}::${e.categorie}`;
      const cur = byCat.get(key) || { categorie: e.categorie, type: e.type, total: 0 };
      cur.total += e.montant;
      byCat.set(key, cur);
    }
    return {
      entrees,
      sorties,
      soldePeriode: entrees - sorties,
      categories: Array.from(byCat.values()).sort((a, b) => b.total - a.total),
    };
  }, [filtered]);

  if (!session || access === 'none') {
    return (
      <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm">
        Vous n’avez pas accès au module Caisse &amp; Trésorerie.
      </div>
    );
  }

  const openCreate = () => {
    if (!canWrite) return;
    const nextNum = String(ecritures.length + 1).padStart(4, '0');
    setEId(undefined);
    setEDate(getTodayISO());
    setEType('Entrée');
    setECat(CATEGORIES_ENTREES[0]);
    setEMode('Espèces');
    setEPiece(`PC-${new Date().getFullYear()}-${nextNum}`);
    setELibelle('');
    setEMontantStr('');
    setETiersId('');
    setECompteContrepartie(CAISSE_CATEGORIE_COMPTES[CATEGORIES_ENTREES[0]]?.numero || '701');
    setETauxTva(0);
    setShowForm(true);
  };

  const openEdit = (e: EcritureComptable) => {
    if (!canWrite) return;
    setEId(e.id);
    setEDate(e.dateOperation);
    setEType(e.type);
    setECat(e.categorie);
    setEMode(e.modePaiement);
    setEPiece(e.numeroPiece);
    setELibelle(e.libelle);
    setEMontantStr(e.montant > 0 ? String(Math.round(e.montant)) : '');
    setETiersId(e.tiersId || '');
    setECompteContrepartie(
      e.compteContrepartie || CAISSE_CATEGORIE_COMPTES[e.categorie]?.numero || '605'
    );
    setETauxTva(0);
    setShowForm(true);
  };

  const handleSave = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!canWrite) return;
    const selectedTiers = tiers.find((t) => t.id === eTiersId) || null;
    setError(null);
    setInfoMsg(null);
    const montantCheck = validateMontantFCFA(eMontantStr);
    if (!montantCheck.valid) {
      setError(montantCheck.error || 'Le montant doit être un entier supérieur ou égal à 1 FCFA');
      return;
    }
    try {
      assertEcritureTiersCoherence(eType, selectedTiers);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Incohérence comptable détectée.');
      return;
    }
    setSaving(true);
    try {
      const res = await saveEcriture({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        id: eId,
        dateOperation: eDate,
        type: eType,
        categorie: eCat,
        modePaiement: eMode,
        numeroPiece: ePiece,
        libelle: eLibelle,
        montant: montantCheck.value,
        tiersId: selectedTiers?.id || '',
        tiersNom: selectedTiers?.nom || '',
        tiersObj: selectedTiers,
        compteContrepartie: canSyncCompta && !selectedTiers ? eCompteContrepartie : undefined,
        tauxTva: canSyncCompta && !selectedTiers ? eTauxTva : 0,
      });
      setShowForm(false);
      setInfoMsg(
        res.numeroPieceCompta
          ? `Opération ${ePiece} enregistrée et comptabilisée en partie double (pièce ${res.numeroPieceCompta}).`
          : `Opération ${ePiece} enregistrée dans le journal de Caisse & Trésorerie (en attente de reprise comptable SYSCOHADA).`
      );
      await loadData();
    } catch (err) {
      setError(formatReadableError(err, 'Erreur lors de la sauvegarde.'));
    } finally {
      setSaving(false);
    }
  };

  const handleComptabiliserPaie = async () => {
    if (!canComptabiliserPaie || !moisFilter) return;
    setError(null);
    setInfoMsg(null);
    setComptabilising(true);
    try {
      const res = await comptabiliserPaieDuMois({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        mois: moisFilter,
      });
      setInfoMsg(
        `Paie de ${getMonthLabelFR(moisFilter)} comptabilisée en partie double (${res.numeroPiecePaie} · ${res.count} bulletins · Nets : ${formatFCFA(res.totalNet)}, Charges : ${formatFCFA(res.totalCharges)}).`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de comptabiliser la paie.');
    } finally {
      setComptabilising(false);
    }
  };

  const handleDelete = async () => {
    if (!canDelete || !confirmDelete) return;
    setError(null);
    setInfoMsg(null);
    try {
      await deleteEcriture({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        ecriture: confirmDelete,
      });
      setConfirmDelete(null);
      await loadData();
    } catch (err) {
      setConfirmDelete(null);
      setError(err instanceof Error ? err.message : 'Suppression impossible.');
    }
  };

  const handleExportCsv = () => {
    exportToCsv(
      `caisse_${moisFilter || 'tous'}.csv`,
      ['Date', 'N° Pièce', 'Type', 'Catégorie', 'Mode', 'Tiers', 'Libellé', 'Montant (FCFA)'],
      filtered.map((e) => [
        formatDateFR(e.dateOperation),
        e.numeroPiece,
        e.type,
        e.categorie,
        e.modePaiement,
        e.tiersNom || '',
        e.libelle,
        e.type === 'Sortie' ? -e.montant : e.montant,
      ])
    );
  };

  const categoriesList = eType === 'Entrée' ? CATEGORIES_ENTREES : CATEGORIES_SORTIES;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Caisse &amp; Trésorerie
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {canComptabiliserPaie
              ? 'Journal des mouvements en FCFA, trésorerie multi-modes, comptabilisation paie et reçus PDF.'
              : 'Journal des encaissements et décaissements en FCFA, trésorerie multi-modes et reçus PDF.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isAdmin && (
            <button
              type="button"
              disabled={isProd}
              title={
                isProd
                  ? 'Désactivé en production'
                  : 'Réinitialiser les données de test (trésorerie, écritures, factures, tiers)'
              }
              onClick={() => setShowResetModal(true)}
              className="min-h-[44px] px-3 py-2 rounded-lg border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 bg-white dark:bg-slate-900 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Réinitialiser les données de test</span>
            </button>
          )}
          {canComptabiliserPaie && (
            <button
              type="button"
              disabled={comptabilising || !moisFilter}
              onClick={() => void handleComptabiliserPaie()}
              className={`min-h-[44px] px-3.5 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50 ${BRAND_COLORS.secondaryOutlineBtn}`}
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{comptabilising ? 'Traitement...' : `Comptabiliser paie ${moisFilter ? getMonthLabelFR(moisFilter) : ''}`}</span>
            </button>
          )}
          {canWrite && (
            <button
              type="button"
              onClick={openCreate}
              className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-2 ${BRAND_COLORS.primaryBtn}`}
            >
              <Plus className="w-4 h-4" />
              <span>Nouvelle opération</span>
            </button>
          )}
        </div>
      </div>

      {/* Alerte visuelle si au moins un solde de trésorerie existant est négatif */}
      {(tresorerie.soldeGlobal < 0 || tresorerie.negativeModes.length > 0 || tresorerie.negativeComptes.length > 0) && (
        <div
          role="alert"
          className="p-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-sm text-red-800 dark:text-red-200 flex items-start gap-3"
        >
          <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">
              Alerte trésorerie négative détectée sur des données existantes
            </p>
            <p className="text-xs leading-relaxed">
              {tresorerie.negativeModes.length > 0
                ? `Solde(s) négatif(s) : ${tresorerie.negativeModes
                    .map((n) => `${n.mode} (${formatFCFA(n.solde)})`)
                    .join(' · ')}. `
                : `Trésorerie globale : ${formatFCFA(tresorerie.soldeGlobal)}. `}
              Toute nouvelle sortie dépassant le solde disponible est désormais bloquée.
              {isAdmin && !isProd
                ? ' Les corrections sur écritures validées passent par extourne, ou utilisez « Réinitialiser les données de test » pour repartir d’une base propre.'
                : ' Les corrections sur écritures validées passent obligatoirement par extourne.'}
            </p>
          </div>
        </div>
      )}

      {/* Trésorerie globale & ventilation */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div
          className={`rounded-xl p-4 border ${
            tresorerie.soldeGlobal < 0
              ? 'border-red-300 bg-red-50/70 dark:border-red-800 dark:bg-red-950/30'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
          }`}
        >
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Trésorerie totale</p>
          <p
            className={`text-xl font-bold font-mono tabular-nums mt-1 ${
              tresorerie.soldeGlobal >= 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {formatFCFA(tresorerie.soldeGlobal)}
          </p>
          {tresorerie.soldeGlobal < 0 && (
            <p className="text-[11px] font-semibold text-red-600 dark:text-red-400 mt-1">
              Solde négatif
            </p>
          )}
        </div>
        {MODES.map((m) => {
          const val = tresorerie.parMode[m];
          const isNeg = val < 0;
          return (
            <div
              key={m}
              className={`rounded-xl p-4 border ${
                isNeg
                  ? 'border-red-300 bg-red-50/70 dark:border-red-800 dark:bg-red-950/30'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
              }`}
            >
              <p className={`text-xs font-semibold ${isNeg ? 'text-red-700 dark:text-red-300' : MODE_PAIEMENT_COLOR[m]}`}>
                {m}
              </p>
              <p
                className={`text-lg font-bold font-mono tabular-nums mt-1 ${
                  isNeg ? 'text-red-600 dark:text-red-400' : ''
                }`}
              >
                {formatFCFA(val)}
              </p>
              {isNeg && (
                <p className="text-[11px] font-semibold text-red-600 dark:text-red-400 mt-1">
                  Solde négatif
                </p>
              )}
            </div>
          );
        })}
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-200">
          {error}
        </div>
      )}

      {infoMsg && (
        <div className="p-4 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-sm text-emerald-800 dark:text-emerald-200">
          {infoMsg}
        </div>
      )}

      {/* Filtres & Exports */}
      <div className="flex flex-col lg:flex-row gap-3 justify-between">
        <div className="flex p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg self-start max-w-full overflow-x-auto">
          <button
            type="button"
            onClick={() => setTab('journal')}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap ${
              tab === 'journal'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Journal ({filtered.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('synthese')}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap ${
              tab === 'synthese'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Synthèse par catégorie
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="month"
            value={moisFilter}
            onChange={(e) => setMoisFilter(e.target.value)}
            className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
          />
          <select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value)}
            className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
          >
            <option value="ALL">Tous modes</option>
            {MODES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <div className="relative flex-1 sm:flex-none min-w-[180px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Pièce, libellé, tiers..."
              className="w-full sm:w-48 min-h-[44px] pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
            />
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={() =>
              generateCaisseJournalPdf(
                session.entreprise,
                filtered,
                moisFilter ? getMonthLabelFR(moisFilter) : 'Toutes périodes'
              )
            }
            disabled={filtered.length === 0}
            className="min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <FileText className="w-4 h-4" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {tab === 'journal' ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-4 text-xs">
            <span>
              Entrées : <strong className="font-mono text-emerald-700 dark:text-emerald-400">{formatFCFA(monthSummary.entrees)}</strong>
            </span>
            <span>
              Sorties : <strong className="font-mono text-red-600 dark:text-red-400">{formatFCFA(monthSummary.sorties)}</strong>
            </span>
            <span>
              Résultat période : <strong className="font-mono">{formatFCFA(monthSummary.soldePeriode)}</strong>
            </span>
          </div>
          {/* Vue mobile journal */}
          <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
            {loading ? (
              <div className="p-6 text-center text-sm text-slate-500">Chargement...</div>
            ) : filtered.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                Aucune opération de caisse sur cette période.
              </div>
            ) : (
              filtered.map((e) => (
                <div key={e.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-slate-900 dark:text-white break-words">
                        {e.libelle}
                      </p>
                      <p className="text-xs text-slate-500 font-mono mt-0.5">
                        {formatDateFR(e.dateOperation)} · {e.numeroPiece}
                      </p>
                    </div>
                    <span
                      className={`font-mono tabular-nums text-sm font-bold shrink-0 ${
                        e.type === 'Entrée'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {e.type === 'Entrée' ? '+' : '-'}
                      {formatFCFA(e.montant)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                    <span className={`font-semibold ${ECRITURE_TYPE_COLOR[e.type]}`}>{e.type}</span>
                    <span>· {e.categorie}</span>
                    <span className={`font-medium ${MODE_PAIEMENT_COLOR[e.modePaiement]}`}>
                      · {e.modePaiement}
                    </span>
                    {e.tiersNom && <span className="text-slate-500">· {e.tiersNom}</span>}
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => generateRecuPdf(session.entreprise, e)}
                      className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Receipt className="w-4 h-4" />
                      <span>Reçu PDF</span>
                    </button>
                    {canWrite && (canSyncCompta || !e.ecritureComptaId) ? (
                      <button
                        type="button"
                        onClick={() => openEdit(e)}
                        aria-label="Modifier l'opération"
                        className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                    ) : canWrite && e.ecritureComptaId ? (
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 px-2">
                        Comptabilisée
                      </span>
                    ) : null}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(e)}
                        aria-label="Supprimer l'opération"
                        className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 inline-flex items-center justify-center"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Vue bureau journal */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Date · Pièce</th>
                  <th className="py-3 px-4">Catégorie &amp; Libellé</th>
                  <th className="py-3 px-4 hidden md:table-cell">Mode · Tiers</th>
                  <th className="py-3 px-4 text-right">Montant (FCFA)</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      Chargement...
                    </td>
                  </tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      Aucune opération de caisse sur cette période.
                    </td>
                  </tr>
                ) : (
                  filtered.map((e) => (
                    <tr key={e.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono text-xs tabular-nums">{formatDateFR(e.dateOperation)}</div>
                        <div className="font-mono text-xs text-slate-500">{e.numeroPiece}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium">{e.libelle}</div>
                        <div className="text-xs text-slate-500">
                          <span className={`font-semibold ${ECRITURE_TYPE_COLOR[e.type]}`}>
                            {e.type}
                          </span>{' '}
                          · {e.categorie}
                        </div>
                      </td>
                      <td className="py-3 px-4 hidden md:table-cell text-xs text-slate-600 dark:text-slate-300">
                        <div className={`font-medium ${MODE_PAIEMENT_COLOR[e.modePaiement]}`}>
                          {e.modePaiement}
                        </div>
                        <div className="text-slate-400">{e.tiersNom || '—'}</div>
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                          e.type === 'Entrée'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {e.type === 'Entrée' ? '+' : '-'}
                        {formatFCFA(e.montant)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => generateRecuPdf(session.entreprise, e)}
                            aria-label="Télécharger reçu PDF"
                            className="min-h-[40px] px-2.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 text-xs font-medium"
                          >
                            <Receipt className="w-4 h-4" />
                            <span className="hidden sm:inline">Reçu PDF</span>
                          </button>
                          {canWrite && (canSyncCompta || !e.ecritureComptaId) ? (
                            <button
                              type="button"
                              onClick={() => openEdit(e)}
                              aria-label="Modifier l'opération"
                              className="min-h-[40px] min-w-[40px] px-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                          ) : canWrite && e.ecritureComptaId ? (
                            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 px-2">
                              Comptabilisée
                            </span>
                          ) : null}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => setConfirmDelete(e)}
                              aria-label="Supprimer l'opération"
                              className="min-h-[40px] min-w-[40px] px-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center justify-center"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
            {monthSummary.categories.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                Aucune écriture sur cette période.
              </div>
            ) : (
              monthSummary.categories.map((c) => (
                <div key={`${c.type}-${c.categorie}`} className="p-4 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-medium text-sm text-slate-900 dark:text-white">{c.categorie}</p>
                    <p className={`text-xs font-semibold ${ECRITURE_TYPE_COLOR[c.type]}`}>{c.type}</p>
                  </div>
                  <span
                    className={`font-mono tabular-nums text-sm font-bold ${
                      c.type === 'Entrée'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {formatFCFA(c.total)}
                  </span>
                </div>
              ))
            )}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Catégorie</th>
                  <th className="py-3 px-4 text-right">Total (FCFA)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {monthSummary.categories.map((c) => (
                  <tr key={`${c.type}-${c.categorie}`}>
                    <td className={`py-3 px-4 text-xs font-semibold ${ECRITURE_TYPE_COLOR[c.type]}`}>
                      {c.type}
                    </td>
                    <td className="py-3 px-4 font-medium">{c.categorie}</td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${
                        c.type === 'Entrée'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {formatFCFA(c.total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showForm && canWrite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">
                {eId ? 'Modifier l’opération de caisse' : 'Nouvelle opération de caisse'}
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
              {error && (
                <div role="alert" className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-200">
                  {error}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Type *</label>
                  <select
                    value={eType}
                    onChange={(e) => {
                      const next = e.target.value as TypeEcriture;
                      const nextCat = next === 'Entrée' ? CATEGORIES_ENTREES[0] : CATEGORIES_SORTIES[0];
                      setEType(next);
                      setECat(nextCat);
                      if (!eTiersId) {
                        setECompteContrepartie(CAISSE_CATEGORIE_COMPTES[nextCat]?.numero || '');
                      }
                    }}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="Entrée">Entrée (Recette)</option>
                    <option value="Sortie">Sortie (Dépense)</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Date *</label>
                  <input
                    type="date"
                    required
                    value={eDate}
                    onChange={(e) => setEDate(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Catégorie *</label>
                  <select
                    value={eCat}
                    onChange={(e) => {
                      const nextCat = e.target.value;
                      setECat(nextCat);
                      if (!eTiersId) {
                        setECompteContrepartie(CAISSE_CATEGORIE_COMPTES[nextCat]?.numero || '');
                      }
                    }}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {categoriesList.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Mode de règlement *</label>
                  <select
                    value={eMode}
                    onChange={(e) => setEMode(e.target.value as ModePaiement)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {MODES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">N° de pièce *</label>
                  <input
                    type="text"
                    required
                    value={ePiece}
                    onChange={(e) => setEPiece(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Montant (FCFA) *</label>
                  <MontantFcfaInput
                    value={eMontantStr}
                    onChange={setEMontantStr}
                    placeholder="Ex. 10 000"
                    className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                  {eType === 'Sortie' && (() => {
                    const parsed = validateMontantFCFA(eMontantStr);
                    const over = parsed.valid && parsed.value > formDisponibleInfo.disponible;
                    return (
                      <p
                        className={`text-[11px] font-medium ${
                          over || formDisponibleInfo.disponible <= 0
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {over
                          ? formatInsufficientBalanceError(formDisponibleInfo.disponible)
                          : `Disponible (${formDisponibleInfo.compteNumero}) : ${formatFCFA(formDisponibleInfo.disponible)}`}
                      </p>
                    );
                  })()}
                </div>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium">Tiers lié (Client / Fournisseur)</label>
                <select
                  value={eTiersId}
                  onChange={(e) => setETiersId(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="">— Aucun tiers —</option>
                  {tiers
                    .filter((t) => t.statut !== 'Archivé' || t.id === eTiersId)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.type} : {t.nom}
                        {t.statut === 'Archivé' ? ' (Archivé)' : ''}
                      </option>
                    ))}
                </select>
                {(() => {
                  const sel = tiers.find((t) => t.id === eTiersId);
                  if (!sel) return null;
                  const invalid =
                    (sel.type === 'Fournisseur' && eType === 'Entrée') ||
                    (sel.type === 'Client' && eType === 'Sortie');
                  if (!invalid) return null;
                  return (
                    <p className="text-xs text-red-600 dark:text-red-400 font-medium pt-0.5">
                      Incohérence comptable : un {sel.type.toLowerCase()} ne peut pas enregistrer une {eType.toLowerCase()}.
                    </p>
                  );
                })()}
              </div>

              {/* Imputation SYSCOHADA automatique (affichée uniquement pour les rôles ayant accès à la Compta SYSCOHADA) */}
              {canSyncCompta && (() => {
                const treso = resolveTresorerieMapping(eMode);
                const sel = tiers.find((t) => t.id === eTiersId);
                const fallbackAccounts = Array.from(
                  new Map(
                    Object.values(CAISSE_CATEGORIE_COMPTES).map((c) => [c.numero, c])
                  ).values()
                );
                const accountOptions =
                  comptesPlan.length > 0
                    ? comptesPlan
                    : fallbackAccounts.map((c) => ({ numero: c.numero, intitule: c.intitule }));
                return (
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-slate-500">Journal &amp; compte trésorerie :</span>
                      <span className="font-mono font-semibold text-[#c94705] dark:text-[#ff9254]">
                        {treso.journalCode} · {treso.compteNumero} ({treso.compteIntitule})
                      </span>
                    </div>
                    {!sel ? (
                      <div className="space-y-2">
                        <div className="space-y-1">
                          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                            Compte de contrepartie SYSCOHADA
                          </label>
                          <CompteAutocompleteInput
                            value={eCompteContrepartie}
                            onChange={(nextVal) => setECompteContrepartie(nextVal)}
                            options={accountOptions.map((c) => ({ numero: c.numero, intitule: c.intitule }))}
                            placeholder="Code (ex. 701, 605) ou libellé..."
                            ariaLabel="Compte de contrepartie SYSCOHADA"
                            inputClassName="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        {(eCompteContrepartie.startsWith('70') ||
                          eCompteContrepartie.startsWith('60') ||
                          eCompteContrepartie.startsWith('61') ||
                          eCompteContrepartie.startsWith('62')) && (() => {
                          const parsed = validateMontantFCFA(eMontantStr);
                          const breakdown = parsed.valid && eTauxTva > 0 ? resolveTvaFromTTC(parsed.value, eTauxTva) : null;
                          const compteTva = eCompteContrepartie.startsWith('70')
                            ? eCompteContrepartie.startsWith('706')
                              ? '4432'
                              : '4431'
                            : '4452';
                          return (
                            <div className="space-y-1.5 pt-1 border-t border-slate-200 dark:border-slate-800">
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                Régime TVA (vente / achat direct sans tiers)
                              </label>
                              <select
                                value={eTauxTva}
                                onChange={(e) => setETauxTva(Number(e.target.value) || 0)}
                                className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                              >
                                <option value={0}>0 % — Exonéré / Non soumis à la TVA</option>
                                <option value={18}>18 % — TVA incluse dans le montant TTC ({compteTva})</option>
                              </select>
                              {breakdown && (
                                <p className="text-[11px] font-mono tabular-nums text-[#c94705] dark:text-[#ff9254]">
                                  Ventilation auto : HT {formatFCFA(breakdown.montantHT)} · TVA {compteTva} {formatFCFA(breakdown.montantTVA)} · TTC {formatFCFA(parsed.value)}
                                </p>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-500">
                        Contrepartie tiers automatique (aucun double chiffre d’affaires) :{' '}
                        <span className="font-mono font-semibold">
                          {eType === 'Entrée' ? sel.compteClient || '411' : sel.compteFournisseur || '401'}
                        </span>
                      </p>
                    )}
                  </div>
                );
              })()}
              <div className="space-y-1">
                <label className="block text-xs font-medium">Libellé de l’opération *</label>
                <input
                  type="text"
                  required
                  value={eLibelle}
                  onChange={(e) => setELibelle(e.target.value)}
                  placeholder="Ex. Règlement facture client n°..."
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
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <h3 className="text-lg font-semibold">Supprimer cette écriture ?</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {confirmDelete.numeroPiece} — {confirmDelete.libelle} ({formatFCFA(confirmDelete.montant)}).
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
      {showResetModal && isAdmin && (
        <ResetTestDataModal
          entrepriseId={session.entreprise.id}
          entrepriseNom={session.entreprise.nom}
          actor={session.utilisateur}
          onClose={() => setShowResetModal(false)}
          onResetDone={async (report) => {
            setError(null);
            setInfoMsg(
              `Données de test réinitialisées (${report.ecrituresSupprimees} écriture(s) caisse, ${report.ecrituresComptaSupprimees} écriture(s) partie double, ${report.facturesTiersSupprimees} facture(s), ${report.tiersSupprimes} tiers). Trésorerie à 0 FCFA.`
            );
            await loadData();
          }}
        />
      )}
    </div>
  );
}
