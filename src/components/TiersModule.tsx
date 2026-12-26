import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Clock,
  Download,
  Edit2,
  Eye,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  History,
  Plus,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BRAND_COLORS, STATUT_TIERS_COLOR, TIERS_TYPE_COLOR } from '../lib/colorCodes';
import { validateMontantFCFA } from '../lib/fcfa';
import { formatInsufficientBalanceError, getDisponibleForMode } from '../lib/tresorerieGuard';
import { MontantFcfaInput } from './MontantFcfaInput';
import {
  COMPTES_IMPUTATION_ACHAT,
  COMPTES_IMPUTATION_VENTE,
  resolveTvaFromTTC,
} from '../lib/syscohadaPlanComptable';
import {
  assertEcritureTiersCoherence,
  buildReleveCompteTiers,
  checkOwnCompanyConflict,
  computeDueDateISO,
  computeNextCompteSYSCOHADA,
  computeTiersFinancialSummary,
  CONDITIONS_PAIEMENT_OPTIONS,
  findDuplicateTiers,
  getAllowedEcritureTypesForTiers,
  getAllowedSensForTiers,
  normalizePhoneTiers,
  sanitizeFieldAgainstPlaceholder,
  TIERS_PLACEHOLDERS,
  TiersFinancialSummary,
  validateEmailTiers,
} from '../lib/syscohadaUtils';
import { CompteAutocompleteInput } from './CompteAutocompleteInput';
import {
  BalanceAgeeExportRow,
  exportBalanceAgeeExcel,
  exportReleveTiersExcel,
  exportTiersListExcel,
} from '../services/excelService';
import {
  archiveOrRestoreTiers,
  deleteFactureTiers,
  deleteTiers,
  listEcritures,
  listFacturesTiers,
  listTiersWithMeta,
  migrateLegacyTiers,
  saveEcriture,
  saveFactureTiers,
  saveTiers,
} from '../services/financeService';
import {
  generateBalanceAgeePdf,
  generateReleveTiersPdf,
  generateTiersListPdf,
} from '../services/pdfService';
import {
  ConditionsPaiementTiers,
  EcritureComptable,
  FactureTiers,
  formatDateFR,
  formatDateTimeFR,
  formatFCFA,
  getTodayISO,
  ModePaiement,
  ROLE_PERMISSIONS,
  SensFactureTiers,
  StatutTiers,
  Tiers,
  TypeEcriture,
  TypeTiers,
} from '../types';

type TiersFilterTab = 'ALL' | 'Client' | 'Fournisseur' | 'AVEC_SOLDE' | 'EN_RETARD' | 'ARCHIVES';

const FILTER_LABELS: Record<TiersFilterTab, string> = {
  ALL: 'Tous (actifs)',
  Client: 'Clients',
  Fournisseur: 'Fournisseurs',
  AVEC_SOLDE: 'Avec solde',
  EN_RETARD: 'En retard',
  ARCHIVES: 'Archivés',
};

const MODES_PAIEMENT: ModePaiement[] = ['Espèces', 'Mobile Money', 'Virement', 'Chèque'];

