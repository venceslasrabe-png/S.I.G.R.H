import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
  WriteBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { MONTANT_MIN_1_ERROR, validateMontantFCFA } from '../lib/fcfa';
import {
  assertBalancedDoubleEntry,
  COMPTES_IMPUTATION_ACHAT,
  COMPTES_IMPUTATION_VENTE,
  computeLigneMontantsFCFA,
  normalizeCompteNumero,
  validateCompteNumero,
} from '../lib/syscohadaPlanComptable';
import { computeDueDateISO, normalizeTiersEntity } from '../lib/syscohadaUtils';
import {
  CompteurComptaAnnuel,
  ConditionsPaiementTiers,
  DocumentCommercial,
  EcriturePartieDouble,
  FactureTiers,
  formatFCFA,
  getMonthLabelFR,
  getTodayISO,
  LigneDocumentCommercial,
  LigneEcriturePartieDouble,
  RegimeTvaLigne,
  RelanceClient,
  ROLE_PERMISSIONS,
  StatutDocumentCommercial,
  Tiers,
  TypeDocumentCommercial,
  UtilisateurEntreprise,
} from '../types';
import { addAuditToBatch, generateSafeId } from './auditService';
import {
  appendAutoEcritureToBatch,
  ensureComptaAutoContext,
  resolveOpenExerciceForDate,
} from './comptaAutoService';

export const PREFIX_BY_DOC_TYPE: Record<TypeDocumentCommercial, string> = {
  DEVIS: 'DV',
  FACTURE_VENTE: 'FA',
  AVOIR_VENTE: 'AV',
  BON_COMMANDE: 'BC',
  FACTURE_ACHAT: 'FF',
  AVOIR_ACHAT: 'AF',
};

export const LABEL_BY_DOC_TYPE: Record<TypeDocumentCommercial, string> = {
  DEVIS: 'Devis client',
  FACTURE_VENTE: 'Facture de vente',
  AVOIR_VENTE: 'Avoir client',
  BON_COMMANDE: 'Bon de commande fournisseur',
  FACTURE_ACHAT: 'Facture fournisseur',
  AVOIR_ACHAT: 'Avoir fournisseur',
};

export function isVenteType(type: TypeDocumentCommercial): boolean {
  return type === 'DEVIS' || type === 'FACTURE_VENTE' || type === 'AVOIR_VENTE';
}

export function isAccountingCommercialType(type: TypeDocumentCommercial): boolean {
  return (
    type === 'FACTURE_VENTE' ||
    type === 'AVOIR_VENTE' ||
    type === 'FACTURE_ACHAT' ||
    type === 'AVOIR_ACHAT'
  );
}

/**
 * Résout le compte de TVA collectée SYSCOHADA selon le compte de produit :
 * - Prestations de services (706) -> 4432
 * - Ventes de marchandises / produits finis / accessoires (701, 702, 707, autres) -> 4431
 */
export function resolveVenteTvaCompte(compteImputation: string): '4431' | '4432' {
  const match = COMPTES_IMPUTATION_VENTE.find((c) => c.numero === compteImputation);
  if (match && match.tvaCompte === '4432') return '4432';
  if (compteImputation.startsWith('706')) {
    return '4432';
  }
  return '4431';
}

export function nextNumeroCommercialPreview(
  type: TypeDocumentCommercial,
  annee: string,
  existingDocs: Array<{ type: TypeDocumentCommercial; annee: string; sequence: number; numero: string }>
): { sequence: number; numero: string } {
  const prefix = PREFIX_BY_DOC_TYPE[type];
  const fullPrefix = `${prefix}-${annee}-`;
  let maxSeq = 0;
  for (const d of existingDocs) {
    if (d.type === type && d.annee === annee) {
      if (Number.isInteger(d.sequence) && d.sequence > maxSeq) {
        maxSeq = d.sequence;
      }
    }
    if (d.numero && d.numero.startsWith(fullPrefix)) {
      const tail = Number(d.numero.slice(fullPrefix.length));
      if (Number.isInteger(tail) && tail > maxSeq) {
        maxSeq = tail;
      }
    }
  }
  const sequence = maxSeq + 1;
  return {
    sequence,
    numero: `${fullPrefix}${String(sequence).padStart(4, '0')}`,
  };
}

export interface LigneCommercialeDraftInput {
  designation: string;
  quantite: number;
  unite?: string;
  prixUnitaireHT: number;
  remisePct: number;
  regimeTva: RegimeTvaLigne;
  compteImputation: string;
}

export interface TotauxDocumentCommercial {
  lignes: LigneDocumentCommercial[];
  totalHT: number;
  totalTVA18: number;
  totalExonere: number;
  totalTauxZero: number;
  totalTTC: number;
  retenueSourcePct: number;
  retenueSourceMontant: number;
  netAPayer: number;
}

export function computeDocumentCommercialTotals(params: {
  lignes: LigneCommercialeDraftInput[];
  retenueSourcePct: number;
}): TotauxDocumentCommercial {
  if (!Array.isArray(params.lignes) || params.lignes.length === 0) {
    throw new Error('Ajoutez au moins une ligne de produit ou prestation.');
  }
  if (params.lignes.length > 80) {
    throw new Error('Un document ne peut pas dépasser 80 lignes.');
  }

  let totalHT = 0;
  let totalTVA18 = 0;
  let totalExonere = 0;
  let totalTauxZero = 0;

  const lignes: LigneDocumentCommercial[] = params.lignes.map((raw, idx) => {
    const designation = (raw.designation || '').trim();
    if (designation.length < 2) {
      throw new Error(`Ligne ${idx + 1} : renseignez une désignation (minimum 2 caractères).`);
    }
    const quantite = Number(raw.quantite);
    if (!Number.isFinite(quantite) || quantite <= 0) {
      throw new Error(`Ligne ${idx + 1} (« ${designation} ») : la quantité doit être strictement positive.`);
    }
    const puCheck = validateMontantFCFA(raw.prixUnitaireHT);
    if (!puCheck.valid) {
      throw new Error(`Ligne ${idx + 1} (« ${designation} ») : ${MONTANT_MIN_1_ERROR}.`);
    }
    const prixUnitaireHT = puCheck.value;
    const remisePct = Number(raw.remisePct) || 0;
    if (remisePct < 0 || remisePct > 100) {
      throw new Error(`Ligne ${idx + 1} : la remise doit être comprise entre 0 % et 100 %.`);
    }
    const compteImputation = validateCompteNumero(raw.compteImputation);
    const calc = computeLigneMontantsFCFA({
      quantite,
      prixUnitaireHT,
      remisePct,
      regimeTva: raw.regimeTva,
    });

    totalHT += calc.montantHT;
    totalTVA18 += calc.montantTVA;
    if (raw.regimeTva === 'EXONERE') totalExonere += calc.montantHT;
    if (raw.regimeTva === 'TAUX_ZERO') totalTauxZero += calc.montantHT;

    return {
      ordre: idx + 1,
      designation: designation.slice(0, 200),
      quantite,
      unite: (raw.unite || '').trim().slice(0, 24),
      prixUnitaireHT,
      remisePct,
      regimeTva: raw.regimeTva,
      tauxTva: calc.tauxTva,
      compteImputation,
      montantHT: calc.montantHT,
      montantTVA: calc.montantTVA,
      montantTTC: calc.montantTTC,
    };
  });

  const totalTTC = totalHT + totalTVA18;
  const retenuePct = Math.min(50, Math.max(0, Number(params.retenueSourcePct) || 0));
  const retenueSourceMontant = retenuePct > 0 ? Math.round((totalHT * retenuePct) / 100) : 0;
  const netAPayer = Math.max(0, totalTTC - retenueSourceMontant);

  if (totalTTC <= 0) {
    throw new Error('Le montant total TTC du document doit être strictement supérieur à 0 FCFA.');
  }

  return {
    lignes,
    totalHT,
    totalTVA18,
    totalExonere,
    totalTauxZero,
    totalTTC,
    retenueSourcePct: retenuePct,
    retenueSourceMontant,
    netAPayer,
  };
}

