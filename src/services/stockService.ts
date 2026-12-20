import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { roundFCFA, validateMontantFCFA } from '../lib/fcfa';
import {
  ArticleStock,
  ArticleStockValorisation,
  DemandePrixAchat,
  EtatStock,
  getTodayISO,
  InventaireEcart,
  ModePaiement,
  MouvementStock,
  MouvementStockValorisation,
  ParametresStock,
  ROLE_PERMISSIONS,
  StatutEcartInventaire,
  StatutMouvementStock,
  TypeMouvementStock,
  UserRole,
  UtilisateurEntreprise,
} from '../types';
import { addAuditToBatch, generateSafeId } from './auditService';

export const DEFAULT_DELAI_ALERTE_STOCK_JOURS = 7;

export const CATEGORIES_STOCK = [
  'Marchandises',
  'Matières premières',
  'Fournitures & Consommables',
  'Emballages',
  'Produits finis',
  'Pièces de rechange',
  'Autre',
] as const;

export const UNITES_STOCK = [
  'unité',
  'carton',
  'sac',
  'kg',
  'litre',
  'mètre',
  'lot',
  'boîte',
  'bidon',
] as const;

export const COMPTES_STOCK_SYSCOHADA = [
  { numero: '311000', intitule: '311000 — Marchandises' },
  { numero: '321000', intitule: '321000 — Matières premières' },
  { numero: '331000', intitule: '331000 — Autres approvisionnements' },
  { numero: '335000', intitule: '335000 — Emballages' },
  { numero: '361000', intitule: '361000 — Produits finis' },
] as const;

export const TYPE_MOUVEMENT_LABEL: Record<TypeMouvementStock, string> = {
  ENTREE: 'Entrée',
  SORTIE: 'Sortie (vente)',
  AJUSTEMENT_PLUS: 'Ajustement +',
  AJUSTEMENT_MOINS: 'Ajustement −',
  INVENTAIRE: 'Inventaire',
};

export const STATUT_ECART_LABEL: Record<StatutEcartInventaire, string> = {
  EN_ATTENTE: 'En attente de validation',
  VALIDE: 'Validé',
  REFUSE: 'Refusé',
};

export const STATUT_MOUVEMENT_LABEL: Record<StatutMouvementStock, string> = {
  Saisi: 'Saisi',
  Validé: 'Validé',
  Refusé: 'Refusé',
};

// Mémorise les anciens documents `articles_stock` portant un champ legacy `coutMoyen`
const legacyArticleCoutSet = new WeakSet<ArticleStock>();
// Mémorise les anciens documents `mouvements_stock` sans champ `statut` (migration non destructive)
const legacyMouvementStatutSet = new WeakSet<MouvementStock>();

// -----------------------------------------------------------------------------
// Droits Stock fins (rôles + séparation de la valorisation + séparation des tâches)
// -----------------------------------------------------------------------------
export function canReadStockValorisation(role: UserRole): boolean {
  return (
    role === 'admin' ||
    role === 'comptable' ||
    role === 'dg' ||
    role === 'dt' ||
    role === 'auditeur' ||
    role === 'lecteur'
  );
}

export function canValidateStock(role: UserRole): boolean {
  return role === 'admin' || role === 'comptable';
}

export function canOperateStock(role: UserRole): boolean {
  return role === 'admin' || role === 'comptable' || role === 'magasinier';
}

/**
 * Un comptable ne peut jamais valider ou refuser ses propres saisies.
 * L'administrateur conserve la capacité d'arbitrage global.
 */
export function canValidateOwnEntry(actor: UtilisateurEntreprise, creeParUid: string): boolean {
  if (!canValidateStock(actor.role)) return false;
  if (actor.role === 'admin') return true;
  return creeParUid !== actor.uid;
}

export function getEffectiveMouvementStatut(m: MouvementStock): StatutMouvementStock {
  return m.statut ?? 'Validé';
}

export function isLegacyMouvementSansStatut(m: MouvementStock): boolean {
  return legacyMouvementStatutSet.has(m);
}

export function computeDaysPending(dateISO: string, todayISO = getTodayISO()): number {
  if (!dateISO) return 0;
  const start = new Date(`${dateISO.slice(0, 10)}T00:00:00`).getTime();
  const end = new Date(`${todayISO.slice(0, 10)}T00:00:00`).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  return Math.max(0, Math.floor((end - start) / 86400000));
}

export function isMouvementEnAttenteRetard(
  dateISO: string,
  delaiJours: number,
  todayISO = getTodayISO()
): boolean {
  const threshold = Math.max(1, Math.round(Number(delaiJours) || DEFAULT_DELAI_ALERTE_STOCK_JOURS));
  return computeDaysPending(dateISO, todayISO) > threshold;
}

export function isTypeEffetImmediat(type: TypeMouvementStock): boolean {
  return type === 'ENTREE' || type === 'SORTIE';
}

export function getInverseMouvementType(
  type: TypeMouvementStock,
  quantite: number
): Exclude<TypeMouvementStock, 'INVENTAIRE'> {
  if (type === 'ENTREE') return 'SORTIE';
  if (type === 'SORTIE') return 'ENTREE';
  if (type === 'AJUSTEMENT_PLUS') return 'AJUSTEMENT_MOINS';
  if (type === 'AJUSTEMENT_MOINS') return 'AJUSTEMENT_PLUS';
  return quantite >= 0 ? 'AJUSTEMENT_MOINS' : 'AJUSTEMENT_PLUS';
}

// -----------------------------------------------------------------------------
// Fonctions métier pures (CMUP, numérotation continue, alertes, KPIs)
// -----------------------------------------------------------------------------
export function getEtatStock(stockActuel: number, seuilAlerte: number): EtatStock {
  if (stockActuel <= 0) return 'Rupture';
  if (stockActuel <= seuilAlerte) return 'Stock bas';
  return 'Disponible';
}

export function computeValeurArticleFCFA(stockActuel: number, coutMoyen: number): number {
  return Math.max(0, roundFCFA((Number(stockActuel) || 0) * (Number(coutMoyen) || 0)));
}

/**
 * Calcule le Coût Moyen Unitaire Pondéré (CMUP) en FCFA entier après une entrée.
 */
export function computeNewCmupFCFA(
  ancienStock: number,
  ancienCmup: number,
  entreeQte: number,
  entreePrixUnitaire: number
): number {
  const qOld = Math.max(0, Number(ancienStock) || 0);
  const cOld = Math.max(0, roundFCFA(ancienCmup));
  const qIn = Math.max(0, Number(entreeQte) || 0);
  const pIn = Math.max(0, roundFCFA(entreePrixUnitaire));
  const totalQty = qOld + qIn;
  if (totalQty <= 0) return cOld;
  return Math.max(0, roundFCFA((qOld * cOld + qIn * pIn) / totalQty));
}

