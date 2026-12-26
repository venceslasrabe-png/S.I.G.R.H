import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowLeftRight,
  Check,
  ClipboardCheck,
  Coins,
  Edit2,
  Lock,
  Plus,
  RotateCcw,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BRAND_COLORS } from '../lib/colorCodes';
import { roundFCFA, validateMontantFCFA } from '../lib/fcfa';
import { formatReadableError } from '../lib/firebase';
import { listTiers } from '../services/financeService';
import {
  archiveOrRestoreArticleStock,
  canOperateStock,
  canReadStockValorisation,
  canValidateOwnEntry,
  canValidateStock,
  CATEGORIES_STOCK,
  COMPTES_STOCK_SYSCOHADA,
  computeDaysPending,
  computeNewCmupFCFA,
  computeNextRefArticle,
  computeStockKpis,
  computeValeurArticleFCFA,
  creerContrepassationMouvement,
  creerDemandePrixAchat,
  DEFAULT_DELAI_ALERTE_STOCK_JOURS,
  enregistrerMouvementStock,
  getEffectiveMouvementStatut,
  getEtatStock,
  getParametresStock,
  isLegacyMouvementSansStatut,
  isMouvementEnAttenteRetard,
  listArticlesStock,
  listDemandesPrixAchat,
  listInventairesEcarts,
  listMouvementsStock,
  migrerStatutsMouvementsStock,
  refuserDemandePrixAchat,
  refuserEcartInventaire,
  refuserMouvementStock,
  saveArticleStock,
  saveParametresStock,
  soumettreComptageInventaire,
  STATUT_ECART_LABEL,
  STATUT_MOUVEMENT_LABEL,
  TYPE_MOUVEMENT_LABEL,
  UNITES_STOCK,
  validerDemandePrixAchat,
  validerEcartInventaire,
  validerLotMouvementsStock,
  validerMouvementStock,
  valoriserMouvementStock,
} from '../services/stockService';
import { CompteAutocompleteInput } from './CompteAutocompleteInput';
import {
  ArticleStock,
  DemandePrixAchat,
  EtatStock,
  formatDateFR,
  formatFCFA,
  getTodayISO,
  InventaireEcart,
  ModePaiement,
  MouvementStock,
  ROLE_PERMISSIONS,
  StatutEcartInventaire,
  StatutMouvementStock,
  Tiers,
  TypeMouvementStock,
} from '../types';
import { MontantFcfaInput } from './MontantFcfaInput';