export async function listDocumentsCommerciaux(entrepriseId: string): Promise<DocumentCommercial[]> {
  const path = `entreprises/${entrepriseId}/documents_commerciaux`;
  try {
    const q = query(
      collection(db, 'entreprises', entrepriseId, 'documents_commerciaux'),
      where('entrepriseId', '==', entrepriseId),
      limit(600)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const docItem = d.data() as DocumentCommercial;
        return {
          ...docItem,
          lignes: (docItem.lignes || []).map((l) => ({
            ...l,
            compteImputation: l.compteImputation
              ? normalizeCompteNumero(l.compteImputation)
              : l.compteImputation,
          })),
        };
      })
      .sort((a, b) => b.dateEmission.localeCompare(a.dateEmission) || b.numero.localeCompare(a.numero));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listRelancesClients(entrepriseId: string): Promise<RelanceClient[]> {
  const path = `entreprises/${entrepriseId}/relances_clients`;
  try {
    const q = query(
      collection(db, 'entreprises', entrepriseId, 'relances_clients'),
      where('entrepriseId', '==', entrepriseId),
      limit(400)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as RelanceClient)
      .sort((a, b) => b.dateRelance.localeCompare(a.dateRelance));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

async function reserveNextNumeroInTransaction(params: {
  entrepriseId: string;
  type: TypeDocumentCommercial;
  annee: string;
}): Promise<{ sequence: number; numero: string }> {
  const { entrepriseId, type, annee } = params;
  const counterRef = doc(db, 'entreprises', entrepriseId, 'compteurs_compta', annee);

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(counterRef);
      const base: CompteurComptaAnnuel = snap.exists()
        ? (snap.data() as CompteurComptaAnnuel)
        : {
            annee,
            entrepriseId,
            DEVIS: 0,
            FACTURE_VENTE: 0,
            AVOIR_VENTE: 0,
            BON_COMMANDE: 0,
            FACTURE_ACHAT: 0,
            AVOIR_ACHAT: 0,
          };

      const nextSeq = (base[type] || 0) + 1;
      const updated: Record<string, unknown> = {
        annee,
        entrepriseId,
        DEVIS: base.DEVIS || 0,
        FACTURE_VENTE: base.FACTURE_VENTE || 0,
        AVOIR_VENTE: base.AVOIR_VENTE || 0,
        BON_COMMANDE: base.BON_COMMANDE || 0,
        FACTURE_ACHAT: base.FACTURE_ACHAT || 0,
        AVOIR_ACHAT: base.AVOIR_ACHAT || 0,
        [type]: nextSeq,
        updatedAt: serverTimestamp(),
      };
      tx.set(counterRef, updated);

      const prefix = PREFIX_BY_DOC_TYPE[type];
      return {
        sequence: nextSeq,
        numero: `${prefix}-${annee}-${String(nextSeq).padStart(4, '0')}`,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/compteurs_compta/${annee}`);
  }
}

export function buildCommercialDoubleEntryLines(params: {
  type: TypeDocumentCommercial;
  numero: string;
  tiers: Tiers;
  totaux: TotauxDocumentCommercial;
  comptesMap: Map<string, { intitule: string }>;
}): { journalCode: string; libelle: string; lignes: LigneEcriturePartieDouble[] } {
  const { type, numero, tiers, totaux, comptesMap } = params;
  const labelOf = (num: string, fallback: string) => comptesMap.get(num)?.intitule || fallback;

  const isVente = type === 'FACTURE_VENTE' || type === 'AVOIR_VENTE';
  const isAvoir = type === 'AVOIR_VENTE' || type === 'AVOIR_ACHAT';

  // Regrouper les montants HT par compte 70x (Ventes) ou 60x-63x (Achats)
  const htByCompte = new Map<string, number>();
  for (const l of totaux.lignes) {
    htByCompte.set(l.compteImputation, (htByCompte.get(l.compteImputation) || 0) + l.montantHT);
  }

  const lignes: LigneEcriturePartieDouble[] = [];

  if (isVente) {
    const compteClient = tiers.compteClient && comptesMap.has(tiers.compteClient) ? tiers.compteClient : '411';
    const intituleClient = labelOf(compteClient, `Client — ${tiers.nom}`);

    // Ventilation précise TVA collectée : 4431 (biens / 701, 702, 707) vs 4432 (services / 706)
    const tvaByCompte = new Map<'4431' | '4432', number>();
    for (const l of totaux.lignes) {
      if (l.montantTVA > 0) {
        const cTva = resolveVenteTvaCompte(l.compteImputation);
        tvaByCompte.set(cTva, (tvaByCompte.get(cTva) || 0) + l.montantTVA);
      }
    }
    const tvaFallbackLabel = (cTva: '4431' | '4432') =>
      cTva === '4432'
        ? 'État, TVA facturée sur prestations de services (18 %)'
        : 'État, TVA facturée sur ventes de marchandises (18 %)';

    if (!isAvoir) {
      // Facture Vente : 411 D (+ 447 D si retenue) / 70x C / 4431 ou 4432 C
      if (totaux.netAPayer > 0) {
        lignes.push({
          ordre: lignes.length + 1,
          compteNumero: compteClient,
          compteIntitule: intituleClient,
          tiersId: tiers.id,
          tiersNom: tiers.nom,
          libelle: `Facture client ${numero} — ${tiers.nom}`,
          debit: totaux.netAPayer,
          credit: 0,
        });
      }
      if (totaux.retenueSourceMontant > 0) {
        lignes.push({
          ordre: lignes.length + 1,
          compteNumero: '447',
          compteIntitule: labelOf('447', 'État, impôts retenus à la source'),
          tiersId: tiers.id,
          tiersNom: tiers.nom,
          libelle: `Retenue à la source subie ${totaux.retenueSourcePct} % — ${numero}`,
          debit: totaux.retenueSourceMontant,
          credit: 0,
        });
      }
      htByCompte.forEach((ht, num) => {
        if (ht <= 0) return;
        lignes.push({
          ordre: lignes.length + 1,
          compteNumero: num,
          compteIntitule: labelOf(num, COMPTES_IMPUTATION_VENTE[0].intitule),
          tiersId: tiers.id,
          tiersNom: tiers.nom,
          libelle: `Vente HT — ${numero}`,
          debit: 0,
          credit: ht,
        });
      });
      tvaByCompte.forEach((tvaAmt, cTva) => {
        if (tvaAmt <= 0) return;
        lignes.push({
          ordre: lignes.length + 1,
          compteNumero: cTva,
          compteIntitule: labelOf(cTva, tvaFallbackLabel(cTva)),
          tiersId: tiers.id,
          tiersNom: tiers.nom,
          libelle: `TVA collectée 18 % (${cTva}) — ${numero}`,
          debit: 0,
          credit: tvaAmt,
        });
      });
    } else {
      // Avoir Vente : 70x D / 4431 ou 4432 D / 411 C (+ 447 C si retenue)
      htByCompte.forEach((ht, num) => {
        if (ht <= 0) return;
        lignes.push({
          ordre: lignes.length + 1,
          compteNumero: num,
          compteIntitule: labelOf(num, COMPTES_IMPUTATION_VENTE[0].intitule),
          tiersId: tiers.id,
          tiersNom: tiers.nom,
          libelle: `Avoir vente HT — ${numero}`,
          debit: ht,
          credit: 0,
        });
      });
      tvaByCompte.forEach((tvaAmt, cTva) => {
        if (tvaAmt <= 0) return;
        lignes.push({
          ordre: lignes.length + 1,
          compteNumero: cTva,
          compteIntitule: labelOf(cTva, tvaFallbackLabel(cTva)),
          tiersId: tiers.id,
          tiersNom: tiers.nom,
          libelle: `Régularisation TVA collectée (${cTva}) — ${numero}`,
          debit: tvaAmt,
          credit: 0,
        });
      });
      if (totaux.netAPayer > 0) {
        lignes.push({
          ordre: lignes.length + 1,
          compteNumero: compteClient,
          compteIntitule: intituleClient,
          tiersId: tiers.id,
          tiersNom: tiers.nom,
          libelle: `Avoir client ${numero} — ${tiers.nom}`,
          debit: 0,
          credit: totaux.netAPayer,
        });
      }
      if (totaux.retenueSourceMontant > 0) {
        lignes.push({
          ordre: lignes.length + 1,
          compteNumero: '447',
          compteIntitule: labelOf('447', 'État, impôts retenus à la source'),
          tiersId: tiers.id,
          tiersNom: tiers.nom,
          libelle: `Annulation retenue à la source — ${numero}`,
          debit: 0,
          credit: totaux.retenueSourceMontant,
        });
      }
    }

    return {
      journalCode: 'VTE',
      libelle: `${isAvoir ? 'Avoir client' : 'Facture vente'} ${numero} — ${tiers.nom}`,
      lignes,
    };
  }

  // Achats (FACTURE_ACHAT / AVOIR_ACHAT)
  const compteFourn =
    tiers.compteFournisseur && comptesMap.has(tiers.compteFournisseur) ? tiers.compteFournisseur : '401';
  const intituleFourn = labelOf(compteFourn, `Fournisseur — ${tiers.nom}`);
  const tvaDedCompte = '4452';

  if (!isAvoir) {
    // Facture Achat : 60x-62x D / 4452 D / 401 C (+ 447 C si retenue)
    htByCompte.forEach((ht, num) => {
      if (ht <= 0) return;
      lignes.push({
        ordre: lignes.length + 1,
        compteNumero: num,
        compteIntitule: labelOf(num, COMPTES_IMPUTATION_ACHAT[0].intitule),
        tiersId: tiers.id,
        tiersNom: tiers.nom,
        libelle: `Achat / charge HT — ${numero}`,
        debit: ht,
        credit: 0,
      });
    });
    if (totaux.totalTVA18 > 0) {
      lignes.push({
        ordre: lignes.length + 1,
        compteNumero: tvaDedCompte,
        compteIntitule: labelOf(tvaDedCompte, 'État, TVA récupérable sur achats'),
        tiersId: tiers.id,
        tiersNom: tiers.nom,
        libelle: `TVA déductible 18 % — ${numero}`,
        debit: totaux.totalTVA18,
        credit: 0,
      });
    }
    if (totaux.netAPayer > 0) {
      lignes.push({
        ordre: lignes.length + 1,
        compteNumero: compteFourn,
        compteIntitule: intituleFourn,
        tiersId: tiers.id,
        tiersNom: tiers.nom,
        libelle: `Facture fournisseur ${numero} — ${tiers.nom}`,
        debit: 0,
        credit: totaux.netAPayer,
      });
    }
    if (totaux.retenueSourceMontant > 0) {
      lignes.push({
        ordre: lignes.length + 1,
        compteNumero: '447',
        compteIntitule: labelOf('447', 'État, impôts retenus à la source'),
        tiersId: tiers.id,
        tiersNom: tiers.nom,
        libelle: `Retenue à la source fournisseur ${totaux.retenueSourcePct} % — ${numero}`,
        debit: 0,
        credit: totaux.retenueSourceMontant,
      });
    }
  } else {
    // Avoir Achat : 401 D (+ 447 D) / 60x-62x C / 4452 C
    if (totaux.netAPayer > 0) {
      lignes.push({
        ordre: lignes.length + 1,
        compteNumero: compteFourn,
        compteIntitule: intituleFourn,
        tiersId: tiers.id,
        tiersNom: tiers.nom,
        libelle: `Avoir fournisseur ${numero} — ${tiers.nom}`,
        debit: totaux.netAPayer,
        credit: 0,
      });
    }
    if (totaux.retenueSourceMontant > 0) {
      lignes.push({
        ordre: lignes.length + 1,
        compteNumero: '447',
        compteIntitule: labelOf('447', 'État, impôts retenus à la source'),
        tiersId: tiers.id,
        tiersNom: tiers.nom,
        libelle: `Annulation retenue à la source — ${numero}`,
        debit: totaux.retenueSourceMontant,
        credit: 0,
      });
    }
    htByCompte.forEach((ht, num) => {
      if (ht <= 0) return;
      lignes.push({
        ordre: lignes.length + 1,
        compteNumero: num,
        compteIntitule: labelOf(num, COMPTES_IMPUTATION_ACHAT[0].intitule),
        tiersId: tiers.id,
        tiersNom: tiers.nom,
        libelle: `Avoir achat HT — ${numero}`,
        debit: 0,
        credit: ht,
      });
    });
    if (totaux.totalTVA18 > 0) {
      lignes.push({
        ordre: lignes.length + 1,
        compteNumero: tvaDedCompte,
        compteIntitule: labelOf(tvaDedCompte, 'État, TVA récupérable sur achats'),
        tiersId: tiers.id,
        tiersNom: tiers.nom,
        libelle: `Régularisation TVA déductible — ${numero}`,
        debit: 0,
        credit: totaux.totalTVA18,
      });
    }
  }

  return {
    journalCode: 'ACH',
    libelle: `${isAvoir ? 'Avoir fournisseur' : 'Facture achat'} ${numero} — ${tiers.nom}`,
    lignes,
  };
}

export async function saveDocumentCommercial(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  existingDoc?: DocumentCommercial | null;
  type: TypeDocumentCommercial;
  tiers: Tiers;
  dateEmission: string;
  dateEcheance?: string;
  conditionsPaiement: ConditionsPaiementTiers;
  objet: string;
  referenceFournisseur?: string;
  lignes: LigneCommercialeDraftInput[];
  retenueSourcePct: number;
  retenueSourceNature?: string;
  notes?: string;
  validerImmediatement: boolean;
  docOrigine?: DocumentCommercial | null;
  allDocsForValidation?: DocumentCommercial[];
}): Promise<DocumentCommercial> {
  const { entrepriseId, actor, type, tiers } = params;
  const vaAccess = ROLE_PERMISSIONS[actor.role].ventes_achats;
  if (vaAccess !== 'write' && vaAccess !== 'prepare') {
    throw new Error(
      'Action refusée : votre rôle est en lecture seule ou non autorisé sur le module Ventes, Achats & TVA.'
    );
  }
  if (vaAccess === 'prepare' && (isAccountingCommercialType(type) || params.validerImmediatement)) {
    throw new Error(
      'Action refusée : seul l’Administrateur ou le Comptable peut valider ou émettre une facture ou un avoir.'
    );
  }
  const vente = isVenteType(type);

  if (
    params.docOrigine &&
    (params.docOrigine.type === 'DEVIS' || params.docOrigine.type === 'BON_COMMANDE') &&
    params.docOrigine.statut === 'Converti'
  ) {
    throw new Error(
      `Conversion impossible : le document ${params.docOrigine.numero} a déjà été converti (${params.docOrigine.convertiEnNumero || 'facture existante'}).`
    );
  }

  // Contrôle strict de cohérence Tiers
  if (vente && tiers.type === 'Fournisseur') {
    throw new Error(
      `Opération bloquée : « ${tiers.nom} » est un Fournisseur. Passez-le en « Les deux » ou choisissez un Client.`
    );
  }
  if (!vente && tiers.type === 'Client') {
    throw new Error(
      `Opération bloquée : « ${tiers.nom} » est un Client. Passez-le en « Les deux » ou choisissez un Fournisseur.`
    );
  }

  const objet = (params.objet || '').trim();
  if (objet.length < 2) {
    throw new Error('Renseignez l’objet ou le libellé du document.');
  }
  if (!params.dateEmission || !/^\d{4}-\d{2}-\d{2}$/.test(params.dateEmission)) {
    throw new Error('La date d’émission est obligatoire (format AAAA-MM-JJ).');
  }

  const dateEcheance =
    params.dateEcheance && /^\d{4}-\d{2}-\d{2}$/.test(params.dateEcheance)
      ? params.dateEcheance
      : computeDueDateISO(params.dateEmission, params.conditionsPaiement);
  if (dateEcheance < params.dateEmission) {
    throw new Error('La date d’échéance ne peut pas être antérieure à la date d’émission.');
  }

  const totaux = computeDocumentCommercialTotals({
    lignes: params.lignes,
    retenueSourcePct: params.retenueSourcePct,
  });

  // Vérification si Avoir : ne pas dépasser le TTC de la facture d'origine
  const isAvoir = type === 'AVOIR_VENTE' || type === 'AVOIR_ACHAT';
  if (isAvoir && params.docOrigine) {
    if (params.docOrigine.statut === 'Annulé par avoir') {
      throw new Error(
        `Avoir refusé : la facture ${params.docOrigine.numero} est déjà totalement annulée par avoir.`
      );
    }
    const existingAvoirsTotal = (params.allDocsForValidation || [])
      .filter(
        (d) =>
          (d.type === 'AVOIR_VENTE' || d.type === 'AVOIR_ACHAT') &&
          d.docOrigineId === params.docOrigine!.id &&
          d.id !== params.existingDoc?.id
      )
      .reduce((s, d) => s + d.totalTTC, 0);
    if (existingAvoirsTotal + totaux.totalTTC > params.docOrigine.totalTTC) {
      throw new Error(
        `Montant d’avoir excessif : le cumul des avoirs (${formatFCFA(existingAvoirsTotal + totaux.totalTTC)}) dépasse le total TTC de la facture d’origine (${formatFCFA(params.docOrigine.totalTTC)}).`
      );
    }
  }

  const statutFinal: StatutDocumentCommercial = params.validerImmediatement ? 'Validé' : 'Brouillon';
  if (isAccountingCommercialType(type) && statutFinal !== 'Validé') {
    throw new Error('Une facture ou un avoir comptabilisable doit être validé(e) lors de l’émission.');
  }
  if (params.existingDoc && params.existingDoc.statut !== 'Brouillon') {
    throw new Error(
      `Document ${params.existingDoc.numero} déjà ${params.existingDoc.statut} : modification interdite. Créez un avoir pour corriger une facture.`
    );
  }

  const annee = params.dateEmission.slice(0, 4);
  const mois = params.dateEmission.slice(0, 7);

  // Préparer contexte comptable AVANT tout batch si écriture en partie double requise
  const needsCompta = statutFinal === 'Validé' && isAccountingCommercialType(type);
  const context = needsCompta ? await ensureComptaAutoContext(entrepriseId, actor, annee) : null;
  const exercice = context ? resolveOpenExerciceForDate(context.exercices, params.dateEmission) : null;

  // Numéro continu séquentiel par année (jamais réutilisé)
  let sequence = params.existingDoc?.sequence || 0;
  let numero = params.existingDoc?.numero || '';
  if (!params.existingDoc) {
    const reserved = await reserveNextNumeroInTransaction({ entrepriseId, type, annee });
    sequence = reserved.sequence;
    numero = reserved.numero;
  }

  const docId = params.existingDoc?.id || generateSafeId('doc');
  const now = serverTimestamp();
  const batch = writeBatch(db);

  let ecritureComptaId = '';
  let ecritureComptaPiece = '';
  let factureTiersId = params.existingDoc?.factureTiersId || '';

  if (needsCompta && context && exercice) {
    const entryInput = buildCommercialDoubleEntryLines({
      type,
      numero,
      tiers,
      totaux,
      comptesMap: context.comptesMap,
    });
    const autoEcr = appendAutoEcritureToBatch({
      batch,
      entrepriseId,
      actor,
      context,
      exercice,
      journalCode: entryInput.journalCode,
      dateEcriture: params.dateEmission,
      libelle: `${entryInput.libelle} — ${objet}`.slice(0, 240),
      referenceExterne: numero,
      lignes: entryInput.lignes,
      origine: 'FACTURE',
      sourceRefId: docId,
    });
    ecritureComptaId = autoEcr.id;
    ecritureComptaPiece = autoEcr.numeroPiece;

    // Synchroniser avec factures_tiers pour Module 1 (Tiers & Balance âgée)
    factureTiersId = factureTiersId || generateSafeId('fac');
    const sens: 'Client' | 'Fournisseur' = vente ? 'Client' : 'Fournisseur';
    const tauxDominant = totaux.totalTVA18 > 0 ? 18 : 0;
    const facPayload: Omit<FactureTiers, 'createdAt' | 'updatedAt'> & {
      createdAt: ReturnType<typeof serverTimestamp>;
      updatedAt: ReturnType<typeof serverTimestamp>;
    } = {
      id: factureTiersId,
      entrepriseId,
      tiersId: tiers.id,
      tiersNom: tiers.nom,
      sens,
      nature: isAvoir ? 'Avoir' : 'Facture',
      numeroFacture: numero,
      dateFacture: params.dateEmission,
      dateEcheance,
      libelle: objet.slice(0, 240),
      montantTTC: totaux.netAPayer > 0 ? totaux.netAPayer : totaux.totalTTC,
      tauxTva: tauxDominant,
      montantHT: totaux.totalHT,
      montantTVA: totaux.totalTVA18,
      compteImputation: totaux.lignes[0]?.compteImputation || '',
      ecritureComptaId,
      documentCommercialId: docId,
      factureOrigineId: isAvoir ? params.docOrigine?.factureTiersId || '' : '',
      notes: (params.notes || '').trim().slice(0, 500),
      creeParNom: actor.nom,
      modifieParNom: actor.nom,
      createdAt: now,
      updatedAt: now,
    };
    batch.set(doc(db, 'entreprises', entrepriseId, 'factures_tiers', factureTiersId), facPayload);
  }

  const record: Omit<DocumentCommercial, 'createdAt' | 'updatedAt'> = {
    id: docId,
    entrepriseId,
    flux: vente ? 'Vente' : 'Achat',
    type,
    annee: params.existingDoc?.annee || annee,
    sequence,
    numero,
    referenceFournisseur: (params.referenceFournisseur || '').trim().slice(0, 80),
    tiersId: tiers.id,
    tiersNom: tiers.nom,
    tiersIfu: tiers.ifu || '',
    tiersRccm: tiers.rccm || '',
    tiersAdresse: [tiers.adresse, tiers.ville].filter(Boolean).join(', ').slice(0, 240),
    dateEmission: params.dateEmission,
    dateEcheance,
    mois,
    conditionsPaiement: params.conditionsPaiement,
    objet: objet.slice(0, 240),
    lignes: totaux.lignes,
    totalHT: totaux.totalHT,
    totalTVA18: totaux.totalTVA18,
    totalExonere: totaux.totalExonere,
    totalTauxZero: totaux.totalTauxZero,
    totalTTC: totaux.totalTTC,
    retenueSourcePct: totaux.retenueSourcePct,
    retenueSourceNature: (params.retenueSourceNature || '').trim().slice(0, 120),
    retenueSourceMontant: totaux.retenueSourceMontant,
    netAPayer: totaux.netAPayer,
    statut: statutFinal,
    docOrigineId: params.docOrigine?.id || params.existingDoc?.docOrigineId || '',
    docOrigineNumero: params.docOrigine?.numero || params.existingDoc?.docOrigineNumero || '',
    convertiEnId: params.existingDoc?.convertiEnId || '',
    convertiEnNumero: params.existingDoc?.convertiEnNumero || '',
    ecritureComptaId,
    ecritureComptaPiece,
    factureTiersId,
    relancesCount: params.existingDoc?.relancesCount || 0,
    derniereRelanceLe: params.existingDoc?.derniereRelanceLe || '',
    notes: (params.notes || '').trim().slice(0, 500),
    creeParUid: params.existingDoc?.creeParUid || actor.uid,
    creeParNom: params.existingDoc?.creeParNom || actor.nom,
    modifieParUid: actor.uid,
    modifieParNom: actor.nom,
  };

  const docRef = doc(db, 'entreprises', entrepriseId, 'documents_commerciaux', docId);
  if (!params.existingDoc) {
    batch.set(docRef, { ...record, createdAt: now, updatedAt: now });
  } else {
    batch.update(docRef, { ...record, updatedAt: now });
  }

  // Si conversion depuis un Devis ou Bon de commande : marquer la source comme "Converti"
  if (
    params.docOrigine &&
    (params.docOrigine.type === 'DEVIS' || params.docOrigine.type === 'BON_COMMANDE') &&
    params.docOrigine.statut !== 'Converti'
  ) {
    batch.update(doc(db, 'entreprises', entrepriseId, 'documents_commerciaux', params.docOrigine.id), {
      statut: 'Converti',
      convertiEnId: docId,
      convertiEnNumero: numero,
      modifieParUid: actor.uid,
      modifieParNom: actor.nom,
      updatedAt: now,
    });
  }

  // Si Avoir total sur une facture d'origine : marquer la facture d'origine "Annulé par avoir"
  if (isAvoir && params.docOrigine) {
    const existingAvoirsTotal = (params.allDocsForValidation || [])
      .filter(
        (d) =>
          (d.type === 'AVOIR_VENTE' || d.type === 'AVOIR_ACHAT') &&
          d.docOrigineId === params.docOrigine!.id
      )
      .reduce((s, d) => s + d.totalTTC, 0);
    if (existingAvoirsTotal + totaux.totalTTC >= params.docOrigine.totalTTC) {
      batch.update(doc(db, 'entreprises', entrepriseId, 'documents_commerciaux', params.docOrigine.id), {
        statut: 'Annulé par avoir',
        modifieParUid: actor.uid,
        modifieParNom: actor.nom,
        updatedAt: now,
      });
    }
  }

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: params.existingDoc ? 'MODIFICATION' : 'CREATION',
    module: 'Ventes, Achats & TVA',
    cibleId: docId,
    cibleLabel: `${numero} — ${tiers.nom}`,
    details: `${LABEL_BY_DOC_TYPE[type]} · TTC ${formatFCFA(totaux.totalTTC)} · Statut : ${statutFinal}${ecritureComptaPiece ? ` · Pièce compta : ${ecritureComptaPiece}` : ''}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/documents_commerciaux/${docId}`);
  }

  return record;
}

export async function validateExistingDraftCommercial(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  document: DocumentCommercial;
}): Promise<void> {
  const { entrepriseId, actor, document: d } = params;
  if (ROLE_PERMISSIONS[actor.role].ventes_achats !== 'write') {
    throw new Error('Action refusée : la validation est réservée à l’Administrateur ou au Comptable.');
  }
  if (d.statut !== 'Brouillon') {
    throw new Error(`Le document ${d.numero} est déjà au statut « ${d.statut} ».`);
  }
  if (d.type !== 'DEVIS' && d.type !== 'BON_COMMANDE') {
    throw new Error('Seuls les devis et bons de commande brouillons sont validés sans écriture.');
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'entreprises', entrepriseId, 'documents_commerciaux', d.id), {
    statut: 'Validé',
    modifieParUid: actor.uid,
    modifieParNom: actor.nom,
    updatedAt: serverTimestamp(),
  });
  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'ACTIVATION',
    module: 'Ventes, Achats & TVA',
    cibleId: d.id,
    cibleLabel: `${d.numero} — ${d.tiersNom}`,
    details: `${LABEL_BY_DOC_TYPE[d.type]} validé (${formatFCFA(d.totalTTC)}).`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `entreprises/${entrepriseId}/documents_commerciaux/${d.id}`);
  }
}

export async function deleteDraftDocumentCommercial(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  document: DocumentCommercial;
}): Promise<void> {
  const { entrepriseId, actor, document: d } = params;
  const vaAccess = ROLE_PERMISSIONS[actor.role].ventes_achats;
  if (vaAccess !== 'write' && vaAccess !== 'prepare') {
    throw new Error('Action refusée : vous ne disposez pas des droits de suppression sur les brouillons.');
  }
  if (d.statut !== 'Brouillon' || (d.type !== 'DEVIS' && d.type !== 'BON_COMMANDE')) {
    throw new Error(
      `Suppression interdite (conformité SYSCOHADA) : la pièce ${d.numero} ne peut pas être supprimée. Émettez un Avoir pour annuler ou corriger une facture validée.`
    );
  }

  const batch = writeBatch(db);
  batch.delete(doc(db, 'entreprises', entrepriseId, 'documents_commerciaux', d.id));
  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'SUPPRESSION',
    module: 'Ventes, Achats & TVA',
    cibleId: d.id,
    cibleLabel: `${d.numero} — ${d.tiersNom}`,
    details: `Suppression du brouillon (${LABEL_BY_DOC_TYPE[d.type]}).`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `entreprises/${entrepriseId}/documents_commerciaux/${d.id}`);
  }
}

export async function enregistrerRelanceClient(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  document: DocumentCommercial;
  canal: RelanceClient['canal'];
  montantDu: number;
  message: string;
}): Promise<RelanceClient> {
  const { entrepriseId, actor, document: d } = params;
  const montantDu = Math.round(Number(params.montantDu) || 0);
  if (montantDu <= 0) {
    throw new Error('Le montant dû doit être strictement supérieur à 0 FCFA.');
  }
  const message = (params.message || '').trim();
  if (message.length < 4) {
    throw new Error('Saisissez le texte de relance.');
  }

  const relanceId = generateSafeId('rel');
  const today = getTodayISO();
  const nextNiveau = (d.relancesCount || 0) + 1;
  const now = serverTimestamp();

  const record: Omit<RelanceClient, 'createdAt'> = {
    id: relanceId,
    entrepriseId,
    documentId: d.id,
    numeroFacture: d.numero,
    tiersId: d.tiersId,
    tiersNom: d.tiersNom,
    dateRelance: today,
    canal: params.canal,
    niveau: nextNiveau,
    montantDu,
    message: message.slice(0, 480),
    creeParUid: actor.uid,
    creeParNom: actor.nom,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'entreprises', entrepriseId, 'relances_clients', relanceId), {
    ...record,
    createdAt: now,
  });
  batch.update(doc(db, 'entreprises', entrepriseId, 'documents_commerciaux', d.id), {
    relancesCount: nextNiveau,
    derniereRelanceLe: today,
    modifieParUid: actor.uid,
    modifieParNom: actor.nom,
    updatedAt: now,
  });
  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'CREATION',
    module: 'Ventes, Achats & TVA',
    cibleId: relanceId,
    cibleLabel: `Relance #${nextNiveau} — ${d.numero} (${d.tiersNom})`,
    details: `${params.canal} · Solde dû : ${formatFCFA(montantDu)}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/relances_clients/${relanceId}`);
  }

  return record;
}

export interface DeclarationTvaMensuelleSummary {
  mois: string;
  moisLabel: string;
  caTaxable18HT: number;
  caExonereHT: number;
  caTauxZeroHT: number;
  tvaCollectee: number;
  tvaCollectee4431: number;
  tvaCollectee4432: number;
  achatsTaxables18HT: number;
  achatsExoneresOuZeroHT: number;
  tvaDeductible: number;
  tvaNetteAPayer: number;
  creditTvaAReporter: number;
  retenuesSubiesVentes: number;
  retenuesEffectueesAchats: number;
  tvaCollecteeCompta: number;
  tvaCollectee4431Compta: number;
  tvaCollectee4432Compta: number;
  tvaDeductibleCompta: number;
  dejaLiquideeCompta: boolean;
  pieceLiquidation?: string;
  nbDocsVente: number;
  nbDocsAchat: number;
}

export function computeDeclarationTvaMensuelle(params: {
  mois: string;
  documents: DocumentCommercial[];
  ecrituresCompta: EcriturePartieDouble[];
}): DeclarationTvaMensuelleSummary {
  const { mois, documents, ecrituresCompta } = params;
  const monthDocs = documents.filter((d) => d.mois === mois && d.statut !== 'Brouillon');

  let caTaxable18HT = 0;
  let caExonereHT = 0;
  let caTauxZeroHT = 0;
  let tvaCollectee = 0;
  let tvaCollectee4431 = 0;
  let tvaCollectee4432 = 0;
  let achatsTaxables18HT = 0;
  let achatsExoneresOuZeroHT = 0;
  let tvaDeductible = 0;
  let retenuesSubiesVentes = 0;
  let retenuesEffectueesAchats = 0;
  let nbDocsVente = 0;
  let nbDocsAchat = 0;

  for (const d of monthDocs) {
    if (d.type === 'FACTURE_VENTE' || d.type === 'AVOIR_VENTE') {
      const sign = d.type === 'AVOIR_VENTE' ? -1 : 1;
      nbDocsVente += 1;
      const taxable18 = d.totalHT - (d.totalExonere || 0) - (d.totalTauxZero || 0);
      caTaxable18HT += sign * taxable18;
      caExonereHT += sign * (d.totalExonere || 0);
      caTauxZeroHT += sign * (d.totalTauxZero || 0);
      tvaCollectee += sign * d.totalTVA18;
      retenuesSubiesVentes += sign * (d.retenueSourceMontant || 0);

      // Ventiler la TVA collectée entre 4431 (biens) et 4432 (services)
      if (Array.isArray(d.lignes) && d.lignes.length > 0) {
        let docSplitSum = 0;
        for (const l of d.lignes) {
          if (!l.montantTVA) continue;
          docSplitSum += l.montantTVA;
          if (resolveVenteTvaCompte(l.compteImputation) === '4432') {
            tvaCollectee4432 += sign * l.montantTVA;
          } else {
            tvaCollectee4431 += sign * l.montantTVA;
          }
        }
        const residual = (d.totalTVA18 || 0) - docSplitSum;
        if (residual !== 0) {
          tvaCollectee4431 += sign * residual;
        }
      } else if (d.totalTVA18) {
        tvaCollectee4431 += sign * d.totalTVA18;
      }
    } else if (d.type === 'FACTURE_ACHAT' || d.type === 'AVOIR_ACHAT') {
      const sign = d.type === 'AVOIR_ACHAT' ? -1 : 1;
      nbDocsAchat += 1;
      const nonTax = (d.totalExonere || 0) + (d.totalTauxZero || 0);
      const taxable18 = d.totalHT - nonTax;
      achatsTaxables18HT += sign * taxable18;
      achatsExoneresOuZeroHT += sign * nonTax;
      tvaDeductible += sign * d.totalTVA18;
      retenuesEffectueesAchats += sign * (d.retenueSourceMontant || 0);
    }
  }

  // Rapprochement direct avec le grand-livre des comptes 443x et 445x du mois
  let tvaCollecteeCompta = 0;
  let tvaCollectee4431Compta = 0;
  let tvaCollectee4432Compta = 0;
  let tvaDeductibleCompta = 0;
  let pieceLiquidation = '';

  for (const ecr of ecrituresCompta) {
    if (ecr.mois !== mois || ecr.statut !== 'Validée') continue;
    if (ecr.sourceRefId === `tva_liq_${mois}` && !ecr.estExtourne && !ecr.extourneeParId) {
      pieceLiquidation = ecr.numeroPiece;
      continue;
    }
    for (const l of ecr.lignes) {
      if (l.compteNumero.startsWith('443')) {
        const delta = l.credit - l.debit;
        tvaCollecteeCompta += delta;
        if (l.compteNumero.startsWith('4432')) {
          tvaCollectee4432Compta += delta;
        } else {
          tvaCollectee4431Compta += delta;
        }
      } else if (l.compteNumero.startsWith('445')) {
        tvaDeductibleCompta += l.debit - l.credit;
      }
    }
  }

  const diff = tvaCollectee - tvaDeductible;
  return {
    mois,
    moisLabel: getMonthLabelFR(mois),
    caTaxable18HT,
    caExonereHT,
    caTauxZeroHT,
    tvaCollectee,
    tvaCollectee4431,
    tvaCollectee4432,
    achatsTaxables18HT,
    achatsExoneresOuZeroHT,
    tvaDeductible,
    tvaNetteAPayer: diff > 0 ? diff : 0,
    creditTvaAReporter: diff < 0 ? Math.abs(diff) : 0,
    retenuesSubiesVentes,
    retenuesEffectueesAchats,
    tvaCollecteeCompta,
    tvaCollectee4431Compta,
    tvaCollectee4432Compta,
    tvaDeductibleCompta,
    dejaLiquideeCompta: Boolean(pieceLiquidation),
    pieceLiquidation,
    nbDocsVente,
    nbDocsAchat,
  };
}

export function buildLiquidationTvaLines(
  summary: DeclarationTvaMensuelleSummary,
  labelOf: (num: string, fallback: string) => string = (_num, fallback) => fallback
): LigneEcriturePartieDouble[] {
  const lignes: LigneEcriturePartieDouble[] = [];

  const hasSplit =
    typeof summary.tvaCollectee4431 === 'number' || typeof summary.tvaCollectee4432 === 'number';
  const raw4431 = hasSplit ? summary.tvaCollectee4431 || 0 : summary.tvaCollectee || 0;
  const raw4432 = hasSplit ? summary.tvaCollectee4432 || 0 : 0;

  if (raw4431 !== 0) {
    lignes.push({
      ordre: lignes.length + 1,
      compteNumero: '4431',
      compteIntitule: labelOf('4431', 'État, TVA facturée sur ventes de biens (18 %)'),
      tiersId: '',
      tiersNom: 'Administration fiscale',
      libelle: `Solde TVA collectée biens (4431) — ${summary.moisLabel}`,
      debit: raw4431 > 0 ? raw4431 : 0,
      credit: raw4431 < 0 ? Math.abs(raw4431) : 0,
    });
  }
  if (raw4432 !== 0) {
    lignes.push({
      ordre: lignes.length + 1,
      compteNumero: '4432',
      compteIntitule: labelOf('4432', 'État, TVA facturée sur prestations de services (18 %)'),
      tiersId: '',
      tiersNom: 'Administration fiscale',
      libelle: `Solde TVA collectée services (4432) — ${summary.moisLabel}`,
      debit: raw4432 > 0 ? raw4432 : 0,
      credit: raw4432 < 0 ? Math.abs(raw4432) : 0,
    });
  }
  if (summary.tvaDeductible !== 0) {
    lignes.push({
      ordre: lignes.length + 1,
      compteNumero: '4452',
      compteIntitule: labelOf('4452', 'État, TVA récupérable sur achats'),
      tiersId: '',
      tiersNom: 'Administration fiscale',
      libelle: `Solde TVA déductible (4452) — ${summary.moisLabel}`,
      debit: summary.tvaDeductible < 0 ? Math.abs(summary.tvaDeductible) : 0,
      credit: summary.tvaDeductible > 0 ? summary.tvaDeductible : 0,
    });
  }

  const solde = (raw4431 + raw4432) - (summary.tvaDeductible || 0);
  if (solde > 0) {
    lignes.push({
      ordre: lignes.length + 1,
      compteNumero: '4441',
      compteIntitule: labelOf('4441', 'État, TVA due ou crédit de TVA'),
      tiersId: '',
      tiersNom: 'Administration fiscale',
      libelle: `TVA nette à payer — ${summary.moisLabel}`,
      debit: 0,
      credit: solde,
    });
  } else if (solde < 0) {
    lignes.push({
      ordre: lignes.length + 1,
      compteNumero: '4441',
      compteIntitule: labelOf('4441', 'État, TVA due ou crédit de TVA'),
      tiersId: '',
      tiersNom: 'Administration fiscale',
      libelle: `Crédit de TVA à reporter — ${summary.moisLabel}`,
      debit: Math.abs(solde),
      credit: 0,
    });
  }

  assertBalancedDoubleEntry(lignes);
  return lignes;
}

export async function comptabiliserLiquidationTvaMensuelle(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  summary: DeclarationTvaMensuelleSummary;
  dateLiquidation: string;
}): Promise<{ numeroPiece: string }> {
  const { entrepriseId, actor, summary, dateLiquidation } = params;
  if (ROLE_PERMISSIONS[actor.role].ventes_achats !== 'write') {
    throw new Error('Action refusée : la liquidation comptable de la TVA est réservée à l’Administrateur ou au Comptable.');
  }
  if (summary.dejaLiquideeCompta) {
    throw new Error(
      `La TVA du mois ${summary.moisLabel} a déjà été liquidée (${summary.pieceLiquidation}). Extournez la pièce existante si nécessaire.`
    );
  }
  if (
    summary.tvaCollectee === 0 &&
    summary.tvaCollectee4431 === 0 &&
    summary.tvaCollectee4432 === 0 &&
    summary.tvaDeductible === 0
  ) {
    throw new Error(`Aucune TVA collectée ni déductible à liquider pour ${summary.moisLabel}.`);
  }

  const annee = dateLiquidation.slice(0, 4);
  const context = await ensureComptaAutoContext(entrepriseId, actor, annee);
  const exercice = resolveOpenExerciceForDate(context.exercices, dateLiquidation);

  const labelOf = (num: string, fallback: string) => context.comptesMap.get(num)?.intitule || fallback;
  const lignes = buildLiquidationTvaLines(summary, labelOf);

  const batch = writeBatch(db);
  const created = appendAutoEcritureToBatch({
    batch,
    entrepriseId,
    actor,
    context,
    exercice,
    journalCode: 'OD',
    dateEcriture: dateLiquidation,
    libelle: `Déclaration & liquidation TVA — ${summary.moisLabel}`,
    referenceExterne: `TVA-${summary.mois}`,
    lignes,
    origine: 'MANUELLE',
    sourceRefId: `tva_liq_${summary.mois}`,
  });

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'CREATION',
    module: 'Ventes, Achats & TVA',
    cibleId: created.id,
    cibleLabel: `Liquidation TVA ${summary.moisLabel} (${created.numeroPiece})`,
    details: `Collectée : ${formatFCFA(summary.tvaCollectee)} (4431 : ${formatFCFA(summary.tvaCollectee4431)}, 4432 : ${formatFCFA(summary.tvaCollectee4432)}) · Déductible (4452) : ${formatFCFA(summary.tvaDeductible)} · Nette : ${formatFCFA(summary.tvaNetteAPayer)} · Crédit : ${formatFCFA(summary.creditTvaAReporter)}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/ecritures_comptables`);
  }

  return { numeroPiece: created.numeroPiece };
}

