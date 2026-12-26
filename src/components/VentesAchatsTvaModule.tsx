import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  BellRing,
  CheckCircle2,
  Database,
  Download,
  Eye,
  FileCheck2,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Info,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BRAND_COLORS } from '../lib/colorCodes';
import { validateMontantFCFA } from '../lib/fcfa';
import {
  COMPTES_IMPUTATION_ACHAT,
  COMPTES_IMPUTATION_VENTE,
  getRegimeTvaLabel,
} from '../lib/syscohadaPlanComptable';
import { computeDueDateISO, computeTiersFinancialSummary } from '../lib/syscohadaUtils';
import { CompteAutocompleteInput } from './CompteAutocompleteInput';
import { MontantFcfaInput } from './MontantFcfaInput';
import { listEcrituresPartieDouble } from '../services/comptabiliteService';
import {
  BalanceAgeeExportRow,
  exportBalanceAgeeExcel,
  exportDeclarationTvaExcel,
  exportDocumentsCommerciauxExcel,
} from '../services/excelService';
import { listEcritures, listFacturesTiers, listTiers } from '../services/financeService';
import {
  generateBalanceAgeePdf,
  generateDeclarationTvaPdf,
  generateDocumentCommercialPdf,
  generateRelanceClientPdf,
} from '../services/pdfService';
import {
  comptabiliserLiquidationTvaMensuelle,
  computeDeclarationTvaMensuelle,
  computeDocumentCommercialTotals,
  deleteDraftDocumentCommercial,
  enregistrerRelanceClient,
  isAccountingCommercialType,
  isVenteType,
  LABEL_BY_DOC_TYPE,
  LigneCommercialeDraftInput,
  listDocumentsCommerciaux,
  listRelancesClients,
  migrerFacturesTiersVersModule3,
  saveDocumentCommercial,
  seedDemoVentesAchatsTVA,
  validateExistingDraftCommercial,
} from '../services/ventesAchatsService';
import {
  ConditionsPaiementTiers,
  DocumentCommercial,
  EcritureComptable,
  EcriturePartieDouble,
  FactureTiers,
  formatDateFR,
  formatFCFA,
  getTodayISO,
  RegimeTvaLigne,
  RelanceClient,
  ROLE_PERMISSIONS,
  Tiers,
  TypeDocumentCommercial,
} from '../types';

type TabId = 'ventes' | 'achats' | 'tva' | 'echeancier';
type VenteFilter = 'TOUS' | 'DEVIS' | 'FACTURE_VENTE' | 'AVOIR_VENTE' | 'BROUILLON';
type AchatFilter = 'TOUS' | 'BON_COMMANDE' | 'FACTURE_ACHAT' | 'AVOIR_ACHAT' | 'BROUILLON';

interface LigneFormRow {
  key: string;
  designation: string;
  quantiteStr: string;
  unite: string;
  prixUnitaireHTStr: string;
  remisePctStr: string;
  regimeTva: '' | RegimeTvaLigne;
  compteImputation: string;
}

