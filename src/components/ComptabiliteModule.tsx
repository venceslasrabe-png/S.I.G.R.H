import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  BookOpen,
  CalendarRange,
  CheckCircle2,
  Edit2,
  FileDown,
  FileSpreadsheet,
  FolderKanban,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BRAND_COLORS } from '../lib/colorCodes';
import { validateMontantFCFA } from '../lib/fcfa';
import { computeSoldesTresorerieFromPartieDouble } from '../lib/tresorerieGuard';
import {
  assertBalancedDoubleEntry,
  CLASSES_SYSCOHADA,
  inferClasseFromNumero,
  inferSensNormalFromClasse,
  MODELES_SAISIE_SYSCOHADA,
  ModeleSaisieSYSCOHADA,
  normalizeCompteNumero,
} from '../lib/syscohadaPlanComptable';
import { formatReadableError } from '../lib/firebase';
import { getSyscohadaCatalogLabel } from '../lib/syscohadaCatalog';
import { CompteAutocompleteInput } from './CompteAutocompleteInput';
import { MontantFcfaInput } from './MontantFcfaInput';
import { listUserDossiers, switchActiveDossier } from '../services/authService';
import {
  rattraperEcrituresOperationsExistantes,
  RattrapageComptaReport,
} from '../services/comptaAutoService';
import {
  deleteBrouillonPartieDouble,
  deleteCompteComptable,
  extournerEcriturePartieDouble,
  initOrMigrateComptabiliteSYSCOHADA,
  listComptesComptables,
  listEcrituresPartieDouble,
  listExercices,
  listJournaux,
  MigrationPhase1Report,
  saveCompteComptable,
  saveEcriturePartieDouble,
  saveExercice,
  saveJournal,
  seedDemoComptabilitePhase1,
  setExerciceCourant,
  toggleClotureExercice,
  validerEcriturePartieDouble,
} from '../services/comptabiliteService';
import { exportJournalPartieDoubleExcel, exportPlanComptableExcel } from '../services/excelService';
import { listTiers } from '../services/financeService';
import { generateJournalPartieDoublePdf } from '../services/pdfService';
import {
  ClasseSYSCOHADA,
  CompteComptable,
  EcriturePartieDouble,
  ExerciceComptable,
  formatDateFR,
  formatDateTimeFR,
  formatFCFA,
  getComptaCapabilities,
  getTodayISO,
  JournalComptable,
  LigneEcriturePartieDouble,
  ROLE_META,
  SensNormalCompte,
  StatutCompteComptable,
  StatutEcriturePartieDouble,
  Tiers,
  TypeJournalComptable,
  UserDossier,
  UserRole,
} from '../types';

type ComptaTab = 'journal' | 'plan' | 'journaux' | 'exercices' | 'roles';

interface DraftLine {
  key: string;
  compteNumero: string;
  tiersId: string;
  libelle: string;
  debit: string;
  credit: string;
}