export function computeNextRefArticle(existing: ArticleStock[]): string {
  let maxSeq = 0;
  for (const a of existing) {
    const m = /^ART-(\d+)$/i.exec((a.reference || '').trim());
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `ART-${String(maxSeq + 1).padStart(4, '0')}`;
}

export function computeNextNumeroMouvementStock(
  annee: string,
  existing: MouvementStock[]
): { numero: string; sequence: number } {
  const prefix = `MVT-${annee}-`;
  let maxSeq = 0;
  for (const m of existing) {
    if ((m.numero || '').startsWith(prefix)) {
      const raw = m.numero.slice(prefix.length);
      const n = Number(raw);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    } else if (m.annee === annee && Number.isInteger(m.sequence) && m.sequence > maxSeq) {
      maxSeq = m.sequence;
    }
  }
  const sequence = maxSeq + 1;
  return {
    sequence,
    numero: `${prefix}${String(sequence).padStart(4, '0')}`,
  };
}

export interface StockKpis {
  valeurStock: number;
  nbArticles: number;
  nbAlerte: number;
  margeVentes: number;
}

export function computeStockKpis(
  articles: ArticleStock[],
  mouvements: MouvementStock[],
  canViewValorisation: boolean
): StockKpis {
  const actifs = articles.filter((a) => a.actif);
  let valeurStock = 0;
  let nbAlerte = 0;

  for (const a of actifs) {
    if (canViewValorisation) {
      valeurStock += computeValeurArticleFCFA(a.stockActuel, a.coutMoyen ?? 0);
    }
    const etat = getEtatStock(a.stockActuel, a.seuilAlerte);
    if (etat === 'Rupture' || etat === 'Stock bas') {
      nbAlerte += 1;
    }
  }

  let margeVentes = 0;
  if (canViewValorisation) {
    for (const m of mouvements) {
      if (m.type === 'SORTIE' && getEffectiveMouvementStatut(m) !== 'Refusé') {
        margeVentes += roundFCFA(m.marge ?? 0);
      }
    }
  }

  return {
    valeurStock: canViewValorisation ? roundFCFA(valeurStock) : 0,
    nbArticles: actifs.length,
    nbAlerte,
    margeVentes: canViewValorisation ? roundFCFA(margeVentes) : 0,
  };
}

function normalizeQuantite(raw: number, fieldLabel: string, allowZero = false): number {
  const q = Number(raw);
  if (!Number.isFinite(q)) {
    throw new Error(`${fieldLabel} invalide.`);
  }
  if (allowZero ? q < 0 : q <= 0) {
    throw new Error(
      allowZero
        ? `${fieldLabel} doit être supérieure ou égale à 0.`
        : `${fieldLabel} doit être strictement supérieure à 0.`
    );
  }
  return Math.round(q * 1000) / 1000;
}

function maybeDeleteLegacyCout(article: ArticleStock): Record<string, unknown> {
  return legacyArticleCoutSet.has(article) ? { coutMoyen: deleteField() } : {};
}

// -----------------------------------------------------------------------------
// Paramètres de délai d'alerte Stock (par défaut 7 jours)
// -----------------------------------------------------------------------------
export async function getParametresStock(entrepriseId: string): Promise<ParametresStock> {
  const path = `entreprises/${entrepriseId}/parametres_stock/config`;
  try {
    const snap = await getDoc(doc(db, 'entreprises', entrepriseId, 'parametres_stock', 'config'));
    if (snap.exists()) {
      const data = snap.data() as Partial<ParametresStock>;
      const raw = Number(data.delaiAlerteJours);
      return {
        entrepriseId,
        delaiAlerteJours:
          Number.isInteger(raw) && raw >= 1 && raw <= 90
            ? raw
            : DEFAULT_DELAI_ALERTE_STOCK_JOURS,
        modifieParUid: String(data.modifieParUid || ''),
        modifieParNom: String(data.modifieParNom || ''),
        updatedAt: data.updatedAt,
      };
    }
    return {
      entrepriseId,
      delaiAlerteJours: DEFAULT_DELAI_ALERTE_STOCK_JOURS,
      modifieParUid: '',
      modifieParNom: '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveParametresStock(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  delaiAlerteJours: number;
}): Promise<void> {
  const { entrepriseId, actor } = params;
  if (!canValidateStock(actor.role)) {
    throw new Error('Action refusée : seul le Comptable ou l’Administrateur peut modifier ce délai.');
  }
  const delai = Math.round(Number(params.delaiAlerteJours));
  if (!Number.isInteger(delai) || delai < 1 || delai > 90) {
    throw new Error('Le délai de rappel doit être un entier compris entre 1 et 90 jours.');
  }
  const batch = writeBatch(db);
  batch.set(doc(db, 'entreprises', entrepriseId, 'parametres_stock', 'config'), {
    entrepriseId,
    delaiAlerteJours: delai,
    modifieParUid: actor.uid,
    modifieParNom: actor.nom.slice(0, 120),
    updatedAt: serverTimestamp(),
  });
  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'MODIFICATION',
    module: 'Stock & Inventaire',
    cibleId: 'parametres_stock_config',
    cibleLabel: 'Délai de rappel des saisies en attente',
    details: `Délai paramétré à ${delai} jour(s).`,
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `entreprises/${entrepriseId}/parametres_stock/config`
    );
  }
}

// -----------------------------------------------------------------------------
// Lectures Firestore (isolation stricte des données sensibles)
// -----------------------------------------------------------------------------
export async function listArticlesStock(
  entrepriseId: string,
  canViewValorisation: boolean
): Promise<ArticleStock[]> {
  const basePath = `entreprises/${entrepriseId}/articles_stock`;
  try {
    const qBase = query(
      collection(db, 'entreprises', entrepriseId, 'articles_stock'),
      where('entrepriseId', '==', entrepriseId),
      limit(500)
    );
    const [baseSnap, valSnap] = await Promise.all([
      getDocs(qBase),
      canViewValorisation
        ? getDocs(
            query(
              collection(db, 'entreprises', entrepriseId, 'articles_stock_valorisation'),
              where('entrepriseId', '==', entrepriseId),
              limit(500)
            )
          )
        : Promise.resolve(null),
    ]);

    const valMap = new Map<string, ArticleStockValorisation>();
    if (valSnap) {
      for (const d of valSnap.docs) {
        const v = d.data() as ArticleStockValorisation;
        valMap.set(v.articleId || d.id, v);
      }
    }

    return baseSnap.docs
      .map((d) => {
        const raw = d.data() as Record<string, unknown>;
        const legacyCout =
          typeof raw.coutMoyen === 'number' && Number.isFinite(raw.coutMoyen)
            ? roundFCFA(raw.coutMoyen)
            : undefined;
        const item: ArticleStock = {
          id: String(raw.id || d.id),
          entrepriseId: String(raw.entrepriseId || entrepriseId),
          reference: String(raw.reference || ''),
          designation: String(raw.designation || ''),
          categorie: String(raw.categorie || 'Marchandises'),
          unite: String(raw.unite || 'unité'),
          stockActuel: Number(raw.stockActuel) || 0,
          seuilAlerte: Number(raw.seuilAlerte) || 0,
          prixVenteHT: roundFCFA(Number(raw.prixVenteHT) || 0),
          compteStock: String(raw.compteStock || '311000'),
          actif: Boolean(raw.actif),
          creeParUid: String(raw.creeParUid || ''),
          creeParNom: String(raw.creeParNom || ''),
          modifieParUid: String(raw.modifieParUid || ''),
          modifieParNom: String(raw.modifieParNom || ''),
          createdAt: raw.createdAt as ArticleStock['createdAt'],
          updatedAt: raw.updatedAt as ArticleStock['updatedAt'],
        };

        if (legacyCout !== undefined) {
          legacyArticleCoutSet.add(item);
        }

        if (canViewValorisation) {
          const val = valMap.get(item.id);
          item.coutMoyen = val ? roundFCFA(val.coutMoyen) : (legacyCout ?? 0);
          item.dernierPrixAchat = val ? roundFCFA(val.dernierPrixAchat) : (legacyCout ?? 0);
        }

        return item;
      })
      .sort((a, b) => a.reference.localeCompare(b.reference));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, basePath);
  }
}

export async function listMouvementsStock(
  entrepriseId: string,
  canViewValorisation: boolean
): Promise<MouvementStock[]> {
  const basePath = `entreprises/${entrepriseId}/mouvements_stock`;
  try {
    const qBase = query(
      collection(db, 'entreprises', entrepriseId, 'mouvements_stock'),
      where('entrepriseId', '==', entrepriseId),
      limit(600)
    );
    const [baseSnap, valSnap] = await Promise.all([
      getDocs(qBase),
      canViewValorisation
        ? getDocs(
            query(
              collection(db, 'entreprises', entrepriseId, 'mouvements_stock_valorisation'),
              where('entrepriseId', '==', entrepriseId),
              limit(600)
            )
          )
        : Promise.resolve(null),
    ]);

    const valMap = new Map<string, MouvementStockValorisation>();
    if (valSnap) {
      for (const d of valSnap.docs) {
        const v = d.data() as MouvementStockValorisation;
        valMap.set(v.mouvementId || d.id, v);
      }
    }

    return baseSnap.docs
      .map((d) => {
        const raw = d.data() as Record<string, unknown>;
        const type = (raw.type || 'ENTREE') as TypeMouvementStock;
        const qty = Number(raw.quantite) || 0;
        const legacyPu =
          typeof raw.prixUnitaire === 'number' && Number.isFinite(raw.prixUnitaire)
            ? roundFCFA(raw.prixUnitaire)
            : undefined;
        const legacyMontant =
          typeof raw.montant === 'number' && Number.isFinite(raw.montant)
            ? roundFCFA(raw.montant)
            : undefined;

        const prixVenteUnitaire =
          raw.prixVenteUnitaire !== undefined
            ? roundFCFA(Number(raw.prixVenteUnitaire) || 0)
            : type === 'SORTIE'
              ? (legacyPu ?? 0)
              : 0;
        const montantVente =
          raw.montantVente !== undefined
            ? roundFCFA(Number(raw.montantVente) || 0)
            : type === 'SORTIE'
              ? (legacyMontant ?? roundFCFA(Math.abs(qty) * prixVenteUnitaire))
              : 0;

        const rawStatut = raw.statut;
        const hasStatut =
          rawStatut === 'Saisi' || rawStatut === 'Validé' || rawStatut === 'Refusé';

        const item: MouvementStock = {
          id: String(raw.id || d.id),
          entrepriseId: String(raw.entrepriseId || entrepriseId),
          numero: String(raw.numero || ''),
          dateMouvement: String(raw.dateMouvement || ''),
          annee: String(raw.annee || ''),
          sequence: Number(raw.sequence) || 0,
          articleId: String(raw.articleId || ''),
          articleRef: String(raw.articleRef || ''),
          articleDesignation: String(raw.articleDesignation || ''),
          type,
          quantite: qty,
          stockAvant: Number(raw.stockAvant) || 0,
          stockApres: Number(raw.stockApres) || 0,
          prixVenteUnitaire,
          montantVente,
          tiersId: String(raw.tiersId || ''),
          tiersNom: String(raw.tiersNom || ''),
          reference: String(raw.reference || ''),
          motif: String(raw.motif || ''),
          creeParUid: String(raw.creeParUid || ''),
          creeParNom: String(raw.creeParNom || ''),
          createdAt: raw.createdAt as MouvementStock['createdAt'],
          statut: hasStatut ? (rawStatut as StatutMouvementStock) : 'Validé',
          effetStockApplique:
            typeof raw.effetStockApplique === 'boolean' ? raw.effetStockApplique : true,
          motifDecision: String(raw.motifDecision || ''),
          valideParUid: String(raw.valideParUid || ''),
          valideParNom: String(raw.valideParNom || ''),
          dateDecision: String(raw.dateDecision || ''),
          ecritureCaisseId: String(raw.ecritureCaisseId || ''),
          mouvementOrigineId: raw.mouvementOrigineId ? String(raw.mouvementOrigineId) : undefined,
          estContrepassation: Boolean(raw.estContrepassation),
        };

        if (!hasStatut) {
          legacyMouvementStatutSet.add(item);
        }

        if (canViewValorisation) {
          const val = valMap.get(item.id);
          if (val) {
            item.prixAchatUnitaire = roundFCFA(val.prixAchatUnitaire);
            item.coutMoyenApres = roundFCFA(val.coutMoyenApres);
            item.montantCout = roundFCFA(val.montantCout);
            item.marge = roundFCFA(val.marge);
            item.valorise = true;
          } else if (legacyPu !== undefined || legacyMontant !== undefined) {
            item.prixAchatUnitaire = legacyPu ?? 0;
            item.coutMoyenApres = roundFCFA(Number(raw.coutMoyenApres) || 0);
            item.montantCout = legacyMontant ?? 0;
            item.marge = roundFCFA(Number(raw.marge) || 0);
            item.valorise = true;
          } else {
            item.valorise = false;
          }
        }

        return item;
      })
      .sort(
        (a, b) =>
          b.dateMouvement.localeCompare(a.dateMouvement) ||
          b.numero.localeCompare(a.numero)
      );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, basePath);
  }
}