function createEmptyLigneRow(idx: number): LigneFormRow {
  return {
    key: `ln_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    designation: '',
    quantiteStr: '',
    unite: '',
    prixUnitaireHTStr: '',
    remisePctStr: '',
    regimeTva: '',
    compteImputation: '',
  };
}

function getStatutBadgeClass(statut: DocumentCommercial['statut']): string {
  switch (statut) {
    case 'Validé':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/20 dark:text-emerald-300 dark:border-emerald-800/40';
    case 'Converti':
      return 'bg-orange-50 text-[#c94705] border-orange-200 dark:bg-orange-900/20 dark:text-[#ff9254] dark:border-orange-800/40';
    case 'Annulé par avoir':
      return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-900/20 dark:text-amber-300 dark:border-amber-800/40';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  }
}

export function VentesAchatsTvaModule() {
  const { session } = useAuth();
  const [activeTab, setActiveTab] = useState<TabId>('ventes');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  const [documents, setDocuments] = useState<DocumentCommercial[]>([]);
  const [relances, setRelances] = useState<RelanceClient[]>([]);
  const [tiersList, setTiersList] = useState<Tiers[]>([]);
  const [facturesTiers, setFacturesTiers] = useState<FactureTiers[]>([]);
  const [ecrituresTresorerie, setEcrituresTresorerie] = useState<EcritureComptable[]>([]);
  const [ecrituresCompta, setEcrituresCompta] = useState<EcriturePartieDouble[]>([]);

  // Filtres Ventes & Achats
  const [venteFilter, setVenteFilter] = useState<VenteFilter>('TOUS');
  const [achatFilter, setAchatFilter] = useState<AchatFilter>('TOUS');
  const [search, setSearch] = useState('');

  // Période TVA
  const todayISO = getTodayISO();
  const [tvaMois, setTvaMois] = useState(() => todayISO.slice(0, 7));

  // Aperçu document
  const [previewDoc, setPreviewDoc] = useState<DocumentCommercial | null>(null);

  // Formulaire création / conversion / avoir (AUCUNE valeur par défaut sur les montants)
  const [showForm, setShowForm] = useState(false);
  const [editingDraft, setEditingDraft] = useState<DocumentCommercial | null>(null);
  const [docOrigine, setDocOrigine] = useState<DocumentCommercial | null>(null);
  const [formType, setFormType] = useState<TypeDocumentCommercial>('FACTURE_VENTE');
  const [formTiersId, setFormTiersId] = useState('');
  const [formDateEmission, setFormDateEmission] = useState(todayISO);
  const [formConditions, setFormConditions] = useState<ConditionsPaiementTiers>('comptant');
  const [formDateEcheance, setFormDateEcheance] = useState(todayISO);
  const [formObjet, setFormObjet] = useState('');
  const [formRefFourn, setFormRefFourn] = useState('');
  const [formRetenuePctStr, setFormRetenuePctStr] = useState('');
  const [formRetenueNature, setFormRetenueNature] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formLignes, setFormLignes] = useState<LigneFormRow[]>([createEmptyLigneRow(0)]);
  const [formError, setFormError] = useState<string | null>(null);
  const [savingForm, setSavingForm] = useState(false);

  // Modal Relance client
  const [relanceTarget, setRelanceTarget] = useState<{
    doc: DocumentCommercial;
    resteDu: number;
    joursRetard: number;
    tiers?: Tiers;
  } | null>(null);
  const [relanceCanal, setRelanceCanal] = useState<RelanceClient['canal']>('E-mail');
  const [relanceMessage, setRelanceMessage] = useState('');
  const [relanceWithPdf, setRelanceWithPdf] = useState(true);
  const [savingRelance, setSavingRelance] = useState(false);

  // Modal Liquidation TVA
  const [showLiquidationModal, setShowLiquidationModal] = useState(false);
  const [dateLiquidation, setDateLiquidation] = useState(todayISO);

  const access = session ? ROLE_PERMISSIONS[session.utilisateur.role].ventes_achats : 'none';
  const canFullWrite = access === 'write';
  const canPrepareDrafts = access === 'write' || access === 'prepare';
  const canViewCompta = session ? ROLE_PERMISSIONS[session.utilisateur.role].comptabilite !== 'none' : false;

  const loadData = useCallback(async () => {
    if (!session || access === 'none') return;
    setLoading(true);
    setError(null);
    try {
      const entId = session.entreprise.id;
      const [docs, rels, tiers, facs, ecrTres, ecrCpt] = await Promise.all([
        listDocumentsCommerciaux(entId),
        listRelancesClients(entId),
        listTiers(entId),
        listFacturesTiers(entId),
        listEcritures(entId),
        canViewCompta
          ? listEcrituresPartieDouble(entId)
          : Promise.resolve([] as EcriturePartieDouble[]),
      ]);
      setDocuments(docs);
      setRelances(rels);
      setTiersList(tiers);
      setFacturesTiers(facs);
      setEcrituresTresorerie(ecrTres);
      setEcrituresCompta(ecrCpt);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors du chargement des documents commerciaux.');
    } finally {
      setLoading(false);
    }
  }, [session, access, canViewCompta]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const tiersById = useMemo(() => {
    const m = new Map<string, Tiers>();
    tiersList.forEach((t) => m.set(t.id, t));
    return m;
  }, [tiersList]);

  const missingLegalMentions = useMemo(() => {
    if (!session) return [];
    const e = session.entreprise;
    const missing: string[] = [];
    if (!e.rccm?.trim()) missing.push('RCCM');
    if (!e.ifu?.trim()) missing.push('IFU/NIU');
    if (!e.capitalSocial?.trim()) missing.push('Capital social');
    if (!e.ribIban?.trim()) missing.push('RIB / IBAN');
    return missing;
  }, [session]);

  const legacyFacturesCount = useMemo(() => {
    const linked = new Set(documents.map((d) => d.factureTiersId).filter(Boolean));
    return facturesTiers.filter((f) => !f.documentCommercialId && !linked.has(f.id)).length;
  }, [facturesTiers, documents]);

  const hasDemoM3 = useMemo(
    () => documents.some((d) => (d.notes || '').includes('[DEMO-M3]')),
    [documents]
  );

  const ventesDocs = useMemo(() => {
    return documents.filter((d) => {
      if (d.flux !== 'Vente') return false;
      if (venteFilter === 'BROUILLON' && d.statut !== 'Brouillon') return false;
      if (venteFilter !== 'TOUS' && venteFilter !== 'BROUILLON' && d.type !== venteFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase().trim();
      return (
        d.numero.toLowerCase().includes(q) ||
        d.tiersNom.toLowerCase().includes(q) ||
        d.objet.toLowerCase().includes(q) ||
        (d.ecritureComptaPiece || '').toLowerCase().includes(q)
      );
    });
  }, [documents, venteFilter, search]);

  const achatsDocs = useMemo(() => {
    return documents.filter((d) => {
      if (d.flux !== 'Achat') return false;
      if (achatFilter === 'BROUILLON' && d.statut !== 'Brouillon') return false;
      if (achatFilter !== 'TOUS' && achatFilter !== 'BROUILLON' && d.type !== achatFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase().trim();
      return (
        d.numero.toLowerCase().includes(q) ||
        d.tiersNom.toLowerCase().includes(q) ||
        d.objet.toLowerCase().includes(q) ||
        (d.referenceFournisseur || '').toLowerCase().includes(q)
      );
    });
  }, [documents, achatFilter, search]);

  const tvaSummary = useMemo(
    () =>
      computeDeclarationTvaMensuelle({
        mois: tvaMois,
        documents,
        ecrituresCompta,
      }),
    [tvaMois, documents, ecrituresCompta]
  );

  // Résumés financiers par tiers (alignés à 100 % sur Module 1)
  const summaryByTiers = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeTiersFinancialSummary>>();
    for (const t of tiersList) {
      map.set(t.id, computeTiersFinancialSummary(t.id, facturesTiers, ecrituresTresorerie, todayISO));
    }
    return map;
  }, [tiersList, facturesTiers, ecrituresTresorerie, todayISO]);

  // Échéancier unifié (factures clients & fournisseurs avec reste à payer > 0)
  const echeancierRows = useMemo(() => {
    const docByFacId = new Map<string, DocumentCommercial>();
    documents.forEach((d) => {
      if (d.factureTiersId) docByFacId.set(d.factureTiersId, d);
    });

    const rows: Array<{
      facId: string;
      numero: string;
      sens: 'Client' | 'Fournisseur';
      tiers: Tiers | undefined;
      tiersNom: string;
      dateEmission: string;
      dateEcheance: string;
      montantNet: number;
      montantRegle: number;
      resteAPayer: number;
      joursRetard: number;
      statutPaiement: string;
      docCommercial?: DocumentCommercial;
    }> = [];

    for (const t of tiersList) {
      const sum = summaryByTiers.get(t.id);
      if (!sum) continue;
      for (const f of sum.facturesAvecStatut) {
        if (f.resteAPayer <= 0) continue;
        rows.push({
          facId: f.id,
          numero: f.numeroFacture,
          sens: f.sens,
          tiers: t,
          tiersNom: t.nom,
          dateEmission: f.dateFacture,
          dateEcheance: f.dateEcheance,
          montantNet: f.montantTTC,
          montantRegle: f.montantRegle,
          resteAPayer: f.resteAPayer,
          joursRetard: f.joursRetard,
          statutPaiement: f.statutPaiement,
          docCommercial: docByFacId.get(f.id),
        });
      }
    }

    return rows.sort((a, b) => b.joursRetard - a.joursRetard || a.dateEcheance.localeCompare(b.dateEcheance));
  }, [tiersList, summaryByTiers, documents]);

  const balanceAgeeRows: BalanceAgeeExportRow[] = useMemo(() => {
    const rows: BalanceAgeeExportRow[] = [];
    for (const t of tiersList) {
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
  }, [tiersList, summaryByTiers]);

  // KPIs globaux du module
  const kpis = useMemo(() => {
    let caVentesHT = 0;
    let achatsHT = 0;
    let devisEnCours = 0;
    let enRetardClients = 0;
    for (const d of documents) {
      if (d.statut === 'Brouillon') continue;
      if (d.type === 'FACTURE_VENTE') caVentesHT += d.totalHT;
      if (d.type === 'AVOIR_VENTE') caVentesHT -= d.totalHT;
      if (d.type === 'FACTURE_ACHAT') achatsHT += d.totalHT;
      if (d.type === 'AVOIR_ACHAT') achatsHT -= d.totalHT;
      if (d.type === 'DEVIS' && d.statut === 'Validé') devisEnCours += 1;
    }
    for (const r of echeancierRows) {
      if (r.sens === 'Client' && r.joursRetard > 0) enRetardClients += r.resteAPayer;
    }
    return { caVentesHT, achatsHT, devisEnCours, enRetardClients };
  }, [documents, echeancierRows]);

  // Options de tiers filtrées dans le formulaire selon Vente vs Achat
  const eligibleTiersForForm = useMemo(() => {
    const vente = isVenteType(formType);
    return tiersList.filter((t) => {
      if (t.statut === 'Archivé') return false;
      if (vente) return t.type === 'Client' || t.type === 'Les deux';
      return t.type === 'Fournisseur' || t.type === 'Les deux';
    });
  }, [tiersList, formType]);

  const imputationOptionsForForm = useMemo(
    () => (isVenteType(formType) ? COMPTES_IMPUTATION_VENTE : COMPTES_IMPUTATION_ACHAT),
    [formType]
  );

  // Prévisualisation des totaux dans le formulaire (seulement si les montants saisis sont valides)
  const liveFormTotals = useMemo(() => {
    try {
      const validLignes: LigneCommercialeDraftInput[] = [];
      for (const row of formLignes) {
        const q = Number(row.quantiteStr);
        const puRes = validateMontantFCFA(row.prixUnitaireHTStr);
        if (!row.designation.trim() || !Number.isFinite(q) || q <= 0 || !puRes.valid) {
          continue;
        }
        if (!row.regimeTva || !row.compteImputation) continue;
        validLignes.push({
          designation: row.designation.trim(),
          quantite: q,
          unite: row.unite,
          prixUnitaireHT: puRes.value,
          remisePct: row.remisePctStr ? Number(row.remisePctStr) : 0,
          regimeTva: row.regimeTva,
          compteImputation: row.compteImputation,
        });
      }
      if (validLignes.length === 0) return null;
      return computeDocumentCommercialTotals({
        lignes: validLignes,
        retenueSourcePct: formRetenuePctStr ? Number(formRetenuePctStr) : 0,
      });
    } catch {
      return null;
    }
  }, [formLignes, formRetenuePctStr]);

  // Ouverture formulaire vierge (AUCUNE valeur par défaut sur montants/quantités/taux)
  const openCreateForm = (type: TypeDocumentCommercial) => {
    setEditingDraft(null);
    setDocOrigine(null);
    setFormType(type);
    setFormTiersId('');
    const today = getTodayISO();
    const defCond = (session?.entreprise.conditionsPaiementDefaut as ConditionsPaiementTiers) || 'comptant';
    setFormDateEmission(today);
    setFormConditions(defCond);
    setFormDateEcheance(computeDueDateISO(today, defCond));
    setFormObjet('');
    setFormRefFourn('');
    setFormRetenuePctStr('');
    setFormRetenueNature('');
    setFormNotes('');
    setFormLignes([createEmptyLigneRow(0)]);
    setFormError(null);
    setShowForm(true);
  };

  // Édition d'un brouillon existant (Devis ou BC brouillon)
  const openEditDraftForm = (draft: DocumentCommercial) => {
    setEditingDraft(draft);
    setDocOrigine(null);
    setFormType(draft.type);
    setFormTiersId(draft.tiersId);
    setFormDateEmission(draft.dateEmission);
    setFormConditions(draft.conditionsPaiement);
    setFormDateEcheance(draft.dateEcheance);
    setFormObjet(draft.objet);
    setFormRefFourn(draft.referenceFournisseur || '');
    setFormRetenuePctStr(draft.retenueSourcePct > 0 ? String(draft.retenueSourcePct) : '');
    setFormRetenueNature(draft.retenueSourceNature || '');
    setFormNotes(draft.notes || '');
    setFormLignes(
      draft.lignes.map((l, idx) => ({
        key: `edit_${idx}_${Date.now()}`,
        designation: l.designation,
        quantiteStr: String(l.quantite),
        unite: l.unite || '',
        prixUnitaireHTStr: String(l.prixUnitaireHT),
        remisePctStr: l.remisePct > 0 ? String(l.remisePct) : '',
        regimeTva: l.regimeTva,
        compteImputation: l.compteImputation,
      }))
    );
    setFormError(null);
    setShowForm(true);
  };

  // Conversion Devis -> Facture vente ou BC -> Facture achat
  const openConvertToInvoice = (source: DocumentCommercial) => {
    const targetType: TypeDocumentCommercial =
      source.type === 'DEVIS' ? 'FACTURE_VENTE' : 'FACTURE_ACHAT';
    setEditingDraft(null);
    setDocOrigine(source);
    setFormType(targetType);
    setFormTiersId(source.tiersId);
    const today = getTodayISO();
    setFormDateEmission(today);
    setFormConditions(source.conditionsPaiement);
    setFormDateEcheance(computeDueDateISO(today, source.conditionsPaiement));
    setFormObjet(source.objet);
    setFormRefFourn(source.referenceFournisseur || '');
    setFormRetenuePctStr(source.retenueSourcePct > 0 ? String(source.retenueSourcePct) : '');
    setFormRetenueNature(source.retenueSourceNature || '');
    setFormNotes(`Issu de ${source.numero}${source.notes ? ` · ${source.notes}` : ''}`);
    setFormLignes(
      source.lignes.map((l, idx) => ({
        key: `conv_${idx}_${Date.now()}`,
        designation: l.designation,
        quantiteStr: String(l.quantite),
        unite: l.unite || '',
        prixUnitaireHTStr: String(l.prixUnitaireHT),
        remisePctStr: l.remisePct > 0 ? String(l.remisePct) : '',
        regimeTva: l.regimeTva,
        compteImputation: l.compteImputation,
      }))
    );
    setFormError(null);
    setShowForm(true);
  };

  // Création d'un Avoir depuis une Facture validée (lignes vierges + import explicite sur clic pour respecter zéro valeur par défaut sur les montants)
  const openCreateAvoirFromInvoice = (invoice: DocumentCommercial) => {
    const targetType: TypeDocumentCommercial =
      invoice.type === 'FACTURE_VENTE' ? 'AVOIR_VENTE' : 'AVOIR_ACHAT';
    setEditingDraft(null);
    setDocOrigine(invoice);
    setFormType(targetType);
    setFormTiersId(invoice.tiersId);
    const today = getTodayISO();
    setFormDateEmission(today);
    setFormConditions('comptant');
    setFormDateEcheance(today);
    setFormObjet(`Avoir sur ${invoice.numero} — ${invoice.objet}`.slice(0, 220));
    setFormRefFourn('');
    setFormRetenuePctStr('');
    setFormRetenueNature('');
    setFormNotes(`Annulation / régularisation de la facture ${invoice.numero}`);
    setFormLignes([createEmptyLigneRow(0)]);
    setFormError(null);
    setShowForm(true);
  };

  const handleImportOriginLinesForAvoir = () => {
    if (!docOrigine) return;
    setFormRetenuePctStr(docOrigine.retenueSourcePct > 0 ? String(docOrigine.retenueSourcePct) : '');
    setFormRetenueNature(docOrigine.retenueSourceNature || '');
    setFormLignes(
      docOrigine.lignes.map((l, idx) => ({
        key: `av_${idx}_${Date.now()}`,
        designation: l.designation,
        quantiteStr: String(l.quantite),
        unite: l.unite || '',
        prixUnitaireHTStr: String(l.prixUnitaireHT),
        remisePctStr: l.remisePct > 0 ? String(l.remisePct) : '',
        regimeTva: l.regimeTva,
        compteImputation: l.compteImputation,
      }))
    );
  };

  const handleSelectTiersInForm = (tiersId: string) => {
    setFormTiersId(tiersId);
    const t = tiersById.get(tiersId);
    if (t && !docOrigine) {
      const cond = t.conditionsPaiement || 'comptant';
      setFormConditions(cond);
      setFormDateEcheance(computeDueDateISO(formDateEmission, cond));
    }
  };

  const handleChangeDateOrConditions = (newDate: string, newCond: ConditionsPaiementTiers) => {
    setFormDateEmission(newDate);
    setFormConditions(newCond);
    if (newDate) {
      setFormDateEcheance(computeDueDateISO(newDate, newCond));
    }
  };

  const updateFormLigne = (key: string, patch: Partial<LigneFormRow>) => {
    setFormLignes((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  const handleSubmitForm = async (validerImmediatement: boolean) => {
    if (!session) return;
    setFormError(null);

    const tiers = tiersById.get(formTiersId);
    if (!tiers) {
      setFormError('Sélectionnez un client ou fournisseur actif.');
      return;
    }

    const parsedLignes: LigneCommercialeDraftInput[] = [];
    for (let i = 0; i < formLignes.length; i += 1) {
      const row = formLignes[i];
      if (!row.designation.trim()) {
        setFormError(`Ligne ${i + 1} : renseignez la désignation.`);
        return;
      }
      if (!row.quantiteStr.trim() || Number(row.quantiteStr) <= 0) {
        setFormError(`Ligne ${i + 1} : saisissez une quantité strictement positive (aucune valeur par défaut).`);
        return;
      }
      if (!row.prixUnitaireHTStr.trim()) {
        setFormError(`Ligne ${i + 1} : saisissez un prix unitaire HT en FCFA (aucune valeur par défaut).`);
        return;
      }
      const puCheck = validateMontantFCFA(row.prixUnitaireHTStr);
      if (!puCheck.valid) {
        setFormError(`Ligne ${i + 1} : ${puCheck.error}`);
        return;
      }
      if (!row.regimeTva) {
        setFormError(`Ligne ${i + 1} : sélectionnez le régime de TVA (18 %, Exonéré ou Taux zéro).`);
        return;
      }
      if (!row.compteImputation) {
        setFormError(`Ligne ${i + 1} : sélectionnez le compte comptable SYSCOHADA d’imputation.`);
        return;
      }
      parsedLignes.push({
        designation: row.designation.trim(),
        quantite: Number(row.quantiteStr),
        unite: row.unite.trim(),
        prixUnitaireHT: puCheck.value,
        remisePct: row.remisePctStr.trim() ? Number(row.remisePctStr) : 0,
        regimeTva: row.regimeTva,
        compteImputation: row.compteImputation,
      });
    }

    const retenuePct = formRetenuePctStr.trim() ? Number(formRetenuePctStr) : 0;

    setSavingForm(true);
    try {
      const saved = await saveDocumentCommercial({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        existingDoc: editingDraft,
        type: formType,
        tiers,
        dateEmission: formDateEmission,
        dateEcheance: formDateEcheance,
        conditionsPaiement: formConditions,
        objet: formObjet,
        referenceFournisseur: formRefFourn,
        lignes: parsedLignes,
        retenueSourcePct: retenuePct,
        retenueSourceNature: formRetenueNature,
        notes: formNotes,
        validerImmediatement,
        docOrigine,
        allDocsForValidation: documents,
      });
      setShowForm(false);
      setBannerMsg(
        `${LABEL_BY_DOC_TYPE[saved.type]} ${saved.numero} enregistré(e)${saved.ecritureComptaPiece ? ` · Écriture auto ${saved.ecritureComptaPiece} équilibrée` : ''}.`
      );
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erreur lors de l’enregistrement.');
    } finally {
      setSavingForm(false);
    }
  };

  const handleValidateDraft = async (d: DocumentCommercial) => {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      await validateExistingDraftCommercial({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        document: d,
      });
      setBannerMsg(`${d.numero} validé.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de valider ce document.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteDraft = async (d: DocumentCommercial) => {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      await deleteDraftDocumentCommercial({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        document: d,
      });
      setBannerMsg(`Brouillon ${d.numero} supprimé.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Suppression impossible.');
    } finally {
      setBusy(false);
    }
  };

  const handleRunMigration = async () => {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const res = await migrerFacturesTiersVersModule3({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
      });
      setBannerMsg(
        res.migratedCount > 0
          ? `Migration sans perte terminée : ${res.migratedCount} facture(s) existante(s) intégrée(s) sans doublon comptable.`
          : 'Toutes les factures existantes sont déjà synchronisées avec le Module 3.'
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la migration.');
    } finally {
      setBusy(false);
    }
  };

  const handleSeedDemo = async () => {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const res = await seedDemoVentesAchatsTVA({
        entreprise: { id: session.entreprise.id, nom: session.entreprise.nom },
        actor: session.utilisateur,
        existingTiers: tiersList,
        existingDocs: documents,
      });
      setBannerMsg(
        res.createdCount > 0
          ? `${res.createdCount} pièces commerciales de démonstration générées (Devis, Facture échue, Avoir, BC, Facture fournisseur + écritures SYSCOHADA).`
          : 'Le jeu de démonstration Module 3 est déjà présent.'
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la génération des données de démo.');
    } finally {
      setBusy(false);
    }
  };

  const openRelanceModal = (row: (typeof echeancierRows)[number]) => {
    if (!row.docCommercial) {
      setError('Lancez d’abord la migration sans perte en haut de page pour lier cette facture aux relances.');
      return;
    }
    const nextLevel = (row.docCommercial.relancesCount || 0) + 1;
    setRelanceTarget({
      doc: row.docCommercial,
      resteDu: row.resteAPayer,
      joursRetard: row.joursRetard,
      tiers: row.tiers,
    });
    setRelanceCanal('E-mail');
    setRelanceMessage(
      `Madame, Monsieur, sauf erreur ou omission de notre part, la facture ${row.docCommercial.numero} d’un solde de ${formatFCFA(row.resteAPayer)}, arrivée à échéance le ${formatDateFR(row.dateEcheance)} (${row.joursRetard} jour(s) de retard), demeure impayée à ce jour. Nous vous remercions de bien vouloir procéder à son règlement dans les meilleurs délais (Relance niveau ${nextLevel}).`
    );
    setRelanceWithPdf(true);
  };

  const handleSubmitRelance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || !relanceTarget) return;
    setSavingRelance(true);
    setError(null);
    try {
      const saved = await enregistrerRelanceClient({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        document: relanceTarget.doc,
        canal: relanceCanal,
        montantDu: relanceTarget.resteDu,
        message: relanceMessage,
      });
      if (relanceWithPdf) {
        generateRelanceClientPdf(
          session.entreprise,
          relanceTarget.doc,
          saved,
          relanceTarget.tiers
        );
      }
      setBannerMsg(`Relance #${saved.niveau} enregistrée pour ${relanceTarget.doc.numero}.`);
      setRelanceTarget(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible d’enregistrer la relance.');
    } finally {
      setSavingRelance(false);
    }
  };

  const handleLiquiderTva = async () => {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const res = await comptabiliserLiquidationTvaMensuelle({
        entrepriseId: session.entreprise.id,
        actor: session.utilisateur,
        summary: tvaSummary,
        dateLiquidation,
      });
      setShowLiquidationModal(false);
      setBannerMsg(`Liquidation TVA ${tvaSummary.moisLabel} comptabilisée (pièce ${res.numeroPiece}).`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la liquidation TVA.');
    } finally {
      setBusy(false);
    }
  };

  if (!session) return null;

  if (access === 'none') {
    return (
      <div className={`bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 text-sm text-slate-600 dark:text-slate-300`}>
        Votre rôle ne donne pas accès au module Ventes, Achats & TVA.
      </div>
    );
  }

  const renderDocumentsTable = (docs: DocumentCommercial[], flux: 'Vente' | 'Achat') => {
    if (docs.length === 0) {
      return (
        <div className={`bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500 dark:text-slate-400`}>
          Aucune pièce {flux === 'Vente' ? 'de vente' : 'd’achat'} trouvée pour ce filtre.
        </div>
      );
    }

    return (
      <>
        {/* Vue Desktop */}
        <div className={`hidden md:block bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs uppercase text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className="px-4 py-3 font-semibold">N° Pièce</th>
                  <th className="px-4 py-3 font-semibold">Type & Date</th>
                  <th className="px-4 py-3 font-semibold">{flux === 'Vente' ? 'Client' : 'Fournisseur'}</th>
                  <th className="px-4 py-3 font-semibold">Objet</th>
                  <th className="px-4 py-3 font-semibold text-right">HT</th>
                  <th className="px-4 py-3 font-semibold text-right">TVA 18 %</th>
                  <th className="px-4 py-3 font-semibold text-right">Net à payer</th>
                  <th className="px-4 py-3 font-semibold">Statut / Compta</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                {docs.map((d) => {
                  const canConvert =
                    canFullWrite &&
                    (d.type === 'DEVIS' || d.type === 'BON_COMMANDE') &&
                    d.statut !== 'Converti';
                  const canAvoir =
                    canFullWrite &&
                    (d.type === 'FACTURE_VENTE' || d.type === 'FACTURE_ACHAT') &&
                    d.statut === 'Validé';
                  const canDeleteDraft =
                    canPrepareDrafts &&
                    d.statut === 'Brouillon' &&
                    (d.type === 'DEVIS' || d.type === 'BON_COMMANDE');

                  return (
                    <tr key={d.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-[#111827] dark:text-[#ff9254] whitespace-nowrap">
                        <div>{d.numero}</div>
                        {d.docOrigineNumero && (
                          <div className="text-[11px] font-normal text-slate-500">
                            Orig. {d.docOrigineNumero}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                          {LABEL_BY_DOC_TYPE[d.type]}
                        </div>
                        <div className="text-xs text-slate-500">
                          Émis {formatDateFR(d.dateEmission)} · Éch. {formatDateFR(d.dateEcheance)}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 dark:text-white">{d.tiersNom}</div>
                        {d.tiersIfu && (
                          <div className="text-[11px] text-slate-500">IFU : {d.tiersIfu}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 max-w-[210px]">
                        <p className="truncate text-slate-700 dark:text-slate-300" title={d.objet}>
                          {d.objet}
                        </p>
                        {d.referenceFournisseur && (
                          <p className="text-[11px] text-slate-500 truncate">
                            Réf. fourn. : {d.referenceFournisseur}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums text-slate-700 dark:text-slate-300">
                        {formatFCFA(d.totalHT)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-400">
                        {formatFCFA(d.totalTVA18)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums font-semibold text-slate-900 dark:text-white">
                        <div>{formatFCFA(d.netAPayer)}</div>
                        {d.retenueSourceMontant > 0 && (
                          <div className="text-[11px] font-normal text-amber-700 dark:text-amber-400">
                            Ret. -{formatFCFA(d.retenueSourceMontant)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded border text-xs font-medium ${getStatutBadgeClass(d.statut)}`}>
                          {d.statut}
                        </span>
                        {d.ecritureComptaPiece && (
                          <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                            {d.ecritureComptaPiece}
                          </div>
                        )}
                        {d.convertiEnNumero && (
                          <div className="text-[11px] font-mono text-[#c94705] dark:text-[#ff8547] mt-0.5">
                            → {d.convertiEnNumero}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewDoc(d)}
                            title="Consulter les détails"
                            className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => generateDocumentCommercialPdf(session.entreprise, d, tiersById.get(d.tiersId))}
                            title="Télécharger PDF avec mentions légales"
                            className="p-2 rounded-lg text-[#e6590b] hover:bg-orange-50 dark:text-[#ff9254] dark:hover:bg-orange-900/30"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                          {d.statut === 'Brouillon' && canPrepareDrafts && (d.type === 'DEVIS' || d.type === 'BON_COMMANDE') && (
                            <button
                              type="button"
                              onClick={() => openEditDraftForm(d)}
                              title="Modifier ce brouillon"
                              className="px-2 py-1 rounded text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
                            >
                              Éditer
                            </button>
                          )}
                          {d.statut === 'Brouillon' && canFullWrite && (d.type === 'DEVIS' || d.type === 'BON_COMMANDE') && (
                            <button
                              type="button"
                              onClick={() => void handleValidateDraft(d)}
                              disabled={busy}
                              title="Valider"
                              className="p-2 rounded-lg text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300"
                            >
                              <FileCheck2 className="w-4 h-4" />
                            </button>
                          )}
                          {canConvert && (
                            <button
                              type="button"
                              onClick={() => openConvertToInvoice(d)}
                              title={d.type === 'DEVIS' ? 'Convertir en Facture de vente' : 'Convertir en Facture fournisseur'}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#e6590b] hover:bg-[#111827] text-white inline-flex items-center gap-1"
                            >
                              <ArrowRightLeft className="w-3.5 h-3.5" />
                              <span>Facturer</span>
                            </button>
                          )}
                          {canAvoir && (
                            <button
                              type="button"
                              onClick={() => openCreateAvoirFromInvoice(d)}
                              title="Créer un avoir de correction/annulation"
                              className="px-2 py-1.5 rounded-lg text-xs font-medium border border-amber-300 text-amber-800 hover:bg-amber-50 dark:border-amber-700 dark:text-amber-300 dark:hover:bg-amber-900/20 inline-flex items-center gap-1"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Avoir</span>
                            </button>
                          )}
                          {canDeleteDraft && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteDraft(d)}
                              disabled={busy}
                              title="Supprimer ce brouillon (seuls les brouillons de devis/commandes sont supprimables)"
                              className="p-2 rounded-lg text-red-600 hover:bg-red-50 dark:text-red-400"
                            >
                              <Trash2 className="w-4 h-4" />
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
        </div>

        {/* Vue Mobile */}
        <div className="md:hidden space-y-3">
          {docs.map((d) => {
            const canConvert =
              canFullWrite &&
              (d.type === 'DEVIS' || d.type === 'BON_COMMANDE') &&
              d.statut !== 'Converti';
            const canAvoir =
              canFullWrite &&
              (d.type === 'FACTURE_VENTE' || d.type === 'FACTURE_ACHAT') &&
              d.statut === 'Validé';
            return (
              <div key={d.id} className={`bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5`}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs font-bold text-[#111827] dark:text-[#ff9254]">{d.numero}</p>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">{d.tiersNom}</p>
                    <p className="text-xs text-slate-500">
                      {LABEL_BY_DOC_TYPE[d.type]} · {formatDateFR(d.dateEmission)}
                    </p>
                  </div>
                  <span className={`px-2 py-0.5 rounded border text-xs font-medium ${getStatutBadgeClass(d.statut)}`}>
                    {d.statut}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">{d.objet}</p>
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    <p className="text-[11px] text-slate-500">Net à payer (TVA {formatFCFA(d.totalTVA18)})</p>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">{formatFCFA(d.netAPayer)}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPreviewDoc(d)}
                      className="min-h-[40px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
                    >
                      Voir
                    </button>
                    <button
                      type="button"
                      onClick={() => generateDocumentCommercialPdf(session.entreprise, d, tiersById.get(d.tiersId))}
                      className="min-h-[40px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-[#e6590b] dark:text-[#ff9254]"
                    >
                      PDF
                    </button>
                    {canConvert && (
                      <button
                        type="button"
                        onClick={() => openConvertToInvoice(d)}
                        className="min-h-[40px] px-2.5 rounded-lg bg-[#e6590b] text-white text-xs font-medium"
                      >
                        Facturer
                      </button>
                    )}
                    {canAvoir && (
                      <button
                        type="button"
                        onClick={() => openCreateAvoirFromInvoice(d)}
                        className="min-h-[40px] px-2.5 rounded-lg border border-amber-300 text-amber-800 text-xs font-medium"
                      >
                        Avoir
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </>
    );
  };

  return (
    <div className="space-y-6">
      {/* En-tête + Actions globales */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Ventes, Achats & TVA (SYSCOHADA)
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Chaîne Devis → Facture → Avoir, Commandes & Factures fournisseurs, TVA 18 % et retenues à la source.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canFullWrite && legacyFacturesCount > 0 && (
            <button
              type="button"
              onClick={() => void handleRunMigration()}
              disabled={busy}
              className="min-h-[40px] px-3 py-2 rounded-lg text-xs font-medium bg-amber-600 hover:bg-amber-700 text-white inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
              <span>Migrer {legacyFacturesCount} facture(s) Module 1</span>
            </button>
          )}
          {canFullWrite && !hasDemoM3 && (
            <button
              type="button"
              onClick={() => void handleSeedDemo()}
              disabled={busy}
              className="min-h-[40px] px-3 py-2 rounded-lg text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
            >
              <Database className="w-4 h-4 text-[#e6590b]" />
              <span>Données démo Module 3</span>
            </button>
          )}
          {canPrepareDrafts && (
            <button
              type="button"
              onClick={() => openCreateForm('DEVIS')}
              className="min-h-[40px] px-3 py-2 rounded-lg text-xs font-medium border border-[#e6590b]/30 text-[#e6590b] dark:text-[#ff9254] bg-orange-50/60 dark:bg-orange-900/20 hover:bg-orange-100/70 inline-flex items-center gap-1.5"
            >
              <FilePlus2 className="w-4 h-4" />
              <span>Nouveau Devis / BC</span>
            </button>
          )}
          {canFullWrite && (
            <button
              type="button"
              onClick={() => openCreateForm(activeTab === 'achats' ? 'FACTURE_ACHAT' : 'FACTURE_VENTE')}
              className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold ${BRAND_COLORS.primaryBtn} inline-flex items-center gap-1.5`}
            >
              <Plus className="w-4 h-4" />
              <span>{activeTab === 'achats' ? 'Nouvelle Facture Achat' : 'Nouvelle Facture Vente'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Alertes & mentions expert-comptable */}
      {missingLegalMentions.length > 0 && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800/40 bg-amber-50/80 dark:bg-amber-900/15 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
          <div>
            <span className="font-semibold">Mentions légales incomplètes sur vos factures PDF :</span>{' '}
            renseignez {missingLegalMentions.join(', ')} dans{' '}
            <span className="font-semibold">Paramètres → Identité de l’entreprise</span> pour la conformité OHADA/Congo.
          </div>
        </div>
      )}

      <div className="rounded-xl border border-orange-200/80 dark:border-orange-800/40 bg-orange-50/60 dark:bg-orange-950/30 px-4 py-2.5 text-xs text-slate-700 dark:text-slate-300 flex items-start gap-2.5">
        <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#e6590b] dark:text-[#ff8547]" />
        <div>
          <span className="font-semibold">Hypothèses fiscales & comptables (à faire valider par votre expert-comptable) :</span>{' '}
          TVA standard 18 % (Congo), TVA facturée sur <span className="font-mono">4431</span> (biens) / <span className="font-mono">4432</span> (services), TVA récupérable sur{' '}
          <span className="font-mono">4452</span>, liquidation mensuelle sur <span className="font-mono">4441</span>, retenues à la source calculées sur base HT en{' '}
          <span className="font-mono">447</span>. Toute facture validée est immuable (correction par Avoir uniquement).
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 dark:border-red-800/50 bg-red-50 dark:bg-red-900/20 px-4 py-3 text-sm text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="p-1">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {bannerMsg && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/50 bg-emerald-50 dark:bg-emerald-900/20 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{bannerMsg}</span>
          </span>
          <button type="button" onClick={() => setBannerMsg(null)} className="p-1">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className={`bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4`}>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">CA Ventes HT (net d’avoirs)</p>
          <p className="mt-1.5 text-xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatFCFA(kpis.caVentesHT)}
          </p>
          <p className="mt-1 text-xs text-slate-500">{kpis.devisEnCours} devis validé(s) à facturer</p>
        </div>
        <div className={`bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4`}>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Achats & Charges HT (net)</p>
          <p className="mt-1.5 text-xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatFCFA(kpis.achatsHT)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Imputations 60x–65x SYSCOHADA</p>
        </div>
        <div className={`bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4`}>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            TVA ({tvaSummary.moisLabel})
          </p>
          <p className={`mt-1.5 text-xl font-bold tabular-nums ${tvaSummary.tvaNetteAPayer > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300'}`}>
            {tvaSummary.tvaNetteAPayer > 0
              ? `${formatFCFA(tvaSummary.tvaNetteAPayer)} à payer`
              : `${formatFCFA(tvaSummary.creditTvaAReporter)} crédit`}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Coll. {formatFCFA(tvaSummary.tvaCollectee)} − Déd. {formatFCFA(tvaSummary.tvaDeductible)}
          </p>
        </div>
        <div className={`bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4`}>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Créances clients en retard</p>
          <p className={`mt-1.5 text-xl font-bold tabular-nums ${kpis.enRetardClients > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-300'}`}>
            {formatFCFA(kpis.enRetardClients)}
          </p>
          <p className="mt-1 text-xs text-slate-500">{relances.length} relance(s) tracée(s)</p>
        </div>
      </div>

      {/* Onglets */}
      <div className="border-b border-slate-200 dark:border-slate-800 flex items-center gap-1 overflow-x-auto">
        {(
          [
            { id: 'ventes', label: 'Ventes (Devis · Factures · Avoirs)' },
            { id: 'achats', label: 'Achats (Commandes · Factures · Avoirs)' },
            { id: 'tva', label: 'TVA & Retenues à la source' },
            { id: 'echeancier', label: 'Échéancier, Relances & Balance âgée' },
          ] as Array<{ id: TabId; label: string }>
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${
                active
                  ? 'border-[#e6590b] text-[#111827] dark:border-[#ff7a33] dark:text-[#ff9254]'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className={`bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500`}>
          Chargement des journaux commerciaux et fiscaux...
        </div>
      ) : (
        <>
          {/* ONGLET 1 : VENTES */}
          {activeTab === 'ventes' && (
            <div className="space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'TOUS', label: 'Toutes les ventes' },
                      { id: 'DEVIS', label: 'Devis' },
                      { id: 'FACTURE_VENTE', label: 'Factures' },
                      { id: 'AVOIR_VENTE', label: 'Avoirs' },
                      { id: 'BROUILLON', label: 'Brouillons' },
                    ] as Array<{ id: VenteFilter; label: string }>
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setVenteFilter(f.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        venteFilter === f.id
                          ? 'bg-[#111827] text-white border-[#111827]'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1 md:w-64">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="N°, client, objet, pièce..."
                      className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => exportDocumentsCommerciauxExcel(session.entreprise, ventesDocs, 'Ventes SYSCOHADA')}
                    className="min-h-[38px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                    <span>Excel</span>
                  </button>
                </div>
              </div>

              {renderDocumentsTable(ventesDocs, 'Vente')}
            </div>
          )}

          {/* ONGLET 2 : ACHATS */}
          {activeTab === 'achats' && (
            <div className="space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'TOUS', label: 'Tous les achats' },
                      { id: 'BON_COMMANDE', label: 'Bons de commande' },
                      { id: 'FACTURE_ACHAT', label: 'Factures fournisseur' },
                      { id: 'AVOIR_ACHAT', label: 'Avoirs fournisseur' },
                      { id: 'BROUILLON', label: 'Brouillons' },
                    ] as Array<{ id: AchatFilter; label: string }>
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setAchatFilter(f.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        achatFilter === f.id
                          ? 'bg-[#111827] text-white border-[#111827]'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1 md:w-64">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="N°, fournisseur, réf., objet..."
                      className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => exportDocumentsCommerciauxExcel(session.entreprise, achatsDocs, 'Achats SYSCOHADA')}
                    className="min-h-[38px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                    <span>Excel</span>
                  </button>
                </div>
              </div>

              {renderDocumentsTable(achatsDocs, 'Achat')}
            </div>
          )}

          {/* ONGLET 3 : TVA & RETENUES */}
          {activeTab === 'tva' && (
            <div className="space-y-4">
              <div className={`bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3`}>
                <div className="flex items-center gap-3">
                  <label className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    Mois de déclaration :
                  </label>
                  <input
                    type="month"
                    value={tvaMois}
                    onChange={(e) => setTvaMois(e.target.value)}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                  {tvaSummary.dejaLiquideeCompta && (
                    <span className="px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-medium dark:bg-emerald-900/20 dark:text-emerald-300">
                      Liquidée ({tvaSummary.pieceLiquidation})
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => generateDeclarationTvaPdf(session.entreprise, tvaSummary)}
                    className="min-h-[38px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Download className="w-4 h-4 text-[#e6590b]" />
                    <span>Déclaration PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => exportDeclarationTvaExcel(session.entreprise, tvaSummary)}
                    className="min-h-[38px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                    <span>Excel</span>
                  </button>
                  {canFullWrite && !tvaSummary.dejaLiquideeCompta && (tvaSummary.tvaCollectee > 0 || tvaSummary.tvaDeductible > 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        setDateLiquidation(todayISO);
                        setShowLiquidationModal(true);
                      }}
                      className={`min-h-[38px] px-3.5 py-2 rounded-lg text-xs font-semibold ${BRAND_COLORS.primaryBtn} inline-flex items-center gap-1.5`}
                    >
                      <FileCheck2 className="w-4 h-4" />
                      <span>Comptabiliser liquidation TVA (OD 4441)</span>
                    </button>
                  )}
                </div>
              </div>

              <div className={`bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden`}>
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs uppercase text-slate-500 border-b border-slate-200 dark:border-slate-700">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Rubrique fiscale — {tvaSummary.moisLabel}</th>
                      <th className="px-4 py-3 font-semibold text-right">Base HT (FCFA)</th>
                      <th className="px-4 py-3 font-semibold text-right">Taxe / Montant (FCFA)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    <tr>
                      <td className="px-4 py-3">Chiffre d’affaires taxable à 18 % ({tvaSummary.nbDocsVente} pièce(s) vente, net d’avoirs)</td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatFCFA(tvaSummary.caTaxable18HT)}</td>
                      <td className="px-4 py-3 text-right tabular-nums font-medium">{formatFCFA(tvaSummary.tvaCollectee)}</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3">Chiffre d’affaires exonéré de TVA</td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatFCFA(tvaSummary.caExonereHT)}</td>
                      <td className="px-4 py-3 text-right text-slate-400">0 FCFA</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3">Chiffre d’affaires taux zéro (0 %)</td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatFCFA(tvaSummary.caTauxZeroHT)}</td>
                      <td className="px-4 py-3 text-right text-slate-400">0 FCFA</td>
                    </tr>
                    {(tvaSummary.tvaCollectee4431 !== 0 || tvaSummary.tvaCollectee4432 !== 0) && (
                      <>
                        <tr className="text-xs text-slate-600 dark:text-slate-300">
                          <td className="px-4 py-2 pl-8">↳ Dont TVA collectée sur biens (compte 4431)</td>
                          <td className="px-4 py-2 text-right text-slate-400">—</td>
                          <td className="px-4 py-2 text-right tabular-nums">{formatFCFA(tvaSummary.tvaCollectee4431)}</td>
                        </tr>
                        <tr className="text-xs text-slate-600 dark:text-slate-300">
                          <td className="px-4 py-2 pl-8">↳ Dont TVA collectée sur services (compte 4432)</td>
                          <td className="px-4 py-2 text-right text-slate-400">—</td>
                          <td className="px-4 py-2 text-right tabular-nums">{formatFCFA(tvaSummary.tvaCollectee4432)}</td>
                        </tr>
                      </>
                    )}
                    <tr className="bg-orange-50/40 dark:bg-orange-950/20 font-semibold">
                      <td className="px-4 py-3">TOTAL TVA COLLECTÉE (4431 / 4432)</td>
                      <td className="px-4 py-3 text-right text-slate-400">—</td>
                      <td className="px-4 py-3 text-right tabular-nums text-[#111827] dark:text-[#ff9254]">
                        {formatFCFA(tvaSummary.tvaCollectee)}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3">Achats & services taxables à 18 % ({tvaSummary.nbDocsAchat} pièce(s) achat, net d’avoirs)</td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatFCFA(tvaSummary.achatsTaxables18HT)}</td>
                      <td className="px-4 py-3 text-right tabular-nums font-medium">{formatFCFA(tvaSummary.tvaDeductible)}</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3">Achats exonérés ou taux zéro</td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatFCFA(tvaSummary.achatsExoneresOuZeroHT)}</td>
                      <td className="px-4 py-3 text-right text-slate-400">0 FCFA</td>
                    </tr>
                    <tr className="bg-orange-50/40 dark:bg-orange-950/20 font-semibold">
                      <td className="px-4 py-3">TOTAL TVA DÉDUCTIBLE (4452 / 4454)</td>
                      <td className="px-4 py-3 text-right text-slate-400">—</td>
                      <td className="px-4 py-3 text-right tabular-nums text-[#111827] dark:text-[#ff9254]">
                        {formatFCFA(tvaSummary.tvaDeductible)}
                      </td>
                    </tr>
                    <tr className="bg-slate-50 dark:bg-slate-800/50 font-bold">
                      <td className="px-4 py-3">
                        {tvaSummary.tvaNetteAPayer > 0 ? 'TVA NETTE À PAYER (4441)' : 'CRÉDIT DE TVA À REPORTER (4441)'}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-400">—</td>
                      <td className={`px-4 py-3 text-right tabular-nums ${tvaSummary.tvaNetteAPayer > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300'}`}>
                        {formatFCFA(tvaSummary.tvaNetteAPayer > 0 ? tvaSummary.tvaNetteAPayer : tvaSummary.creditTvaAReporter)}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3">Retenues à la source subies sur ventes (compte 447)</td>
                      <td className="px-4 py-3 text-right text-slate-400">—</td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatFCFA(tvaSummary.retenuesSubiesVentes)}</td>
                    </tr>
                    <tr>
                      <td className="px-4 py-3">Retenues à la source effectuées sur fournisseurs (à reverser — 447)</td>
                      <td className="px-4 py-3 text-right text-slate-400">—</td>
                      <td className="px-4 py-3 text-right tabular-nums font-semibold">{formatFCFA(tvaSummary.retenuesEffectueesAchats)}</td>
                    </tr>
                  </tbody>
                </table>
                <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/40 border-t border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Contrôle Grand-Livre ({tvaSummary.moisLabel}) : 443x comptable ={' '}
                    <span className="font-semibold">{formatFCFA(tvaSummary.tvaCollecteeCompta)}</span>{' '}
                    <span className="text-slate-500">
                      (4431 : {formatFCFA(tvaSummary.tvaCollectee4431Compta)} · 4432 :{' '}
                      {formatFCFA(tvaSummary.tvaCollectee4432Compta)})
                    </span>{' '}
                    · 445x comptable ={' '}
                    <span className="font-semibold">{formatFCFA(tvaSummary.tvaDeductibleCompta)}</span>
                  </span>
                  {tvaSummary.tvaCollectee === tvaSummary.tvaCollecteeCompta &&
                  tvaSummary.tvaDeductible === tvaSummary.tvaDeductibleCompta ? (
                    <span className="text-emerald-700 dark:text-emerald-300 font-medium">
                      Cohérence 100 % conforme avec les écritures comptables
                    </span>
                  ) : (
                    <span className="text-amber-700 dark:text-amber-300 font-medium">
                      Écart détecté avec des écritures manuelles ou antérieures en 443x/445x — vérifiez au Grand Livre.
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ONGLET 4 : ÉCHÉANCIER, RELANCES & BALANCE ÂGÉE */}
          {activeTab === 'echeancier' && (
            <div className="space-y-6">
              {/* Échéancier ouvert */}
              <div className={`bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden`}>
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Échéancier des factures ouvertes (Clients & Fournisseurs)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Calcul synchronisé avec les encaissements, paiements et avoirs du module Tiers.
                    </p>
                  </div>
                </div>

                {echeancierRows.length === 0 ? (
                  <div className="p-6 text-center text-sm text-slate-500">
                    Aucune facture impayée ou partiellement réglée en cours.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs uppercase text-slate-500 border-b border-slate-200 dark:border-slate-700">
                        <tr>
                          <th className="px-4 py-3 font-semibold">N° Facture</th>
                          <th className="px-4 py-3 font-semibold">Tiers</th>
                          <th className="px-4 py-3 font-semibold">Échéance</th>
                          <th className="px-4 py-3 font-semibold text-right">Net TTC</th>
                          <th className="px-4 py-3 font-semibold text-right">Reste dû</th>
                          <th className="px-4 py-3 font-semibold">Statut</th>
                          <th className="px-4 py-3 font-semibold text-right">Relance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                        {echeancierRows.map((r) => (
                          <tr key={r.facId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                            <td className="px-4 py-3 font-mono text-xs font-semibold">{r.numero}</td>
                            <td className="px-4 py-3">
                              <div className="font-medium text-slate-900 dark:text-white">{r.tiersNom}</div>
                              <div className="text-xs text-slate-500">{r.sens}</div>
                            </td>
                            <td className="px-4 py-3 text-xs whitespace-nowrap">
                              <div>{formatDateFR(r.dateEcheance)}</div>
                              {r.joursRetard > 0 && (
                                <div className="text-red-600 dark:text-red-400 font-semibold">
                                  +{r.joursRetard} j de retard
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums">{formatFCFA(r.montantNet)}</td>
                            <td className="px-4 py-3 text-right tabular-nums font-bold text-red-600 dark:text-red-400">
                              {formatFCFA(r.resteAPayer)}
                            </td>
                            <td className="px-4 py-3 text-xs">
                              <span
                                className={`inline-flex px-2 py-0.5 rounded border font-medium ${
                                  r.joursRetard > 0
                                    ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-900/20 dark:text-red-300'
                                    : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300'
                                }`}
                              >
                                {r.statutPaiement}
                              </span>
                              {r.docCommercial && (r.docCommercial.relancesCount || 0) > 0 && (
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  {r.docCommercial.relancesCount} relance(s)
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right">
                              {r.sens === 'Client' && canFullWrite && (
                                <button
                                  type="button"
                                  onClick={() => openRelanceModal(r)}
                                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-amber-600 hover:bg-amber-700 text-white inline-flex items-center gap-1"
                                >
                                  <BellRing className="w-3.5 h-3.5" />
                                  <span>Relancer</span>
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Balance âgée */}
              <div className={`bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden`}>
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Balance âgée SYSCOHADA (Non échu · 0-30 j · 31-60 j · +60 j)
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        generateBalanceAgeePdf(
                          session.entreprise,
                          balanceAgeeRows.map((b) => ({
                            nom: b.tiers.nom,
                            sens: b.sens,
                            compte: b.compte,
                            nonEchu: b.nonEchu,
                            j0_30: b.j0_30,
                            j31_60: b.j31_60,
                            jPlus60: b.jPlus60,
                            totalDu: b.totalDu,
                          })),
                          todayISO
                        )
                      }
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <FileText className="w-4 h-4 text-[#e6590b]" />
                      <span>PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => exportBalanceAgeeExcel(session.entreprise, balanceAgeeRows, todayISO)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                      <span>Excel</span>
                    </button>
                  </div>
                </div>

                {balanceAgeeRows.length === 0 ? (
                  <div className="p-6 text-center text-sm text-slate-500">Aucun solde dû à ce jour.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs uppercase text-slate-500 border-b border-slate-200 dark:border-slate-700">
                        <tr>
                          <th className="px-4 py-3 font-semibold">Tiers</th>
                          <th className="px-4 py-3 font-semibold">Sens / Compte</th>
                          <th className="px-4 py-3 font-semibold text-right">Non échu</th>
                          <th className="px-4 py-3 font-semibold text-right">0 - 30 j</th>
                          <th className="px-4 py-3 font-semibold text-right">31 - 60 j</th>
                          <th className="px-4 py-3 font-semibold text-right">+60 j</th>
                          <th className="px-4 py-3 font-semibold text-right">Total dû</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                        {balanceAgeeRows.map((b, i) => (
                          <tr key={`${b.tiers.id}_${b.sens}_${i}`}>
                            <td className="px-4 py-2.5 font-medium">{b.tiers.nom}</td>
                            <td className="px-4 py-2.5 text-xs text-slate-500">
                              {b.sens} · <span className="font-mono">{b.compte}</span>
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums">{formatFCFA(b.nonEchu)}</td>
                            <td className="px-4 py-2.5 text-right tabular-nums">{formatFCFA(b.j0_30)}</td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-amber-700 dark:text-amber-300">
                              {formatFCFA(b.j31_60)}
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-red-600 dark:text-red-400 font-semibold">
                              {formatFCFA(b.jPlus60)}
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums font-bold">{formatFCFA(b.totalDu)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Historique des relances */}
              <div className={`bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden`}>
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Historique des relances clients ({relances.length})
                  </h3>
                </div>
                {relances.length === 0 ? (
                  <div className="p-6 text-center text-sm text-slate-500">Aucune relance enregistrée.</div>
                ) : (
                  <div className="divide-y divide-slate-200/80 dark:divide-slate-800">
                    {relances.slice(0, 20).map((rel) => {
                      const docMatch = documents.find((d) => d.id === rel.documentId);
                      return (
                        <div key={rel.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                          <div>
                            <p className="font-semibold text-slate-900 dark:text-white">
                              Relance #{rel.niveau} ({rel.canal}) — {rel.numeroFacture} · {rel.tiersNom}
                            </p>
                            <p className="text-slate-500 mt-0.5">
                              {formatDateFR(rel.dateRelance)} · Réclamé : {formatFCFA(rel.montantDu)} · Par {rel.creeParNom}
                            </p>
                          </div>
                          {docMatch && (
                            <button
                              type="button"
                              onClick={() =>
                                generateRelanceClientPdf(
                                  session.entreprise,
                                  docMatch,
                                  rel,
                                  tiersById.get(rel.tiersId)
                                )
                              }
                              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-medium inline-flex items-center gap-1 self-start sm:self-auto"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>Lettre PDF</span>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* MODAL CRÉATION / CONVERSION / AVOIR */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {editingDraft
                    ? `Modifier le brouillon ${editingDraft.numero}`
                    : docOrigine && (formType === 'AVOIR_VENTE' || formType === 'AVOIR_ACHAT')
                      ? `Émettre un Avoir sur ${docOrigine.numero}`
                      : docOrigine
                        ? `Convertir ${docOrigine.numero} en ${LABEL_BY_DOC_TYPE[formType]}`
                        : `Nouveau document — ${LABEL_BY_DOC_TYPE[formType]}`}
                </h3>
                <p className="text-xs text-slate-500">
                  Saisie en FCFA sans décimales. Aucune valeur par défaut sur les montants.
                </p>
              </div>
              <button type="button" onClick={() => setShowForm(false)} className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {formError && (
                <div className="rounded-lg border border-red-200 bg-red-50 dark:bg-red-900/20 dark:border-red-800/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Type de pièce *
                  </label>
                  <select
                    value={formType}
                    disabled={Boolean(editingDraft || docOrigine)}
                    onChange={(e) => {
                      const next = e.target.value as TypeDocumentCommercial;
                      setFormType(next);
                      setFormTiersId('');
                      setFormLignes((prev) => prev.map((r) => ({ ...r, compteImputation: '' })));
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm disabled:opacity-60"
                  >
                    <option value="DEVIS">Devis client (sans écriture)</option>
                    {canFullWrite && <option value="FACTURE_VENTE">Facture de vente (411 / 70x / 4431-4432)</option>}
                    {canFullWrite && <option value="AVOIR_VENTE">Avoir client (annulation partielle/totale)</option>}
                    <option value="BON_COMMANDE">Bon de commande fournisseur (sans écriture)</option>
                    {canFullWrite && <option value="FACTURE_ACHAT">Facture fournisseur (60x / 4452 / 401)</option>}
                    {canFullWrite && <option value="AVOIR_ACHAT">Avoir fournisseur</option>}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {isVenteType(formType) ? 'Client *' : 'Fournisseur *'}
                  </label>
                  <select
                    value={formTiersId}
                    disabled={Boolean(docOrigine)}
                    onChange={(e) => handleSelectTiersInForm(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm disabled:opacity-60"
                  >
                    <option value="">— Sélectionner un tiers actif —</option>
                    {eligibleTiersForForm.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.nom} ({t.type})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Conditions de paiement
                  </label>
                  <select
                    value={formConditions}
                    onChange={(e) =>
                      handleChangeDateOrConditions(formDateEmission, e.target.value as ConditionsPaiementTiers)
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  >
                    <option value="comptant">Comptant</option>
                    <option value="15 j">15 jours</option>
                    <option value="30 j">30 jours</option>
                    <option value="60 j">60 jours</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Date d’émission *
                  </label>
                  <input
                    type="date"
                    value={formDateEmission}
                    onChange={(e) => handleChangeDateOrConditions(e.target.value, formConditions)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Date d’échéance *
                  </label>
                  <input
                    type="date"
                    value={formDateEcheance}
                    onChange={(e) => setFormDateEcheance(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>

                {!isVenteType(formType) && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      N° Facture fournisseur (externe)
                    </label>
                    <input
                      type="text"
                      value={formRefFourn}
                      onChange={(e) => setFormRefFourn(e.target.value)}
                      placeholder="Ex: FAC-2026-0412"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Objet / Libellé du document *
                </label>
                <input
                  type="text"
                  value={formObjet}
                  onChange={(e) => setFormObjet(e.target.value)}
                  placeholder="Ex: Prestation de maintenance informatique"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
              </div>

              {/* Lignes du document */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    Lignes de produits / prestations *
                  </h4>
                  <div className="flex items-center gap-2">
                    {docOrigine && (formType === 'AVOIR_VENTE' || formType === 'AVOIR_ACHAT') && (
                      <button
                        type="button"
                        onClick={handleImportOriginLinesForAvoir}
                        className="px-2.5 py-1.5 rounded-lg border border-amber-300 text-amber-800 dark:text-amber-300 text-xs font-medium hover:bg-amber-50 dark:hover:bg-amber-900/20"
                      >
                        Importer les lignes de {docOrigine.numero}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setFormLignes((p) => [...p, createEmptyLigneRow(p.length)])}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-medium inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Ajouter une ligne</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {formLignes.map((row, idx) => (
                    <div
                      key={row.key}
                      className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-500">Ligne {idx + 1}</span>
                        {formLignes.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setFormLignes((p) => p.filter((r) => r.key !== row.key))}
                            className="text-xs text-red-600 hover:underline"
                          >
                            Retirer
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <input
                          type="text"
                          value={row.designation}
                          onChange={(e) => updateFormLigne(row.key, { designation: e.target.value })}
                          placeholder="Désignation *"
                          className="sm:col-span-4 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                        />
                        <input
                          type="number"
                          min="0.01"
                          step="any"
                          value={row.quantiteStr}
                          onChange={(e) => updateFormLigne(row.key, { quantiteStr: e.target.value })}
                          placeholder="Qté *"
                          className="sm:col-span-1 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                        />
                        <input
                          type="text"
                          value={row.unite}
                          onChange={(e) => updateFormLigne(row.key, { unite: e.target.value })}
                          placeholder="Unité"
                          className="sm:col-span-1 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                        />
                        <div className="sm:col-span-2">
                          <MontantFcfaInput
                            value={row.prixUnitaireHTStr}
                            onChange={(val) => updateFormLigne(row.key, { prixUnitaireHTStr: val })}
                            placeholder="P.U. HT FCFA *"
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                          />
                        </div>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.5"
                          value={row.remisePctStr}
                          onChange={(e) => updateFormLigne(row.key, { remisePctStr: e.target.value })}
                          placeholder="Rem. %"
                          className="sm:col-span-1 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                        />
                        <select
                          value={row.regimeTva}
                          onChange={(e) =>
                            updateFormLigne(row.key, { regimeTva: e.target.value as '' | RegimeTvaLigne })
                          }
                          className="sm:col-span-3 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                        >
                          <option value="">Régime TVA *</option>
                          <option value="TVA_18">TVA 18 %</option>
                          <option value="EXONERE">Exonéré</option>
                          <option value="TAUX_ZERO">Taux zéro (0 %)</option>
                        </select>
                      </div>
                      <div>
                        <CompteAutocompleteInput
                          value={row.compteImputation}
                          onChange={(nextVal) => updateFormLigne(row.key, { compteImputation: nextVal })}
                          options={imputationOptionsForForm.map((opt) => ({
                            numero: opt.numero,
                            intitule: opt.intitule,
                          }))}
                          placeholder="Compte d’imputation (ex. 706, 601)..."
                          ariaLabel="Compte d’imputation SYSCOHADA"
                          inputClassName="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Retenue à la source & Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Retenue à la source (% sur HT)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="50"
                    step="0.5"
                    value={formRetenuePctStr}
                    onChange={(e) => setFormRetenuePctStr(e.target.value)}
                    placeholder="Ex: 5 (laisser vide si 0)"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nature de la retenue / Notes
                  </label>
                  <input
                    type="text"
                    value={formRetenuePctStr.trim() ? formRetenueNature : formNotes}
                    onChange={(e) =>
                      formRetenuePctStr.trim()
                        ? setFormRetenueNature(e.target.value)
                        : setFormNotes(e.target.value)
                    }
                    placeholder={
                      formRetenuePctStr.trim()
                        ? 'Ex: Retenue prestataire BTP / BNC (447)'
                        : 'Observations internes ou mentions sur la pièce'
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
              </div>

              {/* Récapitulatif temps réel */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-3.5 flex flex-wrap items-center justify-between gap-4 text-xs">
                {liveFormTotals ? (
                  <>
                    <div>
                      <span className="text-slate-500">Total HT :</span>{' '}
                      <span className="font-semibold">{formatFCFA(liveFormTotals.totalHT)}</span>
                    </div>
                    {liveFormTotals.totalExonere > 0 && (
                      <div>
                        <span className="text-slate-500">Exonéré :</span>{' '}
                        <span className="font-semibold">{formatFCFA(liveFormTotals.totalExonere)}</span>
                      </div>
                    )}
                    {liveFormTotals.totalTauxZero > 0 && (
                      <div>
                        <span className="text-slate-500">Taux 0 % :</span>{' '}
                        <span className="font-semibold">{formatFCFA(liveFormTotals.totalTauxZero)}</span>
                      </div>
                    )}
                    <div>
                      <span className="text-slate-500">TVA 18 % :</span>{' '}
                      <span className="font-semibold">{formatFCFA(liveFormTotals.totalTVA18)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Total TTC :</span>{' '}
                      <span className="font-semibold">{formatFCFA(liveFormTotals.totalTTC)}</span>
                    </div>
                    {liveFormTotals.retenueSourceMontant > 0 && (
                      <div className="text-amber-700 dark:text-amber-300">
                        Retenue : -{formatFCFA(liveFormTotals.retenueSourceMontant)}
                      </div>
                    )}
                    <div className="text-sm font-bold text-[#111827] dark:text-[#ff9254]">
                      Net à payer : {formatFCFA(liveFormTotals.netAPayer)}
                    </div>
                  </>
                ) : (
                  <span className="text-slate-500">
                    Saisissez les quantités, prix unitaires HT, régimes de TVA et comptes SYSCOHADA pour calculer les totaux.
                  </span>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
              >
                Annuler
              </button>
              {!isAccountingCommercialType(formType) && (
                <button
                  type="button"
                  disabled={savingForm}
                  onClick={() => void handleSubmitForm(false)}
                  className="min-h-[40px] px-4 py-2 rounded-lg border border-[#e6590b] text-[#e6590b] dark:text-[#ff9254] text-xs font-semibold"
                >
                  Enregistrer en Brouillon
                </button>
              )}
              {canFullWrite && (
                <button
                  type="button"
                  disabled={savingForm}
                  onClick={() => void handleSubmitForm(true)}
                  className={`min-h-[40px] px-4 py-2 rounded-lg text-xs font-semibold ${BRAND_COLORS.primaryBtn}`}
                >
                  {savingForm
                    ? 'Enregistrement...'
                    : isAccountingCommercialType(formType)
                      ? 'Valider & Comptabiliser en partie double'
                      : 'Valider le Devis / Bon de commande'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL APERÇU DOCUMENT */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">
                  {LABEL_BY_DOC_TYPE[previewDoc.type]} {previewDoc.numero}
                </h3>
                <p className="text-xs text-slate-500">
                  {previewDoc.tiersNom} · Émis le {formatDateFR(previewDoc.dateEmission)} · Échéance {formatDateFR(previewDoc.dateEcheance)}
                </p>
              </div>
              <button type="button" onClick={() => setPreviewDoc(null)} className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 dark:bg-slate-800/40 p-3.5 rounded-xl">
                <div>
                  <p className="font-semibold text-slate-700 dark:text-slate-200">Tiers</p>
                  <p>{previewDoc.tiersNom}</p>
                  <p className="text-slate-500">
                    IFU : {previewDoc.tiersIfu || '—'} · RCCM : {previewDoc.tiersRccm || '—'}
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-slate-700 dark:text-slate-200">Traçabilité comptable</p>
                  <p>Statut : {previewDoc.statut}</p>
                  <p className="text-slate-500 font-mono">
                    {previewDoc.ecritureComptaPiece ? `Pièce : ${previewDoc.ecritureComptaPiece}` : 'Document non comptabilisé (pré-facturation)'}
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border border-slate-200 dark:border-slate-700">
                  <thead className="bg-slate-50 dark:bg-slate-800">
                    <tr>
                      <th className="px-3 py-2">Désignation</th>
                      <th className="px-3 py-2 text-right">Qté</th>
                      <th className="px-3 py-2 text-right">P.U. HT</th>
                      <th className="px-3 py-2">TVA</th>
                      <th className="px-3 py-2">Compte</th>
                      <th className="px-3 py-2 text-right">Total TTC</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {previewDoc.lignes.map((l) => (
                      <tr key={l.ordre}>
                        <td className="px-3 py-2">{l.designation}</td>
                        <td className="px-3 py-2 text-right">
                          {l.quantite} {l.unite}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatFCFA(l.prixUnitaireHT)}</td>
                        <td className="px-3 py-2">{getRegimeTvaLabel(l.regimeTva)}</td>
                        <td className="px-3 py-2 font-mono">{l.compteImputation}</td>
                        <td className="px-3 py-2 text-right tabular-nums font-semibold">{formatFCFA(l.montantTTC)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-col items-end gap-1 text-xs">
                <div>Total HT : <span className="font-semibold">{formatFCFA(previewDoc.totalHT)}</span></div>
                <div>TVA 18 % : <span className="font-semibold">{formatFCFA(previewDoc.totalTVA18)}</span></div>
                <div>Total TTC : <span className="font-semibold">{formatFCFA(previewDoc.totalTTC)}</span></div>
                {previewDoc.retenueSourceMontant > 0 && (
                  <div className="text-amber-700">
                    Retenue ({previewDoc.retenueSourcePct} %) : -{formatFCFA(previewDoc.retenueSourceMontant)}
                  </div>
                )}
                <div className="text-sm font-bold text-[#111827] dark:text-[#ff9254]">
                  Net à payer : {formatFCFA(previewDoc.netAPayer)}
                </div>
              </div>
            </div>
            <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
              <button
                type="button"
                onClick={() =>
                  generateDocumentCommercialPdf(
                    session.entreprise,
                    previewDoc,
                    tiersById.get(previewDoc.tiersId)
                  )
                }
                className={`min-h-[38px] px-4 py-2 rounded-lg text-xs font-semibold ${BRAND_COLORS.primaryBtn} inline-flex items-center gap-1.5`}
              >
                <Printer className="w-4 h-4" />
                <span>Télécharger PDF officiel</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL RELANCE CLIENT */}
      {relanceTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <form
            onSubmit={handleSubmitRelance}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-lg p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">
                Relancer {relanceTarget.doc.tiersNom} ({relanceTarget.doc.numero})
              </h3>
              <button type="button" onClick={() => setRelanceTarget(null)} className="p-1.5">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Solde restant dû : <span className="font-bold text-red-600">{formatFCFA(relanceTarget.resteDu)}</span> · Retard : {relanceTarget.joursRetard} jour(s)
            </p>
            <div>
              <label className="block text-xs font-medium mb-1">Canal de relance</label>
              <select
                value={relanceCanal}
                onChange={(e) => setRelanceCanal(e.target.value as RelanceClient['canal'])}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              >
                <option value="E-mail">E-mail</option>
                <option value="Courrier PDF">Courrier PDF</option>
                <option value="Téléphone">Téléphone</option>
                <option value="WhatsApp">WhatsApp</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Message de relance *</label>
              <textarea
                rows={4}
                value={relanceMessage}
                onChange={(e) => setRelanceMessage(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={relanceWithPdf}
                onChange={(e) => setRelanceWithPdf(e.target.checked)}
              />
              <span>Générer automatiquement la lettre de relance PDF avec RIB/IBAN</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setRelanceTarget(null)} className="px-4 py-2 rounded-lg border text-xs font-medium">
                Annuler
              </button>
              <button
                type="submit"
                disabled={savingRelance}
                className={`px-4 py-2 rounded-lg text-xs font-semibold ${BRAND_COLORS.primaryBtn} inline-flex items-center gap-1.5`}
              >
                <Send className="w-3.5 h-3.5" />
                <span>{savingRelance ? 'Enregistrement...' : 'Enregistrer la relance'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL LIQUIDATION TVA */}
      {showLiquidationModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-md p-5 space-y-4">
            <h3 className="text-base font-bold">Liquidation mensuelle TVA — {tvaSummary.moisLabel}</h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Génère une écriture OD équilibrée soldant la TVA collectée biens (4431 :{' '}
              {formatFCFA(tvaSummary.tvaCollectee4431)}), la TVA collectée services (4432 :{' '}
              {formatFCFA(tvaSummary.tvaCollectee4432)}) et la TVA déductible (4452 :{' '}
              {formatFCFA(tvaSummary.tvaDeductible)}) vers le compte 4441.
            </p>
            <div>
              <label className="block text-xs font-medium mb-1">Date de l’écriture OD</label>
              <input
                type="date"
                value={dateLiquidation}
                onChange={(e) => setDateLiquidation(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowLiquidationModal(false)} className="px-4 py-2 rounded-lg border text-xs font-medium">
                Annuler
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleLiquiderTva()}
                className={`px-4 py-2 rounded-lg text-xs font-semibold ${BRAND_COLORS.primaryBtn}`}
              >
                {busy ? 'Comptabilisation...' : 'Valider l’écriture OD'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