function formatLongDateFR(date: Date): string {
  try {
    return date.toLocaleDateString('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return getTodayISO();
  }
}

function formatQty(value: number, unite?: string): string {
  const num = Math.round((Number(value) || 0) * 1000) / 1000;
  const formatted = num.toLocaleString('fr-FR', { maximumFractionDigits: 3 });
  return unite ? `${formatted} ${unite}` : formatted;
}

const ETAT_COLOR: Record<EtatStock, string> = {
  Disponible: 'text-[#4f7d2b] dark:text-emerald-400',
  'Stock bas': 'text-[#c2410c] dark:text-orange-400',
  Rupture: 'text-red-600 dark:text-red-400',
};

const MVT_COLOR: Record<TypeMouvementStock, string> = {
  ENTREE: 'text-[#4f7d2b] dark:text-emerald-400',
  SORTIE: 'text-red-600 dark:text-red-400',
  AJUSTEMENT_PLUS: 'text-[#c94705] dark:text-[#ff9254]',
  AJUSTEMENT_MOINS: 'text-[#c2410c] dark:text-orange-400',
  INVENTAIRE: 'text-violet-700 dark:text-violet-400',
};

const STATUT_MVT_COLOR: Record<StatutMouvementStock, string> = {
  Saisi: 'text-[#c2410c] dark:text-orange-400',
  Validé: 'text-[#4f7d2b] dark:text-emerald-400',
  Refusé: 'text-red-600 dark:text-red-400',
};

const STATUT_ECART_COLOR: Record<StatutEcartInventaire, string> = {
  EN_ATTENTE: 'text-[#c2410c] dark:text-orange-400',
  VALIDE: 'text-[#4f7d2b] dark:text-emerald-400',
  REFUSE: 'text-red-600 dark:text-red-400',
};

const MODES_PAIEMENT: ModePaiement[] = ['Espèces', 'Mobile Money', 'Virement', 'Chèque'];

type StockTab = 'catalogue' | 'validation';

export function StockModule() {
  const { session } = useAuth();
  const [activeTab, setActiveTab] = useState<StockTab>('catalogue');
  const [articles, setArticles] = useState<ArticleStock[]>([]);
  const [mouvements, setMouvements] = useState<MouvementStock[]>([]);
  const [ecarts, setEcarts] = useState<InventaireEcart[]>([]);
  const [demandesPrix, setDemandesPrix] = useState<DemandePrixAchat[]>([]);
  const [tiersList, setTiersList] = useState<Tiers[]>([]);
  const [delaiAlerteJours, setDelaiAlerteJours] = useState<number>(DEFAULT_DELAI_ALERTE_STOCK_JOURS);
  const [delaiInput, setDelaiInput] = useState<string>(String(DEFAULT_DELAI_ALERTE_STOCK_JOURS));
  const [savingDelai, setSavingDelai] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [statutFilter, setStatutFilter] = useState<'Tous' | StatutMouvementStock>('Tous');
  const [validationFilter, setValidationFilter] = useState<'Saisi' | 'Tous' | 'Validé' | 'Refusé'>(
    'Saisi'
  );

  // Sélection multiple pour validation en lot
  const [selectedMvtIds, setSelectedMvtIds] = useState<Set<string>>(new Set());
  const [creerCaisseValidation, setCreerCaisseValidation] = useState(false);
  const [modePaiementCaisse, setModePaiementCaisse] = useState<ModePaiement>('Espèces');
  const [batchValidating, setBatchValidating] = useState(false);
  const [migrating, setMigrating] = useState(false);

  // Modale Article
  const [articleModalOpen, setArticleModalOpen] = useState(false);
  const [editingArticle, setEditingArticle] = useState<ArticleStock | null>(null);
  const [aRef, setARef] = useState('');
  const [aDesignation, setADesignation] = useState('');
  const [aCategorie, setACategorie] = useState<string>(CATEGORIES_STOCK[0]);
  const [aUnite, setAUnite] = useState<string>(UNITES_STOCK[0]);
  const [aStockInitial, setAStockInitial] = useState('0');
  const [aSeuil, setASeuil] = useState('5');
  const [aCoutMoyenStr, setACoutMoyenStr] = useState('');
  const [aPrixVenteStr, setAPrixVenteStr] = useState('');
  const [aCompteStock, setACompteStock] = useState<string>(COMPTES_STOCK_SYSCOHADA[0].numero);
  const [aSaving, setASaving] = useState(false);
  const [aError, setAError] = useState<string | null>(null);

  // Modale Mouvement
  const [mvtModalOpen, setMvtModalOpen] = useState(false);
  const [mArticleId, setMArticleId] = useState('');
  const [mType, setMType] = useState<Exclude<TypeMouvementStock, 'INVENTAIRE'>>('ENTREE');
  const [mDate, setMDate] = useState(getTodayISO());
  const [mQty, setMQty] = useState('1');
  const [mPrixUnitaireStr, setMPrixUnitaireStr] = useState('');
  const [mTiersId, setMTiersId] = useState('');
  const [mTiersNomLibre, setMTiersNomLibre] = useState('');
  const [mReference, setMReference] = useState('');
  const [mMotif, setMMotif] = useState('');
  const [mSaving, setMSaving] = useState(false);
  const [mError, setMError] = useState<string | null>(null);

  // Modale Inventaire (comptage en deux temps)
  const [invModalOpen, setInvModalOpen] = useState(false);
  const [invDate, setInvDate] = useState(getTodayISO());
  const [invMotif, setInvMotif] = useState('Inventaire physique');
  const [invCounts, setInvCounts] = useState<Record<string, string>>({});
  const [invSaving, setInvSaving] = useState(false);
  const [invError, setInvError] = useState<string | null>(null);

  // Modale Décision (Mouvement / Écart Inventaire / Prix d'achat)
  const [decisionTarget, setDecisionTarget] = useState<
    | { kind: 'mouvement'; item: MouvementStock; mode: 'Validé' | 'Refusé' }
    | { kind: 'ecart'; item: InventaireEcart; mode: 'Validé' | 'Refusé' }
    | { kind: 'prix'; item: DemandePrixAchat; mode: 'Validé' | 'Refusé' }
    | null
  >(null);
  const [decisionMotif, setDecisionMotif] = useState('');
  const [decisionCreateCaisse, setDecisionCreateCaisse] = useState(false);
  const [decisionModeCaisse, setDecisionModeCaisse] = useState<ModePaiement>('Espèces');
  const [decisionSaving, setDecisionSaving] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  // Modale Demande de changement de prix d'achat (Comptable / Admin)
  const [valArticleTarget, setValArticleTarget] = useState<ArticleStock | null>(null);
  const [valCmupStr, setValCmupStr] = useState('');
  const [valDernierPaStr, setValDernierPaStr] = useState('');
  const [valMotif, setValMotif] = useState('');
  const [valSaving, setValSaving] = useState(false);
  const [valError, setValError] = useState<string | null>(null);

  // Modale Valorisation Mouvement (Comptable / Admin)
  const [valMvtTarget, setValMvtTarget] = useState<MouvementStock | null>(null);
  const [valMvtPaStr, setValMvtPaStr] = useState('');
  const [valMvtSaving, setValMvtSaving] = useState(false);
  const [valMvtError, setValMvtError] = useState<string | null>(null);

  // Modale Contrepassation (mouvement inverse d'une saisie validée)
  const [reverseTarget, setReverseTarget] = useState<MouvementStock | null>(null);
  const [reverseMotif, setReverseMotif] = useState('');
  const [reverseSaving, setReverseSaving] = useState(false);
  const [reverseError, setReverseError] = useState<string | null>(null);

  const role = session?.utilisateur.role;
  const actor = session?.utilisateur;
  const access = role ? ROLE_PERMISSIONS[role].stock : 'none';
  const canOperate = role ? canOperateStock(role) : false;
  const canValidate = role ? canValidateStock(role) : false;
  const canViewVal = role ? canReadStockValorisation(role) : false;
  const canReadTiers = role ? ROLE_PERMISSIONS[role].tiers !== 'none' : false;
  const isMagasinier = role === 'magasinier';

  const loadData = useCallback(async () => {
    if (!session || access === 'none') return;
    setLoading(true);
    setError(null);
    try {
      const [arts, mvts, invs, paramsStk, dpList, tiers] = await Promise.all([
        listArticlesStock(session.entreprise.id, canViewVal),
        listMouvementsStock(session.entreprise.id, canViewVal),
        listInventairesEcarts(session.entreprise.id),
        getParametresStock(session.entreprise.id).catch(() => ({
          entrepriseId: session.entreprise.id,
          delaiAlerteJours: DEFAULT_DELAI_ALERTE_STOCK_JOURS,
          modifieParUid: '',
          modifieParNom: '',
        })),
        canViewVal ? listDemandesPrixAchat(session.entreprise.id) : Promise.resolve([]),
        canReadTiers ? listTiers(session.entreprise.id) : Promise.resolve([]),
      ]);
      setArticles(arts);
      setMouvements(mvts);
      setEcarts(invs);
      setDelaiAlerteJours(paramsStk.delaiAlerteJours);
      setDelaiInput(String(paramsStk.delaiAlerteJours));
      setDemandesPrix(dpList);
      setTiersList(tiers.filter((t) => t.statut !== 'Archivé'));
      setSelectedMvtIds(new Set());
    } catch (err) {
      setError(formatReadableError(err, 'Impossible de charger les données de stock.'));
    } finally {
      setLoading(false);
    }
  }, [session, access, canViewVal, canReadTiers]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeArticles = useMemo(() => articles.filter((a) => a.actif), [articles]);
  const archivedCount = useMemo(() => articles.filter((a) => !a.actif).length, [articles]);
  const legacyCount = useMemo(
    () => mouvements.filter((m) => isLegacyMouvementSansStatut(m)).length,
    [mouvements]
  );

  const pendingMvts = useMemo(
    () => mouvements.filter((m) => getEffectiveMouvementStatut(m) === 'Saisi'),
    [mouvements]
  );
  const pendingEcarts = useMemo(
    () => ecarts.filter((e) => e.statut === 'EN_ATTENTE'),
    [ecarts]
  );
  const pendingPrix = useMemo(
    () => demandesPrix.filter((d) => d.statut === 'Saisi'),
    [demandesPrix]
  );

  const totalPendingCount =
    pendingMvts.length + pendingEcarts.length + (canViewVal ? pendingPrix.length : 0);

  const overdueCount = useMemo(() => {
    const overdueMvts = pendingMvts.filter((m) =>
      isMouvementEnAttenteRetard(m.dateMouvement, delaiAlerteJours)
    ).length;
    const overdueEcarts = pendingEcarts.filter((e) =>
      isMouvementEnAttenteRetard(e.dateComptage, delaiAlerteJours)
    ).length;
    return overdueMvts + overdueEcarts;
  }, [pendingMvts, pendingEcarts, delaiAlerteJours]);

  // Notifications de refus pour le Magasinier (ses propres saisies refusées)
  const myRefusedCount = useMemo(() => {
    if (!actor) return 0;
    const mRef = mouvements.filter(
      (m) => m.creeParUid === actor.uid && getEffectiveMouvementStatut(m) === 'Refusé'
    ).length;
    const eRef = ecarts.filter(
      (e) => e.saisiParUid === actor.uid && e.statut === 'REFUSE'
    ).length;
    return mRef + eRef;
  }, [mouvements, ecarts, actor]);

  const kpis = useMemo(
    () => computeStockKpis(articles, mouvements, canViewVal),
    [articles, mouvements, canViewVal]
  );

  const articleById = useMemo(() => {
    const map = new Map<string, ArticleStock>();
    for (const a of articles) map.set(a.id, a);
    return map;
  }, [articles]);

  const filteredArticles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return articles.filter((a) => {
      if (!showArchived && !a.actif) return false;
      if (!q) return true;
      return (
        a.reference.toLowerCase().includes(q) ||
        a.designation.toLowerCase().includes(q) ||
        a.categorie.toLowerCase().includes(q)
      );
    });
  }, [articles, search, showArchived]);

  const filteredMouvements = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mouvements
      .filter((m) => {
        if (statutFilter !== 'Tous' && getEffectiveMouvementStatut(m) !== statutFilter) {
          return false;
        }
        if (!q) return true;
        return (
          m.numero.toLowerCase().includes(q) ||
          m.articleRef.toLowerCase().includes(q) ||
          m.articleDesignation.toLowerCase().includes(q) ||
          (m.tiersNom || '').toLowerCase().includes(q) ||
          (m.reference || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 80);
  }, [mouvements, search, statutFilter]);

  const filteredValidationMvts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mouvements.filter((m) => {
      const st = getEffectiveMouvementStatut(m);
      if (validationFilter !== 'Tous' && st !== validationFilter) return false;
      if (!q) return true;
      return (
        m.numero.toLowerCase().includes(q) ||
        m.articleRef.toLowerCase().includes(q) ||
        m.articleDesignation.toLowerCase().includes(q) ||
        m.creeParNom.toLowerCase().includes(q)
      );
    });
  }, [mouvements, search, validationFilter]);

  const filteredEcarts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ecarts.filter((e) => {
      if (validationFilter === 'Saisi' && e.statut !== 'EN_ATTENTE') return false;
      if (validationFilter === 'Validé' && e.statut !== 'VALIDE') return false;
      if (validationFilter === 'Refusé' && e.statut !== 'REFUSE') return false;
      if (!q) return true;
      return (
        e.articleRef.toLowerCase().includes(q) ||
        e.articleDesignation.toLowerCase().includes(q) ||
        e.saisiParNom.toLowerCase().includes(q) ||
        (e.motifComptage || '').toLowerCase().includes(q)
      );
    });
  }, [ecarts, search, validationFilter]);

  const filteredDemandesPrix = useMemo(() => {
    const q = search.trim().toLowerCase();
    return demandesPrix.filter((d) => {
      if (validationFilter !== 'Tous' && d.statut !== validationFilter) return false;
      if (!q) return true;
      return (
        d.articleRef.toLowerCase().includes(q) ||
        d.articleDesignation.toLowerCase().includes(q) ||
        d.creeParNom.toLowerCase().includes(q)
      );
    });
  }, [demandesPrix, search, validationFilter]);

  const selectablePendingMvts = useMemo(
    () =>
      actor && canValidate
        ? filteredValidationMvts.filter(
            (m) =>
              getEffectiveMouvementStatut(m) === 'Saisi' &&
              canValidateOwnEntry(actor, m.creeParUid)
          )
        : [],
    [filteredValidationMvts, actor, canValidate]
  );

  const selectedMvtArticle = useMemo(
    () => activeArticles.find((a) => a.id === mArticleId) || null,
    [activeArticles, mArticleId]
  );

  const showMvtPriceInput = mType === 'SORTIE' || canValidate;

  const mvtPreview = useMemo(() => {
    if (!selectedMvtArticle) return null;
    const qty = Number(mQty.replace(',', '.'));
    if (!Number.isFinite(qty) || qty <= 0) return null;
    const isOut = mType === 'SORTIE' || mType === 'AJUSTEMENT_MOINS';
    const effetImmediat = mType === 'ENTREE' || mType === 'SORTIE';
    const stockApres =
      Math.round(
        (isOut ? selectedMvtArticle.stockActuel - qty : selectedMvtArticle.stockActuel + qty) * 1000
      ) / 1000;
    const insufficient = effetImmediat && isOut && qty > selectedMvtArticle.stockActuel;

    const puCheck = showMvtPriceInput
      ? validateMontantFCFA(mPrixUnitaireStr, {
          allowZero: mType === 'AJUSTEMENT_PLUS' || mType === 'AJUSTEMENT_MOINS' || !canValidate,
        })
      : { valid: true, value: 0 };
    const pu = puCheck.valid ? puCheck.value : 0;
    const currentCmup = roundFCFA(selectedMvtArticle.coutMoyen ?? 0);
    const effectivePu = isOut && mType === 'AJUSTEMENT_MOINS' && pu === 0 ? currentCmup : pu;
    const montant = roundFCFA(qty * effectivePu);
    const newCmup =
      canViewVal && (mType === 'ENTREE' || (mType === 'AJUSTEMENT_PLUS' && pu > 0))
        ? computeNewCmupFCFA(selectedMvtArticle.stockActuel, currentCmup, qty, pu)
        : currentCmup;
    const marge = canViewVal && mType === 'SORTIE' ? roundFCFA((pu - currentCmup) * qty) : 0;
    return {
      qty,
      stockApres,
      effetImmediat,
      insufficient,
      montant,
      newCmup,
      marge,
      validPu: puCheck.valid,
    };
  }, [selectedMvtArticle, mQty, mPrixUnitaireStr, mType, showMvtPriceInput, canValidate, canViewVal]);

  const inventorySummary = useMemo(() => {
    let adjusted = 0;
    let netValue = 0;
    for (const a of activeArticles) {
      const raw = invCounts[a.id];
      const num =
        raw === undefined || raw.trim() === '' ? a.stockActuel : Number(raw.replace(',', '.'));
      if (!Number.isFinite(num) || num < 0) continue;
      const ecart = Math.round((num - a.stockActuel) * 1000) / 1000;
      if (ecart !== 0) {
        adjusted += 1;
        if (canViewVal) {
          netValue += roundFCFA(ecart * (a.coutMoyen ?? 0));
        }
      }
    }
    return { adjusted, netValue };
  }, [activeArticles, invCounts, canViewVal]);

  if (!session || access === 'none' || !actor) {
    return (
      <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-slate-600 dark:text-slate-300">
        Vous n’avez pas accès au module Stock et inventaire.
      </div>
    );
  }

  const openCreateArticle = () => {
    if (!canOperate) return;
    setEditingArticle(null);
    setARef(computeNextRefArticle(articles));
    setADesignation('');
    setACategorie(CATEGORIES_STOCK[0]);
    setAUnite(UNITES_STOCK[0]);
    setAStockInitial('0');
    setASeuil('5');
    setACoutMoyenStr('0');
    setAPrixVenteStr('0');
    setACompteStock(COMPTES_STOCK_SYSCOHADA[0].numero);
    setAError(null);
    setArticleModalOpen(true);
  };

  const openEditArticle = (art: ArticleStock) => {
    if (!canOperate) return;
    setEditingArticle(art);
    setARef(art.reference);
    setADesignation(art.designation);
    setACategorie(art.categorie);
    setAUnite(art.unite);
    setAStockInitial(String(art.stockActuel));
    setASeuil(String(art.seuilAlerte));
    setACoutMoyenStr(String(art.coutMoyen ?? 0));
    setAPrixVenteStr(String(art.prixVenteHT));
    setACompteStock(art.compteStock);
    setAError(null);
    setArticleModalOpen(true);
  };

  const openMouvementModal = (
    preselectedArticle?: ArticleStock,
    defaultType: Exclude<TypeMouvementStock, 'INVENTAIRE'> = 'ENTREE'
  ) => {
    if (!canOperate) return;
    const art = preselectedArticle || activeArticles[0] || null;
    setMArticleId(art?.id || '');
    setMType(defaultType);
    setMDate(getTodayISO());
    setMQty('1');
    setMPrixUnitaireStr(
      art
        ? defaultType === 'SORTIE'
          ? String(art.prixVenteHT || '')
          : canValidate
            ? String(art.coutMoyen ?? '')
            : ''
        : ''
    );
    setMTiersId('');
    setMTiersNomLibre('');
    setMReference('');
    setMMotif('');
    setMError(null);
    setMvtModalOpen(true);
  };

  const openInventaireModal = () => {
    if (!canOperate) return;
    const map: Record<string, string> = {};
    for (const a of activeArticles) {
      map[a.id] = String(a.stockActuel);
    }
    setInvCounts(map);
    setInvDate(getTodayISO());
    setInvMotif('Inventaire physique');
    setInvError(null);
    setInvModalOpen(true);
  };

  const openValArticleModal = (art: ArticleStock) => {
    if (!canValidate) return;
    setValArticleTarget(art);
    setValCmupStr(String(art.coutMoyen ?? 0));
    setValDernierPaStr(String(art.dernierPrixAchat ?? art.coutMoyen ?? 0));
    setValMotif('');
    setValError(null);
  };

  const openValMvtModal = (m: MouvementStock) => {
    if (!canValidate) return;
    const art = articleById.get(m.articleId);
    setValMvtTarget(m);
    setValMvtPaStr(String(m.prixAchatUnitaire ?? art?.dernierPrixAchat ?? art?.coutMoyen ?? ''));
    setValMvtError(null);
  };

  const handleSaveDelai = async () => {
    if (!canValidate) return;
    setError(null);
    setFeedback(null);
    const parsed = Math.round(Number(delaiInput));
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 90) {
      setError('Le délai de rappel doit être un entier entre 1 et 90 jours.');
      return;
    }
    setSavingDelai(true);
    try {
      await saveParametresStock({
        entrepriseId: session.entreprise.id,
        actor,
        delaiAlerteJours: parsed,
      });
      setDelaiAlerteJours(parsed);
      setFeedback(`Délai de rappel mis à jour : ${parsed} jour(s).`);
    } catch (err) {
      setError(formatReadableError(err, 'Impossible de sauvegarder le délai.'));
    } finally {
      setSavingDelai(false);
    }
  };

  const handleMigrateLegacy = async () => {
    if (!canValidate || legacyCount === 0) return;
    setMigrating(true);
    setError(null);
    setFeedback(null);
    try {
      const count = await migrerStatutsMouvementsStock({
        entrepriseId: session.entreprise.id,
        actor,
        mouvements,
      });
      setFeedback(
        `${count} mouvement(s) existant(s) migré(s) au statut Validé de manière non destructive.`
      );
      await loadData();
    } catch (err) {
      setError(formatReadableError(err, 'Échec de la migration des statuts.'));
    } finally {
      setMigrating(false);
    }
  };

  const handleToggleMvtSelection = (id: string) => {
    setSelectedMvtIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleAllMvts = () => {
    if (selectedMvtIds.size === selectablePendingMvts.length && selectablePendingMvts.length > 0) {
      setSelectedMvtIds(new Set());
    } else {
      setSelectedMvtIds(new Set(selectablePendingMvts.map((m) => m.id)));
    }
  };

  const handleBatchValidate = async () => {
    if (!canValidate || selectedMvtIds.size === 0) return;
    setBatchValidating(true);
    setError(null);
    setFeedback(null);
    try {
      const targets = mouvements.filter((m) => selectedMvtIds.has(m.id));
      const res = await validerLotMouvementsStock({
        entrepriseId: session.entreprise.id,
        actor,
        mouvements: targets,
        articleMap: new Map(articleById),
        creerEcritureCaisse: creerCaisseValidation,
        modePaiementCaisse,
      });
      const parts = [`${res.validatedCount} mouvement(s) validé(s)`];
      if (res.caisseCreatedCount > 0) {
        parts.push(`${res.caisseCreatedCount} écriture(s) de caisse créée(s)`);
      }
      if (res.skippedSelfCount > 0) {
        parts.push(`${res.skippedSelfCount} ignoré(s) (propre saisie)`);
      }
      setFeedback(parts.join(' · ') + '.');
      if (res.errors.length > 0) {
        setError(`Certaines lignes n’ont pas pu être validées : ${res.errors.join(' | ')}`);
      }
      await loadData();
    } catch (err) {
      setError(formatReadableError(err, 'Erreur lors de la validation par lot.'));
    } finally {
      setBatchValidating(false);
    }
  };

  const handleSaveArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canOperate) return;
    setAError(null);
    setFeedback(null);

    const stockInitNum = Number(aStockInitial.replace(',', '.'));
    const seuilNum = Number(aSeuil.replace(',', '.'));
    if (!editingArticle && (!Number.isFinite(stockInitNum) || stockInitNum < 0)) {
      setAError('Le stock initial doit être un nombre supérieur ou égal à 0.');
      return;
    }
    if (!Number.isFinite(seuilNum) || seuilNum < 0) {
      setAError('Le seuil d’alerte doit être un nombre supérieur ou égal à 0.');
      return;
    }

    setASaving(true);
    try {
      await saveArticleStock({
        entrepriseId: session.entreprise.id,
        actor,
        existingArticles: articles,
        existingMouvements: mouvements,
        input: {
          id: editingArticle?.id,
          reference: aRef,
          designation: aDesignation,
          categorie: aCategorie,
          unite: aUnite,
          seuilAlerte: seuilNum,
          coutMoyen: canValidate && !editingArticle ? aCoutMoyenStr || '0' : undefined,
          prixVenteHT: aPrixVenteStr || '0',
          compteStock: aCompteStock,
          stockInitial: editingArticle ? undefined : stockInitNum,
        },
      });
      setArticleModalOpen(false);
      setFeedback(
        editingArticle
          ? 'Article mis à jour.'
          : canValidate
            ? 'Nouvel article ajouté au stock.'
            : 'Nouvel article ajouté. La valorisation du coût d’achat sera complétée par le Comptable.'
      );
      await loadData();
    } catch (err) {
      setAError(formatReadableError(err, 'Impossible d’enregistrer l’article.'));
    } finally {
      setASaving(false);
    }
  };

  const handleArchiveToggle = async (art: ArticleStock) => {
    if (!canValidate) return;
    setError(null);
    setFeedback(null);
    try {
      await archiveOrRestoreArticleStock({
        entrepriseId: session.entreprise.id,
        actor,
        article: art,
        actif: !art.actif,
      });
      setFeedback(
        art.actif ? `Article ${art.reference} archivé.` : `Article ${art.reference} restauré.`
      );
      await loadData();
    } catch (err) {
      setError(formatReadableError(err, 'Action impossible.'));
    }
  };

  const handleSaveMouvement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canOperate) return;
    setMError(null);
    setFeedback(null);

    if (!selectedMvtArticle) {
      setMError('Sélectionnez un article.');
      return;
    }
    const qtyNum = Number(mQty.replace(',', '.'));
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      setMError('La quantité doit être strictement supérieure à 0.');
      return;
    }

    const tiers = canReadTiers ? tiersList.find((t) => t.id === mTiersId) || null : null;
    setMSaving(true);
    try {
      const numero = await enregistrerMouvementStock({
        entrepriseId: session.entreprise.id,
        actor,
        article: selectedMvtArticle,
        existingMouvements: mouvements,
        type: mType,
        dateMouvement: mDate,
        quantite: qtyNum,
        prixUnitaire: showMvtPriceInput ? mPrixUnitaireStr : undefined,
        tiersId: tiers?.id || '',
        tiersNom: canReadTiers ? tiers?.nom || '' : mTiersNomLibre.trim(),
        reference: mReference,
        motif: mMotif,
      });
      setMvtModalOpen(false);
      setFeedback(
        mType === 'ENTREE' || mType === 'SORTIE'
          ? `Mouvement ${numero} enregistré (statut Saisi) : effet immédiat sur les quantités, en attente de contrôle comptable.`
          : `Ajustement ${numero} enregistré (statut Saisi) : aucun effet sur le stock ni sur la valeur tant qu’il n’est pas validé.`
      );
      await loadData();
    } catch (err) {
      setMError(formatReadableError(err, 'Impossible d’enregistrer le mouvement.'));
    } finally {
      setMSaving(false);
    }
  };

  const handleSubmitInventaire = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canOperate) return;
    setInvError(null);
    setFeedback(null);

    const items = activeArticles.map((article) => {
      const raw = invCounts[article.id];
      const parsed =
        raw === undefined || raw.trim() === ''
          ? article.stockActuel
          : Number(raw.replace(',', '.'));
      return { article, stockPhysique: parsed };
    });

    setInvSaving(true);
    try {
      const res = await soumettreComptageInventaire({
        entrepriseId: session.entreprise.id,
        actor,
        dateComptage: invDate,
        motif: invMotif,
        items,
      });
      setInvModalOpen(false);
      if (res.pendingCount === 0) {
        setFeedback('Aucun écart constaté : les stocks correspondent déjà au comptage physique.');
      } else {
        setFeedback(
          `${res.pendingCount} écart(s) enregistré(s) « en attente de validation ». Le stock officiel et sa valeur ne seront mis à jour qu’après validation comptable.`
        );
        setActiveTab('validation');
        setValidationFilter('Saisi');
      }
      await loadData();
    } catch (err) {
      setInvError(formatReadableError(err, 'Impossible d’enregistrer le comptage d’inventaire.'));
    } finally {
      setInvSaving(false);
    }
  };

  const handleConfirmDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canValidate || !decisionTarget) return;
    setDecisionError(null);
    setFeedback(null);
    setDecisionSaving(true);
    try {
      if (decisionTarget.kind === 'mouvement') {
        const m = decisionTarget.item;
        const art = articleById.get(m.articleId);
        if (decisionTarget.mode === 'Validé') {
          if (!art) throw new Error('Article associé introuvable.');
          const res = await validerMouvementStock({
            entrepriseId: session.entreprise.id,
            actor,
            mouvement: m,
            article: art,
            creerEcritureCaisse: decisionCreateCaisse,
            modePaiementCaisse: decisionModeCaisse,
            motifDecision: decisionMotif,
          });
          setFeedback(
            `Mouvement ${m.numero} validé et verrouillé${
              res.ecritureCaisseCreee ? ' · écriture de caisse liée créée.' : '.'
            }`
          );
        } else {
          await refuserMouvementStock({
            entrepriseId: session.entreprise.id,
            actor,
            mouvement: m,
            article: art,
            motifDecision: decisionMotif,
          });
          setFeedback(`Mouvement ${m.numero} refusé. Le magasinier en sera notifié.`);
        }
      } else if (decisionTarget.kind === 'ecart') {
        const ec = decisionTarget.item;
        if (decisionTarget.mode === 'Validé') {
          const art = articleById.get(ec.articleId);
          if (!art) throw new Error('Article associé introuvable.');
          const num = await validerEcartInventaire({
            entrepriseId: session.entreprise.id,
            actor,
            ecart: ec,
            article: art,
            existingMouvements: mouvements,
            motifDecision: decisionMotif,
          });
          setFeedback(
            `Écart validé pour ${ec.articleRef} : mouvement ${num} créé et stock officiel mis à jour.`
          );
        } else {
          await refuserEcartInventaire({
            entrepriseId: session.entreprise.id,
            actor,
            ecart: ec,
            motifDecision: decisionMotif,
          });
          setFeedback(`Écart refusé pour ${ec.articleRef}. Le stock officiel reste inchangé.`);
        }
      } else {
        const dp = decisionTarget.item;
        if (decisionTarget.mode === 'Validé') {
          await validerDemandePrixAchat({
            entrepriseId: session.entreprise.id,
            actor,
            demande: dp,
            article: articleById.get(dp.articleId),
            motifDecision: decisionMotif,
          });
          setFeedback(`Changement de prix d’achat validé pour ${dp.articleRef}.`);
        } else {
          await refuserDemandePrixAchat({
            entrepriseId: session.entreprise.id,
            actor,
            demande: dp,
            motifDecision: decisionMotif,
          });
          setFeedback(`Demande de prix d’achat refusée pour ${dp.articleRef}. Valeur inchangée.`);
        }
      }
      setDecisionTarget(null);
      await loadData();
    } catch (err) {
      setDecisionError(formatReadableError(err, 'Impossible de traiter cette décision.'));
    } finally {
      setDecisionSaving(false);
    }
  };

  const handleSaveValArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canValidate || !valArticleTarget) return;
    setValError(null);
    setFeedback(null);
    setValSaving(true);
    try {
      await creerDemandePrixAchat({
        entrepriseId: session.entreprise.id,
        actor,
        article: valArticleTarget,
        nouveauCmup: valCmupStr || '0',
        nouveauPrixAchat: valDernierPaStr || '0',
        motif: valMotif,
      });
      setFeedback(
        `Proposition de changement de prix d’achat créée pour ${valArticleTarget.reference} (en attente de validation).`
      );
      setValArticleTarget(null);
      setActiveTab('validation');
      setValidationFilter('Saisi');
      await loadData();
    } catch (err) {
      setValError(formatReadableError(err, 'Impossible de créer la demande de prix d’achat.'));
    } finally {
      setValSaving(false);
    }
  };

  const handleSaveValMvt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canValidate || !valMvtTarget) return;
    const art = articleById.get(valMvtTarget.articleId);
    if (!art) {
      setValMvtError('Article associé introuvable.');
      return;
    }
    setValMvtError(null);
    setFeedback(null);
    setValMvtSaving(true);
    try {
      await valoriserMouvementStock({
        entrepriseId: session.entreprise.id,
        actor,
        article: art,
        mouvement: valMvtTarget,
        prixAchatUnitaire: valMvtPaStr || '0',
      });
      setFeedback(`Mouvement ${valMvtTarget.numero} valorisé.`);
      setValMvtTarget(null);
      await loadData();
    } catch (err) {
      setValMvtError(formatReadableError(err, 'Impossible de valoriser ce mouvement.'));
    } finally {
      setValMvtSaving(false);
    }
  };

  const handleConfirmReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canOperate || !reverseTarget) return;
    const art = articleById.get(reverseTarget.articleId);
    if (!art) {
      setReverseError('Article associé introuvable.');
      return;
    }
    setReverseError(null);
    setFeedback(null);
    setReverseSaving(true);
    try {
      const num = await creerContrepassationMouvement({
        entrepriseId: session.entreprise.id,
        actor,
        mouvementOrigine: reverseTarget,
        article: art,
        existingMouvements: mouvements,
        motif: reverseMotif,
      });
      setReverseTarget(null);
      setFeedback(
        `Mouvement inverse ${num} créé (statut Saisi) pour corriger ${reverseTarget.numero}.`
      );
      await loadData();
    } catch (err) {
      setReverseError(formatReadableError(err, 'Impossible de créer le mouvement inverse.'));
    } finally {
      setReverseSaving(false);
    }
  };

  const todayFormatted = formatLongDateFR(new Date());
  const articleColCount = 7 + (canViewVal ? 2 : 0) + (canOperate ? 1 : 0);
  const mvtColCount = canViewVal ? 12 : 10;

  return (
    <div className="space-y-4">
      {/* En-tête */}
      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
        <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Stock et inventaire
        </h2>
        <span className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          {todayFormatted}
        </span>
      </div>

      {/* Notifications de refus pour le Magasinier */}
      {myRefusedCount > 0 && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm text-red-800 dark:text-red-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              <strong>{myRefusedCount}</strong> saisie(s) refusée(s) par la comptabilité — consultez le motif pour corriger ou resoumettre.
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setActiveTab('validation');
              setValidationFilter('Refusé');
            }}
            className="text-xs font-semibold underline self-start sm:self-auto"
          >
            Voir les motifs
          </button>
        </div>
      )}

      {/* Alerte délai dépassé pour Comptable / Admin */}
      {canValidate && overdueCount > 0 && (
        <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm text-amber-900 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              <strong>{overdueCount}</strong> saisie(s) en attente de validation depuis plus de{' '}
              <strong>{delaiAlerteJours} jour(s)</strong>.
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setActiveTab('validation');
              setValidationFilter('Saisi');
            }}
            className="text-xs font-semibold underline self-start sm:self-auto"
          >
            Ouvrir « À valider »
          </button>
        </div>
      )}

      {/* Bandeau migration non destructive pour anciens mouvements sans statut */}
      {canValidate && legacyCount > 0 && (
        <div className="p-3 rounded-lg bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm text-[#7c2d12] dark:text-orange-200">
          <span>
            <strong>{legacyCount}</strong> ancien(s) mouvement(s) sans champ « statut » détecté(s) — affichés comme Validé par défaut.
          </span>
          <button
            type="button"
            disabled={migrating}
            onClick={() => void handleMigrateLegacy()}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium disabled:opacity-60 ${BRAND_COLORS.primaryBtn}`}
          >
            {migrating ? 'Migration...' : 'Migrer au statut Validé'}
          </button>
        </div>
      )}

      {/* Onglets */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('catalogue')}
          className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-sm font-medium transition-colors ${
            activeTab === 'catalogue'
              ? BRAND_COLORS.primaryBtn
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          Stock & mouvements
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('validation')}
          className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-sm font-medium inline-flex items-center gap-2 transition-colors ${
            activeTab === 'validation'
              ? BRAND_COLORS.primaryBtn
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <span>{isMagasinier ? 'Suivi & refus' : 'À valider'}</span>
          {totalPendingCount > 0 && (
            <span
              className={`min-w-[20px] h-5 px-1.5 rounded-md text-xs font-bold tabular-nums inline-flex items-center justify-center ${
                activeTab === 'validation'
                  ? 'bg-white text-[#c94705]'
                  : 'bg-[#c2410c] text-white'
              }`}
            >
              {totalPendingCount}
            </span>
          )}
        </button>
      </div>

      {/* Barre de recherche et actions */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              activeTab === 'validation'
                ? 'Rechercher une saisie, un article ou un utilisateur...'
                : 'Rechercher un article...'
            }
            className={`w-full min-h-[42px] pl-10 pr-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm ${BRAND_COLORS.inputFocus}`}
          />
        </div>
        {canOperate && (
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={openCreateArticle}
              className={`min-h-[42px] px-4 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${BRAND_COLORS.primaryBtn}`}
            >
              <Plus className="w-4 h-4" />
              <span>Article</span>
            </button>
            <button
              type="button"
              onClick={() => openMouvementModal()}
              disabled={activeArticles.length === 0}
              className={`min-h-[42px] px-4 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 ${BRAND_COLORS.primaryBtn}`}
            >
              <Plus className="w-4 h-4" />
              <span>Mouvement</span>
            </button>
            <button
              type="button"
              onClick={openInventaireModal}
              disabled={activeArticles.length === 0}
              className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium text-slate-800 dark:text-slate-100 whitespace-nowrap disabled:opacity-50"
            >
              Inventaire
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-sm text-red-700 dark:text-red-200">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 text-sm text-emerald-800 dark:text-emerald-200">
          {feedback}
        </div>
      )}

      {/* KPIs strictement filtrés par rôle */}
      <div
        className={`grid grid-cols-1 sm:grid-cols-2 ${
          canViewVal ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
        } gap-3`}
      >
        {canViewVal && (
          <div className="p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Valeur du stock (coût moyen)
            </p>
            <p className={`mt-2 text-2xl font-bold font-mono tabular-nums ${BRAND_COLORS.kpiValueText}`}>
              {formatFCFA(kpis.valeurStock)}
            </p>
          </div>
        )}
        <div className="p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <p className="text-xs text-slate-500 dark:text-slate-400">Articles</p>
          <p className={`mt-2 text-2xl font-bold font-mono tabular-nums ${BRAND_COLORS.kpiValueText}`}>
            {kpis.nbArticles}
          </p>
        </div>
        <div className="p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <p className="text-xs text-slate-500 dark:text-slate-400">Stock bas ou rupture</p>
          <p
            className={`mt-2 text-2xl font-bold font-mono tabular-nums ${
              kpis.nbAlerte > 0 ? 'text-[#c2410c] dark:text-orange-400' : BRAND_COLORS.kpiValueText
            }`}
          >
            {kpis.nbAlerte}
          </p>
        </div>
        {canViewVal ? (
          <div className="p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <p className="text-xs text-slate-500 dark:text-slate-400">Marge sur ventes (cumul)</p>
            <p
              className={`mt-2 text-2xl font-bold font-mono tabular-nums ${
                kpis.margeVentes < 0
                  ? 'text-red-600 dark:text-red-400'
                  : kpis.margeVentes > 0
                    ? 'text-[#4f7d2b] dark:text-emerald-400'
                    : BRAND_COLORS.kpiValueText
              }`}
            >
              {formatFCFA(kpis.margeVentes)}
            </p>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setActiveTab('validation')}
            className="text-left p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
          >
            <p className="text-xs text-slate-500 dark:text-slate-400">En attente / Refusés</p>
            <p
              className={`mt-2 text-2xl font-bold font-mono tabular-nums ${
                totalPendingCount + myRefusedCount > 0
                  ? 'text-[#c2410c] dark:text-orange-400'
                  : BRAND_COLORS.kpiValueText
              }`}
            >
              {totalPendingCount}
              {myRefusedCount > 0 && (
                <span className="ml-2 text-sm font-semibold text-red-600 dark:text-red-400">
                  ({myRefusedCount} refus)
                </span>
              )}
            </p>
          </button>
        )}
      </div>

      {activeTab === 'catalogue' ? (
        <>
          {/* Tableau Articles */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Articles</h3>
              {archivedCount > 0 && (
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showArchived}
                    onChange={(e) => setShowArchived(e.target.checked)}
                    className={BRAND_COLORS.checkboxAccent}
                  />
                  <span>Afficher les archivés ({archivedCount})</span>
                </label>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="px-4 sm:px-5 py-2.5 whitespace-nowrap">Réf.</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Article</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Catégorie</th>
                    <th className="px-3 py-2.5 whitespace-nowrap text-right">Stock</th>
                    <th className="px-3 py-2.5 whitespace-nowrap text-right">Seuil</th>
                    {canViewVal && (
                      <>
                        <th className="px-3 py-2.5 whitespace-nowrap text-right">Coût moyen</th>
                        <th className="px-3 py-2.5 whitespace-nowrap text-right">Valeur</th>
                      </>
                    )}
                    <th className="px-3 py-2.5 whitespace-nowrap text-right">Prix de vente</th>
                    <th className="px-4 sm:px-5 py-2.5 whitespace-nowrap">État</th>
                    {canOperate && (
                      <th className="px-3 py-2.5 text-right whitespace-nowrap">Actions</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs sm:text-sm">
                  {loading ? (
                    <tr>
                      <td colSpan={articleColCount} className="px-5 py-6 text-slate-500">
                        Chargement...
                      </td>
                    </tr>
                  ) : filteredArticles.length === 0 ? (
                    <tr>
                      <td
                        colSpan={articleColCount}
                        className="px-5 py-5 text-slate-500 dark:text-slate-400"
                      >
                        Aucun article.
                      </td>
                    </tr>
                  ) : (
                    filteredArticles.map((art) => {
                      const etat = getEtatStock(art.stockActuel, art.seuilAlerte);
                      const valeur = canViewVal
                        ? computeValeurArticleFCFA(art.stockActuel, art.coutMoyen ?? 0)
                        : 0;
                      return (
                        <tr
                          key={art.id}
                          className={`hover:bg-slate-50/70 dark:hover:bg-slate-800/40 ${
                            !art.actif ? 'opacity-60' : ''
                          }`}
                        >
                          <td className="px-4 sm:px-5 py-3 font-mono text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {art.reference}
                          </td>
                          <td className="px-3 py-3 font-medium text-slate-900 dark:text-white">
                            {art.designation}
                            {!art.actif && (
                              <span className="ml-2 text-[11px] font-normal text-slate-500">
                                (archivé)
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {art.categorie}
                          </td>
                          <td className="px-3 py-3 font-mono tabular-nums text-right whitespace-nowrap">
                            {formatQty(art.stockActuel, art.unite)}
                          </td>
                          <td className="px-3 py-3 font-mono tabular-nums text-right text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {formatQty(art.seuilAlerte)}
                          </td>
                          {canViewVal && (
                            <>
                              <td className="px-3 py-3 font-mono tabular-nums text-right whitespace-nowrap">
                                {formatFCFA(art.coutMoyen ?? 0)}
                              </td>
                              <td className="px-3 py-3 font-mono tabular-nums text-right font-medium whitespace-nowrap">
                                {formatFCFA(valeur)}
                              </td>
                            </>
                          )}
                          <td className="px-3 py-3 font-mono tabular-nums text-right whitespace-nowrap">
                            {formatFCFA(art.prixVenteHT)}
                          </td>
                          <td
                            className={`px-4 sm:px-5 py-3 text-xs font-semibold whitespace-nowrap ${
                              art.actif ? ETAT_COLOR[etat] : 'text-slate-500'
                            }`}
                          >
                            {art.actif ? etat : 'Archivé'}
                          </td>
                          {canOperate && (
                            <td className="px-3 py-2 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                {art.actif && (
                                  <button
                                    type="button"
                                    title="Enregistrer un mouvement"
                                    onClick={() => openMouvementModal(art, 'ENTREE')}
                                    className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-[#c94705] dark:text-[#ff9254] hover:bg-orange-50 dark:hover:bg-orange-950/40"
                                  >
                                    <ArrowLeftRight className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {canValidate && (
                                  <button
                                    type="button"
                                    title="Proposer un changement de prix d’achat / CMUP"
                                    onClick={() => openValArticleModal(art)}
                                    className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                                  >
                                    <Coins className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  title="Modifier l’article"
                                  onClick={() => openEditArticle(art)}
                                  className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                {canValidate && (
                                  <button
                                    type="button"
                                    title={art.actif ? 'Archiver' : 'Restaurer'}
                                    onClick={() => void handleArchiveToggle(art)}
                                    className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                                  >
                                    {art.actif ? (
                                      <Archive className="w-3.5 h-3.5" />
                                    ) : (
                                      <ArchiveRestore className="w-3.5 h-3.5 text-[#4f7d2b] dark:text-emerald-400" />
                                    )}
                                  </button>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Tableau Derniers mouvements */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Derniers mouvements
              </h3>
              <select
                value={statutFilter}
                onChange={(e) => setStatutFilter(e.target.value as 'Tous' | StatutMouvementStock)}
                className={`min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs ${BRAND_COLORS.inputFocus}`}
              >
                <option value="Tous">Tous les statuts</option>
                <option value="Saisi">Saisi</option>
                <option value="Validé">Validé</option>
                <option value="Refusé">Refusé</option>
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="px-4 sm:px-5 py-2.5 whitespace-nowrap">Date</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">N°</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Article</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Type</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Statut</th>
                    <th className="px-3 py-2.5 whitespace-nowrap text-right">Qté</th>
                    <th className="px-3 py-2.5 whitespace-nowrap text-right">
                      {canViewVal ? 'Prix unitaire' : 'Prix vente'}
                    </th>
                    <th className="px-3 py-2.5 whitespace-nowrap text-right">
                      {canViewVal ? 'Montant' : 'Total vente'}
                    </th>
                    {canViewVal && (
                      <th className="px-3 py-2.5 whitespace-nowrap text-right">Marge</th>
                    )}
                    <th className="px-3 py-2.5 whitespace-nowrap">Tiers / Réf.</th>
                    {canViewVal && <th className="px-3 py-2.5 whitespace-nowrap">Caisse</th>}
                    {canOperate && <th className="px-3 py-2.5 text-right whitespace-nowrap">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs sm:text-sm">
                  {loading ? (
                    <tr>
                      <td colSpan={mvtColCount} className="px-5 py-6 text-slate-500">
                        Chargement...
                      </td>
                    </tr>
                  ) : filteredMouvements.length === 0 ? (
                    <tr>
                      <td
                        colSpan={mvtColCount}
                        className="px-5 py-5 text-slate-500 dark:text-slate-400"
                      >
                        Aucun mouvement.
                      </td>
                    </tr>
                  ) : (
                    filteredMouvements.map((m) => {
                      const st = getEffectiveMouvementStatut(m);
                      const isOut = m.type === 'SORTIE' || m.type === 'AJUSTEMENT_MOINS';
                      const qtyDisplay =
                        m.type === 'INVENTAIRE'
                          ? `${m.quantite > 0 ? '+' : ''}${formatQty(m.quantite)}`
                          : `${isOut ? '−' : '+'}${formatQty(m.quantite)}`;

                      const unitDisplay = canViewVal
                        ? m.type === 'SORTIE'
                          ? formatFCFA(m.prixVenteUnitaire)
                          : m.valorise
                            ? formatFCFA(m.prixAchatUnitaire ?? 0)
                            : 'À valoriser'
                        : m.type === 'SORTIE' && m.prixVenteUnitaire > 0
                          ? formatFCFA(m.prixVenteUnitaire)
                          : '—';

                      const amountDisplay = canViewVal
                        ? m.type === 'SORTIE'
                          ? formatFCFA(m.montantVente)
                          : m.valorise
                            ? formatFCFA(m.montantCout ?? 0)
                            : '—'
                        : m.type === 'SORTIE' && m.montantVente > 0
                          ? formatFCFA(m.montantVente)
                          : '—';

                      const needsValorisation =
                        canValidate &&
                        !m.valorise &&
                        (m.type === 'ENTREE' || m.type === 'AJUSTEMENT_PLUS');

                      return (
                        <tr key={m.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-4 sm:px-5 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {formatDateFR(m.dateMouvement)}
                          </td>
                          <td className="px-3 py-3 font-mono text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {m.numero}
                            {m.estContrepassation && (
                              <span className="ml-1 text-[10px] font-sans text-violet-600 dark:text-violet-400">
                                (inverse)
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3">
                            <span className="font-medium text-slate-900 dark:text-white">
                              {m.articleDesignation}
                            </span>
                            <span className="ml-1.5 font-mono text-[11px] text-slate-400">
                              {m.articleRef}
                            </span>
                          </td>
                          <td
                            className={`px-3 py-3 text-xs font-semibold whitespace-nowrap ${MVT_COLOR[m.type]}`}
                          >
                            {TYPE_MOUVEMENT_LABEL[m.type]}
                            {!m.effetStockApplique && st === 'Saisi' && (
                              <span className="block text-[10px] font-normal text-slate-400">
                                sans effet stock
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-xs whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 font-semibold ${STATUT_MVT_COLOR[st]}`}
                            >
                              {st === 'Validé' && <Lock className="w-3 h-3" />}
                              {STATUT_MOUVEMENT_LABEL[st]}
                            </span>
                          </td>
                          <td
                            className={`px-3 py-3 font-mono tabular-nums text-right font-medium whitespace-nowrap ${MVT_COLOR[m.type]}`}
                          >
                            {qtyDisplay}
                          </td>
                          <td className="px-3 py-3 font-mono tabular-nums text-right whitespace-nowrap">
                            {needsValorisation ? (
                              <button
                                type="button"
                                onClick={() => openValMvtModal(m)}
                                className="text-xs font-sans font-semibold text-[#c2410c] dark:text-orange-400 hover:underline"
                              >
                                Valoriser
                              </button>
                            ) : (
                              unitDisplay
                            )}
                          </td>
                          <td className="px-3 py-3 font-mono tabular-nums text-right font-medium whitespace-nowrap">
                            {amountDisplay}
                          </td>
                          {canViewVal && (
                            <td
                              className={`px-3 py-3 font-mono tabular-nums text-right whitespace-nowrap ${
                                m.type === 'SORTIE' && st !== 'Refusé'
                                  ? (m.marge ?? 0) < 0
                                    ? 'text-red-600 dark:text-red-400'
                                    : (m.marge ?? 0) > 0
                                      ? 'text-[#4f7d2b] dark:text-emerald-400'
                                      : 'text-slate-500'
                                  : 'text-slate-400'
                              }`}
                            >
                              {m.type === 'SORTIE' && m.valorise && st !== 'Refusé'
                                ? formatFCFA(m.marge ?? 0)
                                : '—'}
                            </td>
                          )}
                          <td className="px-3 py-3 text-xs text-slate-600 dark:text-slate-300">
                            <div>{m.tiersNom || '—'}</div>
                            {m.reference && (
                              <div className="font-mono text-[11px] text-slate-400">
                                {m.reference}
                              </div>
                            )}
                          </td>
                          {canViewVal && (
                            <td className="px-3 py-3 text-xs whitespace-nowrap">
                              {m.ecritureCaisseId ? (
                                <span className="text-[#4f7d2b] dark:text-emerald-400 font-medium">
                                  Liée
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          )}
                          {canOperate && (
                            <td className="px-3 py-2 text-right whitespace-nowrap">
                              {st === 'Validé' && articleById.get(m.articleId)?.actif ? (
                                <button
                                  type="button"
                                  title="Corriger via un mouvement inverse (contrepassation)"
                                  onClick={() => {
                                    setReverseTarget(m);
                                    setReverseMotif('');
                                    setReverseError(null);
                                  }}
                                  className="min-h-[32px] px-2 rounded-lg text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Inverser</span>
                                </button>
                              ) : (
                                <span className="text-xs text-slate-400">—</span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        /* Onglet À valider / Suivi & refus */
        <div className="space-y-4">
          {/* Barre de filtre + délai paramétrable + validation en lot */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(['Saisi', 'Tous', 'Validé', 'Refusé'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setValidationFilter(st)}
                  className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                    validationFilter === st
                      ? BRAND_COLORS.primaryBtn
                      : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {st === 'Saisi' ? `En attente (${totalPendingCount})` : st}
                </button>
              ))}
            </div>

            {canValidate && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400">Rappel après :</span>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={delaiInput}
                  onChange={(e) => setDelaiInput(e.target.value)}
                  className={`w-16 min-h-[34px] px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-center ${BRAND_COLORS.inputFocus}`}
                />
                <span className="text-slate-500 dark:text-slate-400">j.</span>
                <button
                  type="button"
                  disabled={savingDelai}
                  onClick={() => void handleSaveDelai()}
                  className="min-h-[34px] px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium disabled:opacity-50"
                >
                  Enregistrer
                </button>
              </div>
            )}
          </div>

          {/* Action de validation en lot + liaison caisse (Comptable / Admin uniquement) */}
          {canValidate && selectablePendingMvts.length > 0 && (
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none font-medium text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={creerCaisseValidation}
                    onChange={(e) => setCreerCaisseValidation(e.target.checked)}
                    className={BRAND_COLORS.checkboxAccent}
                  />
                  <span>Créer l’écriture de caisse liée lors de la validation</span>
                </label>
                {creerCaisseValidation && (
                  <select
                    value={modePaiementCaisse}
                    onChange={(e) => setModePaiementCaisse(e.target.value as ModePaiement)}
                    className={`min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ${BRAND_COLORS.inputFocus}`}
                  >
                    {MODES_PAIEMENT.map((mp) => (
                      <option key={mp} value={mp}>
                        {mp}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <button
                type="button"
                disabled={selectedMvtIds.size === 0 || batchValidating}
                onClick={() => void handleBatchValidate()}
                className="min-h-[36px] px-4 py-1.5 rounded-lg bg-[#4f7d2b] hover:bg-[#3f6522] text-white font-medium disabled:opacity-50 inline-flex items-center gap-1.5 self-start sm:self-auto"
              >
                <Check className="w-3.5 h-3.5" />
                <span>
                  {batchValidating
                    ? 'Validation...'
                    : `Valider la sélection (${selectedMvtIds.size})`}
                </span>
              </button>
            </div>
          )}

          {/* Section 1 : Mouvements à valider / suivis */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Mouvements ({filteredValidationMvts.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {canValidate && (
                      <th className="px-3 py-2.5 w-10">
                        <input
                          type="checkbox"
                          checked={
                            selectablePendingMvts.length > 0 &&
                            selectedMvtIds.size === selectablePendingMvts.length
                          }
                          onChange={handleToggleAllMvts}
                          className={BRAND_COLORS.checkboxAccent}
                          aria-label="Tout sélectionner"
                        />
                      </th>
                    )}
                    <th className="px-3 py-2.5 whitespace-nowrap">Date</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">N° / Article</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Type</th>
                    <th className="px-3 py-2.5 whitespace-nowrap text-right">Qté</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Saisi par</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Statut</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Motif / Décision</th>
                    {canValidate && (
                      <th className="px-4 py-2.5 text-right whitespace-nowrap">Action</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs sm:text-sm">
                  {filteredValidationMvts.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canValidate ? 9 : 7}
                        className="px-5 py-5 text-slate-500 dark:text-slate-400"
                      >
                        Aucun mouvement pour ce filtre.
                      </td>
                    </tr>
                  ) : (
                    filteredValidationMvts.map((m) => {
                      const st = getEffectiveMouvementStatut(m);
                      const isOverdue =
                        st === 'Saisi' &&
                        isMouvementEnAttenteRetard(m.dateMouvement, delaiAlerteJours);
                      const days = st === 'Saisi' ? computeDaysPending(m.dateMouvement) : 0;
                      const allowedOwn = canValidateOwnEntry(actor, m.creeParUid);
                      return (
                        <tr key={m.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          {canValidate && (
                            <td className="px-3 py-3">
                              {st === 'Saisi' && allowedOwn && (
                                <input
                                  type="checkbox"
                                  checked={selectedMvtIds.has(m.id)}
                                  onChange={() => handleToggleMvtSelection(m.id)}
                                  className={BRAND_COLORS.checkboxAccent}
                                />
                              )}
                            </td>
                          )}
                          <td className="px-3 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                            {formatDateFR(m.dateMouvement)}
                            {isOverdue && (
                              <span className="block text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                                +{days} j.
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3">
                            <span className="font-mono text-xs text-slate-500">{m.numero}</span>
                            <span className="block font-medium text-slate-900 dark:text-white">
                              {m.articleDesignation} ({m.articleRef})
                            </span>
                          </td>
                          <td className={`px-3 py-3 text-xs font-semibold whitespace-nowrap ${MVT_COLOR[m.type]}`}>
                            {TYPE_MOUVEMENT_LABEL[m.type]}
                          </td>
                          <td className="px-3 py-3 font-mono tabular-nums text-right whitespace-nowrap">
                            {formatQty(Math.abs(m.quantite))}
                          </td>
                          <td className="px-3 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {m.creeParNom}
                          </td>
                          <td className={`px-3 py-3 text-xs font-semibold whitespace-nowrap ${STATUT_MVT_COLOR[st]}`}>
                            {STATUT_MOUVEMENT_LABEL[st]}
                          </td>
                          <td className="px-3 py-3 text-xs text-slate-600 dark:text-slate-300 max-w-[220px]">
                            {st === 'Saisi' ? (
                              <span>{m.motif || '—'}</span>
                            ) : (
                              <span>
                                {m.motifDecision || '—'}
                                {m.valideParNom && (
                                  <span className="block text-[11px] text-slate-400">
                                    par {m.valideParNom}
                                  </span>
                                )}
                              </span>
                            )}
                          </td>
                          {canValidate && (
                            <td className="px-4 py-2 text-right whitespace-nowrap">
                              {st === 'Saisi' ? (
                                allowedOwn ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setDecisionTarget({ kind: 'mouvement', item: m, mode: 'Validé' });
                                        setDecisionMotif('Contrôlé et validé');
                                        setDecisionCreateCaisse(
                                          canViewVal &&
                                            !m.ecritureCaisseId &&
                                            (m.type === 'SORTIE'
                                              ? m.montantVente > 0
                                              : m.type === 'ENTREE' && (m.montantCout ?? 0) > 0)
                                        );
                                        setDecisionModeCaisse(modePaiementCaisse);
                                        setDecisionError(null);
                                      }}
                                      className="min-h-[32px] px-2.5 rounded-lg bg-[#4f7d2b] hover:bg-[#3f6522] text-white text-xs font-medium inline-flex items-center gap-1"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                      <span>Valider</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setDecisionTarget({ kind: 'mouvement', item: m, mode: 'Refusé' });
                                        setDecisionMotif('');
                                        setDecisionError(null);
                                      }}
                                      className="min-h-[32px] px-2.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-medium inline-flex items-center gap-1"
                                    >
                                      <XCircle className="w-3.5 h-3.5" />
                                      <span>Refuser</span>
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-slate-400 italic">
                                    Propre saisie
                                  </span>
                                )
                              ) : (
                                <span className="text-xs text-slate-400">Verrouillé</span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section 2 : Écarts d’inventaire */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Écarts d’inventaire ({filteredEcarts.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Aucun effet sur le stock officiel ni sur sa valeur tant que l’écart n’est pas validé.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="px-4 py-2.5 whitespace-nowrap">Date</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Article</th>
                    <th className="px-3 py-2.5 whitespace-nowrap text-right">Théo / Compté</th>
                    <th className="px-3 py-2.5 whitespace-nowrap text-right">Écart</th>
                    {canViewVal && (
                      <th className="px-3 py-2.5 whitespace-nowrap text-right">Valeur</th>
                    )}
                    <th className="px-3 py-2.5 whitespace-nowrap">Saisi par</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Statut</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Motif / Décision</th>
                    {canValidate && (
                      <th className="px-4 py-2.5 text-right whitespace-nowrap">Action</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs sm:text-sm">
                  {filteredEcarts.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7 + (canViewVal ? 1 : 0) + (canValidate ? 1 : 0)}
                        className="px-5 py-5 text-slate-500 dark:text-slate-400"
                      >
                        Aucun écart d’inventaire pour ce filtre.
                      </td>
                    </tr>
                  ) : (
                    filteredEcarts.map((ec) => {
                      const art = articleById.get(ec.articleId);
                      const valEcart = canViewVal
                        ? roundFCFA(ec.ecart * (art?.coutMoyen ?? 0))
                        : 0;
                      const allowedOwn = canValidateOwnEntry(actor, ec.saisiParUid);
                      return (
                        <tr key={ec.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                            {formatDateFR(ec.dateComptage)}
                          </td>
                          <td className="px-3 py-3 font-medium text-slate-900 dark:text-white">
                            {ec.articleDesignation}{' '}
                            <span className="font-mono text-[11px] text-slate-400">
                              {ec.articleRef}
                            </span>
                          </td>
                          <td className="px-3 py-3 font-mono tabular-nums text-right whitespace-nowrap">
                            {formatQty(ec.stockTheorique)} → {formatQty(ec.stockPhysique)} {ec.unite}
                          </td>
                          <td
                            className={`px-3 py-3 font-mono tabular-nums text-right font-semibold whitespace-nowrap ${
                              ec.ecart > 0 ? 'text-[#4f7d2b]' : 'text-red-600'
                            }`}
                          >
                            {ec.ecart > 0 ? '+' : ''}
                            {formatQty(ec.ecart)}
                          </td>
                          {canViewVal && (
                            <td className="px-3 py-3 font-mono tabular-nums text-right whitespace-nowrap">
                              {formatFCFA(valEcart)}
                            </td>
                          )}
                          <td className="px-3 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                            {ec.saisiParNom}
                          </td>
                          <td
                            className={`px-3 py-3 text-xs font-semibold whitespace-nowrap ${STATUT_ECART_COLOR[ec.statut]}`}
                          >
                            {STATUT_ECART_LABEL[ec.statut]}
                          </td>
                          <td className="px-3 py-3 text-xs text-slate-600 dark:text-slate-300 max-w-[220px]">
                            {ec.statut === 'EN_ATTENTE' ? ec.motifComptage || '—' : ec.motifDecision || '—'}
                          </td>
                          {canValidate && (
                            <td className="px-4 py-2 text-right whitespace-nowrap">
                              {ec.statut === 'EN_ATTENTE' ? (
                                allowedOwn ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setDecisionTarget({ kind: 'ecart', item: ec, mode: 'Validé' });
                                        setDecisionMotif('Validé après contrôle');
                                        setDecisionError(null);
                                      }}
                                      className="min-h-[32px] px-2.5 rounded-lg bg-[#4f7d2b] hover:bg-[#3f6522] text-white text-xs font-medium inline-flex items-center gap-1"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                      <span>Valider</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setDecisionTarget({ kind: 'ecart', item: ec, mode: 'Refusé' });
                                        setDecisionMotif('');
                                        setDecisionError(null);
                                      }}
                                      className="min-h-[32px] px-2.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-medium inline-flex items-center gap-1"
                                    >
                                      <XCircle className="w-3.5 h-3.5" />
                                      <span>Refuser</span>
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-slate-400 italic">
                                    Propre comptage
                                  </span>
                                )
                              ) : (
                                <span className="text-xs text-slate-400">Traité</span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section 3 : Changements de prix d'achat (STRICTEMENT INVISIBLE au Magasinier) */}
          {canViewVal && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Changements de prix d’achat & CMUP ({filteredDemandesPrix.length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Les modifications proposées n’impactent la valeur du stock qu’après validation.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <th className="px-4 py-2.5 whitespace-nowrap">Article</th>
                      <th className="px-3 py-2.5 whitespace-nowrap text-right">PA (ancien → nouveau)</th>
                      <th className="px-3 py-2.5 whitespace-nowrap text-right">CMUP (ancien → nouveau)</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">Proposé par</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">Statut</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">Motif / Décision</th>
                      {canValidate && (
                        <th className="px-4 py-2.5 text-right whitespace-nowrap">Action</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs sm:text-sm">
                    {filteredDemandesPrix.length === 0 ? (
                      <tr>
                        <td
                          colSpan={canValidate ? 7 : 6}
                          className="px-5 py-5 text-slate-500 dark:text-slate-400"
                        >
                          Aucune demande de changement de prix d’achat.
                        </td>
                      </tr>
                    ) : (
                      filteredDemandesPrix.map((dp) => {
                        const allowedOwn = canValidateOwnEntry(actor, dp.creeParUid);
                        return (
                          <tr key={dp.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                            <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                              {dp.articleDesignation}{' '}
                              <span className="font-mono text-[11px] text-slate-400">
                                {dp.articleRef}
                              </span>
                            </td>
                            <td className="px-3 py-3 font-mono tabular-nums text-right whitespace-nowrap">
                              {formatFCFA(dp.ancienPrixAchat)} → {formatFCFA(dp.nouveauPrixAchat)}
                            </td>
                            <td className="px-3 py-3 font-mono tabular-nums text-right whitespace-nowrap">
                              {formatFCFA(dp.ancienCmup)} → {formatFCFA(dp.nouveauCmup)}
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                              {dp.creeParNom}
                            </td>
                            <td className={`px-3 py-3 text-xs font-semibold whitespace-nowrap ${STATUT_MVT_COLOR[dp.statut]}`}>
                              {STATUT_MOUVEMENT_LABEL[dp.statut]}
                            </td>
                            <td className="px-3 py-3 text-xs text-slate-600 dark:text-slate-300 max-w-[220px]">
                              {dp.statut === 'Saisi' ? dp.motif : dp.motifDecision || '—'}
                            </td>
                            {canValidate && (
                              <td className="px-4 py-2 text-right whitespace-nowrap">
                                {dp.statut === 'Saisi' ? (
                                  allowedOwn ? (
                                    <div className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setDecisionTarget({ kind: 'prix', item: dp, mode: 'Validé' });
                                          setDecisionMotif('Validé');
                                          setDecisionError(null);
                                        }}
                                        className="min-h-[32px] px-2.5 rounded-lg bg-[#4f7d2b] hover:bg-[#3f6522] text-white text-xs font-medium inline-flex items-center gap-1"
                                      >
                                        <Check className="w-3.5 h-3.5" />
                                        <span>Valider</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setDecisionTarget({ kind: 'prix', item: dp, mode: 'Refusé' });
                                          setDecisionMotif('');
                                          setDecisionError(null);
                                        }}
                                        className="min-h-[32px] px-2.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-medium inline-flex items-center gap-1"
                                      >
                                        <XCircle className="w-3.5 h-3.5" />
                                        <span>Refuser</span>
                                      </button>
                                    </div>
                                  ) : (
                                    <span className="text-[11px] text-slate-400 italic">
                                      Propre saisie
                                    </span>
                                  )
                                ) : (
                                  <span className="text-xs text-slate-400">Verrouillé</span>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modale Création / Modification Article */}
      {articleModalOpen && canOperate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-xl max-h-[92dvh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-base font-semibold">
                {editingArticle
                  ? `Modifier l’article (${editingArticle.reference})`
                  : 'Nouvel article'}
              </h3>
              <button
                type="button"
                onClick={() => setArticleModalOpen(false)}
                aria-label="Fermer"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveArticle} className="flex-1 overflow-y-auto p-5 space-y-4">
              {aError && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-200">
                  {aError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Référence *</label>
                  <input
                    type="text"
                    required
                    value={aRef}
                    onChange={(e) => setARef(e.target.value.toUpperCase())}
                    placeholder="ART-0001"
                    className={`w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono ${BRAND_COLORS.inputFocus}`}
                  />
                </div>
                <div className="sm:col-span-2 space-y-1">
                  <label className="block text-xs font-medium">Désignation de l’article *</label>
                  <input
                    type="text"
                    required
                    value={aDesignation}
                    onChange={(e) => setADesignation(e.target.value)}
                    placeholder="Ex. Ramette papier A4 80g"
                    className={`w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ${BRAND_COLORS.inputFocus}`}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Catégorie *</label>
                  <select
                    value={aCategorie}
                    onChange={(e) => setACategorie(e.target.value)}
                    className={`w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ${BRAND_COLORS.inputFocus}`}
                  >
                    {CATEGORIES_STOCK.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Unité de mesure *</label>
                  <select
                    value={aUnite}
                    onChange={(e) => setAUnite(e.target.value)}
                    className={`w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ${BRAND_COLORS.inputFocus}`}
                  >
                    {UNITES_STOCK.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">
                    {editingArticle ? 'Stock actuel (via mouvements)' : 'Stock initial'}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    disabled={Boolean(editingArticle)}
                    value={aStockInitial}
                    onChange={(e) => setAStockInitial(e.target.value)}
                    className={`w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono disabled:opacity-60 ${BRAND_COLORS.inputFocus}`}
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Seuil d’alerte stock bas</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={aSeuil}
                    onChange={(e) => setASeuil(e.target.value)}
                    className={`w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono ${BRAND_COLORS.inputFocus}`}
                  />
                </div>
              </div>
              <div className={`grid grid-cols-1 ${canValidate ? 'sm:grid-cols-2' : ''} gap-3`}>
                {canValidate && (
                  <div className="space-y-1">
                    <label className="block text-xs font-medium">
                      {editingArticle ? 'Coût moyen CMUP (FCFA)' : 'Coût unitaire initial (FCFA)'}
                    </label>
                    <MontantFcfaInput
                      allowZero
                      disabled={Boolean(editingArticle)}
                      value={aCoutMoyenStr}
                      onChange={setACoutMoyenStr}
                      placeholder="0"
                      className="min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm disabled:opacity-60"
                    />
                  </div>
                )}
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Prix de vente HT (FCFA)</label>
                  <MontantFcfaInput
                    allowZero
                    value={aPrixVenteStr}
                    onChange={setAPrixVenteStr}
                    placeholder="0"
                    className="min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium">Compte de stock SYSCOHADA</label>
                <CompteAutocompleteInput
                  value={aCompteStock}
                  onChange={(nextVal) => setACompteStock(nextVal)}
                  options={COMPTES_STOCK_SYSCOHADA.map((cs) => ({
                    numero: cs.numero,
                    intitule: cs.intitule,
                  }))}
                  placeholder="Ex. 311 ou libellé..."
                  ariaLabel="Compte de stock SYSCOHADA"
                  catalogClasses={[3]}
                  inputClassName={`min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 ${BRAND_COLORS.inputFocus}`}
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setArticleModalOpen(false)}
                  className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={aSaving}
                  className={`min-h-[42px] px-5 py-2 rounded-lg text-sm font-medium disabled:opacity-60 ${BRAND_COLORS.primaryBtn}`}
                >
                  {aSaving
                    ? 'Enregistrement...'
                    : editingArticle
                      ? 'Mettre à jour'
                      : 'Créer l’article'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modale Nouveau Mouvement */}
      {mvtModalOpen && canOperate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-xl max-h-[92dvh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-base font-semibold">Nouveau mouvement de stock</h3>
              <button
                type="button"
                onClick={() => setMvtModalOpen(false)}
                aria-label="Fermer"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveMouvement} className="flex-1 overflow-y-auto p-5 space-y-4">
              {mError && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-200">
                  {mError}
                </div>
              )}
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
                {mType === 'ENTREE' || mType === 'SORTIE'
                  ? 'Prise d’effet immédiate sur les quantités (statut Saisi), puis contrôle comptable. Aucune écriture de caisse n’est créée à la saisie.'
                  : 'Ajustement soumis à validation comptable : aucun effet sur le stock officiel ni sur sa valeur tant qu’il n’est pas validé.'}
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium">Article *</label>
                <select
                  required
                  value={mArticleId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setMArticleId(nextId);
                    const art = activeArticles.find((a) => a.id === nextId);
                    if (art) {
                      setMPrixUnitaireStr(
                        mType === 'SORTIE'
                          ? String(art.prixVenteHT || '')
                          : canValidate
                            ? String(art.coutMoyen ?? '')
                            : ''
                      );
                    }
                  }}
                  className={`w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ${BRAND_COLORS.inputFocus}`}
                >
                  {activeArticles.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.reference} — {a.designation} (dispo : {formatQty(a.stockActuel, a.unite)})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Type de mouvement *</label>
                  <select
                    value={mType}
                    onChange={(e) => {
                      const nextType = e.target.value as Exclude<TypeMouvementStock, 'INVENTAIRE'>;
                      setMType(nextType);
                      if (selectedMvtArticle) {
                        setMPrixUnitaireStr(
                          nextType === 'SORTIE'
                            ? String(selectedMvtArticle.prixVenteHT || '')
                            : canValidate
                              ? String(selectedMvtArticle.coutMoyen ?? '')
                              : ''
                        );
                      }
                    }}
                    className={`w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ${BRAND_COLORS.inputFocus}`}
                  >
                    <option value="ENTREE">Entrée (achat / réception)</option>
                    <option value="SORTIE">Sortie (vente / livraison)</option>
                    <option value="AJUSTEMENT_PLUS">Ajustement + (surplus)</option>
                    <option value="AJUSTEMENT_MOINS">Ajustement − (perte / casse)</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Date *</label>
                  <input
                    type="date"
                    required
                    value={mDate}
                    onChange={(e) => setMDate(e.target.value)}
                    className={`w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ${BRAND_COLORS.inputFocus}`}
                  />
                </div>
              </div>
              <div className={`grid grid-cols-1 ${showMvtPriceInput ? 'sm:grid-cols-2' : ''} gap-3`}>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">
                    Quantité {selectedMvtArticle ? `(${selectedMvtArticle.unite})` : ''} *
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={mQty}
                    onChange={(e) => setMQty(e.target.value)}
                    className={`w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono ${BRAND_COLORS.inputFocus}`}
                  />
                </div>
                {showMvtPriceInput && (
                  <div className="space-y-1">
                    <label className="block text-xs font-medium">
                      {mType === 'SORTIE'
                        ? 'Prix de vente unitaire (FCFA)'
                        : 'Prix d’achat unitaire (FCFA)'}
                    </label>
                    <MontantFcfaInput
                      allowZero={
                        mType === 'AJUSTEMENT_PLUS' || mType === 'AJUSTEMENT_MOINS' || !canValidate
                      }
                      value={mPrixUnitaireStr}
                      onChange={setMPrixUnitaireStr}
                      placeholder="Ex. 5 000"
                      className="min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                    />
                  </div>
                )}
              </div>

              {mvtPreview && selectedMvtArticle && (
                <div
                  className={`p-3 rounded-lg border text-xs space-y-1 ${
                    mvtPreview.insufficient
                      ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-200'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {mvtPreview.insufficient ? (
                    <p className="font-medium">
                      Stock insuffisant : disponible{' '}
                      {formatQty(selectedMvtArticle.stockActuel, selectedMvtArticle.unite)}.
                    </p>
                  ) : (
                    <>
                      {showMvtPriceInput && (
                        <div className="flex justify-between">
                          <span>{mType === 'SORTIE' ? 'Total vente :' : 'Montant :'}</span>
                          <strong className="font-mono tabular-nums">
                            {formatFCFA(mvtPreview.montant)}
                          </strong>
                        </div>
                      )}
                      <div className="flex justify-between">
                        <span>
                          {mvtPreview.effetImmediat
                            ? 'Stock après opération :'
                            : 'Stock prévisionnel après validation :'}
                        </span>
                        <strong className="font-mono tabular-nums">
                          {formatQty(mvtPreview.stockApres, selectedMvtArticle.unite)}
                        </strong>
                      </div>
                      {canViewVal && mType === 'ENTREE' && (
                        <div className="flex justify-between">
                          <span>Nouveau CMUP calculé :</span>
                          <strong className="font-mono tabular-nums">
                            {formatFCFA(mvtPreview.newCmup)}
                          </strong>
                        </div>
                      )}
                      {canViewVal && mType === 'SORTIE' && (
                        <div className="flex justify-between">
                          <span>Marge estimée :</span>
                          <strong
                            className={`font-mono tabular-nums ${
                              mvtPreview.marge < 0
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-[#4f7d2b] dark:text-emerald-400'
                            }`}
                          >
                            {formatFCFA(mvtPreview.marge)}
                          </strong>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Client / Fournisseur</label>
                  {canReadTiers ? (
                    <select
                      value={mTiersId}
                      onChange={(e) => setMTiersId(e.target.value)}
                      className={`w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ${BRAND_COLORS.inputFocus}`}
                    >
                      <option value="">— Aucun —</option>
                      {tiersList.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.nom} ({t.type})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={mTiersNomLibre}
                      onChange={(e) => setMTiersNomLibre(e.target.value)}
                      placeholder="Nom (facultatif)"
                      className={`w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ${BRAND_COLORS.inputFocus}`}
                    />
                  )}
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Référence pièce (BL, FA...)</label>
                  <input
                    type="text"
                    value={mReference}
                    onChange={(e) => setMReference(e.target.value)}
                    placeholder="Ex. BL-2026-014"
                    className={`w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono ${BRAND_COLORS.inputFocus}`}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium">Motif / Observation</label>
                <input
                  type="text"
                  value={mMotif}
                  onChange={(e) => setMMotif(e.target.value)}
                  placeholder="Ex. Réapprovisionnement mensuel"
                  className={`w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ${BRAND_COLORS.inputFocus}`}
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setMvtModalOpen(false)}
                  className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={mSaving || Boolean(mvtPreview?.insufficient)}
                  className={`min-h-[42px] px-5 py-2 rounded-lg text-sm font-medium disabled:opacity-60 ${BRAND_COLORS.primaryBtn}`}
                >
                  {mSaving ? 'Enregistrement...' : 'Enregistrer (Saisi)'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modale Comptage d'Inventaire */}
      {invModalOpen && canOperate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-3xl max-h-[92dvh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="w-5 h-5 text-[#e6590b] dark:text-[#ff8547]" />
                <h3 className="text-base font-semibold">Comptage d’inventaire physique</h3>
              </div>
              <button
                type="button"
                onClick={() => setInvModalOpen(false)}
                aria-label="Fermer"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitInventaire} className="flex-1 flex flex-col min-h-0">
              <div className="p-5 space-y-4 overflow-y-auto flex-1">
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-xs text-amber-900 dark:text-amber-200">
                  Les écarts constatés seront soumis en attente de validation. Le stock officiel et sa valeur ne seront modifiés qu’après validation comptable.
                </div>
                {invError && (
                  <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-200">
                    {invError}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium">Date de comptage *</label>
                    <input
                      type="date"
                      required
                      value={invDate}
                      onChange={(e) => setInvDate(e.target.value)}
                      className={`w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ${BRAND_COLORS.inputFocus}`}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-medium">Motif / Référence</label>
                    <input
                      type="text"
                      value={invMotif}
                      onChange={(e) => setInvMotif(e.target.value)}
                      className={`w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ${BRAND_COLORS.inputFocus}`}
                    />
                  </div>
                </div>
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <th className="px-3 py-2">Réf.</th>
                        <th className="px-3 py-2">Article</th>
                        <th className="px-3 py-2 text-right">Théorique</th>
                        <th className="px-3 py-2 text-right">Compté</th>
                        <th className="px-3 py-2 text-right">Écart</th>
                        {canViewVal && <th className="px-3 py-2 text-right">Valeur écart</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs sm:text-sm">
                      {activeArticles.map((art) => {
                        const raw = invCounts[art.id] ?? String(art.stockActuel);
                        const num =
                          raw.trim() === '' ? art.stockActuel : Number(raw.replace(',', '.'));
                        const validNum = Number.isFinite(num) && num >= 0;
                        const ecart = validNum
                          ? Math.round((num - art.stockActuel) * 1000) / 1000
                          : 0;
                        const valEcart = canViewVal
                          ? roundFCFA(ecart * (art.coutMoyen ?? 0))
                          : 0;
                        return (
                          <tr key={art.id}>
                            <td className="px-3 py-2 font-mono text-xs text-slate-500 whitespace-nowrap">
                              {art.reference}
                            </td>
                            <td className="px-3 py-2 font-medium text-slate-900 dark:text-white">
                              {art.designation}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                              {formatQty(art.stockActuel, art.unite)}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <input
                                type="text"
                                inputMode="decimal"
                                value={raw}
                                onChange={(e) =>
                                  setInvCounts((prev) => ({ ...prev, [art.id]: e.target.value }))
                                }
                                className={`w-24 ml-auto text-right px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs ${BRAND_COLORS.inputFocus}`}
                              />
                            </td>
                            <td
                              className={`px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap ${
                                ecart > 0
                                  ? 'text-[#4f7d2b] font-semibold'
                                  : ecart < 0
                                    ? 'text-red-600 font-semibold'
                                    : 'text-slate-400'
                              }`}
                            >
                              {ecart > 0 ? '+' : ''}
                              {formatQty(ecart)}
                            </td>
                            {canViewVal && (
                              <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                                {formatFCFA(valEcart)}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  <strong>{inventorySummary.adjusted}</strong> article(s) avec écart
                  {canViewVal && (
                    <>
                      {' · '}Écart net :{' '}
                      <strong className="font-mono tabular-nums">
                        {formatFCFA(inventorySummary.netValue)}
                      </strong>
                    </>
                  )}
                </p>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setInvModalOpen(false)}
                    className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={invSaving}
                    className={`min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-60 ${BRAND_COLORS.primaryBtn}`}
                  >
                    {invSaving ? 'Envoi...' : 'Soumettre pour validation'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modale Décision (Valider / Refuser) */}
      {decisionTarget && canValidate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-base font-semibold">
                {decisionTarget.mode === 'Validé' ? 'Confirmer la validation' : 'Confirmer le refus'}
              </h3>
              <button
                type="button"
                onClick={() => setDecisionTarget(null)}
                aria-label="Fermer"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmDecision} className="p-5 space-y-4">
              {decisionError && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-200">
                  {decisionError}
                </div>
              )}

              {decisionTarget.kind === 'mouvement' &&
                decisionTarget.mode === 'Validé' &&
                !decisionTarget.item.ecritureCaisseId &&
                (decisionTarget.item.type === 'SORTIE' ||
                  decisionTarget.item.type === 'ENTREE') && (
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                    <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
                      <input
                        type="checkbox"
                        checked={decisionCreateCaisse}
                        onChange={(e) => setDecisionCreateCaisse(e.target.checked)}
                        className={BRAND_COLORS.checkboxAccent}
                      />
                      <span>
                        Créer {decisionTarget.item.type === 'SORTIE' ? 'l’entrée' : 'la sortie'} de caisse liée (
                        {formatFCFA(
                          decisionTarget.item.type === 'SORTIE'
                            ? decisionTarget.item.montantVente
                            : (decisionTarget.item.montantCout ?? 0)
                        )}
                        )
                      </span>
                    </label>
                    {decisionCreateCaisse && (
                      <select
                        value={decisionModeCaisse}
                        onChange={(e) => setDecisionModeCaisse(e.target.value as ModePaiement)}
                        className={`w-full min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 ${BRAND_COLORS.inputFocus}`}
                      >
                        {MODES_PAIEMENT.map((mp) => (
                          <option key={mp} value={mp}>
                            {mp}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}

              <div className="space-y-1">
                <label className="block text-xs font-medium">
                  {decisionTarget.mode === 'Refusé'
                    ? 'Motif de refus *'
                    : 'Observation (facultatif)'}
                </label>
                <textarea
                  rows={3}
                  required={decisionTarget.mode === 'Refusé'}
                  value={decisionMotif}
                  onChange={(e) => setDecisionMotif(e.target.value)}
                  placeholder={
                    decisionTarget.mode === 'Refusé'
                      ? 'Expliquez le motif du refus (transmis au magasinier)...'
                      : 'Observation comptable...'
                  }
                  className={`w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ${BRAND_COLORS.inputFocus}`}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDecisionTarget(null)}
                  className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={decisionSaving}
                  className={`min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-60 ${
                    decisionTarget.mode === 'Validé'
                      ? 'bg-[#4f7d2b] hover:bg-[#3f6522]'
                      : 'bg-red-600 hover:bg-red-700'
                  }`}
                >
                  {decisionSaving
                    ? 'Traitement...'
                    : decisionTarget.mode === 'Validé'
                      ? 'Valider'
                      : 'Refuser'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modale Proposition de changement de prix d'achat / CMUP */}
      {valArticleTarget && canValidate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-base font-semibold">
                Changement de prix d’achat — {valArticleTarget.reference}
              </h3>
              <button
                type="button"
                onClick={() => setValArticleTarget(null)}
                aria-label="Fermer"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveValArticle} className="p-5 space-y-4">
              {valError && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-200">
                  {valError}
                </div>
              )}
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Ce changement est soumis en statut « Saisi » et n’affecte pas la valeur du stock tant qu’il n’est pas validé par un autre comptable ou l’administrateur.
              </p>
              <div className="space-y-1">
                <label className="block text-xs font-medium">Nouveau coût moyen CMUP (FCFA)</label>
                <MontantFcfaInput
                  allowZero
                  value={valCmupStr}
                  onChange={setValCmupStr}
                  placeholder="0"
                  className="min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium">Nouveau prix d’achat (FCFA)</label>
                <MontantFcfaInput
                  allowZero
                  value={valDernierPaStr}
                  onChange={setValDernierPaStr}
                  placeholder="0"
                  className="min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium">Motif du changement *</label>
                <input
                  type="text"
                  required
                  value={valMotif}
                  onChange={(e) => setValMotif(e.target.value)}
                  placeholder="Ex. Nouveau tarif fournisseur"
                  className={`w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ${BRAND_COLORS.inputFocus}`}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setValArticleTarget(null)}
                  className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={valSaving}
                  className={`min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-60 ${BRAND_COLORS.primaryBtn}`}
                >
                  {valSaving ? 'Envoi...' : 'Soumettre pour validation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modale Valorisation Mouvement */}
      {valMvtTarget && canValidate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-base font-semibold">Valoriser {valMvtTarget.numero}</h3>
              <button
                type="button"
                onClick={() => setValMvtTarget(null)}
                aria-label="Fermer"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveValMvt} className="p-5 space-y-4">
              {valMvtError && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-200">
                  {valMvtError}
                </div>
              )}
              <div className="space-y-1">
                <label className="block text-xs font-medium">Prix d’achat unitaire (FCFA) *</label>
                <MontantFcfaInput
                  allowZero={valMvtTarget.type !== 'ENTREE'}
                  required={valMvtTarget.type === 'ENTREE'}
                  value={valMvtPaStr}
                  onChange={setValMvtPaStr}
                  placeholder="Ex. 4 500"
                  className="min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setValMvtTarget(null)}
                  className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={valMvtSaving}
                  className={`min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-60 ${BRAND_COLORS.primaryBtn}`}
                >
                  {valMvtSaving ? 'Calcul...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modale Contrepassation (mouvement inverse) */}
      {reverseTarget && canOperate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-base font-semibold">
                Contrepasser {reverseTarget.numero}
              </h3>
              <button
                type="button"
                onClick={() => setReverseTarget(null)}
                aria-label="Fermer"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmReverse} className="p-5 space-y-4">
              {reverseError && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-200">
                  {reverseError}
                </div>
              )}
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Un mouvement validé est verrouillé et ne peut pas être modifié. Un nouveau mouvement inverse de{' '}
                <strong>{formatQty(Math.abs(reverseTarget.quantite))}</strong> sera créé au statut « Saisi ».
              </p>
              <div className="space-y-1">
                <label className="block text-xs font-medium">Motif de la correction *</label>
                <textarea
                  rows={3}
                  required
                  value={reverseMotif}
                  onChange={(e) => setReverseMotif(e.target.value)}
                  placeholder="Ex. Erreur de quantité saisie sur le bon de livraison..."
                  className={`w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ${BRAND_COLORS.inputFocus}`}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReverseTarget(null)}
                  className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={reverseSaving}
                  className={`min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-60 ${BRAND_COLORS.primaryBtn}`}
                >
                  {reverseSaving ? 'Création...' : 'Créer le mouvement inverse'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