export async function listInventairesEcarts(entrepriseId: string): Promise<InventaireEcart[]> {
  const path = `entreprises/${entrepriseId}/inventaires_stock`;
  try {
    const q = query(
      collection(db, 'entreprises', entrepriseId, 'inventaires_stock'),
      where('entrepriseId', '==', entrepriseId),
      limit(500)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as InventaireEcart)
      .sort((a, b) => {
        if (a.statut === 'EN_ATTENTE' && b.statut !== 'EN_ATTENTE') return -1;
        if (a.statut !== 'EN_ATTENTE' && b.statut === 'EN_ATTENTE') return 1;
        return (
          b.dateComptage.localeCompare(a.dateComptage) ||
          a.articleRef.localeCompare(b.articleRef)
        );
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listDemandesPrixAchat(entrepriseId: string): Promise<DemandePrixAchat[]> {
  const path = `entreprises/${entrepriseId}/demandes_prix_achat`;
  try {
    const q = query(
      collection(db, 'entreprises', entrepriseId, 'demandes_prix_achat'),
      where('entrepriseId', '==', entrepriseId),
      limit(300)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as DemandePrixAchat)
      .sort((a, b) => {
        if (a.statut === 'Saisi' && b.statut !== 'Saisi') return -1;
        if (a.statut !== 'Saisi' && b.statut === 'Saisi') return 1;
        return (b.dateDecision || '').localeCompare(a.dateDecision || '');
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// -----------------------------------------------------------------------------
// Migration NON DESTRUCTIVE des anciens mouvements sans champ `statut` -> Validé
// -----------------------------------------------------------------------------
export async function migrerStatutsMouvementsStock(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  mouvements: MouvementStock[];
}): Promise<number> {
  const { entrepriseId, actor, mouvements } = params;
  if (!canValidateStock(actor.role)) {
    throw new Error('Action refusée : seul l’Administrateur ou le Comptable peut exécuter la migration.');
  }
  const toMigrate = mouvements.filter((m) => legacyMouvementStatutSet.has(m));
  if (toMigrate.length === 0) return 0;

  let migratedCount = 0;
  // Lots de 400 maximum pour respecter la limite Firestore (500 opérations/batch)
  for (let i = 0; i < toMigrate.length; i += 400) {
    const chunk = toMigrate.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const m of chunk) {
      batch.update(doc(db, 'entreprises', entrepriseId, 'mouvements_stock', m.id), {
        statut: 'Validé' as StatutMouvementStock,
        effetStockApplique: true,
        motifDecision: '',
        valideParUid: '',
        valideParNom: '',
        dateDecision: '',
        ecritureCaisseId: '',
      });
      migratedCount += 1;
    }
    addAuditToBatch(batch, {
      entrepriseId,
      acteurUid: actor.uid,
      acteurNom: actor.nom,
      acteurRole: actor.role,
      action: 'MODIFICATION',
      module: 'Stock & Inventaire',
      cibleId: `MIGRATION-STATUTS-${entrepriseId}`,
      cibleLabel: 'Migration non destructive des statuts de stock',
      details: `${chunk.length} mouvement(s) existant(s) marqué(s) au statut Validé sans perte de données.`,
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `entreprises/${entrepriseId}/mouvements_stock`
      );
    }
  }
  return migratedCount;
}

// -----------------------------------------------------------------------------
// Création / Modification / Archivage d'articles
// -----------------------------------------------------------------------------
export interface SaveArticleStockInput {
  id?: string;
  reference: string;
  designation: string;
  categorie: string;
  unite: string;
  seuilAlerte: number;
  coutMoyen?: string | number;
  prixVenteHT: string | number;
  compteStock: string;
  stockInitial?: number;
  dateInitiale?: string;
}

export async function saveArticleStock(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  existingArticles: ArticleStock[];
  existingMouvements: MouvementStock[];
  input: SaveArticleStockInput;
}): Promise<string> {
  const { entrepriseId, actor, existingArticles, existingMouvements, input } = params;
  if (!canOperateStock(actor.role)) {
    throw new Error('Action refusée : votre rôle ne permet pas de créer ou modifier des articles.');
  }
  const canVal = canValidateStock(actor.role);

  const reference = input.reference.trim().toUpperCase();
  const designation = input.designation.trim();
  const categorie = (input.categorie || 'Marchandises').trim();
  const unite = (input.unite || 'unité').trim();
  const compteStock = (input.compteStock || '311000').trim();

  if (reference.length < 1 || reference.length > 40) {
    throw new Error('La référence article est obligatoire (maximum 40 caractères).');
  }
  if (designation.length < 2 || designation.length > 160) {
    throw new Error('La désignation de l’article doit contenir au moins 2 caractères.');
  }

  const dupRef = existingArticles.find(
    (a) => a.id !== input.id && a.reference.trim().toUpperCase() === reference
  );
  if (dupRef) {
    throw new Error(`La référence « ${reference} » est déjà utilisée par « ${dupRef.designation} ».`);
  }

  const seuilAlerte = normalizeQuantite(input.seuilAlerte, 'Le seuil d’alerte', true);

  let initialCmup = 0;
  if (canVal && !input.id) {
    const cmupCheck = validateMontantFCFA(input.coutMoyen ?? '0', { allowZero: true });
    if (!cmupCheck.valid) {
      throw new Error(`Coût moyen unitaire : ${cmupCheck.error}`);
    }
    initialCmup = cmupCheck.value;
  }

  const pvCheck = validateMontantFCFA(input.prixVenteHT, { allowZero: true });
  if (!pvCheck.valid) {
    throw new Error(`Prix de vente HT : ${pvCheck.error}`);
  }

  const isNew = !input.id;
  const articleId = input.id || generateSafeId('art');
  const existing = !isNew ? existingArticles.find((a) => a.id === articleId) : undefined;
  if (!isNew && !existing) {
    throw new Error('Article introuvable.');
  }

  const stockInitial = isNew
    ? normalizeQuantite(input.stockInitial ?? 0, 'Le stock initial', true)
    : existing!.stockActuel;

  const now = serverTimestamp();
  const batch = writeBatch(db);
  const articleRef = doc(db, 'entreprises', entrepriseId, 'articles_stock', articleId);

  if (isNew) {
    batch.set(articleRef, {
      id: articleId,
      entrepriseId,
      reference,
      designation,
      categorie: categorie.slice(0, 60),
      unite: unite.slice(0, 30),
      stockActuel: stockInitial,
      seuilAlerte,
      prixVenteHT: pvCheck.value,
      compteStock: compteStock.slice(0, 16),
      actif: true,
      creeParUid: actor.uid,
      creeParNom: actor.nom.slice(0, 120),
      modifieParUid: actor.uid,
      modifieParNom: actor.nom.slice(0, 120),
      createdAt: now,
      updatedAt: now,
    });

    if (canVal) {
      batch.set(doc(db, 'entreprises', entrepriseId, 'articles_stock_valorisation', articleId), {
        articleId,
        entrepriseId,
        coutMoyen: initialCmup,
        dernierPrixAchat: initialCmup,
        updatedAt: now,
      });
    }

    if (stockInitial > 0) {
      const dateMouvement = input.dateInitiale || getTodayISO();
      const annee = dateMouvement.slice(0, 4);
      const { numero, sequence } = computeNextNumeroMouvementStock(annee, existingMouvements);
      const mvtId = generateSafeId('mvt');

      batch.set(doc(db, 'entreprises', entrepriseId, 'mouvements_stock', mvtId), {
        id: mvtId,
        entrepriseId,
        numero,
        dateMouvement,
        annee,
        sequence,
        articleId,
        articleRef: reference,
        articleDesignation: designation,
        type: 'ENTREE' as TypeMouvementStock,
        quantite: stockInitial,
        stockAvant: 0,
        stockApres: stockInitial,
        prixVenteUnitaire: 0,
        montantVente: 0,
        tiersId: '',
        tiersNom: '',
        reference: 'STOCK-INITIAL',
        motif: 'Stock initial à la création de l’article',
        creeParUid: actor.uid,
        creeParNom: actor.nom.slice(0, 120),
        createdAt: now,
        statut: 'Saisi' as StatutMouvementStock,
        effetStockApplique: true,
        motifDecision: '',
        valideParUid: '',
        valideParNom: '',
        dateDecision: '',
        ecritureCaisseId: '',
      });

      if (canVal) {
        batch.set(doc(db, 'entreprises', entrepriseId, 'mouvements_stock_valorisation', mvtId), {
          mouvementId: mvtId,
          entrepriseId,
          articleId,
          type: 'ENTREE' as TypeMouvementStock,
          prixAchatUnitaire: initialCmup,
          coutMoyenApres: initialCmup,
          montantCout: roundFCFA(stockInitial * initialCmup),
          marge: 0,
          valideParUid: actor.uid,
          valideParNom: actor.nom.slice(0, 120),
          updatedAt: now,
        });
      }
    }
  } else {
    batch.update(articleRef, {
      ...maybeDeleteLegacyCout(existing!),
      reference,
      designation,
      categorie: categorie.slice(0, 60),
      unite: unite.slice(0, 30),
      seuilAlerte,
      prixVenteHT: pvCheck.value,
      compteStock: compteStock.slice(0, 16),
      modifieParUid: actor.uid,
      modifieParNom: actor.nom.slice(0, 120),
      updatedAt: now,
    });
  }

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: isNew ? 'CREATION' : 'MODIFICATION',
    module: 'Stock & Inventaire',
    cibleId: articleId,
    cibleLabel: `${reference} — ${designation}`,
    details: isNew
      ? canVal
        ? `Stock initial : ${stockInitial} ${unite} · CMUP : ${initialCmup} FCFA · Prix vente : ${pvCheck.value} FCFA`
        : `Stock initial : ${stockInitial} ${unite} · Prix vente : ${pvCheck.value} FCFA (en attente de valorisation comptable)`
      : `Seuil : ${seuilAlerte} ${unite} · Prix vente : ${pvCheck.value} FCFA`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      `entreprises/${entrepriseId}/articles_stock/${articleId}`
    );
  }

  return articleId;
}

export async function archiveOrRestoreArticleStock(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  article: ArticleStock;
  actif: boolean;
}): Promise<void> {
  const { entrepriseId, actor, article, actif } = params;
  if (!canValidateStock(actor.role)) {
    throw new Error('Action refusée : seul l’Administrateur ou le Comptable peut archiver ou restaurer un article.');
  }
  const batch = writeBatch(db);
  batch.update(doc(db, 'entreprises', entrepriseId, 'articles_stock', article.id), {
    ...maybeDeleteLegacyCout(article),
    actif,
    modifieParUid: actor.uid,
    modifieParNom: actor.nom.slice(0, 120),
    updatedAt: serverTimestamp(),
  });
  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: actif ? 'ACTIVATION' : 'DESACTIVATION',
    module: 'Stock & Inventaire',
    cibleId: article.id,
    cibleLabel: `${article.reference} — ${article.designation}`,
    details: actif
      ? 'Article restauré dans le catalogue actif.'
      : 'Article archivé (historique conservé).',
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `entreprises/${entrepriseId}/articles_stock/${article.id}`
    );
  }
}