export async function migrerFacturesTiersVersModule3(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
}): Promise<{ migratedCount: number }> {
  const { entrepriseId, actor } = params;
  if (ROLE_PERMISSIONS[actor.role].ventes_achats !== 'write') {
    throw new Error('Action refusée : la migration des factures est réservée à l’Administrateur ou au Comptable.');
  }
  const [facSnap, docsSnap, tiersSnap] = await Promise.all([
    getDocs(query(collection(db, 'entreprises', entrepriseId, 'factures_tiers'), where('entrepriseId', '==', entrepriseId), limit(500))),
    getDocs(query(collection(db, 'entreprises', entrepriseId, 'documents_commerciaux'), where('entrepriseId', '==', entrepriseId), limit(500))),
    getDocs(query(collection(db, 'entreprises', entrepriseId, 'tiers'), where('entrepriseId', '==', entrepriseId), limit(300))),
  ]);

  const existingDocs = docsSnap.docs.map((d) => d.data() as DocumentCommercial);
  const linkedFacIds = new Set(existingDocs.map((d) => d.factureTiersId).filter(Boolean));
  const tiersById = new Map<string, Tiers>();
  tiersSnap.docs.forEach((d) => {
    const t = normalizeTiersEntity(d.data() as Tiers);
    tiersById.set(t.id, t);
  });

  const toMigrate = facSnap.docs
    .map((d) => d.data() as FactureTiers)
    .filter((f) => !f.documentCommercialId && !linkedFacIds.has(f.id));

  if (toMigrate.length === 0) {
    return { migratedCount: 0 };
  }

  const ops: Array<(batch: WriteBatch) => void> = [];
  const now = serverTimestamp();

  for (let idx = 0; idx < toMigrate.length; idx += 1) {
    const fac = toMigrate[idx];
    const t = tiersById.get(fac.tiersId);
    const type: TypeDocumentCommercial =
      fac.nature === 'Avoir'
        ? fac.sens === 'Client'
          ? 'AVOIR_VENTE'
          : 'AVOIR_ACHAT'
        : fac.sens === 'Client'
          ? 'FACTURE_VENTE'
          : 'FACTURE_ACHAT';
    const annee = fac.dateFacture.slice(0, 4);
    const seq = await reserveNextNumeroInTransaction({ entrepriseId, type, annee });
    const docId = generateSafeId('doc');
    const tauxTva = fac.tauxTva && fac.tauxTva > 0 ? 18 : 0;
    const regimeTva: RegimeTvaLigne = tauxTva > 0 ? 'TVA_18' : 'EXONERE';
    const totalTTC = Math.round(fac.montantTTC || 0);
    const totalTVA18 =
      fac.montantTVA !== undefined
        ? Math.round(fac.montantTVA)
        : tauxTva > 0
          ? totalTTC - Math.round(totalTTC / 1.18)
          : 0;
    const totalHT =
      fac.montantHT !== undefined ? Math.round(fac.montantHT) : Math.max(0, totalTTC - totalTVA18);

    const record: Omit<DocumentCommercial, 'createdAt' | 'updatedAt'> = {
      id: docId,
      entrepriseId,
      flux: fac.sens === 'Client' ? 'Vente' : 'Achat',
      type,
      annee,
      sequence: seq.sequence,
      numero: fac.numeroFacture || seq.numero,
      referenceFournisseur: fac.sens === 'Fournisseur' ? fac.numeroFacture : '',
      tiersId: fac.tiersId,
      tiersNom: fac.tiersNom,
      tiersIfu: t?.ifu || '',
      tiersRccm: t?.rccm || '',
      tiersAdresse: [t?.adresse, t?.ville].filter(Boolean).join(', '),
      dateEmission: fac.dateFacture,
      dateEcheance: fac.dateEcheance,
      mois: fac.dateFacture.slice(0, 7),
      conditionsPaiement: t?.conditionsPaiement || 'comptant',
      objet: fac.libelle,
      lignes: [
        {
          ordre: 1,
          designation: fac.libelle,
          quantite: 1,
          unite: 'Forfait',
          prixUnitaireHT: totalHT,
          remisePct: 0,
          regimeTva,
          tauxTva,
          compteImputation:
            fac.compteImputation || (fac.sens === 'Client' ? '706' : '601'),
          montantHT: totalHT,
          montantTVA: totalTVA18,
          montantTTC: totalTTC,
        },
      ],
      totalHT,
      totalTVA18,
      totalExonere: tauxTva === 0 ? totalHT : 0,
      totalTauxZero: 0,
      totalTTC,
      retenueSourcePct: 0,
      retenueSourceNature: '',
      retenueSourceMontant: 0,
      netAPayer: totalTTC,
      statut: 'Validé',
      docOrigineId: '',
      docOrigineNumero: '',
      convertiEnId: '',
      convertiEnNumero: '',
      ecritureComptaId: fac.ecritureComptaId || '',
      ecritureComptaPiece: '',
      factureTiersId: fac.id,
      relancesCount: 0,
      derniereRelanceLe: '',
      notes: fac.notes || 'Migré sans perte depuis Module 1 Tiers.',
      creeParUid: actor.uid,
      creeParNom: fac.creeParNom || actor.nom,
      modifieParUid: actor.uid,
      modifieParNom: actor.nom,
    };

    ops.push((batch) => {
      batch.set(doc(db, 'entreprises', entrepriseId, 'documents_commerciaux', docId), {
        ...record,
        createdAt: now,
        updatedAt: now,
      });
      batch.update(doc(db, 'entreprises', entrepriseId, 'factures_tiers', fac.id), {
        documentCommercialId: docId,
        nature: fac.nature || 'Facture',
        modifieParNom: actor.nom,
        updatedAt: now,
      });
    });
  }

  ops.push((batch) => {
    addAuditToBatch(batch, {
      entrepriseId,
      acteurUid: actor.uid,
      acteurNom: actor.nom,
      acteurRole: actor.role,
      action: 'MODIFICATION',
      module: 'Ventes, Achats & TVA',
      cibleId: entrepriseId,
      cibleLabel: 'Migration sans perte Module 1 → Module 3',
      details: `${toMigrate.length} facture(s) existante(s) intégrée(s) sans doublon comptable.`,
    });
  });

  const CHUNK_SIZE = 100;
  try {
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      ops.slice(i, i + CHUNK_SIZE).forEach((fn) => fn(batch));
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/documents_commerciaux`);
  }

  return { migratedCount: toMigrate.length };
}

export async function seedDemoVentesAchatsTVA(params: {
  entreprise: { id: string; nom: string };
  actor: UtilisateurEntreprise;
  existingTiers: Tiers[];
  existingDocs: DocumentCommercial[];
}): Promise<{ createdCount: number }> {
  const { entreprise, actor, existingTiers, existingDocs } = params;
  if (existingDocs.some((d) => (d.notes || '').includes('[DEMO-M3]'))) {
    return { createdCount: 0 };
  }

  const client = existingTiers.find((t) => (t.type === 'Client' || t.type === 'Les deux') && t.statut !== 'Archivé');
  const fournisseur = existingTiers.find(
    (t) => (t.type === 'Fournisseur' || t.type === 'Les deux') && t.statut !== 'Archivé'
  );
  if (!client || !fournisseur) {
    throw new Error(
      'Créez ou chargez d’abord au moins un Client et un Fournisseur actifs dans le module Tiers (ou générez les données de démo Tiers).'
    );
  }

  const today = getTodayISO();
  const d35 = new Date();
  d35.setDate(d35.getDate() - 40);
  const dateOld = `${d35.getFullYear()}-${String(d35.getMonth() + 1).padStart(2, '0')}-${String(d35.getDate()).padStart(2, '0')}`;
  const d10 = new Date();
  d10.setDate(d10.getDate() - 10);
  const dateEchOld = `${d10.getFullYear()}-${String(d10.getMonth() + 1).padStart(2, '0')}-${String(d10.getDate()).padStart(2, '0')}`;

  // 1) Devis client (brouillon/validé convertible)
  await saveDocumentCommercial({
    entrepriseId: entreprise.id,
    actor,
    type: 'DEVIS',
    tiers: client,
    dateEmission: today,
    conditionsPaiement: '30 j',
    objet: 'Déploiement infrastructure réseau & maintenance annuelle',
    lignes: [
      {
        designation: 'Audit réseau & câblage structuré',
        quantite: 1,
        unite: 'Forfait',
        prixUnitaireHT: 450000,
        remisePct: 0,
        regimeTva: 'TVA_18',
        compteImputation: '706',
      },
      {
        designation: 'Formation utilisateurs (exonérée selon convention)',
        quantite: 2,
        unite: 'Jour',
        prixUnitaireHT: 75000,
        remisePct: 0,
        regimeTva: 'EXONERE',
        compteImputation: '706',
      },
    ],
    retenueSourcePct: 0,
    notes: '[DEMO-M3] Devis prêt à être converti en facture client.',
    validerImmediatement: true,
  });

  // 2) Facture vente échue (pour tester Relances & Balance âgée)
  const faOld = await saveDocumentCommercial({
    entrepriseId: entreprise.id,
    actor,
    type: 'FACTURE_VENTE',
    tiers: client,
    dateEmission: dateOld,
    dateEcheance: dateEchOld,
    conditionsPaiement: '30 j',
    objet: 'Prestation d’assistance comptable et paie — Trimestre',
    lignes: [
      {
        designation: 'Assistance comptable mensuelle',
        quantite: 2,
        unite: 'Mois',
        prixUnitaireHT: 350000,
        remisePct: 0,
        regimeTva: 'TVA_18',
        compteImputation: '706',
      },
    ],
    retenueSourcePct: 0,
    notes: '[DEMO-M3] Facture client échue pour test échéancier & relance.',
    validerImmediatement: true,
  });

  // 3) Avoir partiel sur la facture ci-dessus
  await saveDocumentCommercial({
    entrepriseId: entreprise.id,
    actor,
    type: 'AVOIR_VENTE',
    tiers: client,
    dateEmission: today,
    dateEcheance: today,
    conditionsPaiement: 'comptant',
    objet: `Remise commerciale exceptionnelle sur ${faOld.numero}`,
    lignes: [
      {
        designation: 'Geste commercial accordé sur assistance',
        quantite: 1,
        unite: 'Forfait',
        prixUnitaireHT: 50000,
        remisePct: 0,
        regimeTva: 'TVA_18',
        compteImputation: '706',
      },
    ],
    retenueSourcePct: 0,
    docOrigine: faOld,
    notes: '[DEMO-M3] Avoir partiel avec écriture inverse automatique.',
    validerImmediatement: true,
  });

  // 4) Bon de commande fournisseur
  await saveDocumentCommercial({
    entrepriseId: entreprise.id,
    actor,
    type: 'BON_COMMANDE',
    tiers: fournisseur,
    dateEmission: today,
    conditionsPaiement: '30 j',
    objet: 'Approvisionnement fournitures informatiques & papier',
    lignes: [
      {
        designation: 'Cartouches toner laser & ramettes A4',
        quantite: 5,
        unite: 'Lot',
        prixUnitaireHT: 42000,
        remisePct: 0,
        regimeTva: 'TVA_18',
        compteImputation: '605',
      },
    ],
    retenueSourcePct: 0,
    notes: '[DEMO-M3] Bon de commande convertible en facture fournisseur.',
    validerImmediatement: true,
  });

  // 5) Facture fournisseur du mois avec TVA 18 % + Retenue à la source 5 %
  await saveDocumentCommercial({
    entrepriseId: entreprise.id,
    actor,
    type: 'FACTURE_ACHAT',
    tiers: fournisseur,
    referenceFournisseur: 'FR-CONGO-2026-88',
    dateEmission: today,
    conditionsPaiement: '30 j',
    objet: 'Maintenance équipements & connectivité Fibre Pro',
    lignes: [
      {
        designation: 'Maintenance préventive serveurs',
        quantite: 1,
        unite: 'Forfait',
        prixUnitaireHT: 300000,
        remisePct: 0,
        regimeTva: 'TVA_18',
        compteImputation: '624',
      },
    ],
    retenueSourcePct: 5,
    retenueSourceNature: 'Retenue prestataire (5 % HT — à valider EC)',
    notes: '[DEMO-M3] Facture fournisseur avec TVA déductible 18 % et retenue à la source.',
    validerImmediatement: true,
  });

  return { createdCount: 5 };
}