export function TiersModule() {
  const { session } = useAuth();
  const [tiers, setTiers] = useState<Tiers[]>([]);
  const [legacyCount, setLegacyCount] = useState(0);
  const [ecritures, setEcritures] = useState<EcritureComptable[]>([]);
  const [factures, setFactures] = useState<FactureTiers[]>([]);
  const [loading, setLoading] = useState(true);
  const [migrating, setMigrating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const [filterTab, setFilterTab] = useState<TiersFilterTab>('ALL');
  const [search, setSearch] = useState('');
  const [selectedTiersId, setSelectedTiersId] = useState<string | null>(null);
  const [ficheTab, setFicheTab] = useState<'releve' | 'factures' | 'paiements'>('releve');

  // Formulaire Tiers
  const [showForm, setShowForm] = useState(false);
  const [tId, setTId] = useState<string | undefined>(undefined);
  const [tType, setTType] = useState<TypeTiers>('Client');
  const [tNom, setTNom] = useState('');
  const [tNomCommercial, setTNomCommercial] = useState('');
  const [tContact, setTContact] = useState('');
  const [tTel, setTTel] = useState('');
  const [tEmail, setTEmail] = useState('');
  const [tAdresse, setTAdresse] = useState('');
  const [tVille, setTVille] = useState('');
  const [tRccm, setTRccm] = useState('');
  const [tIfu, setTIfu] = useState('');
  const [tConditions, setTConditions] = useState<ConditionsPaiementTiers>('comptant');
  const [tStatut, setTStatut] = useState<StatutTiers>('Actif');
  const [tNotes, setTNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const [saving, setSaving] = useState(false);

  // Formulaire Nouvelle Facture
  const [showFactureForm, setShowFactureForm] = useState(false);
  const [fSens, setFSens] = useState<SensFactureTiers>('Client');
  const [fNumero, setFNumero] = useState('');
  const [fDate, setFDate] = useState(getTodayISO());
  const [fEcheance, setFEcheance] = useState(getTodayISO());
  const [fLibelle, setFLibelle] = useState('');
  const [fMontantStr, setFMontantStr] = useState('');
  const [fTauxTva, setFTauxTva] = useState<number>(18);
  const [fCompteImputation, setFCompteImputation] = useState<string>(COMPTES_IMPUTATION_VENTE[0].numero);
  const [fNotes, setFNotes] = useState('');
  const [factureError, setFactureError] = useState<string | null>(null);
  const [savingFacture, setSavingFacture] = useState(false);

  // Formulaire Paiement / Encaissement depuis Fiche Tiers
  const [showPaiementForm, setShowPaiementForm] = useState(false);
  const [pType, setPType] = useState<TypeEcriture>('Entrée');
  const [pDate, setPDate] = useState(getTodayISO());
  const [pMode, setPMode] = useState<ModePaiement>('Espèces');
  const [pPiece, setPPiece] = useState('');
  const [pLibelle, setPLibelle] = useState('');
  const [pMontantStr, setPMontantStr] = useState('');
  const [pFactureId, setPFactureId] = useState('');
  const [paiementError, setPaiementError] = useState<string | null>(null);
  const [savingPaiement, setSavingPaiement] = useState(false);

  // Confirmations Suppression / Archivage / Balance âgée
  const [confirmDelete, setConfirmDelete] = useState<Tiers | null>(null);
  const [confirmArchive, setConfirmArchive] = useState<{ tiers: Tiers; nextStatut: StatutTiers } | null>(null);
  const [showBalanceAgee, setShowBalanceAgee] = useState(false);

  const role = session?.utilisateur.role;
  const access = role ? ROLE_PERMISSIONS[role].tiers : 'none';
  const canWrite = access === 'write';
  const todayISO = getTodayISO();

  const loadData = useCallback(async () => {
    if (!session || access === 'none') return;
    setLoading(true);
    setError(null);
    try {
      const [tRes, eList, fList] = await Promise.all([
        listTiersWithMeta(session.entreprise.id),
        listEcritures(session.entreprise.id),
        listFacturesTiers(session.entreprise.id),
      ]);
      setTiers(tRes.tiers);
      setLegacyCount(tRes.legacyCount);
      setEcritures(eList);
      setFactures(fList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de chargement des tiers.');
    } finally {
      setLoading(false);
    }
  }, [session, access]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const summaryByTiers = useMemo(() => {
    const map = new Map<string, TiersFinancialSummary>();
    for (const t of tiers) {
      map.set(t.id, computeTiersFinancialSummary(t.id, factures, ecritures, todayISO));
    }
    return map;
  }, [tiers, factures, ecritures, todayISO]);

  const globalKpis = useMemo(() => {
    let creancesClients = 0;
    let dettesFournisseurs = 0;
    let enRetardCount = 0;
    let actifsCount = 0;
    let archivesCount = 0;

    for (const t of tiers) {
      if (t.statut === 'Archivé') {
        archivesCount += 1;
        continue;
      }
      actifsCount += 1;
      const sum = summaryByTiers.get(t.id);
      if (!sum) continue;
      if (t.type === 'Client' || t.type === 'Les deux') {
        creancesClients += Math.max(0, sum.soldeClient);
      }
      if (t.type === 'Fournisseur' || t.type === 'Les deux') {
        dettesFournisseurs += Math.max(0, sum.soldeFournisseur);
      }
      if (sum.enRetard) {
        enRetardCount += 1;
      }
    }
    return { creancesClients, dettesFournisseurs, enRetardCount, actifsCount, archivesCount };
  }, [tiers, summaryByTiers]);

  const filtered = useMemo(() => {
    return tiers.filter((t) => {
      const sum = summaryByTiers.get(t.id);
      const isArchived = t.statut === 'Archivé';

      if (filterTab === 'ARCHIVES') {
        if (!isArchived) return false;
      } else {
        // Les tiers archivés disparaissent des listes par défaut
        if (isArchived) return false;
        if (filterTab === 'Client' && t.type !== 'Client' && t.type !== 'Les deux') return false;
        if (filterTab === 'Fournisseur' && t.type !== 'Fournisseur' && t.type !== 'Les deux') return false;
        if (filterTab === 'AVEC_SOLDE') {
          const hasClientBal = (t.type === 'Client' || t.type === 'Les deux') && (sum?.soldeClient || 0) !== 0;
          const hasFournBal = (t.type === 'Fournisseur' || t.type === 'Les deux') && (sum?.soldeFournisseur || 0) !== 0;
          if (!hasClientBal && !hasFournBal) return false;
        }
        if (filterTab === 'EN_RETARD' && !sum?.enRetard) return false;
      }

      if (!search.trim()) return true;
      const q = search.toLowerCase().trim();
      return (
        t.nom.toLowerCase().includes(q) ||
        (t.nomCommercial || '').toLowerCase().includes(q) ||
        (t.contactNom || '').toLowerCase().includes(q) ||
        (t.ifu || '').toLowerCase().includes(q) ||
        (t.rccm || '').toLowerCase().includes(q) ||
        (t.telephone || '').toLowerCase().includes(q) ||
        (t.compteClient || '').toLowerCase().includes(q) ||
        (t.compteFournisseur || '').toLowerCase().includes(q)
      );
    });
  }, [tiers, summaryByTiers, filterTab, search]);

  const balanceAgeeRows: BalanceAgeeExportRow[] = useMemo(() => {
    const rows: BalanceAgeeExportRow[] = [];
    for (const t of tiers) {
      const sum = summaryByTiers.get(t.id);
      if (!sum) continue;
      if ((t.type === 'Client' || t.type === 'Les deux') && sum.agingClient.totalDu > 0) {
        rows.push({
          tiers: t,
          sens: 'Client (411)',
          compte: t.compteClient || '411',
          nonEchu: sum.agingClient.nonEchu,
          j0_30: sum.agingClient.bucket0_30,
          j31_60: sum.agingClient.bucket31_60,
          jPlus60: sum.agingClient.bucketPlus60,
          totalDu: sum.agingClient.totalDu,
        });
      }
      if ((t.type === 'Fournisseur' || t.type === 'Les deux') && sum.agingFournisseur.totalDu > 0) {
        rows.push({
          tiers: t,
          sens: 'Fournisseur (401)',
          compte: t.compteFournisseur || '401',
          nonEchu: sum.agingFournisseur.nonEchu,
          j0_30: sum.agingFournisseur.bucket0_30,
          j31_60: sum.agingFournisseur.bucket31_60,
          jPlus60: sum.agingFournisseur.bucketPlus60,
          totalDu: sum.agingFournisseur.totalDu,
        });
      }
    }
    return rows.sort((a, b) => b.totalDu - a.totalDu);
  }, [tiers, summaryByTiers]);

  // Détections live dans le formulaire Tiers
  const formOwnConflict = useMemo(() => {
    if (!showForm || !session) return null;
    return checkOwnCompanyConflict(session.entreprise, {
      nom: tNom,
      nomCommercial: tNomCommercial,
      ifu: tIfu,
      rccm: tRccm,
    });
  }, [showForm, session, tNom, tNomCommercial, tIfu, tRccm]);

  const formDuplicates = useMemo(() => {
    if (!showForm) return [];
    return findDuplicateTiers(tiers, {
      id: tId,
      nom: tNom,
      ifu: tIfu,
      rccm: tRccm,
      telephone: tTel,
    });
  }, [showForm, tiers, tId, tNom, tIfu, tRccm, tTel]);

  const blockingDuplicates = useMemo(
    () => formDuplicates.filter((d) => d.reasons.includes('ifu') || d.reasons.includes('rccm')),
    [formDuplicates]
  );

  const warningDuplicates = useMemo(
    () => formDuplicates.filter((d) => !d.reasons.includes('ifu') && !d.reasons.includes('rccm')),
    [formDuplicates]
  );

  const previewComptes = useMemo(() => {
    const existing = tId ? tiers.find((x) => x.id === tId) : undefined;
    const needClient = tType === 'Client' || tType === 'Les deux';
    const needFourn = tType === 'Fournisseur' || tType === 'Les deux';
    return {
      client: needClient ? existing?.compteClient || computeNextCompteSYSCOHADA('411', tiers, tId) : '',
      fournisseur: needFourn ? existing?.compteFournisseur || computeNextCompteSYSCOHADA('401', tiers, tId) : '',
    };
  }, [tiers, tId, tType]);

  const selected = useMemo(
    () => (selectedTiersId ? tiers.find((t) => t.id === selectedTiersId) || null : null),
    [tiers, selectedTiersId]
  );

  const selectedSummary = useMemo(
    () => (selected ? summaryByTiers.get(selected.id) || null : null),
    [selected, summaryByTiers]
  );

  const selectedFactures = useMemo(
    () => selectedSummary?.facturesAvecStatut || [],
    [selectedSummary]
  );

  const selectedEcritures = useMemo(
    () => (selected ? ecritures.filter((e) => e.tiersId === selected.id) : []),
    [selected, ecritures]
  );

  const selectedReleve = useMemo(() => {
    if (!selected) return [];
    const rawFactures = factures.filter((f) => f.tiersId === selected.id);
    return buildReleveCompteTiers(rawFactures, selectedEcritures);
  }, [selected, factures, selectedEcritures]);

  if (!session || access === 'none') {
    return (
      <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm">
        Vous n’avez pas accès aux Clients et Fournisseurs.
      </div>
    );
  }

  const openCreate = () => {
    if (!canWrite) return;
    setTId(undefined);
    setTType('Client');
    setTNom('');
    setTNomCommercial('');
    setTContact('');
    setTTel('');
    setTEmail('');
    setTAdresse('');
    setTVille('');
    setTRccm('');
    setTIfu('');
    setTConditions('comptant');
    setTStatut('Actif');
    setTNotes('');
    setFormError(null);
    setConfirmDuplicate(false);
    setShowForm(true);
  };

  const openEdit = (t: Tiers) => {
    if (!canWrite) return;
    setTId(t.id);
    setTType(t.type);
    setTNom(t.nom);
    setTNomCommercial(t.nomCommercial || '');
    setTContact(t.contactNom || '');
    setTTel(t.telephone || '');
    setTEmail(t.email || '');
    setTAdresse(t.adresse || '');
    setTVille(t.ville || '');
    setTRccm(t.rccm || '');
    setTIfu(t.ifu || '');
    setTConditions(t.conditionsPaiement || 'comptant');
    setTStatut(t.statut || 'Actif');
    setTNotes(t.notes || '');
    setFormError(null);
    setConfirmDuplicate(false);
    setShowForm(true);
  };

  const handlePhoneBlur = () => {
    const res = normalizePhoneTiers(tTel);
    if (res.valid && res.formatted) {
      setTTel(res.formatted);
    }
  };

  const handleSaveTiers = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    setFormError(null);

    const cleanNom = sanitizeFieldAgainstPlaceholder(tNom);
    if (cleanNom.length < 2) {
      setFormError('Veuillez saisir la raison sociale / le nom du tiers (au moins 2 caractères).');
      return;
    }

    if (formOwnConflict) {
      setFormError(formOwnConflict);
      return;
    }

    const phoneRes = normalizePhoneTiers(tTel);
    if (!phoneRes.valid) {
      setFormError(phoneRes.error || 'Numéro de téléphone invalide.');
      return;
    }

    if (!validateEmailTiers(tEmail)) {
      setFormError('Adresse e-mail invalide (exemple : contact@entreprise.cg).');
      return;
    }

    if (blockingDuplicates.length > 0) {
      setFormError(
        'Enregistrement bloqué : un autre tiers possède déjà ce même IFU/NIU ou ce même RCCM. Corrigez la fiche ou modifiez le tiers existant.'
      );
      return;
    }

    if (warningDuplicates.length > 0 && !confirmDuplicate) {
      setFormError(
        'Doublon potentiel détecté (voir l’alerte ci-dessous). Cochez la confirmation pour enregistrer malgré tout, ou modifiez la fiche existante.'
      );
      return;
    }

    setSaving(true);
    try {
      await saveTiers({
        entreprise: session.entreprise,
        actor: session.utilisateur,
        existingTiers: tiers,
        id: tId,
        type: tType,
        nom: cleanNom,
        nomCommercial: tNomCommercial,
        contactNom: tContact,
        telephone: phoneRes.formatted,
        email: tEmail,
        adresse: tAdresse,
        ville: tVille,
        rccm: tRccm,
        ifu: tIfu,
        conditionsPaiement: tConditions,
        statut: tStatut,
        notes: tNotes,
      });
      setShowForm(false);
      setInfoMsg(tId ? `Fiche de « ${cleanNom} » mise à jour.` : `Tiers « ${cleanNom} » créé.`);
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
    } finally {
      setSaving(false);
    }
  };

  const handleMigrateLegacy = async () => {
    if (!canWrite) return;
    setMigrating(true);
    setError(null);
    try {
      const updated = await migrateLegacyTiers({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
      });
      setInfoMsg(`${updated} fiche(s) tiers existante(s) mise(s) à jour aux normes SYSCOHADA sans perte de données.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la migration.');
    } finally {
      setMigrating(false);
    }
  };

  const handleArchiveConfirm = async () => {
    if (!canWrite || !confirmArchive) return;
    setError(null);
    try {
      await archiveOrRestoreTiers({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        tiers: confirmArchive.tiers,
        nextStatut: confirmArchive.nextStatut,
      });
      setInfoMsg(
        confirmArchive.nextStatut === 'Archivé'
          ? `« ${confirmArchive.tiers.nom} » a été archivé.`
          : `« ${confirmArchive.tiers.nom} » a été réactivé.`
      );
      setConfirmArchive(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de modifier le statut.');
    }
  };

  const handleDeleteTiers = async () => {
    if (!canWrite || !confirmDelete) return;
    setError(null);
    try {
      await deleteTiers({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        tiers: confirmDelete,
      });
      if (selectedTiersId === confirmDelete.id) setSelectedTiersId(null);
      setInfoMsg(`« ${confirmDelete.nom} » a été supprimé définitivement.`);
      setConfirmDelete(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Suppression impossible.');
      setConfirmDelete(null);
    }
  };

  const openNouvelleFacture = (target: Tiers) => {
    if (!canWrite) return;
    const allowedSens = getAllowedSensForTiers(target.type);
    const defaultSens = allowedSens[0];
    const today = getTodayISO();
    const nextNum = String(factures.length + 1).padStart(4, '0');
    const prefix = defaultSens === 'Client' ? 'FAC' : 'FFR';
    setFSens(defaultSens);
    setFNumero(`${prefix}-${today.slice(0, 4)}-${nextNum}`);
    setFDate(today);
    setFEcheance(computeDueDateISO(today, target.conditionsPaiement));
    setFLibelle('');
    setFMontantStr('');
    setFTauxTva(18);
    setFCompteImputation(
      defaultSens === 'Client' ? COMPTES_IMPUTATION_VENTE[0].numero : COMPTES_IMPUTATION_ACHAT[0].numero
    );
    setFNotes('');
    setFactureError(null);
    setShowFactureForm(true);
  };

  const handleSaveFacture = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || !selected) return;
    setFactureError(null);
    const montantCheck = validateMontantFCFA(fMontantStr);
    if (!montantCheck.valid) {
      setFactureError(montantCheck.error || 'Le montant doit être un entier supérieur ou égal à 1 FCFA');
      return;
    }
    setSavingFacture(true);
    try {
      const res = await saveFactureTiers({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        tiers: selected,
        sens: fSens,
        numeroFacture: fNumero,
        dateFacture: fDate,
        dateEcheance: fEcheance,
        libelle: fLibelle,
        montantTTC: montantCheck.value,
        tauxTva: fTauxTva,
        compteImputation: fCompteImputation,
        notes: fNotes,
      });
      setShowFactureForm(false);
      setFicheTab('factures');
      setInfoMsg(
        `Facture ${fNumero} enregistrée et comptabilisée en partie double (pièce ${res.numeroPieceCompta}).`
      );
      await loadData();
    } catch (err) {
      setFactureError(err instanceof Error ? err.message : 'Erreur lors de la création de facture.');
    } finally {
      setSavingFacture(false);
    }
  };

  const handleDeleteFacture = async (fac: FactureTiers) => {
    if (!canWrite) return;
    try {
      await deleteFactureTiers({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        facture: fac,
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Suppression facture impossible.');
    }
  };

  const openEnregistrerPaiement = (target: Tiers, preselectedFacture?: FactureTiers & { resteAPayer: number }) => {
    if (!canWrite) return;
    const allowedTypes = getAllowedEcritureTypesForTiers(target.type);
    const defaultType: TypeEcriture = preselectedFacture
      ? preselectedFacture.sens === 'Client'
        ? 'Entrée'
        : 'Sortie'
      : allowedTypes[0];

    const nextNum = String(ecritures.length + 1).padStart(4, '0');
    const today = getTodayISO();
    setPType(defaultType);
    setPDate(today);
    setPMode('Espèces');
    setPPiece(`PC-${today.slice(0, 4)}-${nextNum}`);
    setPFactureId(preselectedFacture?.id || '');
    setPMontantStr(
      preselectedFacture && preselectedFacture.resteAPayer > 0
        ? String(Math.round(preselectedFacture.resteAPayer))
        : ''
    );
    setPLibelle(
      preselectedFacture
        ? `${defaultType === 'Entrée' ? 'Encaissement' : 'Paiement'} facture ${preselectedFacture.numeroFacture}`
        : `${defaultType === 'Entrée' ? 'Encaissement client' : 'Règlement fournisseur'} — ${target.nom}`
    );
    setPaiementError(null);
    setShowPaiementForm(true);
  };

  const handleSavePaiement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || !selected) return;
    setPaiementError(null);
    try {
      assertEcritureTiersCoherence(pType, selected);
      const montantCheck = validateMontantFCFA(pMontantStr);
      if (!montantCheck.valid) {
        throw new Error(montantCheck.error || 'Le montant doit être un entier supérieur ou égal à 1 FCFA');
      }
      setSavingPaiement(true);
      const res = await saveEcriture({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        dateOperation: pDate,
        type: pType,
        categorie: pType === 'Entrée' ? 'Encaissement client' : 'Achats marchandises',
        modePaiement: pMode,
        numeroPiece: pPiece,
        libelle: pLibelle,
        montant: montantCheck.value,
        tiersId: selected.id,
        tiersNom: selected.nom,
        tiersObj: selected,
        factureId: pFactureId,
        sourceModule: 'tiers',
      });
      setShowPaiementForm(false);
      setInfoMsg(
        `${pType === 'Entrée' ? 'Encaissement' : 'Paiement'} ${pPiece} enregistré et comptabilisé en partie double (pièce ${res.numeroPieceCompta}).`
      );
      await loadData();
    } catch (err) {
      setPaiementError(err instanceof Error ? err.message : 'Opération impossible.');
    } finally {
      setSavingPaiement(false);
    }
  };

  const buildExportRows = () =>
    filtered.map((t) => ({
      tiers: t,
      summary: summaryByTiers.get(t.id) || computeTiersFinancialSummary(t.id, [], [], todayISO),
    }));

  const handleExportListExcel = () => {
    exportTiersListExcel(session.entreprise, buildExportRows(), FILTER_LABELS[filterTab]);
  };

  const handleExportListPdf = () => {
    const rows = buildExportRows().map(({ tiers: t, summary }) => {
      const isBoth = t.type === 'Les deux';
      const factureLabel = isBoth
        ? `C: ${formatFCFA(summary.factureClient)} / F: ${formatFCFA(summary.factureFournisseur)}`
        : formatFCFA(t.type === 'Client' ? summary.factureClient : summary.factureFournisseur);
      const regleLabel = isBoth
        ? `C: ${formatFCFA(summary.encaisseClient)} / F: ${formatFCFA(summary.payeFournisseur)}`
        : formatFCFA(t.type === 'Client' ? summary.encaisseClient : summary.payeFournisseur);
      const soldeLabel = isBoth
        ? `C: ${formatFCFA(summary.soldeClient)} / F: ${formatFCFA(summary.soldeFournisseur)}`
        : formatFCFA(t.type === 'Client' ? summary.soldeClient : summary.soldeFournisseur);

      return {
        nom: t.nomCommercial ? `${t.nom} (${t.nomCommercial})` : t.nom,
        type: t.type,
        comptes: [t.compteClient, t.compteFournisseur].filter(Boolean).join(' / '),
        ifuRccm: [t.ifu ? `IFU: ${t.ifu}` : '', t.rccm ? `RCCM: ${t.rccm}` : ''].filter(Boolean).join(' · '),
        telephone: t.telephone || '',
        factureLabel,
        regleLabel,
        soldeLabel,
        statutRetard:
          t.statut === 'Archivé'
            ? 'Archivé'
            : summary.enRetard
              ? `En retard (${summary.maxJoursRetard} j)`
              : 'Actif',
      };
    });
    generateTiersListPdf(session.entreprise, rows, FILTER_LABELS[filterTab]);
  };

  const renderSoldeColor = (val: number) => {
    if (val > 0) return 'text-red-600 dark:text-red-400';
    if (val === 0) return 'text-[#4f7d2b] dark:text-emerald-400';
    return 'text-[#c94705] dark:text-[#ff9254]';
  };

  const renderBalanceColumnsForTiers = (t: Tiers, summary: TiersFinancialSummary) => {
    if (t.type === 'Client') {
      return {
        facture: <span className="font-mono tabular-nums">{formatFCFA(summary.factureClient)}</span>,
        regle: (
          <div>
            <div className="font-mono tabular-nums text-[#4f7d2b] dark:text-emerald-400">
              {formatFCFA(summary.encaisseClient)}
            </div>
            <div className="text-[11px] text-slate-400">Encaissé</div>
          </div>
        ),
        solde: (
          <div>
            <div className={`font-mono tabular-nums font-bold ${renderSoldeColor(summary.soldeClient)}`}>
              {formatFCFA(summary.soldeClient)}
            </div>
            <div className="text-[11px] text-slate-400">Ce qu’il me doit</div>
          </div>
        ),
      };
    }

    if (t.type === 'Fournisseur') {
      return {
        facture: <span className="font-mono tabular-nums">{formatFCFA(summary.factureFournisseur)}</span>,
        regle: (
          <div>
            <div className="font-mono tabular-nums text-[#c94705] dark:text-[#ff9254]">
              {formatFCFA(summary.payeFournisseur)}
            </div>
            <div className="text-[11px] text-slate-400">Payé</div>
          </div>
        ),
        solde: (
          <div>
            <div className={`font-mono tabular-nums font-bold ${renderSoldeColor(summary.soldeFournisseur)}`}>
              {formatFCFA(summary.soldeFournisseur)}
            </div>
            <div className="text-[11px] text-slate-400">Ce que je lui dois</div>
          </div>
        ),
      };
    }

    // Les deux : deux soldes séparés
    return {
      facture: (
        <div className="space-y-0.5 font-mono tabular-nums text-xs">
          <div><span className="text-slate-400 font-sans">C :</span> {formatFCFA(summary.factureClient)}</div>
          <div><span className="text-slate-400 font-sans">F :</span> {formatFCFA(summary.factureFournisseur)}</div>
        </div>
      ),
      regle: (
        <div className="space-y-0.5 font-mono tabular-nums text-xs">
          <div className="text-[#4f7d2b] dark:text-emerald-400">
            <span className="text-slate-400 font-sans">Enc. :</span> {formatFCFA(summary.encaisseClient)}
          </div>
          <div className="text-[#c94705] dark:text-[#ff9254]">
            <span className="text-slate-400 font-sans">Payé :</span> {formatFCFA(summary.payeFournisseur)}
          </div>
        </div>
      ),
      solde: (
        <div className="space-y-0.5 font-mono tabular-nums text-xs font-bold">
          <div className={renderSoldeColor(summary.soldeClient)}>
            <span className="text-slate-400 font-sans font-normal">Dû par lui :</span> {formatFCFA(summary.soldeClient)}
          </div>
          <div className={renderSoldeColor(summary.soldeFournisseur)}>
            <span className="text-slate-400 font-sans font-normal">Dû à lui :</span> {formatFCFA(summary.soldeFournisseur)}
          </div>
        </div>
      ),
    };
  };

  return (
    <div className="space-y-6">
      {/* En-tête */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Clients &amp; Fournisseurs (SYSCOHADA)
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Gestion des tiers 411/401, factures, soldes, relances et balance âgée en FCFA.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowBalanceAgee(true)}
            className="min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Clock className="w-4 h-4 text-[#c2410c] dark:text-orange-400" />
            <span>Balance âgée</span>
          </button>
          <button
            type="button"
            onClick={handleExportListExcel}
            disabled={filtered.length === 0}
            className="min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#4f7d2b] dark:text-emerald-400" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={handleExportListPdf}
            disabled={filtered.length === 0}
            className="min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <FileText className="w-4 h-4 text-[#c94705] dark:text-[#ff9254]" />
            <span>PDF</span>
          </button>
          {canWrite && (
            <button
              type="button"
              onClick={openCreate}
              className={`min-h-[42px] px-4 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-2 ${BRAND_COLORS.primaryBtn}`}
            >
              <Plus className="w-4 h-4" />
              <span>Nouveau tiers</span>
            </button>
          )}
        </div>
      </div>

      {/* Synthèse KPI SYSCOHADA */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Créances clients (411)</p>
          <p className={`text-lg font-bold font-mono tabular-nums mt-1 ${renderSoldeColor(globalKpis.creancesClients)}`}>
            {formatFCFA(globalKpis.creancesClients)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Dettes fournisseurs (401)</p>
          <p className={`text-lg font-bold font-mono tabular-nums mt-1 ${renderSoldeColor(globalKpis.dettesFournisseurs)}`}>
            {formatFCFA(globalKpis.dettesFournisseurs)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Tiers en retard d’échéance</p>
          <p className={`text-lg font-bold font-mono tabular-nums mt-1 ${globalKpis.enRetardCount > 0 ? 'text-red-600 dark:text-red-400' : 'text-[#4f7d2b] dark:text-emerald-400'}`}>
            {globalKpis.enRetardCount}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Répertoire (Actifs / Archivés)</p>
          <p className={`text-lg font-bold font-mono tabular-nums mt-1 ${BRAND_COLORS.kpiValueText}`}>
            {globalKpis.actifsCount} / {globalKpis.archivesCount}
          </p>
        </div>
      </div>

      {/* Bannière de migration non-destructive si fiches historiques incomplètes */}
      {canWrite && legacyCount > 0 && (
        <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-sm text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-5 h-5 shrink-0 text-amber-600 mt-0.5" />
            <span>
              <strong>{legacyCount} fiche(s) historique(s)</strong> peuvent être mises à niveau avec les comptes SYSCOHADA (411/401), conditions de paiement et statut actif sans aucune perte de données.
            </span>
          </div>
          <button
            type="button"
            disabled={migrating}
            onClick={() => void handleMigrateLegacy()}
            className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-medium shrink-0 disabled:opacity-50"
          >
            {migrating ? 'Mise à niveau...' : 'Mettre à niveau SYSCOHADA'}
          </button>
        </div>
      )}

      {/* Filtres & Recherche */}
      <div className="flex flex-col lg:flex-row gap-3 justify-between">
        <div className="flex p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg self-start max-w-full overflow-x-auto gap-0.5">
          {(['ALL', 'Client', 'Fournisseur', 'AVEC_SOLDE', 'EN_RETARD', 'ARCHIVES'] as TiersFilterTab[]).map((tabKey) => (
            <button
              key={tabKey}
              type="button"
              onClick={() => setFilterTab(tabKey)}
              className={`min-h-[38px] px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                filterTab === tabKey
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tabKey === 'ALL' ? 'Tous' : tabKey === 'Client' ? 'Clients' : tabKey === 'Fournisseur' ? 'Fournisseurs' : tabKey === 'AVEC_SOLDE' ? 'Avec solde' : tabKey === 'EN_RETARD' ? 'En retard' : 'Archivés'}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Nom, contact, IFU, RCCM, tél..."
            className="w-full lg:w-72 min-h-[44px] pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm placeholder:text-slate-400"
          />
        </div>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-200 flex items-start justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-xs underline shrink-0">Fermer</button>
        </div>
      )}

      {infoMsg && (
        <div className="p-4 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-sm text-emerald-800 dark:text-emerald-200 flex items-start justify-between gap-3">
          <span>{infoMsg}</span>
          <button type="button" onClick={() => setInfoMsg(null)} className="text-xs underline shrink-0">Fermer</button>
        </div>
      )}

      {/* Tableau / Cartes responsive */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {/* Vue mobile */}
        <div className="lg:hidden divide-y divide-slate-100 dark:divide-slate-800">
          {loading ? (
            <div className="p-6 text-center text-sm text-slate-500">Chargement...</div>
          ) : filtered.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">
              Aucun tiers correspondant à ce filtre.
            </div>
          ) : (
            filtered.map((t) => {
              const summary = summaryByTiers.get(t.id) || computeTiersFinancialSummary(t.id, [], [], todayISO);
              const cols = renderBalanceColumnsForTiers(t, summary);
              const needsTaxAlert = (t.type === 'Client' || t.type === 'Les deux') && (!t.ifu || !t.rccm);
              return (
                <div key={t.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="font-semibold text-slate-900 dark:text-white truncate">{t.nom}</p>
                        {summary.enRetard && (
                          <span className="px-2 py-0.5 rounded bg-red-100 dark:bg-red-950/70 text-red-700 dark:text-red-300 text-[11px] font-semibold">
                            En retard
                          </span>
                        )}
                        {t.statut === 'Archivé' && (
                          <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-semibold">
                            Archivé
                          </span>
                        )}
                      </div>
                      {t.nomCommercial && (
                        <p className="text-xs text-slate-500">Nom commercial : {t.nomCommercial}</p>
                      )}
                      <p className="text-xs text-slate-500 mt-0.5">
                        {[t.contactNom, t.telephone, t.ville].filter(Boolean).join(' · ') || '—'}
                      </p>
                      <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                        {[t.compteClient, t.compteFournisseur].filter(Boolean).join(' / ')}
                        {t.ifu ? ` · IFU: ${t.ifu}` : ''}
                        {t.rccm ? ` · RCCM: ${t.rccm}` : ''}
                      </p>
                      {needsTaxAlert && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5">
                          IFU/RCCM incomplet (requis sur facture)
                        </p>
                      )}
                    </div>
                    <span className={`text-xs font-semibold shrink-0 ${TIERS_TYPE_COLOR[t.type]}`}>
                      {t.type}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800">
                      <p className="text-slate-400 mb-0.5">Facturé</p>
                      {cols.facture}
                    </div>
                    <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800">
                      <p className="text-slate-400 mb-0.5">{t.type === 'Fournisseur' ? 'Payé' : t.type === 'Client' ? 'Encaissé' : 'Réglé'}</p>
                      {cols.regle}
                    </div>
                    <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800">
                      <p className="text-slate-400 mb-0.5">Solde</p>
                      {cols.solde}
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTiersId(t.id);
                        setFicheTab('releve');
                      }}
                      className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Eye className="w-4 h-4" />
                      <span>Historique ({summary.operationsCount})</span>
                    </button>
                    {canWrite && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEdit(t)}
                          aria-label="Modifier"
                          className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        {summary.operationsCount > 0 || t.statut === 'Archivé' ? (
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmArchive({
                                tiers: t,
                                nextStatut: t.statut === 'Archivé' ? 'Actif' : 'Archivé',
                              })
                            }
                            aria-label={t.statut === 'Archivé' ? 'Réactiver' : 'Archiver'}
                            className="min-h-[40px] px-2.5 rounded-lg border border-amber-200 dark:border-amber-900/50 text-amber-700 dark:text-amber-400 text-xs font-medium inline-flex items-center gap-1"
                          >
                            {t.statut === 'Archivé' ? (
                              <>
                                <ArchiveRestore className="w-4 h-4" />
                                <span>Réactiver</span>
                              </>
                            ) : (
                              <>
                                <Archive className="w-4 h-4" />
                                <span>Archiver</span>
                              </>
                            )}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(t)}
                            aria-label="Supprimer"
                            className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 inline-flex items-center justify-center"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Vue bureau */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">Tiers &amp; Compte SYSCOHADA</th>
                <th className="py-3 px-4">Type &amp; Statut</th>
                <th className="py-3 px-4">Contact · IFU · RCCM</th>
                <th className="py-3 px-4 text-right">Total facturé</th>
                <th className="py-3 px-4 text-right">Encaissé / Payé</th>
                <th className="py-3 px-4 text-right">Solde</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    Chargement...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    Aucun tiers correspondant à ce filtre.
                  </td>
                </tr>
              ) : (
                filtered.map((t) => {
                  const summary = summaryByTiers.get(t.id) || computeTiersFinancialSummary(t.id, [], [], todayISO);
                  const cols = renderBalanceColumnsForTiers(t, summary);
                  const needsTaxAlert = (t.type === 'Client' || t.type === 'Les deux') && (!t.ifu || !t.rccm);
                  return (
                    <tr key={t.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 align-top">
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-900 dark:text-white">{t.nom}</span>
                          {summary.enRetard && (
                            <span className="px-2 py-0.5 rounded bg-red-100 dark:bg-red-950/70 text-red-700 dark:text-red-300 text-[11px] font-semibold">
                              En retard
                            </span>
                          )}
                        </div>
                        {t.nomCommercial && (
                          <div className="text-xs text-slate-500">{t.nomCommercial}</div>
                        )}
                        <div className="text-xs text-slate-500 mt-0.5">
                          {[t.telephone, t.ville].filter(Boolean).join(' · ') || '—'}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                          {[t.compteClient, t.compteFournisseur].filter(Boolean).join(' / ') || '—'}
                          {' · '}Cond. : {t.conditionsPaiement || 'comptant'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <div className={`font-semibold ${TIERS_TYPE_COLOR[t.type]}`}>{t.type}</div>
                        <div className={`mt-0.5 font-medium ${STATUT_TIERS_COLOR[t.statut || 'Actif']}`}>
                          {t.statut || 'Actif'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                        <div>{t.contactNom || '—'}</div>
                        <div className="font-mono text-[11px] text-slate-400 mt-0.5">
                          IFU : {t.ifu || '—'}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400">
                          RCCM : {t.rccm || '—'}
                        </div>
                        {needsTaxAlert && (
                          <div className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5">
                            IFU/RCCM requis sur facture
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">{cols.facture}</td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">{cols.regle}</td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">{cols.solde}</td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTiersId(t.id);
                              setFicheTab('releve');
                            }}
                            className="min-h-[38px] px-2.5 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 text-xs font-medium border border-slate-200 dark:border-slate-700"
                          >
                            <Eye className="w-4 h-4" />
                            <span>Historique ({summary.operationsCount})</span>
                          </button>
                          {canWrite && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEdit(t)}
                                title="Modifier"
                                className="min-h-[38px] min-w-[38px] px-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                              {summary.operationsCount > 0 || t.statut === 'Archivé' ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmArchive({
                                      tiers: t,
                                      nextStatut: t.statut === 'Archivé' ? 'Actif' : 'Archivé',
                                    })
                                  }
                                  title={t.statut === 'Archivé' ? 'Réactiver' : 'Archiver (tiers avec opérations)'}
                                  className="min-h-[38px] px-2.5 rounded-lg text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 inline-flex items-center gap-1 text-xs font-medium"
                                >
                                  {t.statut === 'Archivé' ? (
                                    <>
                                      <ArchiveRestore className="w-4 h-4" />
                                      <span>Réactiver</span>
                                    </>
                                  ) : (
                                    <>
                                      <Archive className="w-4 h-4" />
                                      <span>Archiver</span>
                                    </>
                                  )}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDelete(t)}
                                  title="Supprimer (aucune opération)"
                                  className="min-h-[38px] min-w-[38px] px-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center justify-center"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Fiche Tiers (Bouton Historique) */}
      {selected && selectedSummary && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-4xl max-h-[94dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
            {/* Header Fiche */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`text-xs font-semibold ${TIERS_TYPE_COLOR[selected.type]}`}>{selected.type}</span>
                  <span className="text-xs font-mono text-slate-500">
                    {[selected.compteClient, selected.compteFournisseur].filter(Boolean).join(' · ')}
                  </span>
                  <span className={`text-xs font-medium ${STATUT_TIERS_COLOR[selected.statut || 'Actif']}`}>
                    · {selected.statut || 'Actif'}
                  </span>
                  {selectedSummary.enRetard && (
                    <span className="px-2 py-0.5 rounded bg-red-100 dark:bg-red-950/70 text-red-700 dark:text-red-300 text-xs font-semibold">
                      En retard ({selectedSummary.maxJoursRetard} j)
                    </span>
                  )}
                </div>
                <h3 className="text-xl font-bold text-slate-900 dark:text-white">
                  {selected.nom}
                  {selected.nomCommercial ? ` — ${selected.nomCommercial}` : ''}
                </h3>
                <p className="text-xs text-slate-500">
                  {[
                    selected.contactNom ? `Contact : ${selected.contactNom}` : '',
                    selected.telephone,
                    selected.email,
                    [selected.adresse, selected.ville].filter(Boolean).join(', '),
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Aucune coordonnée renseignée'}
                </p>
                <p className="text-xs font-mono text-slate-400">
                  IFU/NIU : {selected.ifu || 'Non renseigné'} · RCCM : {selected.rccm || 'Non renseigné'} · Conditions : {selected.conditionsPaiement || 'comptant'}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0 self-end sm:self-start">
                <button
                  type="button"
                  onClick={() => exportReleveTiersExcel(session.entreprise, selected, selectedSummary, selectedReleve)}
                  className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <FileSpreadsheet className="w-4 h-4 text-[#4f7d2b]" />
                  <span>Relevé Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    generateReleveTiersPdf(
                      session.entreprise,
                      {
                        nom: selected.nom,
                        nomCommercial: selected.nomCommercial,
                        type: selected.type,
                        comptes: [selected.compteClient, selected.compteFournisseur].filter(Boolean).join(' / '),
                        ifu: selected.ifu,
                        rccm: selected.rccm,
                        telephone: selected.telephone,
                        email: selected.email,
                        adresse: selected.adresse,
                        ville: selected.ville,
                        conditionsPaiement: selected.conditionsPaiement,
                        factureClient: selectedSummary.factureClient,
                        encaisseClient: selectedSummary.encaisseClient,
                        soldeClient: selectedSummary.soldeClient,
                        factureFournisseur: selectedSummary.factureFournisseur,
                        payeFournisseur: selectedSummary.payeFournisseur,
                        soldeFournisseur: selectedSummary.soldeFournisseur,
                      },
                      selectedReleve
                    )
                  }
                  className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Download className="w-4 h-4 text-[#c94705]" />
                  <span>Relevé PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedTiersId(null)}
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Alerte fiscale si Client/Les deux sans IFU ou RCCM */}
            {(selected.type === 'Client' || selected.type === 'Les deux') && (!selected.ifu || !selected.rccm) && (
              <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                <span>
                  Attention : IFU/NIU ou RCCM manquant pour ce client professionnel (mentions obligatoires sur facture SYSCOHADA).
                </span>
              </div>
            )}

            {/* Soldes séparés Client / Fournisseur */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(selected.type === 'Client' || selected.type === 'Les deux') && (
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#4f7d2b] dark:text-emerald-400">
                      Compte Client ({selected.compteClient || '411'})
                    </span>
                    {selectedSummary.enRetardClient && (
                      <span className="text-[11px] font-semibold text-red-600 dark:text-red-400">Échéance dépassée</span>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <p className="text-slate-400">Total facturé</p>
                      <p className="font-mono font-semibold tabular-nums mt-0.5">{formatFCFA(selectedSummary.factureClient)}</p>
                    </div>
                    <div>
                      <p className="text-slate-400">Total encaissé</p>
                      <p className="font-mono font-semibold tabular-nums text-[#4f7d2b] dark:text-emerald-400 mt-0.5">{formatFCFA(selectedSummary.encaisseClient)}</p>
                    </div>
                    <div>
                      <p className="text-slate-400">Solde dû</p>
                      <p className={`font-mono font-bold tabular-nums mt-0.5 ${renderSoldeColor(selectedSummary.soldeClient)}`}>{formatFCFA(selectedSummary.soldeClient)}</p>
                    </div>
                  </div>
                </div>
              )}

              {(selected.type === 'Fournisseur' || selected.type === 'Les deux') && (
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#c94705] dark:text-[#ff9254]">
                      Compte Fournisseur ({selected.compteFournisseur || '401'})
                    </span>
                    {selectedSummary.enRetardFournisseur && (
                      <span className="text-[11px] font-semibold text-red-600 dark:text-red-400">Échéance dépassée</span>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <p className="text-slate-400">Total facturé</p>
                      <p className="font-mono font-semibold tabular-nums mt-0.5">{formatFCFA(selectedSummary.factureFournisseur)}</p>
                    </div>
                    <div>
                      <p className="text-slate-400">Total payé</p>
                      <p className="font-mono font-semibold tabular-nums text-[#c94705] dark:text-[#ff9254] mt-0.5">{formatFCFA(selectedSummary.payeFournisseur)}</p>
                    </div>
                    <div>
                      <p className="text-slate-400">Solde à payer</p>
                      <p className={`font-mono font-bold tabular-nums mt-0.5 ${renderSoldeColor(selectedSummary.soldeFournisseur)}`}>{formatFCFA(selectedSummary.soldeFournisseur)}</p>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Actions Fiche Tiers + Onglets */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
                <button
                  type="button"
                  onClick={() => setFicheTab('releve')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium ${ficheTab === 'releve' ? 'bg-white dark:bg-slate-900 shadow-xs text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-300'}`}
                >
                  Relevé de compte ({selectedReleve.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFicheTab('factures')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium ${ficheTab === 'factures' ? 'bg-white dark:bg-slate-900 shadow-xs text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-300'}`}
                >
                  Factures ({selectedFactures.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFicheTab('paiements')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium ${ficheTab === 'paiements' ? 'bg-white dark:bg-slate-900 shadow-xs text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-300'}`}
                >
                  Paiements ({selectedEcritures.length})
                </button>
              </div>

              {canWrite && selected.statut !== 'Archivé' && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => openNouvelleFacture(selected)}
                    className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 ${BRAND_COLORS.secondaryOutlineBtn}`}
                  >
                    <FilePlus2 className="w-4 h-4" />
                    <span>Nouvelle facture</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEnregistrerPaiement(selected)}
                    className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 ${BRAND_COLORS.primaryBtn}`}
                  >
                    <Wallet className="w-4 h-4" />
                    <span>Enregistrer un paiement</span>
                  </button>
                </div>
              )}
            </div>

            {/* Contenu Onglet Fiche Tiers */}
            {ficheTab === 'releve' && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                {selectedReleve.length === 0 ? (
                  <p className="text-sm text-slate-500 py-8 text-center">
                    Aucune facture ni règlement enregistré pour ce tiers.
                  </p>
                ) : (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-500">
                        <th className="py-2.5 px-3">Date</th>
                        <th className="py-2.5 px-3">Réf.</th>
                        <th className="py-2.5 px-3">Nature &amp; Libellé</th>
                        <th className="py-2.5 px-3 text-right">Débit</th>
                        <th className="py-2.5 px-3 text-right">Crédit</th>
                        <th className="py-2.5 px-3 text-right">Solde prog.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {selectedReleve.map((l) => (
                        <tr key={l.id}>
                          <td className="py-2.5 px-3 font-mono whitespace-nowrap">{formatDateFR(l.date)}</td>
                          <td className="py-2.5 px-3 font-mono whitespace-nowrap">{l.reference}</td>
                          <td className="py-2.5 px-3">
                            <span className="font-semibold">{l.typeLigne}</span>
                            <div className="text-slate-500">{l.libelle}</div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            {l.debit > 0 ? formatFCFA(l.debit) : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            {l.credit > 0 ? formatFCFA(l.credit) : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                            {formatFCFA(l.soldeProgressif)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {ficheTab === 'factures' && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
                {selectedFactures.length === 0 ? (
                  <p className="text-sm text-slate-500 py-8 text-center">
                    Aucune facture enregistrée.
                  </p>
                ) : (
                  selectedFactures.map((f) => (
                    <div key={f.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold text-slate-900 dark:text-white">{f.numeroFacture}</span>
                          <span className="text-slate-500">({f.sens})</span>
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                              f.statutPaiement === 'Payée'
                                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                : f.statutPaiement === 'En retard'
                                  ? 'bg-red-100 dark:bg-red-950/70 text-red-700 dark:text-red-300'
                                  : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {f.statutPaiement}
                            {f.joursRetard > 0 ? ` (${f.joursRetard} j)` : ''}
                          </span>
                        </div>
                        <p className="text-slate-700 dark:text-slate-300 font-medium">{f.libelle}</p>
                        <p className="text-slate-400">
                          Facture : {formatDateFR(f.dateFacture)} · Échéance : {formatDateFR(f.dateEcheance)} · Saisie par {f.creeParNom}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 self-end sm:self-center">
                        <div className="text-right font-mono tabular-nums">
                          <div className="font-semibold text-slate-900 dark:text-white">{formatFCFA(f.montantTTC)}</div>
                          {f.montantTVA && f.montantTVA > 0 ? (
                            <div className="text-[11px] text-slate-500">
                              HT {formatFCFA(f.montantHT || 0)} · TVA {f.tauxTva || 18}%
                            </div>
                          ) : null}
                          {f.resteAPayer > 0 && (
                            <div className="text-red-600 dark:text-red-400">Reste : {formatFCFA(f.resteAPayer)}</div>
                          )}
                        </div>
                        {canWrite && selected.statut !== 'Archivé' && f.resteAPayer > 0 && (
                          <button
                            type="button"
                            onClick={() => openEnregistrerPaiement(selected, f)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#e6590b] text-white text-[11px] font-medium"
                          >
                            Régler
                          </button>
                        )}
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteFacture(f)}
                            title="Supprimer cette facture"
                            className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {ficheTab === 'paiements' && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
                {selectedEcritures.length === 0 ? (
                  <p className="text-sm text-slate-500 py-8 text-center">
                    Aucun paiement ou encaissement lié à ce tiers.
                  </p>
                ) : (
                  selectedEcritures.map((op) => (
                    <div key={op.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm">
                      <div>
                        <p className="font-medium">{op.libelle}</p>
                        <p className="text-xs text-slate-500">
                          {formatDateFR(op.dateOperation)} · {op.numeroPiece} · {op.modePaiement} · {op.creeParNom}
                        </p>
                      </div>
                      <span
                        className={`font-mono tabular-nums font-semibold ${
                          op.type === 'Entrée'
                            ? 'text-[#4f7d2b] dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {op.type === 'Entrée' ? '+' : '-'}
                        {formatFCFA(op.montant)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Traçabilité d'audit sur la fiche */}
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="inline-flex items-center gap-1 font-medium text-slate-600 dark:text-slate-300">
                <History className="w-3.5 h-3.5" />
                Audit fiche :
              </span>
              <span>Créée le {formatDateTimeFR(selected.createdAt)}{selected.creeParNom ? ` par ${selected.creeParNom}` : ''}</span>
              <span>Modifiée le {formatDateTimeFR(selected.updatedAt)}{selected.modifieParNom ? ` par ${selected.modifieParNom}` : ''}</span>
              {selected.archiveParNom && (
                <span>Archivée le {formatDateFR(selected.archiveLe)} par {selected.archiveParNom}</span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Création / Modification Tiers */}
      {showForm && canWrite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-2xl max-h-[94dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-semibold">
                  {tId ? 'Modifier la fiche tiers' : 'Nouveau client / fournisseur'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Compte(s) SYSCOHADA attribué(s) automatiquement :{' '}
                  <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                    {[previewComptes.client, previewComptes.fournisseur].filter(Boolean).join(' / ')}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formOwnConflict && (
              <div role="alert" className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-200 font-medium">
                {formOwnConflict}
              </div>
            )}

            {blockingDuplicates.length > 0 && (
              <div role="alert" className="p-3 rounded-lg border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-xs text-red-900 dark:text-red-200 space-y-1.5">
                <div className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>Doublon bloquant détecté (IFU/NIU ou RCCM déjà attribué) :</span>
                </div>
                <ul className="list-disc pl-5 space-y-0.5">
                  {blockingDuplicates.map((d) => (
                    <li key={d.tiers.id}>
                      <strong>{d.tiers.nom}</strong> ({d.tiers.type} · {d.tiers.statut || 'Actif'}) — doublon sur :{' '}
                      {d.reasons
                        .map((r) => (r === 'ifu' ? 'IFU/NIU' : r === 'rccm' ? 'RCCM' : r === 'nom' ? 'Nom' : 'Téléphone'))
                        .join(', ')}
                    </li>
                  ))}
                </ul>
                <p className="text-[11px] font-medium">
                  L’enregistrement est bloqué jusqu’à correction de l’identifiant fiscal ou commercial.
                </p>
              </div>
            )}

            {warningDuplicates.length > 0 && (
              <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 space-y-2">
                <div className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Doublon potentiel détecté dans le répertoire :</span>
                </div>
                <ul className="list-disc pl-5 space-y-0.5">
                  {warningDuplicates.map((d) => (
                    <li key={d.tiers.id}>
                      <strong>{d.tiers.nom}</strong> ({d.tiers.type} · {d.tiers.statut || 'Actif'}) — correspondance sur :{' '}
                      {d.reasons
                        .map((r) => (r === 'nom' ? 'Nom' : r === 'ifu' ? 'IFU/NIU' : r === 'rccm' ? 'RCCM' : 'Téléphone'))
                        .join(', ')}
                    </li>
                  ))}
                </ul>
                <label className="flex items-center gap-2 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmDuplicate}
                    onChange={(e) => setConfirmDuplicate(e.target.checked)}
                    className={BRAND_COLORS.checkboxAccent}
                  />
                  <span>Confirmer qu’il s’agit bien d’un tiers distinct et autoriser l’enregistrement</span>
                </label>
              </div>
            )}

            {(tType === 'Client' || tType === 'Les deux') && (!tIfu.trim() || !tRccm.trim()) && (
              <div className="p-3 rounded-lg border border-sky-200 dark:border-sky-900/60 bg-sky-50 dark:bg-sky-950/30 text-xs text-sky-900 dark:text-sky-200">
                Rappel SYSCOHADA : l’IFU/NIU et le RCCM sont obligatoires sur les factures d’un client professionnel.
              </div>
            )}

            {formError && (
              <div role="alert" className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-200">
                {formError}
              </div>
            )}

            <form onSubmit={handleSaveTiers} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Type *</label>
                  <select
                    value={tType}
                    onChange={(e) => setTType(e.target.value as TypeTiers)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="Client">Client</option>
                    <option value="Fournisseur">Fournisseur</option>
                    <option value="Les deux">Les deux (Client &amp; Fournisseur)</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium">Statut</label>
                  <select
                    value={tStatut}
                    onChange={(e) => setTStatut(e.target.value as StatutTiers)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="Actif">Actif</option>
                    <option value="Archivé">Archivé</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium">Raison sociale / Nom *</label>
                  <input
                    type="text"
                    required
                    value={tNom}
                    onChange={(e) => setTNom(e.target.value)}
                    placeholder={TIERS_PLACEHOLDERS.nom}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm placeholder:text-slate-400"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium">Nom commercial</label>
                  <input
                    type="text"
                    value={tNomCommercial}
                    onChange={(e) => setTNomCommercial(e.target.value)}
                    placeholder={TIERS_PLACEHOLDERS.nomCommercial}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm placeholder:text-slate-400"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium">Interlocuteur</label>
                  <input
                    type="text"
                    value={tContact}
                    onChange={(e) => setTContact(e.target.value)}
                    placeholder={TIERS_PLACEHOLDERS.contactNom}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm placeholder:text-slate-400"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium">Téléphone (+242 par défaut)</label>
                  <input
                    type="tel"
                    value={tTel}
                    onChange={(e) => setTTel(e.target.value)}
                    onBlur={handlePhoneBlur}
                    placeholder={TIERS_PLACEHOLDERS.telephone}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono placeholder:text-slate-400"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium">E-mail</label>
                  <input
                    type="email"
                    value={tEmail}
                    onChange={(e) => setTEmail(e.target.value)}
                    placeholder={TIERS_PLACEHOLDERS.email}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm placeholder:text-slate-400"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium">Conditions de paiement *</label>
                  <select
                    value={tConditions}
                    onChange={(e) => setTConditions(e.target.value as ConditionsPaiementTiers)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {CONDITIONS_PAIEMENT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium">RCCM (champ distinct)</label>
                  <input
                    type="text"
                    value={tRccm}
                    onChange={(e) => setTRccm(e.target.value)}
                    placeholder={TIERS_PLACEHOLDERS.rccm}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono placeholder:text-slate-400"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium">IFU / NIU (champ distinct)</label>
                  <input
                    type="text"
                    value={tIfu}
                    onChange={(e) => setTIfu(e.target.value)}
                    placeholder={TIERS_PLACEHOLDERS.ifu}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono placeholder:text-slate-400"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium">Ville</label>
                  <input
                    type="text"
                    value={tVille}
                    onChange={(e) => setTVille(e.target.value)}
                    placeholder={TIERS_PLACEHOLDERS.ville}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm placeholder:text-slate-400"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium">Adresse</label>
                  <input
                    type="text"
                    value={tAdresse}
                    onChange={(e) => setTAdresse(e.target.value)}
                    placeholder={TIERS_PLACEHOLDERS.adresse}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm placeholder:text-slate-400"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium">Notes internes</label>
                <textarea
                  rows={2}
                  value={tNotes}
                  onChange={(e) => setTNotes(e.target.value)}
                  placeholder="Observations éventuelles sur les conditions ou livraisons..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm placeholder:text-slate-400"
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
                  disabled={saving || Boolean(formOwnConflict) || blockingDuplicates.length > 0}
                  className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50 ${BRAND_COLORS.primaryBtn}`}
                >
                  {saving ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Nouvelle Facture depuis Fiche Tiers */}
      {showFactureForm && selected && canWrite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-semibold">Nouvelle facture</h3>
                <p className="text-xs text-slate-500">{selected.nom}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowFactureForm(false)}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {factureError && (
              <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-200">
                {factureError}
              </div>
            )}

            <form onSubmit={handleSaveFacture} className="space-y-3">
              {selected.type === 'Les deux' && (
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Sens de la facture *</label>
                  <select
                    value={fSens}
                    onChange={(e) => {
                      const nextSens = e.target.value as SensFactureTiers;
                      setFSens(nextSens);
                      setFCompteImputation(
                        nextSens === 'Client'
                          ? COMPTES_IMPUTATION_VENTE[0].numero
                          : COMPTES_IMPUTATION_ACHAT[0].numero
                      );
                    }}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="Client">Facture Client (vente / créance 411)</option>
                    <option value="Fournisseur">Facture Fournisseur (achat / dette 401)</option>
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">N° de facture *</label>
                  <input
                    type="text"
                    required
                    value={fNumero}
                    onChange={(e) => setFNumero(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Montant TTC (FCFA) *</label>
                  <MontantFcfaInput
                    value={fMontantStr}
                    onChange={setFMontantStr}
                    placeholder="Ex. 500000"
                    className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Date facture *</label>
                  <input
                    type="date"
                    required
                    value={fDate}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      setFDate(nextDate);
                      setFEcheance(computeDueDateISO(nextDate, selected.conditionsPaiement));
                    }}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Date d’échéance *</label>
                  <input
                    type="date"
                    required
                    value={fEcheance}
                    onChange={(e) => setFEcheance(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">
                    Compte SYSCOHADA ({fSens === 'Client' ? 'Produit 70x' : 'Charge 60x-65x'})
                  </label>
                  <CompteAutocompleteInput
                    value={fCompteImputation}
                    onChange={(nextVal) => setFCompteImputation(nextVal)}
                    options={(fSens === 'Client' ? COMPTES_IMPUTATION_VENTE : COMPTES_IMPUTATION_ACHAT).map((c) => ({
                      numero: c.numero,
                      intitule: c.intitule,
                    }))}
                    placeholder={fSens === 'Client' ? 'Ex. 706 ou libellé...' : 'Ex. 601 ou libellé...'}
                    ariaLabel="Compte d’imputation facture SYSCOHADA"
                    inputClassName="min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">TVA applicable</label>
                  <select
                    value={fTauxTva}
                    onChange={(e) => setFTauxTva(Number(e.target.value))}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value={18}>18 % (TVA Congo-Brazzaville)</option>
                    <option value={0}>0 % (Exonéré / Hors TVA)</option>
                  </select>
                </div>
              </div>

              {(() => {
                const check = validateMontantFCFA(fMontantStr);
                if (!check.valid) return null;
                const tva = resolveTvaFromTTC(check.value, fTauxTva);
                return (
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Montant HT :</span>
                      <span className="font-mono font-semibold">{formatFCFA(tva.montantHT)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">TVA ({tva.tauxTva} %) :</span>
                      <span className="font-mono font-semibold">{formatFCFA(tva.montantTVA)}</span>
                    </div>
                    <div className="flex justify-between pt-1 border-t border-slate-200 dark:border-slate-800">
                      <span className="font-semibold">Total TTC :</span>
                      <span className="font-mono font-bold text-[#c94705] dark:text-[#ff9254]">{formatFCFA(tva.montantTTC)}</span>
                    </div>
                    <p className="text-[11px] text-slate-400 pt-0.5">
                      Écriture auto ({fSens === 'Client' ? 'Journal VTE' : 'Journal ACH'}) :{' '}
                      {fSens === 'Client'
                        ? `Débit ${selected.compteClient || '411'} / Crédit ${fCompteImputation}${tva.montantTVA > 0 ? ' + TVA 443' : ''}`
                        : `Débit ${fCompteImputation}${tva.montantTVA > 0 ? ' + TVA 445' : ''} / Crédit ${selected.compteFournisseur || '401'}`}
                    </p>
                  </div>
                );
              })()}

              <div className="space-y-1">
                <label className="block text-xs font-medium">Libellé / Objet *</label>
                <input
                  type="text"
                  required
                  value={fLibelle}
                  onChange={(e) => setFLibelle(e.target.value)}
                  placeholder="Ex. Prestation de maintenance mensuelle"
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm placeholder:text-slate-400"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowFactureForm(false)}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingFacture}
                  className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium ${BRAND_COLORS.primaryBtn}`}
                >
                  {savingFacture ? 'Enregistrement...' : 'Enregistrer facture'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Enregistrer un Paiement / Encaissement depuis Fiche Tiers */}
      {showPaiementForm && selected && canWrite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-semibold">
                  {pType === 'Entrée' ? 'Enregistrer un encaissement' : 'Enregistrer un paiement'}
                </h3>
                <p className="text-xs text-slate-500">{selected.nom} ({selected.type})</p>
              </div>
              <button
                type="button"
                onClick={() => setShowPaiementForm(false)}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {paiementError && (
              <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-200">
                {paiementError}
              </div>
            )}

            <form onSubmit={handleSavePaiement} className="space-y-3">
              {selected.type === 'Les deux' ? (
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Nature de l’opération *</label>
                  <select
                    value={pType}
                    onChange={(e) => setPType(e.target.value as TypeEcriture)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="Entrée">Encaissement Client (Entrée caisse / 411)</option>
                    <option value="Sortie">Paiement Fournisseur (Sortie caisse / 401)</option>
                  </select>
                </div>
              ) : (
                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
                  {selected.type === 'Client'
                    ? 'Tiers Client : seul l’encaissement (Entrée) est autorisé.'
                    : 'Tiers Fournisseur : seul le paiement (Sortie) est autorisé.'}
                </div>
              )}

              {selectedFactures.filter((f) => f.resteAPayer > 0 && f.sens === (pType === 'Entrée' ? 'Client' : 'Fournisseur')).length > 0 && (
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Facture imputée (optionnel)</label>
                  <select
                    value={pFactureId}
                    onChange={(e) => {
                      const fid = e.target.value;
                      setPFactureId(fid);
                      const fac = selectedFactures.find((f) => f.id === fid);
                      if (fac) {
                        setPMontantStr(fac.resteAPayer > 0 ? String(Math.round(fac.resteAPayer)) : '');
                        setPLibelle(`${pType === 'Entrée' ? 'Encaissement' : 'Paiement'} facture ${fac.numeroFacture}`);
                      }
                    }}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="">— Imputation automatique FIFO —</option>
                    {selectedFactures
                      .filter((f) => f.resteAPayer > 0 && f.sens === (pType === 'Entrée' ? 'Client' : 'Fournisseur'))
                      .map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.numeroFacture} · Reste : {formatFCFA(f.resteAPayer)}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Date *</label>
                  <input
                    type="date"
                    required
                    value={pDate}
                    onChange={(e) => setPDate(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Mode de règlement *</label>
                  <select
                    value={pMode}
                    onChange={(e) => setPMode(e.target.value as ModePaiement)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {MODES_PAIEMENT.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">N° de pièce *</label>
                  <input
                    type="text"
                    required
                    value={pPiece}
                    onChange={(e) => setPPiece(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Montant (FCFA) *</label>
                  <MontantFcfaInput
                    value={pMontantStr}
                    onChange={setPMontantStr}
                    placeholder="Ex. 250000"
                    className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                  {pType === 'Sortie' && (() => {
                    const info = getDisponibleForMode(ecritures, pMode);
                    const parsed = validateMontantFCFA(pMontantStr);
                    const over = parsed.valid && parsed.value > info.disponible;
                    return (
                      <p
                        className={`text-[11px] font-medium ${
                          over || info.disponible <= 0
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {over
                          ? formatInsufficientBalanceError(info.disponible)
                          : `Disponible (${info.compteNumero}) : ${formatFCFA(info.disponible)}`}
                      </p>
                    );
                  })()}
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium">Libellé *</label>
                <input
                  type="text"
                  required
                  value={pLibelle}
                  onChange={(e) => setPLibelle(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPaiementForm(false)}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingPaiement}
                  className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium ${BRAND_COLORS.primaryBtn}`}
                >
                  {savingPaiement ? 'Enregistrement...' : 'Valider en caisse'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Balance Âgée (0-30 j, 31-60 j, +60 j) */}
      {showBalanceAgee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-4xl max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold">Balance âgée SYSCOHADA</h3>
                <p className="text-xs text-slate-500">
                  Ventilation des factures non soldées au {formatDateFR(todayISO)} par ancienneté d’échéance.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={balanceAgeeRows.length === 0}
                  onClick={() => exportBalanceAgeeExcel(session.entreprise, balanceAgeeRows, todayISO)}
                  className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <FileSpreadsheet className="w-4 h-4 text-[#4f7d2b]" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  disabled={balanceAgeeRows.length === 0}
                  onClick={() =>
                    generateBalanceAgeePdf(
                      session.entreprise,
                      balanceAgeeRows.map((r) => ({
                        nom: r.tiers.nom,
                        sens: r.sens,
                        compte: r.compte,
                        nonEchu: r.nonEchu,
                        j0_30: r.j0_30,
                        j31_60: r.j31_60,
                        jPlus60: r.jPlus60,
                        totalDu: r.totalDu,
                      })),
                      todayISO
                    )
                  }
                  className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <FileText className="w-4 h-4 text-[#c94705]" />
                  <span>PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowBalanceAgee(false)}
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {balanceAgeeRows.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">
                Aucune créance ou dette non soldée à analyser dans la balance âgée.
              </p>
            ) : (
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-500">
                      <th className="py-2.5 px-3">Tiers</th>
                      <th className="py-2.5 px-3">Sens / Compte</th>
                      <th className="py-2.5 px-3 text-right">Non échu</th>
                      <th className="py-2.5 px-3 text-right">0 - 30 j</th>
                      <th className="py-2.5 px-3 text-right">31 - 60 j</th>
                      <th className="py-2.5 px-3 text-right">+60 j</th>
                      <th className="py-2.5 px-3 text-right">Total dû</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {balanceAgeeRows.map((r) => (
                      <tr key={`${r.tiers.id}-${r.sens}`}>
                        <td className="py-2.5 px-3 font-medium">{r.tiers.nom}</td>
                        <td className="py-2.5 px-3">
                          <span className={r.sens.startsWith('Client') ? 'text-[#4f7d2b] font-semibold' : 'text-[#c94705] font-semibold'}>
                            {r.sens}
                          </span>
                          <span className="font-mono text-slate-400 ml-1">({r.compte})</span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatFCFA(r.nonEchu)}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">{formatFCFA(r.j0_30)}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-orange-700 dark:text-orange-400">{formatFCFA(r.j31_60)}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-red-600 dark:text-red-400 font-semibold">{formatFCFA(r.jPlus60)}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold">{formatFCFA(r.totalDu)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Confirmation Archivage / Réactivation */}
      {confirmArchive && canWrite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <h3 className="text-lg font-semibold">
              {confirmArchive.nextStatut === 'Archivé' ? 'Archiver ce tiers ?' : 'Réactiver ce tiers ?'}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {confirmArchive.nextStatut === 'Archivé'
                ? `« ${confirmArchive.tiers.nom} » possède des opérations comptables : la suppression définitive est bloquée pour préserver l’historique. Il sera masqué des listes actives mais consultable via le filtre « Archivés ».`
                : `« ${confirmArchive.tiers.nom} » redeviendra visible dans les listes actives et sélectionnable pour de nouvelles opérations.`}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmArchive(null)}
                className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => void handleArchiveConfirm()}
                className={`min-h-[44px] px-4 py-2 rounded-lg text-sm font-medium ${BRAND_COLORS.primaryBtn}`}
              >
                {confirmArchive.nextStatut === 'Archivé' ? 'Archiver' : 'Réactiver'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Suppression (uniquement si 0 opération) */}
      {confirmDelete && canWrite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
            <h3 className="text-lg font-semibold">Supprimer définitivement ce tiers ?</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {confirmDelete.nom} ({confirmDelete.type}) — Aucune facture ni écriture comptable n’est liée à ce tiers. Cette action est irréversible et sera tracée dans le journal d’audit.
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
                onClick={() => void handleDeleteTiers()}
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