// -----------------------------------------------------------------------------
// Valorisation comptable : changements de prix d'achat soumis à validation (deux niveaux)
// -----------------------------------------------------------------------------
export async function creerDemandePrixAchat(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  article: ArticleStock;
  nouveauCmup: string | number;
  nouveauPrixAchat: string | number;
  motif: string;
}): Promise<string> {
  const { entrepriseId, actor, article } = params;
  if (!canValidateStock(actor.role)) {
    throw new Error('Action refusée : seul le Comptable ou l’Administrateur peut proposer un changement de prix d’achat.');
  }
  const cmupCheck = validateMontantFCFA(params.nouveauCmup, { allowZero: true });
  if (!cmupCheck.valid) {
    throw new Error(`Nouveau coût moyen (CMUP) : ${cmupCheck.error}`);
  }
  const paCheck = validateMontantFCFA(params.nouveauPrixAchat, { allowZero: true });
  if (!paCheck.valid) {
    throw new Error(`Nouveau prix d’achat : ${paCheck.error}`);
  }
  const motif = (params.motif || '').trim().slice(0, 250);
  if (motif.length < 2) {
    throw new Error('Veuillez préciser le motif du changement de prix d’achat (minimum 2 caractères).');
  }

  const demandeId = generateSafeId('dpa');
  const now = serverTimestamp();
  const batch = writeBatch(db);
  batch.set(doc(db, 'entreprises', entrepriseId, 'demandes_prix_achat', demandeId), {
    id: demandeId,
    entrepriseId,
    articleId: article.id,
    articleRef: article.reference,
    articleDesignation: article.designation,
    ancienPrixAchat: roundFCFA(article.dernierPrixAchat ?? article.coutMoyen ?? 0),
    nouveauPrixAchat: paCheck.value,
    ancienCmup: roundFCFA(article.coutMoyen ?? 0),
    nouveauCmup: cmupCheck.value,
    motif,
    statut: 'Saisi' as StatutMouvementStock,
    creeParUid: actor.uid,
    creeParNom: actor.nom.slice(0, 120),
    motifDecision: '',
    valideParUid: '',
    valideParNom: '',
    dateDecision: '',
    createdAt: now,
    updatedAt: now,
  });

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'CREATION',
    module: 'Stock & Inventaire',
    cibleId: demandeId,
    cibleLabel: `Demande prix d’achat (${article.reference})`,
    avant: `PA : ${roundFCFA(article.dernierPrixAchat ?? 0)} FCFA · CMUP : ${roundFCFA(article.coutMoyen ?? 0)} FCFA`,
    apres: `PA proposé : ${paCheck.value} FCFA · CMUP proposé : ${cmupCheck.value} FCFA`,
    details: `En attente de validation (aucun effet sur la valeur du stock) · Motif : ${motif}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `entreprises/${entrepriseId}/demandes_prix_achat/${demandeId}`
    );
  }
  return demandeId;
}

export async function validerDemandePrixAchat(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  demande: DemandePrixAchat;
  article?: ArticleStock;
  motifDecision?: string;
}): Promise<void> {
  const { entrepriseId, actor, demande, article } = params;
  if (!canValidateStock(actor.role)) {
    throw new Error('Action refusée : seul le Comptable ou l’Administrateur peut valider un changement de prix d’achat.');
  }
  if (!canValidateOwnEntry(actor, demande.creeParUid)) {
    throw new Error('Séparation des tâches : un comptable ne peut pas valider sa propre demande de prix d’achat.');
  }
  if (demande.statut !== 'Saisi') {
    throw new Error('Cette demande a déjà été traitée.');
  }

  const now = serverTimestamp();
  const dateDecision = getTodayISO();
  const motifDecision = (params.motifDecision || 'Validé').trim().slice(0, 250);
  const batch = writeBatch(db);

  batch.update(doc(db, 'entreprises', entrepriseId, 'demandes_prix_achat', demande.id), {
    statut: 'Validé' as StatutMouvementStock,
    motifDecision,
    valideParUid: actor.uid,
    valideParNom: actor.nom.slice(0, 120),
    dateDecision,
    updatedAt: now,
  });

  batch.set(doc(db, 'entreprises', entrepriseId, 'articles_stock_valorisation', demande.articleId), {
    articleId: demande.articleId,
    entrepriseId,
    coutMoyen: demande.nouveauCmup,
    dernierPrixAchat: demande.nouveauPrixAchat,
    updatedAt: now,
  });

  if (article && legacyArticleCoutSet.has(article)) {
    batch.update(doc(db, 'entreprises', entrepriseId, 'articles_stock', article.id), {
      coutMoyen: deleteField(),
      modifieParUid: actor.uid,
      modifieParNom: actor.nom.slice(0, 120),
      updatedAt: now,
    });
  }

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'MODIFICATION',
    module: 'Stock & Inventaire',
    cibleId: demande.id,
    cibleLabel: `Validation prix d’achat (${demande.articleRef})`,
    avant: `PA : ${demande.ancienPrixAchat} FCFA · CMUP : ${demande.ancienCmup} FCFA`,
    apres: `PA : ${demande.nouveauPrixAchat} FCFA · CMUP : ${demande.nouveauCmup} FCFA`,
    details: `Demandé par ${demande.creeParNom} · ${motifDecision}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `entreprises/${entrepriseId}/demandes_prix_achat/${demande.id}`
    );
  }
}