function makeEmptyLine(idx: number): DraftLine {
  return {
    key: `ln_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    compteNumero: '',
    tiersId: '',
    libelle: '',
    debit: '',
    credit: '',
  };
}

export function ComptabiliteModule() {
  const { session, firebaseUser, setSessionDirect } = useAuth();
  const entreprise = session?.entreprise;
  const actor = session?.utilisateur;
  const caps = getComptaCapabilities(actor?.role);

  const [activeTab, setActiveTab] = useState<ComptaTab>('journal');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const [exercices, setExercices] = useState<ExerciceComptable[]>([]);
  const [selectedExerciceId, setSelectedExerciceId] = useState<string>('');
  const [comptes, setComptes] = useState<CompteComptable[]>([]);
  const [journaux, setJournaux] = useState<JournalComptable[]>([]);
  const [ecritures, setEcritures] = useState<EcriturePartieDouble[]>([]);
  const [tiersList, setTiersList] = useState<Tiers[]>([]);
  const [dossiers, setDossiers] = useState<UserDossier[]>([]);

  const [migrating, setMigrating] = useState(false);
  const [seedingDemo, setSeedingDemo] = useState(false);
  const [backfilling, setBackfilling] = useState(false);
  const [switchingDossier, setSwitchingDossier] = useState(false);

  // Filtres Journal
  const [searchEcr, setSearchEcr] = useState('');
  const [journalFilter, setJournalFilter] = useState<string>('tous');
  const [statutFilter, setStatutFilter] = useState<'tous' | 'Validée' | 'Brouillon' | 'extournes'>('tous');

  // Filtres Plan Comptable
  const [searchPlan, setSearchPlan] = useState('');
  const [classeFilter, setClasseFilter] = useState<string>('toutes');

  // Modale Écriture Partie Double
  const [showEcritureModal, setShowEcritureModal] = useState(false);
  const [editingEcritureId, setEditingEcritureId] = useState<string | null>(null);
  const [formJournalId, setFormJournalId] = useState('');
  const [formDate, setFormDate] = useState(getTodayISO());
  const [formLibelle, setFormLibelle] = useState('');
  const [formReference, setFormReference] = useState('');
  const [draftLines, setDraftLines] = useState<DraftLine[]>([makeEmptyLine(1), makeEmptyLine(2)]);
  const [formError, setFormError] = useState<string | null>(null);
  const [savingEcriture, setSavingEcriture] = useState(false);

  // Modale Extourne (contre-passation)
  const [extourneTarget, setExtourneTarget] = useState<EcriturePartieDouble | null>(null);
  const [extourneDate, setExtourneDate] = useState(getTodayISO());
  const [extourneMotif, setExtourneMotif] = useState('');
  const [extourneError, setExtourneError] = useState<string | null>(null);
  const [submittingExtourne, setSubmittingExtourne] = useState(false);

  // Confirmation suppression brouillon
  const [deleteEcrTarget, setDeleteEcrTarget] = useState<EcriturePartieDouble | null>(null);
  const [deletingEcr, setDeletingEcr] = useState(false);

  // Modale Compte Comptable
  const [showCompteModal, setShowCompteModal] = useState(false);
  const [editingCompte, setEditingCompte] = useState<CompteComptable | null>(null);
  const [cptNumero, setCptNumero] = useState('');
  const [cptIntitule, setCptIntitule] = useState('');
  const [cptSens, setCptSens] = useState<SensNormalCompte>('Débit');
  const [cptLettrable, setCptLettrable] = useState(false);
  const [cptStatut, setCptStatut] = useState<StatutCompteComptable>('Actif');
  const [cptError, setCptError] = useState<string | null>(null);
  const [savingCompte, setSavingCompte] = useState(false);

  // Modale Journal
  const [showJournalModal, setShowJournalModal] = useState(false);
  const [editingJournal, setEditingJournal] = useState<JournalComptable | null>(null);
  const [jrnCode, setJrnCode] = useState('');
  const [jrnLibelle, setJrnLibelle] = useState('');
  const [jrnType, setJrnType] = useState<TypeJournalComptable>('Opérations Diverses');
  const [jrnContrepartie, setJrnContrepartie] = useState('');
  const [jrnStatut, setJrnStatut] = useState<StatutCompteComptable>('Actif');
  const [jrnError, setJrnError] = useState<string | null>(null);
  const [savingJournal, setSavingJournal] = useState(false);

  // Modale Exercice
  const [showExerciceModal, setShowExerciceModal] = useState(false);
  const [editingExercice, setEditingExercice] = useState<ExerciceComptable | null>(null);
  const [exeCode, setExeCode] = useState('');
  const [exeLibelle, setExeLibelle] = useState('');
  const [exeDebut, setExeDebut] = useState('');
  const [exeFin, setExeFin] = useState('');
  const [exeCourant, setExeCourant] = useState(true);
  const [exeError, setExeError] = useState<string | null>(null);
  const [savingExercice, setSavingExercice] = useState(false);

  const loadData = useCallback(async () => {
    if (!entreprise) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [exList, cptList, jrnList, ecrList, tList, dosList] = await Promise.all([
        listExercices(entreprise.id),
        listComptesComptables(entreprise.id),
        listJournaux(entreprise.id),
        listEcrituresPartieDouble(entreprise.id),
        listTiers(entreprise.id),
        firebaseUser ? listUserDossiers(firebaseUser.uid).catch(() => []) : Promise.resolve([]),
      ]);
      setExercices(exList);
      setComptes(cptList);
      setJournaux(jrnList);
      setEcritures(ecrList);
      setTiersList(tList);
      setDossiers(dosList);

      setSelectedExerciceId((prev) => {
        if (prev && exList.some((e) => e.id === prev)) return prev;
        const courant = exList.find((e) => e.estCourant) || exList[0];
        return courant ? courant.id : '';
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors du chargement de la comptabilité.');
    } finally {
      setLoading(false);
    }
  }, [entreprise, firebaseUser]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectedExercice = useMemo(
    () => exercices.find((e) => e.id === selectedExerciceId) || exercices[0] || null,
    [exercices, selectedExerciceId]
  );

  const needsInitialization = useMemo(
    () => !loading && (exercices.length === 0 || comptes.length === 0 || journaux.length === 0),
    [loading, exercices.length, comptes.length, journaux.length]
  );

  const comptesMap = useMemo(() => {
    const map = new Map<string, CompteComptable>();
    comptes.forEach((c) => map.set(c.numero, c));
    return map;
  }, [comptes]);

  const activeComptes = useMemo(
    () => comptes.filter((c) => c.statut === 'Actif'),
    [comptes]
  );

  const activeJournaux = useMemo(
    () => journaux.filter((j) => j.statut === 'Actif'),
    [journaux]
  );

  const negativeTreasuryAccounts = useMemo(() => {
    const soldes = computeSoldesTresorerieFromPartieDouble(ecritures);
    return Array.from(soldes.values()).filter((acc) => acc.solde < 0);
  }, [ecritures]);

  const ecrituresExercice = useMemo(() => {
    if (!selectedExercice) return [];
    return ecritures.filter((e) => e.exerciceId === selectedExercice.id);
  }, [ecritures, selectedExercice]);

  const filteredEcritures = useMemo(() => {
    const q = searchEcr.trim().toLowerCase();
    return ecrituresExercice.filter((e) => {
      if (journalFilter !== 'tous' && e.journalCode !== journalFilter) return false;
      if (statutFilter === 'Validée' && e.statut !== 'Validée') return false;
      if (statutFilter === 'Brouillon' && e.statut !== 'Brouillon') return false;
      if (statutFilter === 'extournes' && !e.estExtourne && !e.extourneeParId) return false;
      if (q) {
        const hay = [
          e.numeroPiece,
          e.journalCode,
          e.libelle,
          e.referenceExterne || '',
          e.creeParNom,
          ...e.lignes.flatMap((l) => [l.compteNumero, l.compteIntitule, l.libelle, l.tiersNom || '']),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [ecrituresExercice, journalFilter, statutFilter, searchEcr]);

  const statsExercice = useMemo(() => {
    let totalDebitValide = 0;
    let totalCreditValide = 0;
    let brouillons = 0;
    let extournes = 0;
    for (const e of ecrituresExercice) {
      if (e.statut === 'Validée') {
        totalDebitValide += e.totalDebit;
        totalCreditValide += e.totalCredit;
      } else {
        brouillons += 1;
      }
      if (e.estExtourne) extournes += 1;
    }
    return {
      nbTotal: ecrituresExercice.length,
      totalDebitValide,
      totalCreditValide,
      equilibre: totalDebitValide === totalCreditValide,
      brouillons,
      extournes,
    };
  }, [ecrituresExercice]);

  const filteredComptes = useMemo(() => {
    const q = searchPlan.trim().toLowerCase();
    return comptes.filter((c) => {
      if (classeFilter !== 'toutes' && String(c.classe) !== classeFilter) return false;
      if (q && !`${c.numero} ${c.intitule}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [comptes, classeFilter, searchPlan]);

  // Calcul live de l'équilibre dans la modale de saisie
  const draftBalance = useMemo(() => {
    let debit = 0;
    let credit = 0;
    for (const l of draftLines) {
      const dRes = validateMontantFCFA(l.debit, { allowZero: true });
      const cRes = validateMontantFCFA(l.credit, { allowZero: true });
      debit += dRes.valid ? dRes.value : 0;
      credit += cRes.valid ? cRes.value : 0;
    }
    const ecart = Math.abs(debit - credit);
    return {
      debit,
      credit,
      ecart,
      isBalanced: debit > 0 && credit > 0 && debit === credit,
    };
  }, [draftLines]);

  if (!entreprise || !actor) return null;

  const handleInitOrMigrate = async () => {
    if (!caps.canManagePlanJournaux) return;
    setMigrating(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const report: MigrationPhase1Report = await initOrMigrateComptabiliteSYSCOHADA({
        entrepriseId: entreprise.id,
        actor,
      });
      const parts: string[] = [];
      if (report.exerciceCree) parts.push(`Exercice ${report.exerciceCree} créé`);
      if (report.comptesAjoutes > 0) parts.push(`${report.comptesAjoutes} compte(s) SYSCOHADA ajoutés`);
      if (report.comptesTiersSynchronises > 0) {
        parts.push(`${report.comptesTiersSynchronises} compte(s) tiers 401/411 synchronisés`);
      }
      if (report.journauxAjoutes > 0) parts.push(`${report.journauxAjoutes} journal(aux) créés`);
      setInfoMsg(
        parts.length > 0
          ? `Migration SYSCOHADA réussie sans perte de données : ${parts.join(' · ')}.`
          : 'Le socle comptable SYSCOHADA et tous les comptes tiers sont déjà à jour.'
      );
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors de la migration SYSCOHADA.');
    } finally {
      setMigrating(false);
    }
  };

  const handleSeedDemo = async () => {
    if (!caps.canManagePlanJournaux || !selectedExercice) return;
    setSeedingDemo(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const count = await seedDemoComptabilitePhase1({
        entrepriseId: entreprise.id,
        actor,
        exercice: selectedExercice,
        journaux,
        existingEcritures: ecrituresExercice,
      });
      setInfoMsg(
        `${count} écritures de démonstration SYSCOHADA (Congo-Brazzaville / FCFA) chargées sur l’exercice ${selectedExercice.code}.`
      );
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible de charger les données de démo.');
    } finally {
      setSeedingDemo(false);
    }
  };

  const handleRattraperHistorique = async () => {
    if (!caps.canManagePlanJournaux) return;
    setBackfilling(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const report: RattrapageComptaReport = await rattraperEcrituresOperationsExistantes({
        entrepriseId: entreprise.id,
        actor,
      });
      const total =
        report.facturesComptabilisees +
        report.paiementsCaisseComptabilises +
        report.paiesComptabilisees;
      if (total === 0 && report.ignoreesExerciceClosOuAbsent === 0) {
        setInfoMsg(
          'Toutes les opérations existantes (factures, paiements, caisse et paie) sont déjà comptabilisées en partie double.'
        );
      } else {
        const parts: string[] = [];
        if (report.facturesComptabilisees > 0) {
          parts.push(`${report.facturesComptabilisees} facture(s)`);
        }
        if (report.paiementsCaisseComptabilises > 0) {
          parts.push(`${report.paiementsCaisseComptabilises} paiement(s)/caisse`);
        }
        if (report.paiesComptabilisees > 0) {
          parts.push(`${report.paiesComptabilisees} mois de paie`);
        }
        const suffix =
          report.ignoreesExerciceClosOuAbsent > 0
            ? ` (${report.ignoreesExerciceClosOuAbsent} ignorée(s) car exercice clos ou non ouvert)`
            : '';
        setInfoMsg(
          `Rattrapage partie double terminé sans perte de données : ${parts.join(', ') || 'aucune opération'}${suffix}.`
        );
      }
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Impossible de rattraper les opérations existantes.'
      );
    } finally {
      setBackfilling(false);
    }
  };

  const handleSwitchDossier = async (targetEntrepriseId: string) => {
    if (!firebaseUser || targetEntrepriseId === entreprise.id) return;
    setSwitchingDossier(true);
    setErrorMsg(null);
    try {
      const next = await switchActiveDossier(firebaseUser.uid, targetEntrepriseId);
      setSessionDirect(next);
      setInfoMsg(`Dossier actif basculé vers « ${next.entreprise.nom} ».`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible de basculer de dossier.');
    } finally {
      setSwitchingDossier(false);
    }
  };

  // --- Modale Écriture Partie Double ---
  const openNewEcriture = () => {
    if (!selectedExercice || selectedExercice.statut !== 'Ouvert') {
      setErrorMsg('Sélectionnez un exercice comptable OUVERT pour saisir une écriture.');
      return;
    }
    const defaultJournal = activeJournaux.find((j) => j.code === 'OD') || activeJournaux[0];
    const today = getTodayISO();
    const defaultDate =
      today >= selectedExercice.dateDebut && today <= selectedExercice.dateFin
        ? today
        : selectedExercice.dateDebut;

    setEditingEcritureId(null);
    setFormJournalId(defaultJournal?.id || '');
    setFormDate(defaultDate);
    setFormLibelle('');
    setFormReference('');
    setDraftLines([makeEmptyLine(1), makeEmptyLine(2)]);
    setFormError(null);
    setShowEcritureModal(true);
  };

  const openEditBrouillon = (ecr: EcriturePartieDouble) => {
    if (ecr.statut === 'Validée') {
      setErrorMsg(
        `Écriture ${ecr.numeroPiece} validée et immuable : utilisez « Extourner » pour effectuer une contre-passation.`
      );
      return;
    }
    setEditingEcritureId(ecr.id);
    setFormJournalId(ecr.journalId);
    setFormDate(ecr.dateEcriture);
    setFormLibelle(ecr.libelle);
    setFormReference(ecr.referenceExterne || '');
    setDraftLines(
      ecr.lignes.map((l, idx) => ({
        key: `edit_${idx}_${l.compteNumero}`,
        compteNumero: l.compteNumero,
        tiersId: l.tiersId || '',
        libelle: l.libelle,
        debit: l.debit > 0 ? String(l.debit) : '',
        credit: l.credit > 0 ? String(l.credit) : '',
      }))
    );
    setFormError(null);
    setShowEcritureModal(true);
  };

  const updateDraftLine = (key: string, patch: Partial<DraftLine>) => {
    setDraftLines((prev) =>
      prev.map((ln) => {
        if (ln.key !== key) return ln;
        const next = { ...ln, ...patch };
        // Si on saisit un débit > 0, vider le crédit sur la même ligne (et inversement)
        if (patch.debit !== undefined) {
          const dCheck = validateMontantFCFA(patch.debit, { allowZero: true });
          if (dCheck.valid && dCheck.value > 0) next.credit = '';
        }
        if (patch.credit !== undefined) {
          const cCheck = validateMontantFCFA(patch.credit, { allowZero: true });
          if (cCheck.valid && cCheck.value > 0) next.debit = '';
        }
        return next;
      })
    );
  };

  const applyModeleSaisie = (modele: ModeleSaisieSYSCOHADA) => {
    const targetJournal =
      activeJournaux.find((j) => j.code === modele.journalCode) || activeJournaux[0];
    if (targetJournal) setFormJournalId(targetJournal.id);
    setFormLibelle(modele.libelle);
    setDraftLines(
      modele.lignes.map((l, idx) => ({
        key: `tpl_${Date.now()}_${idx}`,
        compteNumero: comptesMap.has(l.compteNumero) ? l.compteNumero : '',
        tiersId: '',
        libelle: l.libelle,
        debit: l.sens === 'D' ? String(l.montantDefaut) : '',
        credit: l.sens === 'C' ? String(l.montantDefaut) : '',
      }))
    );
    setFormError(null);
  };

  const handleBalanceLastLine = () => {
    if (draftLines.length < 2) return;
    const last = draftLines[draftLines.length - 1];
    const restDebit = draftLines.slice(0, -1).reduce((s, l) => {
      const res = validateMontantFCFA(l.debit, { allowZero: true });
      return s + (res.valid ? res.value : 0);
    }, 0);
    const restCredit = draftLines.slice(0, -1).reduce((s, l) => {
      const res = validateMontantFCFA(l.credit, { allowZero: true });
      return s + (res.valid ? res.value : 0);
    }, 0);
    const diff = restDebit - restCredit;
    if (diff === 0) return;

    setDraftLines((prev) =>
      prev.map((ln) => {
        if (ln.key !== last.key) return ln;
        return diff > 0
          ? { ...ln, debit: '', credit: String(diff) }
          : { ...ln, debit: String(Math.abs(diff)), credit: '' };
      })
    );
  };

  const handleSaveEcriture = async (statutTarget: StatutEcriturePartieDouble) => {
    if (!selectedExercice) return;
    if (statutTarget === 'Validée' && !caps.canValidate) {
      setFormError(
        'Votre profil (Aide-Comptable) permet uniquement d’enregistrer en Brouillon. Demandez la validation à un Chef Comptable ou Administrateur.'
      );
      return;
    }
    setFormError(null);
    const journal = journaux.find((j) => j.id === formJournalId);
    if (!journal) {
      setFormError('Veuillez sélectionner un journal comptable actif.');
      return;
    }

    try {
      const lignesToValidate: LigneEcriturePartieDouble[] = draftLines.map((ln, idx) => {
        const dRes = validateMontantFCFA(ln.debit, { allowZero: true });
        if (!dRes.valid) {
          throw new Error(`Ligne ${idx + 1} (Débit) : ${dRes.error}`);
        }
        const cRes = validateMontantFCFA(ln.credit, { allowZero: true });
        if (!cRes.valid) {
          throw new Error(`Ligne ${idx + 1} (Crédit) : ${cRes.error}`);
        }
        const compteNumero = normalizeCompteNumero(ln.compteNumero);
        const cpt = comptesMap.get(compteNumero);
        const tiers = ln.tiersId ? tiersList.find((t) => t.id === ln.tiersId) : undefined;
        return {
          ordre: idx + 1,
          compteNumero,
          compteIntitule: cpt?.intitule || getSyscohadaCatalogLabel(compteNumero) || '',
          tiersId: tiers?.id || '',
          tiersNom: tiers?.nom || '',
          libelle: (ln.libelle || formLibelle).trim(),
          debit: dRes.value,
          credit: cRes.value,
        };
      });

      assertBalancedDoubleEntry(lignesToValidate);

      setSavingEcriture(true);
      const saved = await saveEcriturePartieDouble({
        entrepriseId: entreprise.id,
        actor,
        exercice: selectedExercice,
        journal,
        existingEcritures: ecrituresExercice,
        activeComptes,
        id: editingEcritureId || undefined,
        dateEcriture: formDate,
        libelle: formLibelle,
        referenceExterne: formReference,
        lignes: lignesToValidate,
        statutTarget,
      });

      setShowEcritureModal(false);
      setInfoMsg(
        statutTarget === 'Validée'
          ? `Écriture ${saved.numeroPiece} validée et verrouillée (${formatFCFA(saved.totalDebit)}).`
          : `Brouillon ${saved.numeroPiece} enregistré (${formatFCFA(saved.totalDebit)}).`
      );
      await loadData();
    } catch (err) {
      setFormError(formatReadableError(err, 'Erreur lors de la sauvegarde.'));
    } finally {
      setSavingEcriture(false);
    }
  };

  const handleValiderBrouillon = async (ecr: EcriturePartieDouble) => {
    if (!selectedExercice || !caps.canValidate) return;
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      await validerEcriturePartieDouble({
        entrepriseId: entreprise.id,
        actor,
        exercice: selectedExercice,
        ecriture: ecr,
      });
      setInfoMsg(`Écriture ${ecr.numeroPiece} validée et rendue immuable.`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors de la validation.');
    }
  };

  const handleDeleteBrouillon = async () => {
    if (!deleteEcrTarget) return;
    setDeletingEcr(true);
    setErrorMsg(null);
    try {
      await deleteBrouillonPartieDouble({
        entrepriseId: entreprise.id,
        actor,
        ecriture: deleteEcrTarget,
      });
      setInfoMsg(`Brouillon ${deleteEcrTarget.numeroPiece} supprimé.`);
      setDeleteEcrTarget(null);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Suppression impossible.');
    } finally {
      setDeletingEcr(false);
    }
  };

  const openExtourneModal = (ecr: EcriturePartieDouble) => {
    if (!selectedExercice || selectedExercice.statut !== 'Ouvert') {
      setErrorMsg('Impossible d’extourner une écriture sur un exercice clôturé.');
      return;
    }
    const today = getTodayISO();
    const defaultDate =
      today >= selectedExercice.dateDebut && today <= selectedExercice.dateFin
        ? today
        : selectedExercice.dateFin;
    setExtourneTarget(ecr);
    setExtourneDate(defaultDate);
    setExtourneMotif('');
    setExtourneError(null);
  };

  const handleConfirmExtourne = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extourneTarget || !selectedExercice) return;
    setExtourneError(null);
    setSubmittingExtourne(true);
    try {
      const created = await extournerEcriturePartieDouble({
        entrepriseId: entreprise.id,
        actor,
        exercice: selectedExercice,
        ecritureOrigine: extourneTarget,
        existingEcritures: ecrituresExercice,
        dateExtourne: extourneDate,
        motif: extourneMotif,
      });
      setExtourneTarget(null);
      setInfoMsg(
        `Contre-passation effectuée : écriture d’extourne ${created.numeroPiece} générée (${formatFCFA(created.totalDebit)}) en miroir de ${extourneTarget.numeroPiece}.`
      );
      await loadData();
    } catch (err) {
      setExtourneError(err instanceof Error ? err.message : 'Impossible d’extourner cette écriture.');
    } finally {
      setSubmittingExtourne(false);
    }
  };

  // --- Modale Compte Comptable ---
  const openCompteModal = (compte?: CompteComptable) => {
    setEditingCompte(compte || null);
    setCptNumero(compte?.numero || '');
    setCptIntitule(compte?.intitule || '');
    setCptSens(compte?.sensNormal || 'Débit');
    setCptLettrable(compte?.lettrable ?? false);
    setCptStatut(compte?.statut || 'Actif');
    setCptError(null);
    setShowCompteModal(true);
  };

  const handleCptNumeroChange = (val: string) => {
    const clean = val.replace(/[^0-9]/g, '');
    setCptNumero(clean);
    if (!editingCompte && clean.length >= 1) {
      const first = Number(clean.charAt(0));
      if (first >= 1 && first <= 8) {
        const cl = first as ClasseSYSCOHADA;
        setCptSens(inferSensNormalFromClasse(cl));
        setCptLettrable(clean.startsWith('40') || clean.startsWith('41') || clean.startsWith('42'));
      }
    }
  };

  const handleSaveCompte = async (e: React.FormEvent) => {
    e.preventDefault();
    setCptError(null);
    setSavingCompte(true);
    try {
      await saveCompteComptable({
        entrepriseId: entreprise.id,
        actor,
        existingComptes: comptes,
        existingEcritures: ecritures,
        id: editingCompte?.id,
        numero: cptNumero,
        intitule: cptIntitule,
        sensNormal: cptSens,
        lettrable: cptLettrable,
        statut: cptStatut,
      });
      setShowCompteModal(false);
      setInfoMsg(`Compte SYSCOHADA ${cptNumero} enregistré.`);
      await loadData();
    } catch (err) {
      setCptError(err instanceof Error ? err.message : 'Impossible d’enregistrer le compte.');
    } finally {
      setSavingCompte(false);
    }
  };

  const handleDeleteCompte = async (compte: CompteComptable) => {
    setErrorMsg(null);
    try {
      await deleteCompteComptable({
        entrepriseId: entreprise.id,
        actor,
        compte,
        ecritures,
      });
      setInfoMsg(`Compte ${compte.numero} supprimé.`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Suppression impossible.');
    }
  };

  // --- Modale Journal ---
  const openJournalModal = (journal?: JournalComptable) => {
    setEditingJournal(journal || null);
    setJrnCode(journal?.code || '');
    setJrnLibelle(journal?.libelle || '');
    setJrnType(journal?.type || 'Opérations Diverses');
    setJrnContrepartie(journal?.compteContrepartie || '');
    setJrnStatut(journal?.statut || 'Actif');
    setJrnError(null);
    setShowJournalModal(true);
  };

  const handleSaveJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    setJrnError(null);
    setSavingJournal(true);
    try {
      await saveJournal({
        entrepriseId: entreprise.id,
        actor,
        existingJournaux: journaux,
        existingComptes: comptes,
        existingEcritures: ecritures,
        id: editingJournal?.id,
        code: jrnCode,
        libelle: jrnLibelle,
        type: jrnType,
        compteContrepartie: jrnContrepartie,
        statut: jrnStatut,
      });
      setShowJournalModal(false);
      setInfoMsg(`Journal ${jrnCode.toUpperCase()} enregistré.`);
      await loadData();
    } catch (err) {
      setJrnError(err instanceof Error ? err.message : 'Impossible d’enregistrer le journal.');
    } finally {
      setSavingJournal(false);
    }
  };

  // --- Modale Exercice ---
  const openExerciceModal = (ex?: ExerciceComptable) => {
    const nextYear = String(new Date().getFullYear() + (exercices.length > 0 && !ex ? 1 : 0));
    setEditingExercice(ex || null);
    setExeCode(ex?.code || nextYear);
    setExeLibelle(ex?.libelle || `Exercice ${nextYear}`);
    setExeDebut(ex?.dateDebut || `${nextYear}-01-01`);
    setExeFin(ex?.dateFin || `${nextYear}-12-31`);
    setExeCourant(ex ? ex.estCourant : exercices.length === 0);
    setExeError(null);
    setShowExerciceModal(true);
  };

  const handleSaveExercice = async (e: React.FormEvent) => {
    e.preventDefault();
    setExeError(null);
    setSavingExercice(true);
    try {
      const saved = await saveExercice({
        entrepriseId: entreprise.id,
        actor,
        existingExercices: exercices,
        id: editingExercice?.id,
        code: exeCode,
        libelle: exeLibelle,
        dateDebut: exeDebut,
        dateFin: exeFin,
        estCourant: exeCourant,
      });
      setShowExerciceModal(false);
      setSelectedExerciceId(saved.id);
      setInfoMsg(`Exercice ${saved.code} enregistré.`);
      await loadData();
    } catch (err) {
      setExeError(err instanceof Error ? err.message : 'Erreur lors de l’enregistrement.');
    } finally {
      setSavingExercice(false);
    }
  };

  const handleToggleCloture = async (ex: ExerciceComptable) => {
    setErrorMsg(null);
    setInfoMsg(null);
    const nextStatut = ex.statut === 'Ouvert' ? 'Clôturé' : 'Ouvert';
    try {
      await toggleClotureExercice({
        entrepriseId: entreprise.id,
        actor,
        exercice: ex,
        nextStatut,
        ecrituresExercice: ecritures.filter((e) => e.exerciceId === ex.id),
      });
      setInfoMsg(
        nextStatut === 'Clôturé'
          ? `Exercice ${ex.code} clôturé : aucune nouvelle écriture ou extourne possible.`
          : `Exercice ${ex.code} réouvert.`
      );
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Opération impossible.');
    }
  };

  return (
    <div className="space-y-6">
      {/* En-tête épuré + Sélecteurs multi-dossiers / multi-exercices */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            Comptabilité SYSCOHADA révisé
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Dossier : <strong className="text-slate-700 dark:text-slate-200">{entreprise.nom}</strong>
            {' · '}
            Exercice :{' '}
            <strong className="text-slate-700 dark:text-slate-200">
              {selectedExercice ? `${selectedExercice.code} (${selectedExercice.statut})` : 'Non initialisé'}
            </strong>
            {' · '}
            Partie double FCFA (Congo-Brazzaville / OHADA)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {dossiers.length > 1 && (
            <select
              aria-label="Changer de dossier entreprise"
              disabled={switchingDossier}
              value={entreprise.id}
              onChange={(e) => void handleSwitchDossier(e.target.value)}
              className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200"
            >
              {dossiers.map((d) => (
                <option key={d.entrepriseId} value={d.entrepriseId}>
                  Dossier : {d.entrepriseNom}
                </option>
              ))}
            </select>
          )}

          {exercices.length > 0 && (
            <select
              aria-label="Sélectionner l’exercice comptable"
              value={selectedExercice?.id || ''}
              onChange={(e) => setSelectedExerciceId(e.target.value)}
              className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-[#111827] dark:text-[#ff9254]"
            >
              {exercices.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  Exercice {ex.code} · {ex.statut}
                  {ex.estCourant ? ' (Courant)' : ''}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="p-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-200 flex items-start gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {negativeTreasuryAccounts.length > 0 && (
        <div
          role="alert"
          className="p-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-sm text-red-800 dark:text-red-200 flex items-start gap-2.5"
        >
          <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">Alerte solde de trésorerie négatif (écritures validées)</p>
            <p className="text-xs leading-relaxed">
              {negativeTreasuryAccounts
                .map((acc) => `${acc.compteNumero} ${acc.label} : ${formatFCFA(acc.solde)}`)
                .join(' · ')}
              . Toute validation ou extourne aggravant ce découvert est désormais bloquée.
            </p>
          </div>
        </div>
      )}

      {infoMsg && (
        <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-sm text-emerald-800 dark:text-emerald-200 flex items-start gap-2.5">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{infoMsg}</span>
        </div>
      )}

      {/* Carte d'initialisation / migration idempotente */}
      {needsInitialization && (
        <section className="p-5 sm:p-6 rounded-xl border border-orange-200 dark:border-orange-900/60 bg-orange-50/70 dark:bg-orange-950/30 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-base font-bold text-[#111827] dark:text-white">
                Initialisation du socle comptable SYSCOHADA révisé (Phase 1)
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                Déploie l’exercice comptable en cours, le Plan Comptable Général SYSCOHADA (Classes 1 à 8 adapté Congo-Brazzaville), les 7 journaux standards (ACH, VTE, BQ, CAI, PAIE, OD, AN) et synchronise vos comptes tiers 401xxx / 411xxx existants sans aucune perte de données.
              </p>
            </div>
            {caps.canManagePlanJournaux && (
              <button
                type="button"
                disabled={migrating}
                onClick={() => void handleInitOrMigrate()}
                className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-semibold inline-flex items-center gap-2 shrink-0 disabled:opacity-60 ${BRAND_COLORS.primaryBtn}`}
              >
                <RefreshCw className={`w-4 h-4 ${migrating ? 'animate-spin' : ''}`} />
                <span>{migrating ? 'Initialisation...' : 'Initialiser le socle SYSCOHADA'}</span>
              </button>
            )}
          </div>
        </section>
      )}

      {/* Navigation par onglets */}
      <div className="border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('journal')}
          className={`min-h-[44px] px-4 py-2 text-sm font-medium border-b-2 transition-colors inline-flex items-center gap-2 ${
            activeTab === 'journal'
              ? BRAND_COLORS.activeTabBorder
              : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <ArrowLeftRight className="w-4 h-4" />
          <span>Journal &amp; Partie double ({ecrituresExercice.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('plan')}
          className={`min-h-[44px] px-4 py-2 text-sm font-medium border-b-2 transition-colors inline-flex items-center gap-2 ${
            activeTab === 'plan'
              ? BRAND_COLORS.activeTabBorder
              : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <BookOpen className="w-4 h-4" />
          <span>Plan comptable ({comptes.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('journaux')}
          className={`min-h-[44px] px-4 py-2 text-sm font-medium border-b-2 transition-colors inline-flex items-center gap-2 ${
            activeTab === 'journaux'
              ? BRAND_COLORS.activeTabBorder
              : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <FolderKanban className="w-4 h-4" />
          <span>Journaux ({journaux.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('exercices')}
          className={`min-h-[44px] px-4 py-2 text-sm font-medium border-b-2 transition-colors inline-flex items-center gap-2 ${
            activeTab === 'exercices'
              ? BRAND_COLORS.activeTabBorder
              : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <CalendarRange className="w-4 h-4" />
          <span>Exercices &amp; Dossiers ({exercices.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('roles')}
          className={`min-h-[44px] px-4 py-2 text-sm font-medium border-b-2 transition-colors inline-flex items-center gap-2 ${
            activeTab === 'roles'
              ? BRAND_COLORS.activeTabBorder
              : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <ShieldCheck className="w-4 h-4" />
          <span>Rôles &amp; Droits</span>
        </button>
      </div>

      {loading ? (
        <div className="p-10 text-center text-sm text-slate-500 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
          Chargement du socle comptable SYSCOHADA...
        </div>
      ) : activeTab === 'journal' ? (
        <div className="space-y-5">
          {/* KPI Synthèse partie double */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs">
              <p className="text-xs text-slate-500 dark:text-slate-400">Écritures de l’exercice</p>
              <p className={`text-xl font-bold font-mono tabular-nums mt-1 ${BRAND_COLORS.kpiValueText}`}>
                {statsExercice.nbTotal}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs">
              <p className="text-xs text-slate-500 dark:text-slate-400">Cumul validé (Débit = Crédit)</p>
              <p
                className={`text-lg font-bold font-mono tabular-nums mt-1 ${
                  statsExercice.equilibre
                    ? 'text-[#4f7d2b] dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {formatFCFA(statsExercice.totalDebitValide)}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs">
              <p className="text-xs text-slate-500 dark:text-slate-400">Brouillons en attente</p>
              <p className="text-xl font-bold font-mono tabular-nums mt-1 text-amber-700 dark:text-amber-400">
                {statsExercice.brouillons}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs">
              <p className="text-xs text-slate-500 dark:text-slate-400">Extournes (contre-passations)</p>
              <p className="text-xl font-bold font-mono tabular-nums mt-1 text-slate-800 dark:text-slate-200">
                {statsExercice.extournes}
              </p>
            </div>
          </div>

          {/* Barre d'actions et filtres */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative flex-1 min-w-[220px] max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchEcr}
                  onChange={(e) => setSearchEcr(e.target.value)}
                  placeholder="Rechercher pièce, compte, libellé..."
                  className="w-full min-h-[42px] pl-9 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
              </div>

              <select
                value={journalFilter}
                onChange={(e) => setJournalFilter(e.target.value)}
                className="min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
              >
                <option value="tous">Tous les journaux</option>
                {journaux.map((j) => (
                  <option key={j.id} value={j.code}>
                    {j.code} — {j.libelle}
                  </option>
                ))}
              </select>

              <select
                value={statutFilter}
                onChange={(e) =>
                  setStatutFilter(e.target.value as 'tous' | 'Validée' | 'Brouillon' | 'extournes')
                }
                className="min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
              >
                <option value="tous">Tous statuts</option>
                <option value="Validée">Validées (immuables)</option>
                <option value="Brouillon">Brouillons</option>
                <option value="extournes">Extournes &amp; pièces extournées</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {ecrituresExercice.length > 0 && selectedExercice && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      exportJournalPartieDoubleExcel(entreprise, filteredEcritures, selectedExercice.code)
                    }
                    className="min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-[#4f7d2b]" />
                    <span>Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      generateJournalPartieDoublePdf(
                        entreprise,
                        filteredEcritures,
                        selectedExercice.code,
                        journalFilter === 'tous' ? 'Tous journaux' : `Journal ${journalFilter}`
                      )
                    }
                    className="min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <FileDown className="w-4 h-4 text-[#e6590b]" />
                    <span>PDF</span>
                  </button>
                </>
              )}

              {caps.canManagePlanJournaux &&
                selectedExercice &&
                selectedExercice.statut === 'Ouvert' &&
                !ecrituresExercice.some((e) => e.origine === 'DEMO' || (e.sourceRefId || '').startsWith('demo_p1_')) &&
                journaux.length > 0 && (
                  <button
                    type="button"
                    disabled={seedingDemo}
                    onClick={() => void handleSeedDemo()}
                    className="min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-60"
                  >
                    <Sparkles className="w-4 h-4 text-[#e6590b]" />
                    <span>{seedingDemo ? 'Chargement...' : 'Données démo Phase 1'}</span>
                  </button>
                )}

              {caps.canManagePlanJournaux && !needsInitialization && journaux.length > 0 && (
                <button
                  type="button"
                  disabled={backfilling}
                  onClick={() => void handleRattraperHistorique()}
                  title="Générer les écritures partie double manquantes pour les factures, paiements, caisse et paies existants"
                  className="min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  <RefreshCw className={`w-4 h-4 text-[#4f7d2b] ${backfilling ? 'animate-spin' : ''}`} />
                  <span>{backfilling ? 'Rattrapage...' : 'Rattraper opérations existantes'}</span>
                </button>
              )}

              {caps.canDraft && selectedExercice && selectedExercice.statut === 'Ouvert' && journaux.length > 0 && (
                <button
                  type="button"
                  onClick={openNewEcriture}
                  className={`min-h-[42px] px-4 py-1.5 rounded-lg text-sm font-medium inline-flex items-center gap-1.5 ${BRAND_COLORS.primaryBtn}`}
                >
                  <Plus className="w-4 h-4" />
                  <span>Nouvelle écriture</span>
                </button>
              )}
            </div>
          </div>

          {selectedExercice && selectedExercice.statut === 'Clôturé' && (
            <div className="p-3.5 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0" />
              <span>
                Exercice {selectedExercice.code} clôturé le {formatDateFR(selectedExercice.dateCloture)} par{' '}
                {selectedExercice.clotureParNom || 'l’administrateur'} : consultation seule.
              </span>
            </div>
          )}

          {/* Liste des écritures en partie double */}
          {filteredEcritures.length === 0 ? (
            <div className="p-10 text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl space-y-2">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                Aucune écriture comptable pour ces critères sur l’exercice {selectedExercice?.code || ''}.
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {needsInitialization
                  ? 'Initialisez d’abord le socle SYSCOHADA ci-dessus.'
                  : 'Saisissez une écriture équilibrée en partie double ou chargez le jeu de démonstration Phase 1.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredEcritures.map((ecr) => {
                const isValidee = ecr.statut === 'Validée';
                const isOpenEx = selectedExercice?.statut === 'Ouvert';
                return (
                  <article
                    key={ecr.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs"
                  >
                    <div className="px-4 py-3 bg-slate-50/80 dark:bg-slate-950/70 border-b border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[#111827] text-white">
                            {ecr.journalCode}
                          </span>
                          <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                            {ecr.numeroPiece}
                          </span>
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {formatDateFR(ecr.dateEcriture)}
                          </span>
                          {ecr.referenceExterne && (
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              · Réf. {ecr.referenceExterne}
                            </span>
                          )}
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                              isValidee
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                          >
                            {isValidee ? 'Validée · Immuable' : 'Brouillon'}
                          </span>
                          {ecr.origine !== 'EXTOURNE' && (
                            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              {ecr.origine === 'FACTURE'
                                ? 'Auto · Facture'
                                : ecr.origine === 'PAIEMENT'
                                  ? 'Auto · Paiement Tiers'
                                  : ecr.origine === 'CAISSE'
                                    ? 'Auto · Caisse'
                                    : ecr.origine === 'PAIE'
                                      ? 'Auto · Paie'
                                      : ecr.origine === 'DEMO'
                                        ? 'Démo'
                                        : 'Saisie manuelle'}
                            </span>
                          )}
                          {ecr.estExtourne && (
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300">
                              Extourne de {ecr.ecritureOriginePiece}
                            </span>
                          )}
                          {ecr.extourneeParId && (
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300">
                              Contre-passée par {ecr.extourneeParPiece}
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {ecr.libelle}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <span className="font-mono tabular-nums text-sm font-bold text-[#111827] dark:text-[#ff9254] mr-1">
                          {formatFCFA(ecr.totalDebit)}
                        </span>

                        {!isValidee && isOpenEx && (
                          <>
                            {caps.canDraft && (
                              <button
                                type="button"
                                onClick={() => openEditBrouillon(ecr)}
                                className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                                <span>Modifier</span>
                              </button>
                            )}
                            {caps.canValidate && (
                              <button
                                type="button"
                                onClick={() => void handleValiderBrouillon(ecr)}
                                className="min-h-[36px] px-2.5 rounded-lg bg-[#4f7d2b] hover:bg-[#3f6621] text-white text-xs font-medium inline-flex items-center gap-1"
                              >
                                <Lock className="w-3.5 h-3.5" />
                                <span>Valider</span>
                              </button>
                            )}
                            {caps.canDraft && (
                              <button
                                type="button"
                                onClick={() => setDeleteEcrTarget(ecr)}
                                aria-label={`Supprimer brouillon ${ecr.numeroPiece}`}
                                className="min-h-[36px] px-2.5 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-medium inline-flex items-center gap-1"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </>
                        )}

                        {caps.canExtourne && isValidee && isOpenEx && !ecr.estExtourne && !ecr.extourneeParId && (
                          <button
                            type="button"
                            onClick={() => openExtourneModal(ecr)}
                            className="min-h-[36px] px-3 rounded-lg border border-orange-300 dark:border-orange-800 text-orange-800 dark:text-orange-300 hover:bg-orange-50 dark:hover:bg-orange-950/40 text-xs font-medium inline-flex items-center gap-1.5"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Extourner</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Tableau des lignes Débit / Crédit */}
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                            <th className="py-2 px-4 w-28">Compte</th>
                            <th className="py-2 px-4">Intitulé &amp; Libellé ligne</th>
                            <th className="py-2 px-4 w-40">Tiers</th>
                            <th className="py-2 px-4 text-right w-36">Débit (FCFA)</th>
                            <th className="py-2 px-4 text-right w-36">Crédit (FCFA)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                          {ecr.lignes.map((l) => (
                            <tr key={`${ecr.id}_${l.ordre}`} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                              <td className="py-2 px-4 font-mono font-semibold text-[#c94705] dark:text-[#ff9254] whitespace-nowrap">
                                {l.compteNumero}
                              </td>
                              <td className="py-2 px-4">
                                <span className="font-medium text-slate-800 dark:text-slate-200">
                                  {l.compteIntitule}
                                </span>
                                <span className="text-slate-500 dark:text-slate-400"> — {l.libelle}</span>
                              </td>
                              <td className="py-2 px-4 text-slate-500 dark:text-slate-400 truncate max-w-[160px]">
                                {l.tiersNom || '—'}
                              </td>
                              <td className="py-2 px-4 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                {l.debit > 0 ? formatFCFA(l.debit) : '—'}
                              </td>
                              <td className="py-2 px-4 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                {l.credit > 0 ? formatFCFA(l.credit) : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="px-4 py-2 bg-slate-50/40 dark:bg-slate-950/30 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>
                        Créé par <strong>{ecr.creeParNom}</strong> ({formatDateTimeFR(ecr.createdAt)}) · Modifié par{' '}
                        <strong>{ecr.modifieParNom}</strong> ({formatDateTimeFR(ecr.updatedAt)})
                      </span>
                      {ecr.valideeParNom && (
                        <span>
                          Validé par <strong className="text-emerald-700 dark:text-emerald-400">{ecr.valideeParNom}</strong> le{' '}
                          {formatDateFR(ecr.valideeLe)}
                        </span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : activeTab === 'plan' ? (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchPlan}
                  onChange={(e) => setSearchPlan(e.target.value)}
                  placeholder="N° compte ou intitulé..."
                  className="w-full min-h-[42px] pl-9 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
              </div>
              <select
                value={classeFilter}
                onChange={(e) => setClasseFilter(e.target.value)}
                className="min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
              >
                <option value="toutes">Toutes classes (1 à 8)</option>
                {CLASSES_SYSCOHADA.map((c) => (
                  <option key={c.classe} value={String(c.classe)}>
                    {c.court}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {comptes.length > 0 && (
                <button
                  type="button"
                  onClick={() => exportPlanComptableExcel(entreprise, filteredComptes)}
                  className="min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <FileSpreadsheet className="w-4 h-4 text-[#4f7d2b]" />
                  <span>Exporter Excel</span>
                </button>
              )}
              {caps.canManagePlanJournaux && (
                <>
                  <button
                    type="button"
                    disabled={migrating}
                    onClick={() => void handleInitOrMigrate()}
                    className="min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${migrating ? 'animate-spin' : ''}`} />
                    <span>Synchroniser Tiers 401/411</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openCompteModal()}
                    className={`min-h-[42px] px-4 py-1.5 rounded-lg text-sm font-medium inline-flex items-center gap-1.5 ${BRAND_COLORS.primaryBtn}`}
                  >
                    <Plus className="w-4 h-4" />
                    <span>Nouveau compte</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">N° Compte</th>
                    <th className="py-3 px-4">Intitulé SYSCOHADA</th>
                    <th className="py-3 px-4">Classe</th>
                    <th className="py-3 px-4">Sens normal</th>
                    <th className="py-3 px-4">Lettrable</th>
                    <th className="py-3 px-4">Statut</th>
                    <th className="py-3 px-4">Traçabilité</th>
                    {caps.canManagePlanJournaux && <th className="py-3 px-4 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs sm:text-sm">
                  {filteredComptes.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono font-bold text-[#c94705] dark:text-[#ff9254] whitespace-nowrap">
                        {c.numero}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                        {c.intitule}
                        {c.estSysteme && (
                          <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                            Système
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300">
                        Cl. {c.classe}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">{c.sensNormal}</td>
                      <td className="py-3 px-4 text-xs">{c.lettrable ? 'Oui' : 'Non'}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                            c.statut === 'Actif'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          {c.statut}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-[11px] text-slate-500 dark:text-slate-400">
                        {c.modifieParNom} · {formatDateFR(c.updatedAt || c.createdAt)}
                      </td>
                      {caps.canManagePlanJournaux && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openCompteModal(c)}
                              aria-label={`Modifier compte ${c.numero}`}
                              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            {!c.estSysteme && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteCompte(c)}
                                aria-label={`Supprimer compte ${c.numero}`}
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400"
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
          </section>
        </div>
      ) : activeTab === 'journaux' ? (
        <div className="space-y-4">
          <div className="flex justify-between items-center gap-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Journaux auxiliaires SYSCOHADA utilisés pour la numérotation séquentielle des pièces comptables.
            </p>
            {caps.canManagePlanJournaux && (
              <button
                type="button"
                onClick={() => openJournalModal()}
                className={`min-h-[42px] px-4 py-1.5 rounded-lg text-sm font-medium inline-flex items-center gap-1.5 ${BRAND_COLORS.primaryBtn}`}
              >
                <Plus className="w-4 h-4" />
                <span>Nouveau journal</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {journaux.map((j) => (
              <div
                key={j.id}
                className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[#111827] text-white">
                        {j.code}
                      </span>
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                          j.statut === 'Actif'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {j.statut}
                      </span>
                    </div>
                    <h3 className="font-semibold text-sm text-slate-900 dark:text-white mt-1.5">
                      {j.libelle}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Type : {j.type}
                      {j.compteContrepartie ? ` · Contrepartie ${j.compteContrepartie}` : ''}
                    </p>
                  </div>
                  {caps.canManagePlanJournaux && (
                    <button
                      type="button"
                      onClick={() => openJournalModal(j)}
                      aria-label={`Modifier journal ${j.code}`}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-2">
                  Créé par {j.creeParNom} · Modifié par {j.modifieParNom} ({formatDateFR(j.updatedAt || j.createdAt)})
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : activeTab === 'exercices' ? (
        <div className="space-y-6">
          {/* Gestion multi-exercices */}
          <section className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Exercices comptables (Multi-exercices)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Un exercice clôturé bloque toute nouvelle saisie, modification ou extourne. Seul un Administrateur peut réouvrir un exercice clôturé.
                </p>
              </div>
              {caps.canManagePlanJournaux && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={migrating}
                    onClick={() => void handleInitOrMigrate()}
                    className="min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${migrating ? 'animate-spin' : ''}`} />
                    <span>Vérifier migration BD</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openExerciceModal()}
                    className={`min-h-[42px] px-4 py-1.5 rounded-lg text-sm font-medium inline-flex items-center gap-1.5 ${BRAND_COLORS.primaryBtn}`}
                  >
                    <Plus className="w-4 h-4" />
                    <span>Nouvel exercice</span>
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {exercices.map((ex) => (
                <div
                  key={ex.id}
                  className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-base text-[#111827] dark:text-[#ff9254]">
                          {ex.code}
                        </span>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                            ex.statut === 'Ouvert'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {ex.statut}
                        </span>
                        {ex.estCourant && (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-orange-100 text-[#9a3412] dark:bg-orange-950/50 dark:text-[#ff9254]">
                            Courant
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-medium text-slate-900 dark:text-white mt-1">{ex.libelle}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Du {formatDateFR(ex.dateDebut)} au {formatDateFR(ex.dateFin)}
                      </p>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Créé par {ex.creeParNom} ({formatDateFR(ex.createdAt)}) · Modifié par {ex.modifieParNom} (
                    {formatDateFR(ex.updatedAt)})
                    {ex.clotureParNom ? ` · Clôturé par ${ex.clotureParNom} le ${formatDateFR(ex.dateCloture)}` : ''}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedExerciceId(ex.id);
                        setActiveTab('journal');
                      }}
                      className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Ouvrir le journal
                    </button>
                    {caps.canManagePlanJournaux && !ex.estCourant && ex.statut === 'Ouvert' && (
                      <button
                        type="button"
                        onClick={() =>
                          void setExerciceCourant({
                            entrepriseId: entreprise.id,
                            actor,
                            exercice: ex,
                            allExercices: exercices,
                          }).then(loadData)
                        }
                        className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        Définir courant
                      </button>
                    )}
                    {caps.canManagePlanJournaux && ex.statut === 'Ouvert' && (
                      <button
                        type="button"
                        onClick={() => openExerciceModal(ex)}
                        className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        Modifier
                      </button>
                    )}
                    {ex.statut === 'Ouvert' && caps.canCloseExercice && (
                      <button
                        type="button"
                        onClick={() => void handleToggleCloture(ex)}
                        className="min-h-[36px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1 bg-amber-700 hover:bg-amber-800 text-white"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>Clôturer</span>
                      </button>
                    )}
                    {ex.statut === 'Clôturé' && caps.canReopenExercice && (
                      <button
                        type="button"
                        onClick={() => void handleToggleCloture(ex)}
                        className="min-h-[36px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Unlock className="w-3.5 h-3.5" />
                        <span>Réouvrir (Admin)</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Multi-entreprises / Dossiers */}
          <section className="space-y-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Dossiers entreprises accessibles (Multi-entreprises)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Chaque dossier possède ses propres exercices, journaux, plan comptable et écritures totalement isolés.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {dossiers.map((d) => {
                const isActive = d.entrepriseId === entreprise.id;
                return (
                  <div
                    key={d.entrepriseId}
                    className={`p-4 rounded-xl border ${
                      isActive
                        ? 'border-[#e6590b] bg-orange-50/50 dark:bg-orange-950/30'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                    } flex items-center justify-between gap-3`}
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                        {d.entrepriseNom}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Rôle : {ROLE_META[d.role]?.label || d.role} {isActive ? '· Dossier actif' : ''}
                      </p>
                    </div>
                    {!isActive && (
                      <button
                        type="button"
                        disabled={switchingDossier}
                        onClick={() => void handleSwitchDossier(d.entrepriseId)}
                        className="min-h-[36px] px-3 rounded-lg bg-[#e6590b] text-white text-xs font-medium shrink-0"
                      >
                        Ouvrir
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Profil actif et droits effectifs */}
          <section className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Votre profil comptable actif : {ROLE_META[actor.role]?.label}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {ROLE_META[actor.role]?.description}
                </p>
              </div>
              <span className="text-xs font-semibold px-3 py-1 rounded-full bg-[#111827] text-white self-start sm:self-auto">
                {actor.nom}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              {[
                { label: 'Lecture & Exports', ok: caps.canView },
                { label: 'Saisie Brouillons', ok: caps.canDraft },
                { label: 'Validation immuable', ok: caps.canValidate },
                { label: 'Extourne (contre-passation)', ok: caps.canExtourne },
                { label: 'Plan & Journaux', ok: caps.canManagePlanJournaux },
                { label: 'Clôture d’exercice', ok: caps.canCloseExercice },
                { label: 'Réouverture exercice', ok: caps.canReopenExercice },
                { label: 'Journal d’Audit', ok: caps.canViewAudit },
              ].map((perm) => (
                <div
                  key={perm.label}
                  className={`px-3 py-2 rounded-lg border flex items-center justify-between gap-2 ${
                    perm.ok
                      ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-400'
                  }`}
                >
                  <span className="font-medium truncate">{perm.label}</span>
                  <span className="font-bold">{perm.ok ? 'Oui' : 'Non'}</span>
                </div>
              ))}
            </div>
          </section>

          {/* Matrice SYSCOHADA de séparation des tâches */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Matrice des rôles &amp; séparation des tâches SYSCOHADA
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Contrôles appliqués côté interface et vérifiés côté base Firestore. L’attribution des rôles s’effectue dans « Utilisateurs &amp; Rôles ».
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/60">
                    <th className="py-3 px-4">Rôle</th>
                    <th className="py-3 px-3 text-center">Plan &amp; Journaux</th>
                    <th className="py-3 px-3 text-center">Brouillons</th>
                    <th className="py-3 px-3 text-center">Valider</th>
                    <th className="py-3 px-3 text-center">Extourner</th>
                    <th className="py-3 px-3 text-center">Clôturer</th>
                    <th className="py-3 px-3 text-center">Réouvrir</th>
                    <th className="py-3 px-3 text-center">Audit &amp; Exports</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(['admin', 'comptable', 'caissier', 'aide_comptable', 'auditeur', 'lecteur', 'dg'] as UserRole[]).map((roleKey) => {
                    const rc = getComptaCapabilities(roleKey);
                    const meta = ROLE_META[roleKey];
                    const isMine = actor.role === roleKey;
                    const cell = (val: boolean) => (
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          val
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500'
                        }`}
                      >
                        {val ? 'Oui' : '—'}
                      </span>
                    );
                    return (
                      <tr
                        key={roleKey}
                        className={isMine ? 'bg-orange-50/40 dark:bg-orange-950/20' : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/30'}
                      >
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                            <span>{meta.label}</span>
                            {isMine && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#e6590b] text-white">
                                Actif
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {meta.description}
                          </p>
                        </td>
                        <td className="py-3 px-3 text-center">{cell(rc.canManagePlanJournaux)}</td>
                        <td className="py-3 px-3 text-center">{cell(rc.canDraft)}</td>
                        <td className="py-3 px-3 text-center">{cell(rc.canValidate)}</td>
                        <td className="py-3 px-3 text-center">{cell(rc.canExtourne)}</td>
                        <td className="py-3 px-3 text-center">{cell(rc.canCloseExercice)}</td>
                        <td className="py-3 px-3 text-center">{cell(rc.canReopenExercice)}</td>
                        <td className="py-3 px-3 text-center">
                          {cell(rc.canViewAudit || rc.canView)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* Modale Saisie / Édition Écriture en Partie Double */}
      {showEcritureModal && selectedExercice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-4xl max-h-[94dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                  {editingEcritureId ? 'Modifier le brouillon' : 'Nouvelle écriture en partie double'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Exercice {selectedExercice.code} ({formatDateFR(selectedExercice.dateDebut)} –{' '}
                  {formatDateFR(selectedExercice.dateFin)}) · Débit et Crédit strictement en FCFA sans décimales
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowEcritureModal(false)}
                aria-label="Fermer"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div role="alert" className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-200">
                {formError}
              </div>
            )}

            {!editingEcritureId && (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-2">
                <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Modèles rapides SYSCOHADA (pré-remplissage partie double)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {MODELES_SAISIE_SYSCOHADA.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => applyModeleSaisie(tpl)}
                      className="min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-orange-50 dark:hover:bg-orange-950/40 text-xs font-medium text-[#111827] dark:text-[#ff9254]"
                    >
                      {tpl.titre}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-4 space-y-1">
                <label className="block text-xs font-medium">Journal *</label>
                <select
                  value={formJournalId}
                  onChange={(e) => setFormJournalId(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {activeJournaux.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.code} — {j.libelle}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-3 space-y-1">
                <label className="block text-xs font-medium">Date écriture *</label>
                <input
                  type="date"
                  required
                  min={selectedExercice.dateDebut}
                  max={selectedExercice.dateFin}
                  value={formDate}
                  onChange={(e) => setFormDate(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>

              <div className="sm:col-span-5 space-y-1">
                <label className="block text-xs font-medium">Référence pièce externe</label>
                <input
                  type="text"
                  maxLength={80}
                  value={formReference}
                  onChange={(e) => setFormReference(e.target.value)}
                  placeholder="Ex. FA-2026-014"
                  className="w-full min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>

              <div className="sm:col-span-12 space-y-1">
                <label className="block text-xs font-medium">Libellé général de l’écriture *</label>
                <input
                  type="text"
                  required
                  maxLength={250}
                  value={formLibelle}
                  onChange={(e) => setFormLibelle(e.target.value)}
                  placeholder="Ex. Facture prestation client ou règlement fournisseur"
                  className="w-full min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
            </div>

            {/* Lignes de l'écriture */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Lignes comptables (minimum 2 lignes)
                </span>
                <button
                  type="button"
                  onClick={() => setDraftLines((prev) => [...prev, makeEmptyLine(prev.length + 1)])}
                  className="min-h-[36px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Ajouter une ligne</span>
                </button>
              </div>

              <div className="space-y-2.5">
                {draftLines.map((ln, idx) => (
                  <div
                    key={ln.key}
                    className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 grid grid-cols-1 sm:grid-cols-12 gap-2 items-start"
                  >
                    <div className="sm:col-span-3 space-y-1">
                      <label className="block text-[11px] font-medium text-slate-500">
                        Compte SYSCOHADA #{idx + 1} *
                      </label>
                      <CompteAutocompleteInput
                        value={ln.compteNumero}
                        onChange={(nextVal) => updateDraftLine(ln.key, { compteNumero: nextVal })}
                        options={activeComptes.map((c) => ({ numero: c.numero, intitule: c.intitule }))}
                        placeholder="Code (ex. 411) ou libellé..."
                        ariaLabel={`Compte SYSCOHADA ligne ${idx + 1}`}
                        digitsOnly={false}
                      />
                    </div>

                    <div className="sm:col-span-2 space-y-1">
                      <label className="block text-[11px] font-medium text-slate-500">Libellé ligne</label>
                      <input
                        type="text"
                        value={ln.libelle}
                        onChange={(e) => updateDraftLine(ln.key, { libelle: e.target.value })}
                        placeholder={formLibelle || 'Détail de la ligne'}
                        className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                    </div>

                    <div className="sm:col-span-2 space-y-1">
                      <label className="block text-[11px] font-medium text-slate-500">Tiers (optionnel)</label>
                      <select
                        value={ln.tiersId}
                        onChange={(e) => updateDraftLine(ln.key, { tiersId: e.target.value })}
                        className="w-full min-h-[40px] px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      >
                        <option value="">—</option>
                        {tiersList.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.nom}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-2 space-y-1">
                      <label className="block text-[11px] font-medium text-slate-500">Débit (FCFA)</label>
                      <MontantFcfaInput
                        allowZero
                        required={false}
                        hidePreviewWhenZero
                        value={ln.debit}
                        onChange={(val) => updateDraftLine(ln.key, { debit: val })}
                        placeholder="0"
                        className="min-h-[40px] px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-right"
                      />
                    </div>

                    <div className="sm:col-span-2 space-y-1">
                      <label className="block text-[11px] font-medium text-slate-500">Crédit (FCFA)</label>
                      <MontantFcfaInput
                        allowZero
                        required={false}
                        hidePreviewWhenZero
                        value={ln.credit}
                        onChange={(val) => updateDraftLine(ln.key, { credit: val })}
                        placeholder="0"
                        className="min-h-[40px] px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-right"
                      />
                    </div>

                    <div className="sm:col-span-1 flex justify-end sm:pt-5">
                      <button
                        type="button"
                        disabled={draftLines.length <= 2}
                        onClick={() => setDraftLines((prev) => prev.filter((item) => item.key !== ln.key))}
                        aria-label="Retirer cette ligne"
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-30"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Barre de contrôle de l'équilibre en temps réel */}
            <div
              className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
                draftBalance.isBalanced
                  ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                  : 'border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200'
              }`}
            >
              <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums font-semibold">
                <span>Total Débit : {formatFCFA(draftBalance.debit)}</span>
                <span>Total Crédit : {formatFCFA(draftBalance.credit)}</span>
                <span>Écart : {formatFCFA(draftBalance.ecart)}</span>
              </div>
              <div className="flex items-center gap-2">
                {!draftBalance.isBalanced && (draftBalance.debit > 0 || draftBalance.credit > 0) && draftLines.length >= 2 && (
                  <button
                    type="button"
                    onClick={handleBalanceLastLine}
                    className="min-h-[32px] px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-medium inline-flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Scale className="w-3.5 h-3.5" />
                    <span>Équilibrer sur dernière ligne</span>
                  </button>
                )}
                <span className="font-semibold">
                  {draftBalance.isBalanced
                    ? 'Partie double équilibrée ✓'
                    : 'Déséquilibre — Enregistrement bloqué'}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowEcritureModal(false)}
                className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium"
              >
                Annuler
              </button>
              {caps.canDraft && (
                <button
                  type="button"
                  disabled={savingEcriture || !draftBalance.isBalanced}
                  onClick={() => void handleSaveEcriture('Brouillon')}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-[#e6590b] text-[#e6590b] dark:text-[#ff9254] hover:bg-orange-50 dark:hover:bg-orange-950/40 text-sm font-medium disabled:opacity-50"
                >
                  Enregistrer en Brouillon
                </button>
              )}
              {caps.canValidate && (
                <button
                  type="button"
                  disabled={savingEcriture || !draftBalance.isBalanced}
                  onClick={() => void handleSaveEcriture('Validée')}
                  className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-50 ${BRAND_COLORS.primaryBtn}`}
                >
                  <Lock className="w-4 h-4" />
                  <span>Valider (Immuable)</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modale Extourne / Contre-passation */}
      {extourneTarget && selectedExercice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">Extourner l’écriture {extourneTarget.numeroPiece}</h3>
              <button
                type="button"
                onClick={() => setExtourneTarget(null)}
                aria-label="Fermer"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Conformément aux normes SYSCOHADA, une écriture validée n’est jamais modifiée ni supprimée. Cette action génère une <strong>écriture de contre-passation</strong> inversant Débit et Crédit pour{' '}
              <strong>{formatFCFA(extourneTarget.totalDebit)}</strong>.
            </p>

            {extourneError && (
              <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-200">
                {extourneError}
              </div>
            )}

            <form onSubmit={handleConfirmExtourne} className="space-y-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium">Date de contre-passation *</label>
                <input
                  type="date"
                  required
                  min={selectedExercice.dateDebut}
                  max={selectedExercice.dateFin}
                  value={extourneDate}
                  onChange={(e) => setExtourneDate(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium">Motif de l’extourne *</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={250}
                  value={extourneMotif}
                  onChange={(e) => setExtourneMotif(e.target.value)}
                  placeholder="Ex. Erreur de compte ou montant rectifié"
                  className="w-full min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setExtourneTarget(null)}
                  className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={submittingExtourne}
                  className="min-h-[42px] px-4 py-2 rounded-lg bg-[#c2410c] hover:bg-[#9a3412] text-white text-sm font-medium disabled:opacity-60"
                >
                  {submittingExtourne ? 'Contre-passation...' : 'Confirmer l’extourne'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmation suppression brouillon */}
      {deleteEcrTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h3 className="text-lg font-semibold">Supprimer ce brouillon ?</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Confirmez-vous la suppression définitive du brouillon{' '}
              <strong>{deleteEcrTarget.numeroPiece}</strong> ({formatFCFA(deleteEcrTarget.totalDebit)}) ?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteEcrTarget(null)}
                className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={deletingEcr}
                onClick={() => void handleDeleteBrouillon()}
                className="min-h-[42px] px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-medium disabled:opacity-60"
              >
                {deletingEcr ? 'Suppression...' : 'Supprimer'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modale Compte Comptable */}
      {showCompteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">
                {editingCompte ? `Modifier compte ${editingCompte.numero}` : 'Nouveau compte SYSCOHADA'}
              </h3>
              <button
                type="button"
                onClick={() => setShowCompteModal(false)}
                aria-label="Fermer"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {cptError && (
              <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 text-xs text-red-700 dark:text-red-200">
                {cptError}
              </div>
            )}

            <form onSubmit={handleSaveCompte} className="space-y-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium">Numéro de compte SYSCOHADA *</label>
                <input
                  type="text"
                  required
                  value={cptNumero}
                  onChange={(e) => handleCptNumeroChange(e.target.value)}
                  placeholder="Ex. 628"
                  className="w-full min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium">Intitulé *</label>
                <input
                  type="text"
                  required
                  maxLength={180}
                  value={cptIntitule}
                  onChange={(e) => setCptIntitule(e.target.value)}
                  placeholder="Ex. Abonnements fibre optique"
                  className="w-full min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Sens normal</label>
                  <select
                    value={cptSens}
                    onChange={(e) => setCptSens(e.target.value as SensNormalCompte)}
                    className="w-full min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="Débit">Débit</option>
                    <option value="Crédit">Crédit</option>
                    <option value="Mixte">Mixte</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Statut</label>
                  <select
                    value={cptStatut}
                    onChange={(e) => setCptStatut(e.target.value as StatutCompteComptable)}
                    className="w-full min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="Actif">Actif</option>
                    <option value="Inactif">Inactif</option>
                  </select>
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={cptLettrable}
                  onChange={(e) => setCptLettrable(e.target.checked)}
                  className="w-4 h-4 accent-[#e6590b]"
                />
                <span>Compte lettrable (suivi tiers / rapprochement)</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCompteModal(false)}
                  className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingCompte}
                  className={`min-h-[42px] px-4 py-2 rounded-lg text-sm font-medium ${BRAND_COLORS.primaryBtn}`}
                >
                  {savingCompte ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modale Journal Comptable */}
      {showJournalModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">
                {editingJournal ? `Modifier journal ${editingJournal.code}` : 'Nouveau journal comptable'}
              </h3>
              <button
                type="button"
                onClick={() => setShowJournalModal(false)}
                aria-label="Fermer"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {jrnError && (
              <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 text-xs text-red-700 dark:text-red-200">
                {jrnError}
              </div>
            )}

            <form onSubmit={handleSaveJournal} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Code *</label>
                  <input
                    type="text"
                    required
                    maxLength={12}
                    value={jrnCode}
                    onChange={(e) => setJrnCode(e.target.value.toUpperCase())}
                    placeholder="Ex. MOMO"
                    className="w-full min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono uppercase"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Statut</label>
                  <select
                    value={jrnStatut}
                    onChange={(e) => setJrnStatut(e.target.value as StatutCompteComptable)}
                    className="w-full min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="Actif">Actif</option>
                    <option value="Inactif">Inactif</option>
                  </select>
                </div>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium">Libellé *</label>
                <input
                  type="text"
                  required
                  maxLength={140}
                  value={jrnLibelle}
                  onChange={(e) => setJrnLibelle(e.target.value)}
                  placeholder="Ex. Journal Mobile Money"
                  className="w-full min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Type</label>
                  <select
                    value={jrnType}
                    onChange={(e) => setJrnType(e.target.value as TypeJournalComptable)}
                    className="w-full min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="Achats">Achats</option>
                    <option value="Ventes">Ventes</option>
                    <option value="Trésorerie">Trésorerie</option>
                    <option value="Paie">Paie</option>
                    <option value="Opérations Diverses">Opérations Diverses</option>
                    <option value="À Nouveaux">À Nouveaux</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Compte contrepartie</label>
                  <CompteAutocompleteInput
                    value={jrnContrepartie}
                    onChange={(nextVal) => setJrnContrepartie(nextVal)}
                    options={activeComptes.map((c) => ({ numero: c.numero, intitule: c.intitule }))}
                    placeholder="Ex. 521 ou 571"
                    allowEmpty
                    emptyLabel="-- Aucun compte de contrepartie --"
                    ariaLabel="Compte de contrepartie du journal"
                    inputClassName="min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowJournalModal(false)}
                  className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingJournal}
                  className={`min-h-[42px] px-4 py-2 rounded-lg text-sm font-medium ${BRAND_COLORS.primaryBtn}`}
                >
                  {savingJournal ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modale Exercice Comptable */}
      {showExerciceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">
                {editingExercice ? `Modifier exercice ${editingExercice.code}` : 'Nouvel exercice comptable'}
              </h3>
              <button
                type="button"
                onClick={() => setShowExerciceModal(false)}
                aria-label="Fermer"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {exeError && (
              <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 text-xs text-red-700 dark:text-red-200">
                {exeError}
              </div>
            )}

            <form onSubmit={handleSaveExercice} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Code *</label>
                  <input
                    type="text"
                    required
                    value={exeCode}
                    onChange={(e) => setExeCode(e.target.value)}
                    placeholder="2027"
                    className="w-full min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Libellé *</label>
                  <input
                    type="text"
                    required
                    value={exeLibelle}
                    onChange={(e) => setExeLibelle(e.target.value)}
                    placeholder="Exercice 2027"
                    className="w-full min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Date début *</label>
                  <input
                    type="date"
                    required
                    value={exeDebut}
                    onChange={(e) => setExeDebut(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Date fin *</label>
                  <input
                    type="date"
                    required
                    value={exeFin}
                    onChange={(e) => setExeFin(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={exeCourant}
                  onChange={(e) => setExeCourant(e.target.checked)}
                  className="w-4 h-4 accent-[#e6590b]"
                />
                <span>Définir comme exercice courant par défaut</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowExerciceModal(false)}
                  className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingExercice}
                  className={`min-h-[42px] px-4 py-2 rounded-lg text-sm font-medium ${BRAND_COLORS.primaryBtn}`}
                >
                  {savingExercice ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
