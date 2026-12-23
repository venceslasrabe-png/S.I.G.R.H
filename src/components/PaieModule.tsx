import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Edit2,
  Eye,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BRAND_COLORS } from '../lib/colorCodes';
import { validateMontantFCFA } from '../lib/fcfa';
import { MontantFcfaInput } from './MontantFcfaInput';
import {
  deleteBulletinPaie,
  generateOrUpdateMonthPaies,
  listPaies,
  payerPaieDuMois,
  updateBulletinVariables,
  validerPaieDuMois,
} from '../services/financeService';
import {
  exportToCsv,
  generateBulletinPdf,
  generateBulletinsGroupesPdf,
  generateLivrePaiePdf,
} from '../services/pdfService';
import { listPresences } from '../services/presenceService';
import { listSalaries } from '../services/salarieService';
import {
  BulletinPaie,
  calculatePaieBreakdown,
  formatDateFR,
  formatFCFA,
  getCurrentMonthISO,
  getMonthLabelFR,
  isLegacyMonthlyItsBareme,
  ModePaiement,
  ROLE_PERMISSIONS,
} from '../types';

export function PaieModule() {
  const { session } = useAuth();
  const [bulletins, setBulletins] = useState<BulletinPaie[]>([]);
  const [loading, setLoading] = useState(true);
  const [preparing, setPreparing] = useState(false);
  const [validating, setValidating] = useState(false);
  const [paying, setPaying] = useState(false);
  const [showPayModal, setShowPayModal] = useState(false);
  const [payMode, setPayMode] = useState<ModePaiement>('Virement');
  const [payCharges, setPayCharges] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const [mois, setMois] = useState(getCurrentMonthISO());
  const [search, setSearch] = useState('');

  const [selectedBulletin, setSelectedBulletin] = useState<BulletinPaie | null>(null);
  const [editingBulletin, setEditingBulletin] = useState<BulletinPaie | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<BulletinPaie | null>(null);

  // État du formulaire d'ajustement des variables
  const [vPrimeAncStr, setVPrimeAncStr] = useState('0');
  const [vHsNombre, setVHsNombre] = useState(0);
  const [vHsMontantStr, setVHsMontantStr] = useState('0');
  const [vJoursAbs, setVJoursAbs] = useState(0);
  const [vRetenueAbsStr, setVRetenueAbsStr] = useState('0');
  const [vAutresRetenuesStr, setVAutresRetenuesStr] = useState('0');
  const [savingEdit, setSavingEdit] = useState(false);

  const role = session?.utilisateur.role;
  const access = role ? ROLE_PERMISSIONS[role].paie : 'none';
  const canPrepare = access === 'write' || access === 'prepare';
  const canComptabilise = access === 'write' || access === 'accountant';
  const canDelete = access === 'write';

  const loadPaies = useCallback(async () => {
    if (!session || access === 'none') return;
    setLoading(true);
    setError(null);
    try {
      const list = await listPaies(session.entreprise.id);
      setBulletins(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement des bulletins de paie.');
    } finally {
      setLoading(false);
    }
  }, [session, access]);

  useEffect(() => {
    void loadPaies();
  }, [loadPaies]);

  const monthBulletins = useMemo(() => {
    return bulletins.filter((b) => {
      if (mois && b.mois !== mois) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        b.nomComplet.toLowerCase().includes(q) ||
        b.matricule.toLowerCase().includes(q) ||
        b.poste.toLowerCase().includes(q) ||
        b.departement.toLowerCase().includes(q)
      );
    });
  }, [bulletins, mois, search]);

  const allMonthBulletins = useMemo(
    () => bulletins.filter((b) => b.mois === mois),
    [bulletins, mois]
  );

  const stats = useMemo(() => {
    const totalBrut = monthBulletins.reduce((s, b) => s + b.salaireBrut, 0);
    const totalNet = monthBulletins.reduce((s, b) => s + b.netAPayer, 0);
    const totalCout = monthBulletins.reduce((s, b) => s + b.coutEmployeur, 0);
    const totalCnss = monthBulletins.reduce((s, b) => s + b.cnssSalarie + b.cnssEmployeur, 0);
    const totalIrpp = monthBulletins.reduce((s, b) => s + b.irpp, 0);
    const nbValides = allMonthBulletins.filter((b) => b.comptabilise).length;
    const nbPayes = allMonthBulletins.filter((b) => b.paye).length;
    const nbAValider = allMonthBulletins.filter((b) => !b.comptabilise).length;
    const nbAPayer = allMonthBulletins.filter((b) => b.comptabilise && !b.paye).length;
    const toutValide = allMonthBulletins.length > 0 && nbAValider === 0;
    const toutPaye = allMonthBulletins.length > 0 && nbPayes === allMonthBulletins.length;
    const totalAPayerNet = allMonthBulletins
      .filter((b) => b.comptabilise && !b.paye)
      .reduce((s, b) => s + b.netAPayer, 0);
    const totalAPayerCharges = allMonthBulletins
      .filter((b) => b.comptabilise && !b.paye)
      .reduce((s, b) => s + b.cnssSalarie + b.cnssEmployeur + b.irpp, 0);
    return {
      totalBrut,
      totalNet,
      totalCout,
      totalCnss,
      totalIrpp,
      nbComptabilises: nbValides,
      nbPayes,
      nbAValider,
      nbAPayer,
      toutComptabilise: toutValide,
      toutPaye,
      totalAPayerNet,
      totalAPayerCharges,
    };
  }, [monthBulletins, allMonthBulletins]);

  const editPreview = useMemo(() => {
    if (!session || !editingBulletin) return null;
    const pAnc = validateMontantFCFA(vPrimeAncStr, { allowZero: true });
    const hsM = validateMontantFCFA(vHsMontantStr, { allowZero: true });
    const rAbs = validateMontantFCFA(vRetenueAbsStr, { allowZero: true });
    const aRet = validateMontantFCFA(vAutresRetenuesStr, { allowZero: true });
    return calculatePaieBreakdown({
      salaireBase: editingBulletin.salaireBase,
      indemniteLogement: editingBulletin.indemniteLogement,
      indemniteTransport: editingBulletin.indemniteTransport,
      primeFonction: editingBulletin.primeFonction,
      primeAnciennete: pAnc.valid ? pAnc.value : 0,
      heuresSupMontant: hsM.valid ? hsM.value : 0,
      retenueAbsences: rAbs.valid ? rAbs.value : 0,
      autresRetenues: aRet.valid ? aRet.value : 0,
      nombreParts: editingBulletin.nombreParts || 1,
      parametres: session.entreprise.parametres,
    });
  }, [
    session,
    editingBulletin,
    vPrimeAncStr,
    vHsMontantStr,
    vRetenueAbsStr,
    vAutresRetenuesStr,
  ]);

  if (!session || access === 'none') {
    return (
      <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm">
        Vous n’avez pas accès au module Paie et Bulletins.
      </div>
    );
  }

  const handlePreparerPaie = async () => {
    if (!canPrepare || !mois) return;
    setPreparing(true);
    setError(null);
    setInfoMsg(null);
    try {
      const [salaries, presences] = await Promise.all([
        listSalaries(session.entreprise.id, true),
        listPresences(session.entreprise.id),
      ]);
      const count = await generateOrUpdateMonthPaies({
        entreprise: session.entreprise,
        actor: session.utilisateur,
        mois,
        salaries,
        presences,
        existingBulletins: bulletins,
      });
      if (count === 0) {
        setInfoMsg(
          `Aucun nouveau bulletin à générer pour ${getMonthLabelFR(mois)} (vérifiez qu’il existe des salariés actifs non encore comptabilisés).`
        );
      } else {
        setInfoMsg(
          `Paie de ${getMonthLabelFR(mois)} préparée : ${count} bulletin(s) généré(s) ou mis à jour.`
        );
      }
      await loadPaies();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la préparation de la paie.');
    } finally {
      setPreparing(false);
    }
  };

  const handleValiderPaie = async () => {
    if (!canComptabilise || !mois) return;
    setValidating(true);
    setError(null);
    setInfoMsg(null);
    try {
      const res = await validerPaieDuMois({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        mois,
      });
      setInfoMsg(
        `Étape 1 réussie — Paie de ${getMonthLabelFR(mois)} validée (pièce ${res.numeroPiecePaie} · 661/664 D / 421, 431, 447 C · ${res.count} bulletins · Nets dus : ${formatFCFA(res.totalNet)} · Charges : ${formatFCFA(res.totalCharges)}). Vous pouvez maintenant enregistrer le paiement.`
      );
      await loadPaies();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la validation de la paie.');
    } finally {
      setValidating(false);
    }
  };

  const handlePayerPaie = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canComptabilise || !mois) return;
    setPaying(true);
    setError(null);
    setInfoMsg(null);
    try {
      const res = await payerPaieDuMois({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        mois,
        modePaiement: payMode,
        inclureChargesSociales: payCharges,
      });
      setShowPayModal(false);
      setInfoMsg(
        `Étape 2 réussie — Paie de ${getMonthLabelFR(mois)} payée via ${payMode} (pièce ${res.numeroPiecePaiement} · 421 D / ${payMode === 'Virement' || payMode === 'Chèque' ? '521' : payMode === 'Mobile Money' ? '585' : '571'} C · Nets : ${formatFCFA(res.totalNet)}${res.totalChargesPayees > 0 ? ` · Charges : ${formatFCFA(res.totalChargesPayees)}` : ''}).`
      );
      await loadPaies();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du paiement de la paie.');
    } finally {
      setPaying(false);
    }
  };

  const openEditModal = (b: BulletinPaie) => {
    if (!canPrepare || b.comptabilise) return;
    setEditingBulletin(b);
    setVPrimeAncStr(String(b.primeAnciennete));
    setVHsNombre(b.heuresSupNombre);
    setVHsMontantStr(String(b.heuresSupMontant));
    setVJoursAbs(b.joursAbsence);
    setVRetenueAbsStr(String(b.retenueAbsences));
    setVAutresRetenuesStr(String(b.autresRetenues));
  };

  const handleSaveVariables = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canPrepare || !editingBulletin) return;
    const pAnc = validateMontantFCFA(vPrimeAncStr, { allowZero: true });
    const hsM = validateMontantFCFA(vHsMontantStr, { allowZero: true });
    const rAbs = validateMontantFCFA(vRetenueAbsStr, { allowZero: true });
    const aRet = validateMontantFCFA(vAutresRetenuesStr, { allowZero: true });
    const invalid = [pAnc, hsM, rAbs, aRet].find((r) => !r.valid);
    if (invalid) {
      setError(invalid.error || 'Le montant doit être un entier positif ou nul en FCFA');
      return;
    }
    setSavingEdit(true);
    setError(null);
    try {
      await updateBulletinVariables({
        entreprise: session.entreprise,
        actor: session.utilisateur,
        bulletin: editingBulletin,
        primeAnciennete: pAnc.value,
        heuresSupNombre: Math.max(0, Number(vHsNombre) || 0),
        heuresSupMontant: hsM.value,
        joursAbsence: Math.max(0, Number(vJoursAbs) || 0),
        retenueAbsences: rAbs.value,
        autresRetenues: aRet.value,
      });
      setEditingBulletin(null);
      await loadPaies();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de mettre à jour le bulletin.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteBulletin = async () => {
    if (!canDelete || !confirmDelete) return;
    setError(null);
    try {
      await deleteBulletinPaie({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        bulletin: confirmDelete,
      });
      setConfirmDelete(null);
      await loadPaies();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Suppression impossible.');
    }
  };

  const handleExportCsv = () => {
    exportToCsv(
      `paie_${mois}.csv`,
      [
        'Mois',
        'Matricule',
        'Salarié',
        'Poste',
        'Département',
        'Salaire Base',
        'Logement',
        'Transport',
        'Prime Fonction',
        'Prime Ancienneté',
        'Heures Sup (FCFA)',
        'Retenue Absences',
        'Salaire Brut',
        'CNSS Salarié',
        'IRPP',
        'Autres Retenues',
        'Net à Payer',
        'CNSS Employeur',
        'Coût Employeur',
        'Comptabilisé',
      ],
      monthBulletins.map((b) => [
        b.mois,
        b.matricule,
        b.nomComplet,
        b.poste,
        b.departement,
        b.salaireBase,
        b.indemniteLogement,
        b.indemniteTransport,
        b.primeFonction,
        b.primeAnciennete,
        b.heuresSupMontant,
        b.retenueAbsences,
        b.salaireBrut,
        b.cnssSalarie,
        b.irpp,
        b.autresRetenues,
        b.netAPayer,
        b.cnssEmployeur,
        b.coutEmployeur,
        b.comptabilise ? 'Oui' : 'Non',
      ])
    );
  };

  const { parametres } = session.entreprise;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Paie &amp; Bulletins ({getMonthLabelFR(mois)})
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Calcul automatique du brut, CNSS, IRPP progressif, net à payer, coût employeur et bulletins PDF.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canPrepare && (
            <button
              type="button"
              disabled={preparing || !mois || stats.toutComptabilise}
              onClick={() => void handlePreparerPaie()}
              className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50 ${BRAND_COLORS.primaryBtn}`}
            >
              <RefreshCw className={`w-4 h-4 ${preparing ? 'animate-spin' : ''}`} />
              <span>{preparing ? 'Calcul en cours...' : 'Préparer / Recalculer la paie'}</span>
            </button>
          )}
          {canComptabilise && (
            <>
              <button
                type="button"
                disabled={validating || allMonthBulletins.length === 0 || stats.nbAValider === 0}
                onClick={() => void handleValiderPaie()}
                className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50 ${BRAND_COLORS.secondaryOutlineBtn}`}
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {stats.toutComptabilise
                    ? '1. Validée (661/664)'
                    : validating
                      ? 'Validation...'
                      : '1. Valider la paie (661/664)'}
                </span>
              </button>
              <button
                type="button"
                disabled={paying || stats.nbAPayer === 0}
                onClick={() => {
                  setError(null);
                  setShowPayModal(true);
                }}
                className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50 ${
                  stats.nbAPayer > 0 ? BRAND_COLORS.primaryBtn : BRAND_COLORS.secondaryOutlineBtn
                }`}
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {stats.toutPaye
                    ? '2. Payée (421)'
                    : '2. Payer la paie (421)'}
                </span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Alerte si l'ancien barème mensuel ITS (16 592) est encore enregistré */}
      {isLegacyMonthlyItsBareme(parametres) && (
        <div role="alert" className="p-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-900 dark:text-red-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
          <div>
            <p className="font-semibold">
              Ancien barème mensuel ITS détecté (sans annualisation ×12 ni quotient familial)
            </p>
            <p className="mt-0.5 text-red-800 dark:text-red-300">
              Rendez-vous dans <strong>Paramètres</strong> et cliquez sur « Appliquer le barème officiel ITS Congo (annuel par part) » pour activer la formule légale (brut 567 600 / 1 part ≈ 63 250 FCFA/mois et CNSS patronale 16,5 %).
            </p>
          </div>
        </div>
      )}

      {/* Mention légale / validation comptable + paramètres appliqués */}
      <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
          <div>
            <p className="font-semibold">
              À faire valider par votre comptable — Barèmes paramétrables par entreprise
            </p>
            <p className="text-amber-800 dark:text-amber-300 mt-0.5">
              CNSS salarié : {parametres.cnssSalariePct} % · CNSS employeur : {parametres.cnssEmployeurPct} % ·
              Plafond : {formatFCFA(parametres.plafondCnss)} · Abattement ITS : {parametres.abattementIrppPct} % ·
              Mode ITS : {parametres.modeCalculIts === 'mensuel' ? 'Mensuel (historique)' : 'Annuel par part (Congo)'} ·
              {parametres.baremeIrpp.length} tranches.
            </p>
          </div>
        </div>
      </div>

      {/* KPIs Paie */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Bulletins du mois</p>
          <p className="text-2xl font-bold font-mono tabular-nums mt-1">{allMonthBulletins.length}</p>
          <p className="text-xs text-slate-500 mt-1">
            {stats.nbPayes} payé(s) · {stats.nbAPayer} validé(s) · {stats.nbAValider} préparé(s)
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Total Salaires Bruts</p>
          <p className="text-xl font-bold font-mono tabular-nums mt-1">{formatFCFA(stats.totalBrut)}</p>
          <p className="text-xs text-slate-500 mt-1">
            IRPP total : {formatFCFA(stats.totalIrpp)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Total Net à Payer</p>
          <p className="text-xl font-bold font-mono tabular-nums mt-1 text-emerald-700 dark:text-emerald-400">
            {formatFCFA(stats.totalNet)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            CNSS (sal. + emp.) : {formatFCFA(stats.totalCnss)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Coût Total Employeur</p>
          <p className="text-xl font-bold font-mono tabular-nums mt-1 text-[#c94705] dark:text-[#ff9254]">
            {formatFCFA(stats.totalCout)}
          </p>
          <p className="text-xs text-slate-500 mt-1">Brut + charges patronales</p>
        </div>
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

      {/* Filtres et Exports groupés */}
      <div className="flex flex-col sm:flex-row gap-3 justify-between">
        <div className="flex flex-wrap gap-2">
          <input
            type="month"
            value={mois}
            onChange={(e) => setMois(e.target.value)}
            aria-label="Choisir le mois de paie"
            className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
          />
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Salarié, matricule, poste..."
              className="w-full sm:w-64 min-h-[44px] pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={monthBulletins.length === 0}
            onClick={handleExportCsv}
            className="min-h-[44px] px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            disabled={monthBulletins.length === 0}
            onClick={() => generateLivrePaiePdf(session.entreprise, monthBulletins, mois)}
            className="min-h-[44px] px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <FileText className="w-4 h-4" />
            <span>Livre de paie PDF</span>
          </button>
          <button
            type="button"
            disabled={monthBulletins.length === 0}
            onClick={() => generateBulletinsGroupesPdf(session.entreprise, monthBulletins, mois)}
            className="min-h-[44px] px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Bulletins PDF groupés</span>
          </button>
        </div>
      </div>

      {/* Liste / Tableau des bulletins */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="py-8 text-center text-sm text-slate-500">Chargement des bulletins...</div>
        ) : monthBulletins.length === 0 ? (
          <div className="py-8 px-4 text-center text-sm text-slate-500">
            Aucun bulletin généré pour {getMonthLabelFR(mois)}.
            {canPrepare && ' Cliquez sur « Préparer / Recalculer la paie » pour générer les bulletins du mois.'}
          </div>
        ) : (
          <>
            {/* Cartes mobiles */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {monthBulletins.map((b) => (
                <div key={b.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                        {b.nomComplet}
                      </p>
                      <p className="text-xs text-slate-500">
                        <span className="font-mono">{b.matricule}</span> · {b.poste}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-medium shrink-0 ${
                        b.paye
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : b.comptabilise
                            ? 'text-sky-700 dark:text-sky-400'
                            : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {b.paye ? 'Payé' : b.comptabilise ? 'Validé (à payer)' : 'Préparé'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <span className="text-slate-500">Brut : </span>
                      <span className="font-mono font-medium">{formatFCFA(b.salaireBrut)}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-slate-500">Net : </span>
                      <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        {formatFCFA(b.netAPayer)}
                      </span>
                    </div>
                    <div className="text-slate-500 font-mono">CNSS : {formatFCFA(b.cnssSalarie)}</div>
                    <div className="text-right text-slate-500 font-mono">IRPP : {formatFCFA(b.irpp)}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setSelectedBulletin(b)}
                      className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Détail</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => generateBulletinPdf(session.entreprise, b)}
                      className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-[#c94705] dark:text-[#ff9254] inline-flex items-center gap-1.5"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Bulletin PDF</span>
                    </button>
                    {canPrepare && !b.comptabilise && (
                      <button
                        type="button"
                        onClick={() => openEditModal(b)}
                        aria-label="Modifier les variables"
                        className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center justify-center"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {canDelete && !b.comptabilise && (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(b)}
                        aria-label="Supprimer le bulletin"
                        className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 inline-flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Tableau desktop */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">Salarié</th>
                    <th className="py-3 px-4 text-right">Salaire brut</th>
                    <th className="py-3 px-4 text-right">CNSS sal. · IRPP</th>
                    <th className="py-3 px-4 text-right">Net à payer</th>
                    <th className="py-3 px-4 text-right hidden lg:table-cell">Coût employeur</th>
                    <th className="py-3 px-4">État</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {monthBulletins.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-white">{b.nomComplet}</div>
                        <div className="text-xs text-slate-500">
                          <span className="font-mono">{b.matricule}</span> · {b.poste} · {b.modePaiement}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="font-mono tabular-nums font-medium">{formatFCFA(b.salaireBrut)}</div>
                        {(b.primeAnciennete > 0 || b.heuresSupMontant > 0 || b.retenueAbsences > 0) && (
                          <div className="text-xs text-slate-400">
                            {b.primeAnciennete > 0 ? `+Anc. ` : ''}
                            {b.heuresSupMontant > 0 ? `+HS ` : ''}
                            {b.retenueAbsences > 0 ? `-Abs.` : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        <div>CNSS : {formatFCFA(b.cnssSalarie)}</div>
                        <div>IRPP : {formatFCFA(b.irpp)}</div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                        {formatFCFA(b.netAPayer)}
                      </td>
                      <td className="py-3 px-4 text-right hidden lg:table-cell whitespace-nowrap">
                        <div className="font-mono tabular-nums font-medium">{formatFCFA(b.coutEmployeur)}</div>
                        <div className="text-xs text-slate-400 font-mono">
                          Patr. {formatFCFA(b.cnssEmployeur)}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-xs">
                        {b.paye ? (
                          <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                            Payé ({formatDateFR(b.datePaiement || b.dateComptabilisation)})
                          </span>
                        ) : b.comptabilise ? (
                          <span className="text-sky-700 dark:text-sky-400 font-medium">
                            Validé (à payer)
                          </span>
                        ) : (
                          <span className="text-amber-700 dark:text-amber-400 font-medium">
                            Préparé
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setSelectedBulletin(b)}
                            aria-label="Voir le détail du bulletin"
                            className="min-h-[40px] min-w-[40px] px-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => generateBulletinPdf(session.entreprise, b)}
                            aria-label="Télécharger bulletin PDF"
                            className="min-h-[40px] px-2.5 rounded-lg text-[#c94705] dark:text-[#ff9254] hover:bg-orange-50 dark:hover:bg-orange-950/40 inline-flex items-center gap-1 text-xs font-medium"
                          >
                            <FileText className="w-4 h-4" />
                            <span>PDF</span>
                          </button>
                          {canPrepare && !b.comptabilise && (
                            <button
                              type="button"
                              onClick={() => openEditModal(b)}
                              aria-label="Modifier les variables"
                              className="min-h-[40px] min-w-[40px] px-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                          )}
                          {canDelete && !b.comptabilise && (
                            <button
                              type="button"
                              onClick={() => setConfirmDelete(b)}
                              aria-label="Supprimer le bulletin"
                              className="min-h-[40px] min-w-[40px] px-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center justify-center"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Modal détail complet bulletin (Lecture pour tous rôles autorisés) */}
      {selectedBulletin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-xl max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className={`text-xs font-semibold ${BRAND_COLORS.eyebrowText}`}>
                  Bulletin de paie · {getMonthLabelFR(selectedBulletin.mois)}
                </p>
                <h3 className="text-lg font-bold mt-0.5">{selectedBulletin.nomComplet}</h3>
                <p className="text-xs text-slate-500">
                  {selectedBulletin.matricule} · {selectedBulletin.poste} ({selectedBulletin.departement})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBulletin(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              <div className="py-2 flex justify-between">
                <span className="text-slate-600 dark:text-slate-300">Salaire de base</span>
                <span className="font-mono tabular-nums">{formatFCFA(selectedBulletin.salaireBase)}</span>
              </div>
              <div className="py-2 flex justify-between">
                <span className="text-slate-600 dark:text-slate-300">Indemnité de logement</span>
                <span className="font-mono tabular-nums">{formatFCFA(selectedBulletin.indemniteLogement)}</span>
              </div>
              <div className="py-2 flex justify-between">
                <span className="text-slate-600 dark:text-slate-300">Indemnité de transport</span>
                <span className="font-mono tabular-nums">{formatFCFA(selectedBulletin.indemniteTransport)}</span>
              </div>
              <div className="py-2 flex justify-between">
                <span className="text-slate-600 dark:text-slate-300">Prime de fonction</span>
                <span className="font-mono tabular-nums">{formatFCFA(selectedBulletin.primeFonction)}</span>
              </div>
              <div className="py-2 flex justify-between">
                <span className="text-slate-600 dark:text-slate-300">Prime d’ancienneté</span>
                <span className="font-mono tabular-nums">{formatFCFA(selectedBulletin.primeAnciennete)}</span>
              </div>
              <div className="py-2 flex justify-between">
                <span className="text-slate-600 dark:text-slate-300">
                  Heures supplémentaires ({selectedBulletin.heuresSupNombre} h)
                </span>
                <span className="font-mono tabular-nums">{formatFCFA(selectedBulletin.heuresSupMontant)}</span>
              </div>
              <div className="py-2 flex justify-between text-red-600 dark:text-red-400">
                <span>Retenue pour absences ({selectedBulletin.joursAbsence} j)</span>
                <span className="font-mono tabular-nums">-{formatFCFA(selectedBulletin.retenueAbsences)}</span>
              </div>
              <div className="py-2.5 flex justify-between font-semibold">
                <span>Salaire Brut</span>
                <span className="font-mono tabular-nums">{formatFCFA(selectedBulletin.salaireBrut)}</span>
              </div>
              <div className="py-2 flex justify-between text-red-600 dark:text-red-400">
                <span>CNSS Salarié (base {formatFCFA(selectedBulletin.baseCnss)})</span>
                <span className="font-mono tabular-nums">-{formatFCFA(selectedBulletin.cnssSalarie)}</span>
              </div>
              <div className="py-2 flex justify-between text-red-600 dark:text-red-400">
                <span>ITS (Impôt sur salaires) — {selectedBulletin.nombreParts || 1} part(s)</span>
                <span className="font-mono tabular-nums">-{formatFCFA(selectedBulletin.irpp)}</span>
              </div>
              {selectedBulletin.itsDetail && (
                <div className="py-3 px-3 my-1 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-2">
                  <p className="font-semibold text-slate-700 dark:text-slate-200">
                    Détail du calcul ITS (formule paramétrée — barème Congo annuel par part)
                  </p>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-slate-600 dark:text-slate-300">
                    <span>Brut taxable (Brut − CNSS 4 %)</span>
                    <span className="text-right font-mono tabular-nums">{formatFCFA(selectedBulletin.itsDetail.brutTaxable)}</span>
                    <span>Abattement forfaitaire ({selectedBulletin.itsDetail.abattementItsPct} %)</span>
                    <span className="text-right font-mono tabular-nums">-{formatFCFA(selectedBulletin.itsDetail.abattementIts)}</span>
                    <span>Base mensuelle nette</span>
                    <span className="text-right font-mono tabular-nums">{formatFCFA(selectedBulletin.itsDetail.baseMensuelle)}</span>
                    <span>Base annuelle (×12)</span>
                    <span className="text-right font-mono tabular-nums">{formatFCFA(selectedBulletin.itsDetail.baseAnnuelle)}</span>
                    <span>Quotient familial ({selectedBulletin.itsDetail.nombreParts} part(s))</span>
                    <span className="text-right font-mono tabular-nums font-medium">{formatFCFA(selectedBulletin.itsDetail.quotientFamilial)}</span>
                  </div>
                  {selectedBulletin.itsDetail.impotParTranche.length > 0 && (
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-1">
                      <p className="font-medium text-slate-600 dark:text-slate-300">Impôt par tranche (par part) :</p>
                      {selectedBulletin.itsDetail.impotParTranche.map((tr, i) => (
                        <div key={i} className="flex justify-between gap-2 font-mono tabular-nums text-[11px]">
                          <span className="text-slate-500">
                            {formatFCFA(tr.min).replace(' FCFA', '')} – {formatFCFA(tr.max).replace(' FCFA', '')} ({tr.forfait !== undefined ? 'forfait' : `${tr.taux} %`})
                          </span>
                          <span>{formatFCFA(tr.impot)}</span>
                        </div>
                      ))}
                      <div className="flex justify-between pt-1 border-t border-slate-200 dark:border-slate-700 font-semibold">
                        <span>ITS annuel ({selectedBulletin.itsDetail.nombreParts} part(s))</span>
                        <span className="font-mono tabular-nums">{formatFCFA(selectedBulletin.itsDetail.impotAnnuel)}</span>
                      </div>
                      <div className="flex justify-between font-bold text-red-700 dark:text-red-400">
                        <span>ITS mensuel (÷12)</span>
                        <span className="font-mono tabular-nums">{formatFCFA(selectedBulletin.itsDetail.impotMensuel)}</span>
                      </div>
                    </div>
                  )}
                </div>
              )}
              {selectedBulletin.autresRetenues > 0 && (
                <div className="py-2 flex justify-between text-red-600 dark:text-red-400">
                  <span>Autres retenues / avances</span>
                  <span className="font-mono tabular-nums">-{formatFCFA(selectedBulletin.autresRetenues)}</span>
                </div>
              )}
              <div className="py-3 flex justify-between text-base font-bold text-emerald-700 dark:text-emerald-400">
                <span>Net à payer ({selectedBulletin.modePaiement})</span>
                <span className="font-mono tabular-nums">{formatFCFA(selectedBulletin.netAPayer)}</span>
              </div>
              <div className="py-2 flex justify-between text-xs text-slate-500">
                <span>
                  CNSS Patronale ({selectedBulletin.salaireBrut > 0
                    ? ((selectedBulletin.cnssEmployeur / selectedBulletin.salaireBrut) * 100).toFixed(1).replace('.', ',')
                    : parametres.cnssEmployeurPct} %)
                </span>
                <span className="font-mono tabular-nums">{formatFCFA(selectedBulletin.cnssEmployeur)}</span>
              </div>
              <div className="py-2 flex justify-between text-xs font-semibold text-slate-700 dark:text-slate-200">
                <span>Coût total employeur</span>
                <span className="font-mono tabular-nums">{formatFCFA(selectedBulletin.coutEmployeur)}</span>
              </div>
            </div>

            <p className="text-xs text-amber-700 dark:text-amber-400">
              Mention : Calcul indicatif selon barème paramétré — À faire valider par votre comptable.
            </p>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSelectedBulletin(null)}
                className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
              >
                Fermer
              </button>
              <button
                type="button"
                onClick={() => generateBulletinPdf(session.entreprise, selectedBulletin)}
                className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-2 ${BRAND_COLORS.primaryBtn}`}
              >
                <FileText className="w-4 h-4" />
                <span>Télécharger PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal modification variables (Admin & RH uniquement, si non comptabilisé) */}
      {editingBulletin && canPrepare && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-semibold">Ajuster les éléments variables</h3>
                <p className="text-xs text-slate-500">
                  {editingBulletin.nomComplet} · {getMonthLabelFR(editingBulletin.mois)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingBulletin(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveVariables} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Prime d’ancienneté (FCFA)</label>
                  <MontantFcfaInput
                    allowZero
                    value={vPrimeAncStr}
                    onChange={setVPrimeAncStr}
                    className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Autres retenues / avances (FCFA)</label>
                  <MontantFcfaInput
                    allowZero
                    value={vAutresRetenuesStr}
                    onChange={setVAutresRetenuesStr}
                    className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Heures supplémentaires (nombre)</label>
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={vHsNombre}
                    onChange={(e) => {
                      const h = Number(e.target.value) || 0;
                      setVHsNombre(h);
                      const tauxH = editingBulletin.salaireBase / 173.33;
                      setVHsMontantStr(String(Math.round(h * tauxH * 1.25)));
                    }}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Montant heures sup. (FCFA)</label>
                  <MontantFcfaInput
                    allowZero
                    value={vHsMontantStr}
                    onChange={setVHsMontantStr}
                    className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Jours d’absence</label>
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={vJoursAbs}
                    onChange={(e) => {
                      const j = Number(e.target.value) || 0;
                      setVJoursAbs(j);
                      setVRetenueAbsStr(String(Math.round(j * (editingBulletin.salaireBase / 26))));
                    }}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Retenue absences (FCFA)</label>
                  <MontantFcfaInput
                    allowZero
                    value={vRetenueAbsStr}
                    onChange={setVRetenueAbsStr}
                    className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
              </div>

              {editPreview && (
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span>Nouveau salaire brut :</span>
                    <strong className="font-mono">{formatFCFA(editPreview.salaireBrut)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>CNSS Salarié / IRPP :</span>
                    <strong className="font-mono">
                      {formatFCFA(editPreview.cnssSalarie)} / {formatFCFA(editPreview.irpp)}
                    </strong>
                  </div>
                  <div className="flex justify-between text-emerald-700 dark:text-emerald-400 text-sm pt-1 border-t border-slate-200 dark:border-slate-700">
                    <span>Net à payer recalculé :</span>
                    <strong className="font-mono">{formatFCFA(editPreview.netAPayer)}</strong>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingBulletin(null)}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium ${BRAND_COLORS.primaryBtn}`}
                >
                  {savingEdit ? 'Recalcul...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Étape 2 : Paiement de la paie (421 D / 521-571-585 C) */}
      {showPayModal && canComptabilise && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-lg font-semibold">Payer la paie — {getMonthLabelFR(mois)}</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Écriture auto : 421 D (salaires dus){payCharges ? ' + 431/447 D' : ''} / compte trésorerie C.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPayModal(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handlePayerPaie} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium">Compte / mode de règlement *</label>
                <select
                  value={payMode}
                  onChange={(e) => setPayMode(e.target.value as ModePaiement)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="Virement">Banque — Virement (521)</option>
                  <option value="Espèces">Caisse — Espèces (571)</option>
                  <option value="Mobile Money">Mobile Money (585)</option>
                  <option value="Chèque">Banque — Chèque (521)</option>
                </select>
              </div>
              <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={payCharges}
                  onChange={(e) => setPayCharges(e.target.checked)}
                  className={`mt-0.5 ${BRAND_COLORS.checkboxAccent}`}
                />
                <span>
                  Inclure le règlement des charges CNSS (431) et ITS (447) dans cette même sortie de trésorerie
                </span>
              </label>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
                <div className="flex justify-between">
                  <span>Salaires nets (421) :</span>
                  <span className="font-mono tabular-nums font-medium">{formatFCFA(stats.totalAPayerNet)}</span>
                </div>
                {payCharges && (
                  <div className="flex justify-between">
                    <span>Charges CNSS &amp; ITS (431 / 447) :</span>
                    <span className="font-mono tabular-nums font-medium">{formatFCFA(stats.totalAPayerCharges)}</span>
                  </div>
                )}
                <div className="flex justify-between pt-1 border-t border-slate-200 dark:border-slate-700 font-bold text-sm">
                  <span>Total à décaisser :</span>
                  <span className="font-mono tabular-nums">
                    {formatFCFA(stats.totalAPayerNet + (payCharges ? stats.totalAPayerCharges : 0))}
                  </span>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowPayModal(false)}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={paying}
                  className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50 ${BRAND_COLORS.primaryBtn}`}
                >
                  {paying ? 'Paiement...' : 'Confirmer le paiement'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmation suppression (Admin uniquement) */}
      {confirmDelete && canDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h3 className="text-lg font-semibold">Supprimer ce bulletin ?</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {confirmDelete.nomComplet} ({getMonthLabelFR(confirmDelete.mois)}).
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
                onClick={() => void handleDeleteBulletin()}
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