export async function refuserDemandePrixAchat(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  demande: DemandePrixAchat;
  motifDecision: string;
}): Promise<void> {
  const { entrepriseId, actor, demande } = params;
  if (!canValidateStock(actor.role)) {
    throw new Error('Action refusée : seul le Comptable ou l’Administrateur peut refuser une demande.');
  }
  if (!canValidateOwnEntry(actor, demande.creeParUid)) {
    throw new Error('Séparation des tâches : un comptable ne peut pas refuser sa propre demande.');
  }
  if (demande.statut !== 'Saisi') {
    throw new Error('Cette demande a déjà été traitée.');
  }
  const motif = params.motifDecision.trim().slice(0, 250);
  if (motif.length < 2) {
    throw new Error('Le motif de refus est obligatoire (minimum 2 caractères).');
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'entreprises', entrepriseId, 'demandes_prix_achat', demande.id), {
    statut: 'Refusé' as StatutMouvementStock,
    motifDecision: motif,
    valideParUid: actor.uid,
    valideParNom: actor.nom.slice(0, 120),
    dateDecision: getTodayISO(),
    updatedAt: serverTimestamp(),
  });
  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'MODIFICATION',
    module: 'Stock & Inventaire',
    cibleId: demande.id,
    cibleLabel: `Refus prix d’achat (${demande.articleRef})`,
    details: `Demandé par ${demande.creeParNom} · Valeur stock inchangée · Motif : ${motif}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `entreprises/${entrepriseId}/demandes_prix_achat/${demande.id}`
    );
  }
}

export async function valoriserMouvementStock(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  article: ArticleStock;
  mouvement: MouvementStock;
  prixAchatUnitaire: string | number;
}): Promise<void> {
  const { entrepriseId, actor, article, mouvement } = params;
  if (!canValidateStock(actor.role)) {
    throw new Error('Action refusée : seul le Comptable ou l’Administrateur peut valoriser un mouvement.');
  }
  const paCheck = validateMontantFCFA(params.prixAchatUnitaire, {
    allowZero: mouvement.type !== 'ENTREE',
  });
  if (!paCheck.valid) {
    throw new Error(`Prix d’achat unitaire : ${paCheck.error}`);
  }
  const prixAchat = paCheck.value;
  const oldCmup = roundFCFA(article.coutMoyen ?? 0);
  const absQty = Math.abs(mouvement.quantite);
  const isIn = mouvement.type === 'ENTREE' || mouvement.type === 'AJUSTEMENT_PLUS';
  const newCmup =
    isIn && prixAchat > 0
      ? computeNewCmupFCFA(mouvement.stockAvant, oldCmup, absQty, prixAchat)
      : oldCmup;
  const montantCout = roundFCFA(absQty * (isIn ? prixAchat : oldCmup));
  const marge =
    mouvement.type === 'SORTIE'
      ? roundFCFA(mouvement.montantVente - roundFCFA(absQty * oldCmup))
      : 0;

  const now = serverTimestamp();
  const batch = writeBatch(db);
  batch.set(doc(db, 'entreprises', entrepriseId, 'mouvements_stock_valorisation', mouvement.id), {
    mouvementId: mouvement.id,
    entrepriseId,
    articleId: article.id,
    type: mouvement.type,
    prixAchatUnitaire: isIn ? prixAchat : oldCmup,
    coutMoyenApres: newCmup,
    montantCout,
    marge,
    valideParUid: actor.uid,
    valideParNom: actor.nom.slice(0, 120),
    updatedAt: now,
  });

  // Pour un ajustement encore non validé, on ne modifie PAS encore le CMUP officiel !
  const appliqueAuStock =
    isTypeEffetImmediat(mouvement.type) || getEffectiveMouvementStatut(mouvement) === 'Validé';
  if (isIn && appliqueAuStock) {
    batch.set(doc(db, 'entreprises', entrepriseId, 'articles_stock_valorisation', article.id), {
      articleId: article.id,
      entrepriseId,
      coutMoyen: newCmup,
      dernierPrixAchat: prixAchat > 0 ? prixAchat : roundFCFA(article.dernierPrixAchat ?? oldCmup),
      updatedAt: now,
    });
  }

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'MODIFICATION',
    module: 'Stock & Inventaire',
    cibleId: mouvement.id,
    cibleLabel: `${mouvement.numero} — Valorisation (${article.reference})`,
    avant: `CMUP : ${oldCmup} FCFA`,
    apres: `CMUP : ${appliqueAuStock ? newCmup : oldCmup} FCFA`,
    details: `PA : ${prixAchat} FCFA · Coût : ${montantCout} FCFA${
      mouvement.type === 'SORTIE' ? ` · Marge : ${marge} FCFA` : ''
    }${!appliqueAuStock ? ' (ajustement en attente : CMUP officiel inchangé)' : ''}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `entreprises/${entrepriseId}/mouvements_stock_valorisation/${mouvement.id}`
    );
  }
}

// -----------------------------------------------------------------------------
// Mouvements de stock :
// - ENTREE / SORTIE : effet immédiat sur les quantités, statut `Saisi`, JAMAIS d'écriture de caisse à la saisie
// - AJUSTEMENT_PLUS / AJUSTEMENT_MOINS : AUCUN effet sur stockActuel ni valeur tant que non validés
// -----------------------------------------------------------------------------
export async function enregistrerMouvementStock(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  article: ArticleStock;
  existingMouvements: MouvementStock[];
  type: Exclude<TypeMouvementStock, 'INVENTAIRE'>;
  dateMouvement: string;
  quantite: number;
  prixUnitaire?: string | number;
  tiersId?: string;
  tiersNom?: string;
  reference?: string;
  motif?: string;
  mouvementOrigineId?: string;
  estContrepassation?: boolean;
}): Promise<string> {
  const { entrepriseId, actor, article, existingMouvements, type } = params;
  if (!canOperateStock(actor.role)) {
    throw new Error('Action refusée : votre rôle ne permet pas d’enregistrer des mouvements de stock.');
  }
  const canVal = canValidateStock(actor.role);

  if (!article.actif) {
    throw new Error('Impossible d’enregistrer un mouvement sur un article archivé.');
  }
  if (!params.dateMouvement) {
    throw new Error('La date du mouvement est obligatoire.');
  }

  const quantite = normalizeQuantite(params.quantite, 'La quantité', false);
  const isOut = type === 'SORTIE' || type === 'AJUSTEMENT_MOINS';
  const effetImmediat = isTypeEffetImmediat(type);
  const stockAvant = Math.max(0, Number(article.stockActuel) || 0);

  if (effetImmediat && isOut && quantite > stockAvant) {
    throw new Error(
      `Stock insuffisant pour « ${article.designation} » : disponible ${stockAvant} ${article.unite}, demandé ${quantite} ${article.unite}.`
    );
  }

  let prixVenteUnitaire = 0;
  let prixAchatUnitaire = 0;

  if (type === 'SORTIE') {
    const pvCheck = validateMontantFCFA(params.prixUnitaire ?? article.prixVenteHT ?? '0', {
      allowZero: !canVal,
    });
    if (!pvCheck.valid) {
      throw new Error(`Prix de vente unitaire : ${pvCheck.error}`);
    }
    prixVenteUnitaire = pvCheck.value;
  } else if (canVal && params.prixUnitaire !== undefined && String(params.prixUnitaire).trim() !== '') {
    const puCheck = validateMontantFCFA(params.prixUnitaire, {
      allowZero: type === 'AJUSTEMENT_PLUS' || type === 'AJUSTEMENT_MOINS',
    });
    if (!puCheck.valid) {
      throw new Error(`Prix unitaire : ${puCheck.error}`);
    }
    prixAchatUnitaire = puCheck.value;
  }

  const stockApresPrevu =
    Math.round((isOut ? stockAvant - quantite : stockAvant + quantite) * 1000) / 1000;
  const stockApresEnregistre = effetImmediat ? stockApresPrevu : Math.max(0, stockApresPrevu);
  const montantVente = type === 'SORTIE' ? roundFCFA(quantite * prixVenteUnitaire) : 0;

  const annee = params.dateMouvement.slice(0, 4);
  const { numero, sequence } = computeNextNumeroMouvementStock(annee, existingMouvements);
  const mvtId = generateSafeId('mvt');
  const now = serverTimestamp();

  const batch = writeBatch(db);
  const mvtPayload: Record<string, unknown> = {
    id: mvtId,
    entrepriseId,
    numero,
    dateMouvement: params.dateMouvement,
    annee,
    sequence,
    articleId: article.id,
    articleRef: article.reference,
    articleDesignation: article.designation,
    type,
    quantite,
    stockAvant,
    stockApres: stockApresEnregistre,
    prixVenteUnitaire,
    montantVente,
    tiersId: (params.tiersId || '').slice(0, 128),
    tiersNom: (params.tiersNom || '').trim().slice(0, 160),
    reference: (params.reference || '').trim().slice(0, 80),
    motif: (params.motif || '').trim().slice(0, 250),
    creeParUid: actor.uid,
    creeParNom: actor.nom.slice(0, 120),
    createdAt: now,
    statut: 'Saisi' as StatutMouvementStock,
    effetStockApplique: effetImmediat,
    motifDecision: '',
    valideParUid: '',
    valideParNom: '',
    dateDecision: '',
    ecritureCaisseId: '',
  };
  if (params.mouvementOrigineId) {
    mvtPayload.mouvementOrigineId = params.mouvementOrigineId;
  }
  if (params.estContrepassation) {
    mvtPayload.estContrepassation = true;
  }
  batch.set(doc(db, 'entreprises', entrepriseId, 'mouvements_stock', mvtId), mvtPayload);

  // Seules les entrées et sorties courantes mettent à jour stockActuel immédiatement.
  // Les ajustements attendent la validation comptable !
  if (effetImmediat) {
    batch.update(doc(db, 'entreprises', entrepriseId, 'articles_stock', article.id), {
      ...maybeDeleteLegacyCout(article),
      stockActuel: stockApresEnregistre,
      modifieParUid: actor.uid,
      modifieParNom: actor.nom.slice(0, 120),
      updatedAt: now,
    });
  }

  let auditDetails = `Statut : Saisi · Qté : ${quantite} ${article.unite}${
    type === 'SORTIE' ? ` · PV : ${prixVenteUnitaire} FCFA · Total vente : ${montantVente} FCFA` : ''
  }`;
  if (!effetImmediat) {
    auditDetails += ' (ajustement en attente de validation : stock et valeur officiels inchangés)';
  }

  if (canVal) {
    const oldCmup = roundFCFA(article.coutMoyen ?? 0);
    const coutMoyenApres =
      type === 'ENTREE' || (type === 'AJUSTEMENT_PLUS' && prixAchatUnitaire > 0)
        ? computeNewCmupFCFA(stockAvant, oldCmup, quantite, prixAchatUnitaire)
        : oldCmup;
    const effectiveCostUnit =
      type === 'SORTIE' || (type === 'AJUSTEMENT_MOINS' && prixAchatUnitaire === 0)
        ? oldCmup
        : prixAchatUnitaire;
    const montantCout = roundFCFA(quantite * effectiveCostUnit);
    const marge =
      type === 'SORTIE' ? roundFCFA((prixVenteUnitaire - oldCmup) * quantite) : 0;

    batch.set(doc(db, 'entreprises', entrepriseId, 'mouvements_stock_valorisation', mvtId), {
      mouvementId: mvtId,
      entrepriseId,
      articleId: article.id,
      type,
      prixAchatUnitaire: effectiveCostUnit,
      coutMoyenApres,
      montantCout,
      marge,
      valideParUid: actor.uid,
      valideParNom: actor.nom.slice(0, 120),
      updatedAt: now,
    });

    if (effetImmediat) {
      batch.set(doc(db, 'entreprises', entrepriseId, 'articles_stock_valorisation', article.id), {
        articleId: article.id,
        entrepriseId,
        coutMoyen: coutMoyenApres,
        dernierPrixAchat:
          type === 'ENTREE' && prixAchatUnitaire > 0
            ? prixAchatUnitaire
            : roundFCFA(article.dernierPrixAchat ?? oldCmup),
        updatedAt: now,
      });
    }
    auditDetails += ` · Coût : ${montantCout} FCFA${type === 'SORTIE' ? ` · Marge : ${marge} FCFA` : ''}`;
  }

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: params.estContrepassation ? 'CORRECTION' : 'CREATION',
    module: 'Stock & Inventaire',
    cibleId: mvtId,
    cibleLabel: `${numero} — ${TYPE_MOUVEMENT_LABEL[type]} (${article.reference})`,
    avant: `Stock : ${stockAvant} ${article.unite}`,
    apres: effetImmediat
      ? `Stock : ${stockApresEnregistre} ${article.unite}`
      : `Stock inchangé (${stockAvant} ${article.unite})`,
    details: auditDetails,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `entreprises/${entrepriseId}/mouvements_stock/${mvtId}`
    );
  }

  return numero;
}

/**
 * Validation comptable d'un mouvement (avec liaison caisse optionnelle SANS DOUBLON).
 * - Un comptable ne peut pas valider sa propre saisie.
 * - Un ajustement non appliqué met alors à jour le stock officiel et le CMUP.
 */
export async function validerMouvementStock(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  mouvement: MouvementStock;
  article: ArticleStock;
  creerEcritureCaisse?: boolean;
  modePaiementCaisse?: ModePaiement;
  motifDecision?: string;
}): Promise<{ ecritureCaisseCreee: boolean; ecritureCaisseId: string }> {
  const { entrepriseId, actor, mouvement, article } = params;
  if (!canValidateStock(actor.role)) {
    throw new Error('Action refusée : seul le Comptable ou l’Administrateur peut valider un mouvement.');
  }
  if (getEffectiveMouvementStatut(mouvement) !== 'Saisi') {
    throw new Error('Ce mouvement est déjà validé ou refusé (verrouillé).');
  }
  if (!canValidateOwnEntry(actor, mouvement.creeParUid)) {
    throw new Error(
      'Séparation des tâches : un comptable ne peut pas valider ses propres saisies.'
    );
  }

  const now = serverTimestamp();
  const dateDecision = getTodayISO();
  const motifDecision = (params.motifDecision || 'Contrôlé et validé').trim().slice(0, 250);
  const batch = writeBatch(db);

  let nextEffetApplique = Boolean(mouvement.effetStockApplique);
  let stockAvantUpdate = Math.max(0, Number(article.stockActuel) || 0);
  let stockApresUpdate = stockAvantUpdate;

  // Appliquer maintenant l'effet stock si c'était un ajustement en attente
  if (!mouvement.effetStockApplique && (mouvement.type === 'AJUSTEMENT_PLUS' || mouvement.type === 'AJUSTEMENT_MOINS')) {
    const isOut = mouvement.type === 'AJUSTEMENT_MOINS';
    if (isOut && mouvement.quantite > stockAvantUpdate) {
      throw new Error(
        `Stock insuffisant pour valider l’ajustement négatif « ${mouvement.numero} » : disponible ${stockAvantUpdate} ${article.unite}, demandé ${mouvement.quantite} ${article.unite}.`
      );
    }
    stockApresUpdate =
      Math.round((isOut ? stockAvantUpdate - mouvement.quantite : stockAvantUpdate + mouvement.quantite) * 1000) / 1000;
    batch.update(doc(db, 'entreprises', entrepriseId, 'articles_stock', article.id), {
      ...maybeDeleteLegacyCout(article),
      stockActuel: stockApresUpdate,
      modifieParUid: actor.uid,
      modifieParNom: actor.nom.slice(0, 120),
      updatedAt: now,
    });

    const oldCmup = roundFCFA(article.coutMoyen ?? 0);
    const pa = roundFCFA(mouvement.prixAchatUnitaire ?? oldCmup);
    const newCmup =
      mouvement.type === 'AJUSTEMENT_PLUS' && pa > 0
        ? computeNewCmupFCFA(stockAvantUpdate, oldCmup, mouvement.quantite, pa)
        : oldCmup;
    batch.set(doc(db, 'entreprises', entrepriseId, 'articles_stock_valorisation', article.id), {
      articleId: article.id,
      entrepriseId,
      coutMoyen: newCmup,
      dernierPrixAchat: roundFCFA(article.dernierPrixAchat ?? oldCmup),
      updatedAt: now,
    });
    nextEffetApplique = true;
  }

  // Liaison caisse UNIQUEMENT à la validation, avec ID déterministe anti-doublon
  let ecritureCaisseId = mouvement.ecritureCaisseId || '';
  let ecritureCaisseCreee = false;

  if (
    params.creerEcritureCaisse &&
    !ecritureCaisseId &&
    (mouvement.type === 'SORTIE' || mouvement.type === 'ENTREE')
  ) {
    const isVente = mouvement.type === 'SORTIE';
    const montantCaisse = roundFCFA(
      isVente ? mouvement.montantVente : (mouvement.montantCout ?? 0)
    );
    const montantCheck = validateMontantFCFA(montantCaisse);
    if (!montantCheck.valid) {
      throw new Error(
        isVente
          ? `Impossible de créer l’entrée de caisse pour ${mouvement.numero} : le montant de vente doit être ≥ 1 FCFA.`
          : `Impossible de créer la sortie de caisse pour ${mouvement.numero} : valorisez d’abord le prix d’achat (montant ≥ 1 FCFA).`
      );
    }

    const modePaiement: ModePaiement = params.modePaiementCaisse || 'Espèces';
    const detId = `stk_${mouvement.id}`;
    const caisseRef = doc(db, 'entreprises', entrepriseId, 'ecritures', detId);
    const existingCaisse = await getDoc(caisseRef);
    if (!existingCaisse.exists()) {
      const dateOp = mouvement.dateMouvement || dateDecision;
      batch.set(caisseRef, {
        id: detId,
        entrepriseId,
        dateOperation: dateOp,
        mois: dateOp.slice(0, 7),
        type: isVente ? 'Entrée' : 'Sortie',
        categorie: isVente ? 'Vente de marchandises' : 'Achat de marchandises',
        modePaiement,
        numeroPiece: mouvement.reference || mouvement.numero,
        libelle: `${isVente ? 'Vente stock' : 'Achat stock'} ${mouvement.numero} — ${mouvement.articleDesignation}`.slice(0, 200),
        montant: montantCheck.value,
        tiersId: mouvement.tiersId || '',
        tiersNom: mouvement.tiersNom || '',
        factureId: '',
        compteContrepartie: isVente ? '701000' : '601000',
        ecritureComptaId: '',
        paieMoisRef: '',
        creeParNom: actor.nom.slice(0, 120),
        modifieParNom: actor.nom.slice(0, 120),
        createdAt: now,
        updatedAt: now,
      });
      ecritureCaisseCreee = true;
    }
    ecritureCaisseId = detId;
  }

  batch.update(doc(db, 'entreprises', entrepriseId, 'mouvements_stock', mouvement.id), {
    statut: 'Validé' as StatutMouvementStock,
    effetStockApplique: nextEffetApplique,
    motifDecision,
    valideParUid: actor.uid,
    valideParNom: actor.nom.slice(0, 120),
    dateDecision,
    ecritureCaisseId,
  });

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'MODIFICATION',
    module: 'Stock & Inventaire',
    cibleId: mouvement.id,
    cibleLabel: `Validation ${mouvement.numero} (${mouvement.articleRef})`,
    avant: `Statut : Saisi${!mouvement.effetStockApplique ? ` · Stock : ${stockAvantUpdate}` : ''}`,
    apres: `Statut : Validé${!mouvement.effetStockApplique ? ` · Stock : ${stockApresUpdate}` : ''}`,
    details: `Saisi par ${mouvement.creeParNom} · ${motifDecision}${
      ecritureCaisseCreee ? ` · Écriture de caisse liée créée (${ecritureCaisseId})` : ''
    }`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `entreprises/${entrepriseId}/mouvements_stock/${mouvement.id}`
    );
  }

  return { ecritureCaisseCreee, ecritureCaisseId };
}

export async function validerLotMouvementsStock(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  mouvements: MouvementStock[];
  articleMap: Map<string, ArticleStock>;
  creerEcritureCaisse?: boolean;
  modePaiementCaisse?: ModePaiement;
}): Promise<{
  validatedCount: number;
  skippedSelfCount: number;
  caisseCreatedCount: number;
  errors: string[];
}> {
  let validatedCount = 0;
  let skippedSelfCount = 0;
  let caisseCreatedCount = 0;
  const errors: string[] = [];

  for (const m of params.mouvements) {
    if (getEffectiveMouvementStatut(m) !== 'Saisi') continue;
    if (!canValidateOwnEntry(params.actor, m.creeParUid)) {
      skippedSelfCount += 1;
      continue;
    }
    const art = params.articleMap.get(m.articleId);
    if (!art) {
      errors.push(`${m.numero} : article introuvable.`);
      continue;
    }
    try {
      const res = await validerMouvementStock({
        entrepriseId: params.entrepriseId,
        actor: params.actor,
        mouvement: m,
        article: art,
        creerEcritureCaisse: params.creerEcritureCaisse,
        modePaiementCaisse: params.modePaiementCaisse,
      });
      validatedCount += 1;
      if (res.ecritureCaisseCreee) caisseCreatedCount += 1;
      // Garde le stock local synchronisé pour les lignes suivantes du même article
      if (!m.effetStockApplique && (m.type === 'AJUSTEMENT_PLUS' || m.type === 'AJUSTEMENT_MOINS')) {
        const delta = m.type === 'AJUSTEMENT_MOINS' ? -m.quantite : m.quantite;
        params.articleMap.set(art.id, {
          ...art,
          stockActuel: Math.max(0, Math.round((art.stockActuel + delta) * 1000) / 1000),
        });
      }
    } catch (err) {
      errors.push(`${m.numero} : ${err instanceof Error ? err.message : 'erreur'}`);
    }
  }

  return { validatedCount, skippedSelfCount, caisseCreatedCount, errors };
}

export async function refuserMouvementStock(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  mouvement: MouvementStock;
  article?: ArticleStock;
  motifDecision: string;
}): Promise<void> {
  const { entrepriseId, actor, mouvement, article } = params;
  if (!canValidateStock(actor.role)) {
    throw new Error('Action refusée : seul le Comptable ou l’Administrateur peut refuser un mouvement.');
  }
  if (getEffectiveMouvementStatut(mouvement) !== 'Saisi') {
    throw new Error('Ce mouvement est déjà validé ou refusé (verrouillé).');
  }
  if (!canValidateOwnEntry(actor, mouvement.creeParUid)) {
    throw new Error('Séparation des tâches : un comptable ne peut pas refuser sa propre saisie.');
  }
  const motif = params.motifDecision.trim().slice(0, 250);
  if (motif.length < 2) {
    throw new Error('Le motif de refus est obligatoire (minimum 2 caractères).');
  }

  const now = serverTimestamp();
  const batch = writeBatch(db);
  let stockInfo = 'Stock inchangé';

  // Si une entrée/sortie avait déjà impacté le stock, on annule son effet quantitatif atomiquement
  if (mouvement.effetStockApplique && article && isTypeEffetImmediat(mouvement.type)) {
    const current = Math.max(0, Number(article.stockActuel) || 0);
    if (mouvement.type === 'ENTREE' && mouvement.quantite > current) {
      throw new Error(
        `Impossible de refuser cette entrée : le stock actuel (${current} ${article.unite}) est inférieur à la quantité entrée (${mouvement.quantite} ${article.unite}). Utilisez un mouvement inverse après vérification.`
      );
    }
    const reverted =
      Math.round(
        (mouvement.type === 'ENTREE' ? current - mouvement.quantite : current + mouvement.quantite) *
          1000
      ) / 1000;
    batch.update(doc(db, 'entreprises', entrepriseId, 'articles_stock', article.id), {
      ...maybeDeleteLegacyCout(article),
      stockActuel: reverted,
      modifieParUid: actor.uid,
      modifieParNom: actor.nom.slice(0, 120),
      updatedAt: now,
    });
    stockInfo = `Effet stock annulé (${current} → ${reverted} ${article.unite})`;
  }

  batch.update(doc(db, 'entreprises', entrepriseId, 'mouvements_stock', mouvement.id), {
    statut: 'Refusé' as StatutMouvementStock,
    effetStockApplique: false,
    motifDecision: motif,
    valideParUid: actor.uid,
    valideParNom: actor.nom.slice(0, 120),
    dateDecision: getTodayISO(),
  });

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'CORRECTION',
    module: 'Stock & Inventaire',
    cibleId: mouvement.id,
    cibleLabel: `Refus ${mouvement.numero} (${mouvement.articleRef})`,
    avant: 'Statut : Saisi',
    apres: 'Statut : Refusé',
    details: `Saisi par ${mouvement.creeParNom} · ${stockInfo} · Motif : ${motif}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `entreprises/${entrepriseId}/mouvements_stock/${mouvement.id}`
    );
  }
}

export async function creerContrepassationMouvement(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  mouvementOrigine: MouvementStock;
  article: ArticleStock;
  existingMouvements: MouvementStock[];
  motif: string;
}): Promise<string> {
  const { entrepriseId, actor, mouvementOrigine, article, existingMouvements } = params;
  if (!canOperateStock(actor.role)) {
    throw new Error('Action refusée : votre rôle ne permet pas de créer un mouvement inverse.');
  }
  const motif = params.motif.trim().slice(0, 250);
  if (motif.length < 2) {
    throw new Error('Le motif de contrepassation est obligatoire.');
  }
  const inverseType = getInverseMouvementType(mouvementOrigine.type, mouvementOrigine.quantite);
  return enregistrerMouvementStock({
    entrepriseId,
    actor,
    article,
    existingMouvements,
    type: inverseType,
    dateMouvement: getTodayISO(),
    quantite: Math.abs(mouvementOrigine.quantite),
    prixUnitaire:
      inverseType === 'SORTIE'
        ? mouvementOrigine.prixVenteUnitaire || article.prixVenteHT
        : canValidateStock(actor.role)
          ? mouvementOrigine.prixAchatUnitaire ?? article.coutMoyen
          : undefined,
    tiersId: mouvementOrigine.tiersId,
    tiersNom: mouvementOrigine.tiersNom,
    reference: `CONTRE-${mouvementOrigine.numero}`,
    motif: `Contrepassation de ${mouvementOrigine.numero} : ${motif}`,
    mouvementOrigineId: mouvementOrigine.id,
    estContrepassation: true,
  });
}

// -----------------------------------------------------------------------------
// Inventaire en DEUX TEMPS :
// 1) Le Magasinier (ou Comptable/Admin) soumet le comptage physique → EN_ATTENTE
// 2) Le Comptable (hors ses propres saisies) ou Admin valide / refuse (motif obligatoire)
// -----------------------------------------------------------------------------
export interface InventaireCountItem {
  article: ArticleStock;
  stockPhysique: number;
}

export async function soumettreComptageInventaire(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  dateComptage: string;
  motif: string;
  items: InventaireCountItem[];
}): Promise<{ pendingCount: number; lotId: string }> {
  const { entrepriseId, actor, dateComptage, items } = params;
  if (!canOperateStock(actor.role)) {
    throw new Error('Action refusée : votre rôle ne permet pas de saisir un comptage d’inventaire.');
  }
  if (!dateComptage) {
    throw new Error('La date de comptage est obligatoire.');
  }

  const ecarts = items
    .map((item) => {
      const physique = normalizeQuantite(
        item.stockPhysique,
        `Stock physique (${item.article.reference})`,
        true
      );
      const theorique = Math.max(0, Number(item.article.stockActuel) || 0);
      const ecart = Math.round((physique - theorique) * 1000) / 1000;
      return { article: item.article, theorique, physique, ecart };
    })
    .filter((a) => a.ecart !== 0);

  const lotId = generateSafeId('invlot');
  if (ecarts.length === 0) {
    return { pendingCount: 0, lotId };
  }

  const now = serverTimestamp();
  const motifComptage = (params.motif || 'Inventaire physique').trim().slice(0, 250);
  const batch = writeBatch(db);

  for (const adj of ecarts) {
    const ecartId = generateSafeId('inv');
    batch.set(doc(db, 'entreprises', entrepriseId, 'inventaires_stock', ecartId), {
      id: ecartId,
      entrepriseId,
      lotId,
      dateComptage,
      articleId: adj.article.id,
      articleRef: adj.article.reference,
      articleDesignation: adj.article.designation,
      unite: adj.article.unite,
      stockTheorique: adj.theorique,
      stockPhysique: adj.physique,
      ecart: adj.ecart,
      statut: 'EN_ATTENTE' as StatutEcartInventaire,
      motifComptage,
      saisiParUid: actor.uid,
      saisiParNom: actor.nom.slice(0, 120),
      motifDecision: '',
      valideParUid: '',
      valideParNom: '',
      dateDecision: '',
      mouvementId: '',
      createdAt: now,
      updatedAt: now,
    });
  }

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'CREATION',
    module: 'Stock & Inventaire',
    cibleId: lotId,
    cibleLabel: `Comptage inventaire du ${dateComptage}`,
    details: `${ecarts.length} écart(s) soumis en attente de validation comptable · Motif : ${motifComptage}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/inventaires_stock`);
  }

  return { pendingCount: ecarts.length, lotId };
}

export async function validerEcartInventaire(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  ecart: InventaireEcart;
  article: ArticleStock;
  existingMouvements: MouvementStock[];
  motifDecision?: string;
}): Promise<string> {
  const { entrepriseId, actor, ecart, article, existingMouvements } = params;
  if (!canValidateStock(actor.role)) {
    throw new Error('Action refusée : seul le Comptable ou l’Administrateur peut valider un écart d’inventaire.');
  }
  if (!canValidateOwnEntry(actor, ecart.saisiParUid)) {
    throw new Error('Séparation des tâches : un comptable ne peut pas valider son propre comptage d’inventaire.');
  }
  if (ecart.statut !== 'EN_ATTENTE') {
    throw new Error('Cet écart a déjà été traité.');
  }

  const dateDecision = getTodayISO();
  const annee = dateDecision.slice(0, 4);
  const { numero, sequence } = computeNextNumeroMouvementStock(annee, existingMouvements);
  const mvtId = generateSafeId('mvt');
  const coutMoyen = roundFCFA(article.coutMoyen ?? 0);
  const stockAvant = Math.max(0, Number(article.stockActuel) || 0);
  const stockApres = Math.max(0, Number(ecart.stockPhysique) || 0);
  const deltaEffectif = Math.round((stockApres - stockAvant) * 1000) / 1000;
  const montantCout = Math.abs(roundFCFA((deltaEffectif || ecart.ecart) * coutMoyen));
  const motifDecision = (params.motifDecision || 'Validé après contrôle').trim().slice(0, 250);
  const now = serverTimestamp();

  const batch = writeBatch(db);
  batch.set(doc(db, 'entreprises', entrepriseId, 'mouvements_stock', mvtId), {
    id: mvtId,
    entrepriseId,
    numero,
    dateMouvement: dateDecision,
    annee,
    sequence,
    articleId: article.id,
    articleRef: article.reference,
    articleDesignation: article.designation,
    type: 'INVENTAIRE' as TypeMouvementStock,
    quantite: deltaEffectif !== 0 ? deltaEffectif : ecart.ecart,
    stockAvant,
    stockApres,
    prixVenteUnitaire: 0,
    montantVente: 0,
    tiersId: '',
    tiersNom: '',
    reference: `INV-${ecart.dateComptage.replace(/-/g, '')}`,
    motif: `${ecart.motifComptage || 'Inventaire physique'} — ${motifDecision}`.slice(0, 250),
    creeParUid: actor.uid,
    creeParNom: actor.nom.slice(0, 120),
    createdAt: now,
    statut: 'Validé' as StatutMouvementStock,
    effetStockApplique: true,
    motifDecision,
    valideParUid: actor.uid,
    valideParNom: actor.nom.slice(0, 120),
    dateDecision,
    ecritureCaisseId: '',
  });

  batch.set(doc(db, 'entreprises', entrepriseId, 'mouvements_stock_valorisation', mvtId), {
    mouvementId: mvtId,
    entrepriseId,
    articleId: article.id,
    type: 'INVENTAIRE' as TypeMouvementStock,
    prixAchatUnitaire: coutMoyen,
    coutMoyenApres: coutMoyen,
    montantCout,
    marge: 0,
    valideParUid: actor.uid,
    valideParNom: actor.nom.slice(0, 120),
    updatedAt: now,
  });

  batch.update(doc(db, 'entreprises', entrepriseId, 'articles_stock', article.id), {
    ...maybeDeleteLegacyCout(article),
    stockActuel: stockApres,
    modifieParUid: actor.uid,
    modifieParNom: actor.nom.slice(0, 120),
    updatedAt: now,
  });

  batch.update(doc(db, 'entreprises', entrepriseId, 'inventaires_stock', ecart.id), {
    statut: 'VALIDE' as StatutEcartInventaire,
    motifDecision,
    valideParUid: actor.uid,
    valideParNom: actor.nom.slice(0, 120),
    dateDecision,
    mouvementId: mvtId,
    updatedAt: now,
  });

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'CORRECTION',
    module: 'Stock & Inventaire',
    cibleId: ecart.id,
    cibleLabel: `Écart validé (${article.reference}) — ${numero}`,
    avant: `Stock : ${stockAvant} ${article.unite}`,
    apres: `Stock : ${stockApres} ${article.unite}`,
    details: `Comptage du ${ecart.dateComptage} par ${ecart.saisiParNom} · Impact valeur : ${roundFCFA(
      (deltaEffectif || ecart.ecart) * coutMoyen
    )} FCFA · Motif : ${motifDecision}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `entreprises/${entrepriseId}/inventaires_stock/${ecart.id}`
    );
  }

  return numero;
}

export async function refuserEcartInventaire(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  ecart: InventaireEcart;
  motifDecision: string;
}): Promise<void> {
  const { entrepriseId, actor, ecart } = params;
  if (!canValidateStock(actor.role)) {
    throw new Error('Action refusée : seul le Comptable ou l’Administrateur peut refuser un écart d’inventaire.');
  }
  if (!canValidateOwnEntry(actor, ecart.saisiParUid)) {
    throw new Error('Séparation des tâches : un comptable ne peut pas refuser son propre comptage d’inventaire.');
  }
  if (ecart.statut !== 'EN_ATTENTE') {
    throw new Error('Cet écart a déjà été traité.');
  }
  const motif = params.motifDecision.trim().slice(0, 250);
  if (motif.length < 2) {
    throw new Error('Le motif de refus est obligatoire (minimum 2 caractères).');
  }

  const dateDecision = getTodayISO();
  const batch = writeBatch(db);
  batch.update(doc(db, 'entreprises', entrepriseId, 'inventaires_stock', ecart.id), {
    statut: 'REFUSE' as StatutEcartInventaire,
    motifDecision: motif,
    valideParUid: actor.uid,
    valideParNom: actor.nom.slice(0, 120),
    dateDecision,
    updatedAt: serverTimestamp(),
  });

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'MODIFICATION',
    module: 'Stock & Inventaire',
    cibleId: ecart.id,
    cibleLabel: `Écart refusé (${ecart.articleRef})`,
    details: `Comptage du ${ecart.dateComptage} par ${ecart.saisiParNom} (théo ${ecart.stockTheorique} vs compté ${ecart.stockPhysique}) · Stock inchangé · Motif : ${motif}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `entreprises/${entrepriseId}/inventaires_stock/${ecart.id}`
    );
  }
}

export function hasStockAccess(role: UserRole): boolean {
  return ROLE_PERMISSIONS[role].stock !== 'none';
}
