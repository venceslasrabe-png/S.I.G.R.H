import {
  ConditionsPaiementTiers,
  EcritureComptable,
  Entreprise,
  FactureTiers,
  SensFactureTiers,
  StatutTiers,
  Tiers,
  TypeEcriture,
  TypeTiers,
} from '../types';
import { normalizeCompteNumero } from './syscohadaPlanComptable';

export const TIERS_PLACEHOLDERS = {
  nom: 'Ex. Société Congolaise de Distribution SARL',
  nomCommercial: 'Ex. SOCODIS',
  contactNom: 'Ex. Jean-Paul Mabiala',
  telephone: '+242 06 123 4567',
  email: 'contact@societe.cg',
  adresse: 'Ex. 124 Avenue de la Paix, Centre-ville',
  ville: 'Ex. Brazzaville',
  rccm: 'CG-BZV-01-2024-B12-00145',
  ifu: 'M2012110000123456',
} as const;

const PLACEHOLDER_VALUE_SET = new Set(
  Object.values(TIERS_PLACEHOLDERS).map((v) => v.trim().toLowerCase())
);

export const CONDITIONS_PAIEMENT_OPTIONS: { value: ConditionsPaiementTiers; label: string; days: number }[] = [
  { value: 'comptant', label: 'Comptant (0 j)', days: 0 },
  { value: '15 j', label: '15 jours', days: 15 },
  { value: '30 j', label: '30 jours', days: 30 },
  { value: '60 j', label: '60 jours', days: 60 },
];

export function sanitizeFieldAgainstPlaceholder(value: string | undefined | null): string {
  const trimmed = (value || '').trim();
  if (!trimmed) return '';
  if (PLACEHOLDER_VALUE_SET.has(trimmed.toLowerCase())) return '';
  return trimmed;
}

/**
 * Normalise un numéro de téléphone vers le format +242 XX XXX XXXX (Congo par défaut),
 * tout en acceptant les autres indicatifs internationaux (+CC ...).
 */
export function normalizePhoneTiers(raw: string): {
  valid: boolean;
  formatted: string;
  digitsKey: string;
  error?: string;
} {
  const trimmed = sanitizeFieldAgainstPlaceholder(raw);
  if (!trimmed) {
    return { valid: true, formatted: '', digitsKey: '' };
  }

  let cleaned = trimmed.replace(/[\s().-]+/g, '');
  if (cleaned.startsWith('00')) {
    cleaned = `+${cleaned.slice(2)}`;
  }

  // Numéro local Congo sans indicatif (ex. 06 123 4567 ou 051234567 ou 242061234567)
  if (!cleaned.startsWith('+')) {
    const digitsOnly = cleaned.replace(/\D/g, '');
    if (digitsOnly.startsWith('242') && digitsOnly.length === 12) {
      cleaned = `+${digitsOnly}`;
    } else if (digitsOnly.length === 9 && (digitsOnly.startsWith('0') || /^[456]/.test(digitsOnly))) {
      cleaned = `+242${digitsOnly}`;
    } else if (digitsOnly.length >= 8 && digitsOnly.length <= 15) {
      cleaned = `+242${digitsOnly}`;
    } else {
      return {
        valid: false,
        formatted: trimmed,
        digitsKey: digitsOnly,
        error: 'Numéro de téléphone invalide. Format attendu : +242 XX XXX XXXX (ou indicatif international +XX...).',
      };
    }
  }

  const digits = cleaned.slice(1).replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) {
    return {
      valid: false,
      formatted: trimmed,
      digitsKey: digits,
      error: 'Numéro de téléphone invalide (8 à 15 chiffres requis).',
    };
  }

  // Format spécifique Congo +242 XX XXX XXXX (12 chiffres : 242 + 9 chiffres)
  if (digits.startsWith('242')) {
    const national = digits.slice(3);
    if (national.length !== 9) {
      return {
        valid: false,
        formatted: trimmed,
        digitsKey: digits,
        error: 'Pour le Congo (+242), le numéro doit comporter exactement 9 chiffres après +242 (ex. +242 06 123 4567).',
      };
    }
    const formatted = `+242 ${national.slice(0, 2)} ${national.slice(2, 5)} ${national.slice(5, 9)}`;
    return { valid: true, formatted, digitsKey: digits };
  }

  // Autres pays : format international lisible (+CC ...)
  const formatted = `+${digits.slice(0, 3)} ${digits.slice(3).replace(/(\d{2,3})(?=\d)/g, '$1 ').trim()}`.trim();
  return { valid: true, formatted, digitsKey: digits };
}

export function validateEmailTiers(raw: string): boolean {
  const trimmed = sanitizeFieldAgainstPlaceholder(raw);
  if (!trimmed) return true;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

export function normalizeCompareText(raw: string | undefined | null): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeTiersEntity(raw: Tiers, indexFallback = 0): Tiers {
  const type: TypeTiers =
    raw.type === 'Fournisseur' || raw.type === 'Les deux' ? raw.type : 'Client';
  const statut: StatutTiers = raw.statut === 'Archivé' ? 'Archivé' : 'Actif';
  const conditions: ConditionsPaiementTiers =
    raw.conditionsPaiement === '15 j' ||
    raw.conditionsPaiement === '30 j' ||
    raw.conditionsPaiement === '60 j'
      ? raw.conditionsPaiement
      : 'comptant';

  const seq = String(indexFallback + 1).padStart(3, '0');
  const needsClient = type === 'Client' || type === 'Les deux';
  const needsFourn = type === 'Fournisseur' || type === 'Les deux';

  return {
    ...raw,
    type,
    nomCommercial: raw.nomCommercial || '',
    contactNom: raw.contactNom || '',
    telephone: raw.telephone || '',
    email: raw.email || '',
    adresse: raw.adresse || '',
    ville: raw.ville || '',
    rccm: raw.rccm || '',
    ifu: raw.ifu || '',
    conditionsPaiement: conditions,
    compteClient: raw.compteClient
      ? normalizeCompteNumero(raw.compteClient)
      : (needsClient ? `411${seq}` : ''),
    compteFournisseur: raw.compteFournisseur
      ? normalizeCompteNumero(raw.compteFournisseur)
      : (needsFourn ? `401${seq}` : ''),
    statut,
    notes: raw.notes || '',
  };
}

export function computeNextCompteSYSCOHADA(
  prefix: '411' | '401',
  existingTiers: Tiers[],
  excludeId?: string
): string {
  let maxNum = 0;
  for (const t of existingTiers) {
    if (excludeId && t.id === excludeId) continue;
    const val = prefix === '411' ? t.compteClient : t.compteFournisseur;
    if (val && val.startsWith(prefix)) {
      const suffix = parseInt(val.slice(prefix.length), 10);
      if (!Number.isNaN(suffix) && suffix > maxNum) {
        maxNum = suffix;
      }
    }
  }
  return `${prefix}${String(maxNum + 1).padStart(3, '0')}`;
}

export function getPaymentConditionDays(cond?: ConditionsPaiementTiers): number {
  const found = CONDITIONS_PAIEMENT_OPTIONS.find((o) => o.value === cond);
  return found ? found.days : 0;
}

export function computeDueDateISO(dateFactureISO: string, conditions?: ConditionsPaiementTiers): string {
  if (!dateFactureISO) return '';
  const days = getPaymentConditionDays(conditions);
  const d = new Date(`${dateFactureISO}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateFactureISO;
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function checkOwnCompanyConflict(
  entreprise: Entreprise,
  candidate: { nom: string; nomCommercial?: string; ifu?: string; rccm?: string }
): string | null {
  const ownName = normalizeCompareText(entreprise.nom);
  const candName = normalizeCompareText(candidate.nom);
  const candComm = normalizeCompareText(candidate.nomCommercial);
  if (ownName && (candName === ownName || (candComm && candComm === ownName))) {
    return `Impossible d’enregistrer votre propre entreprise (« ${entreprise.nom} ») comme tiers.`;
  }

  const ownIfu = normalizeCompareText(entreprise.ifu);
  const candIfu = normalizeCompareText(candidate.ifu);
  if (ownIfu && candIfu && ownIfu === candIfu) {
    return `L’IFU/NIU saisi correspond à celui de votre propre entreprise (« ${entreprise.nom} »).`;
  }

  const ownRccm = normalizeCompareText(entreprise.rccm);
  const candRccm = normalizeCompareText(candidate.rccm);
  if (ownRccm && candRccm && ownRccm === candRccm) {
    return `Le RCCM saisi correspond à celui de votre propre entreprise (« ${entreprise.nom} »).`;
  }

  return null;
}

export interface DuplicateMatch {
  tiers: Tiers;
  reasons: ('nom' | 'ifu' | 'rccm' | 'telephone')[];
}

export function findDuplicateTiers(
  existingTiers: Tiers[],
  candidate: { id?: string; nom: string; ifu?: string; rccm?: string; telephone?: string }
): DuplicateMatch[] {
  const normNom = normalizeCompareText(candidate.nom);
  const normIfu = normalizeCompareText(candidate.ifu);
  const normRccm = normalizeCompareText(candidate.rccm);
  const normTel = normalizePhoneTiers(candidate.telephone || '').digitsKey;

  const matches: DuplicateMatch[] = [];
  for (const t of existingTiers) {
    if (candidate.id && t.id === candidate.id) continue;
    const reasons: ('nom' | 'ifu' | 'rccm' | 'telephone')[] = [];
    if (normNom && normalizeCompareText(t.nom) === normNom) {
      reasons.push('nom');
    }
    if (normIfu && normalizeCompareText(t.ifu) === normIfu) {
      reasons.push('ifu');
    }
    if (normRccm && normalizeCompareText(t.rccm) === normRccm) {
      reasons.push('rccm');
    }
    if (normTel && normalizePhoneTiers(t.telephone || '').digitsKey === normTel) {
      reasons.push('telephone');
    }
    if (reasons.length > 0) {
      matches.push({ tiers: t, reasons });
    }
  }
  return matches;
}

export function getAllowedSensForTiers(type: TypeTiers): SensFactureTiers[] {
  if (type === 'Client') return ['Client'];
  if (type === 'Fournisseur') return ['Fournisseur'];
  return ['Client', 'Fournisseur'];
}

export function getAllowedEcritureTypesForTiers(type: TypeTiers): TypeEcriture[] {
  if (type === 'Client') return ['Entrée'];
  if (type === 'Fournisseur') return ['Sortie'];
  return ['Entrée', 'Sortie'];
}

export function assertEcritureTiersCoherence(ecritureType: TypeEcriture, tiers?: Tiers | null): void {
  if (!tiers) return;
  if (tiers.type === 'Fournisseur' && ecritureType === 'Entrée') {
    throw new Error(
      `Opération bloquée (cohérence comptable SYSCOHADA) : le fournisseur « ${tiers.nom} » ne peut pas enregistrer d’encaissement (Entrée). Utilisez une Sortie (paiement) ou passez le tiers en type « Les deux ».`
    );
  }
  if (tiers.type === 'Client' && ecritureType === 'Sortie') {
    throw new Error(
      `Opération bloquée (cohérence comptable SYSCOHADA) : le client « ${tiers.nom} » ne peut pas enregistrer de paiement fournisseur (Sortie). Utilisez une Entrée (encaissement) ou passez le tiers en type « Les deux ».`
    );
  }
}

export function assertFactureTiersCoherence(sens: SensFactureTiers, tiers: Tiers): void {
  if (tiers.type === 'Fournisseur' && sens === 'Client') {
    throw new Error(
      `Opération bloquée : impossible d’émettre une facture Client pour le fournisseur « ${tiers.nom} ».`
    );
  }
  if (tiers.type === 'Client' && sens === 'Fournisseur') {
    throw new Error(
      `Opération bloquée : impossible d’enregistrer une facture Fournisseur pour le client « ${tiers.nom} ».`
    );
  }
}

export interface FactureWithStatus extends FactureTiers {
  montantRegle: number;
  resteAPayer: number;
  statutPaiement: 'Payée' | 'Partielle' | 'Impayée' | 'En retard';
  joursRetard: number;
}

export interface AgingBuckets {
  bucket0_30: number;
  bucket31_60: number;
  bucketPlus60: number;
  nonEchu: number;
  totalDu: number;
}

export interface TiersFinancialSummary {
  factureClient: number;
  encaisseClient: number;
  soldeClient: number; // Ce qu'il me doit (411)
  factureFournisseur: number;
  payeFournisseur: number;
  soldeFournisseur: number; // Ce que je lui dois (401)
  operationsCount: number;
  facturesCount: number;
  ecrituresCount: number;
  enRetard: boolean;
  enRetardClient: boolean;
  enRetardFournisseur: boolean;
  maxJoursRetard: number;
  facturesAvecStatut: FactureWithStatus[];
  agingClient: AgingBuckets;
  agingFournisseur: AgingBuckets;
}

function diffDaysISO(fromISO: string, toISO: string): number {
  const a = new Date(`${fromISO}T00:00:00`);
  const b = new Date(`${toISO}T00:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
  return Math.floor((b.getTime() - a.getTime()) / 86400000);
}

function allocatePaymentsToInvoices(
  docs: FactureTiers[],
  payments: EcritureComptable[],
  todayISO: string
): { facturesAvecStatut: FactureWithStatus[]; aging: AgingBuckets; totalFacture: number; totalRegle: number; solde: number } {
  const invoices = docs.filter((d) => d.nature !== 'Avoir');
  const avoirs = docs.filter((d) => d.nature === 'Avoir');

  const sortedInv = [...invoices].sort((a, b) => a.dateFacture.localeCompare(b.dateFacture));
  const totalFacturesBrut = sortedInv.reduce((s, f) => s + Math.round(f.montantTTC || 0), 0);
  const totalAvoirs = avoirs.reduce((s, a) => s + Math.round(a.montantTTC || 0), 0);
  const totalFacture = Math.max(0, totalFacturesBrut - totalAvoirs);
  const totalRegle = payments.reduce((s, p) => s + Math.round(p.montant || 0), 0);
  const paidByInv = new Map<string, number>();

  // 1) Imputer les avoirs en priorité sur la facture d'origine (ou en FIFO)
  let unallocatedAvoirs = 0;
  for (const av of avoirs) {
    const amt = Math.round(av.montantTTC || 0);
    if (av.factureOrigineId && sortedInv.some((inv) => inv.id === av.factureOrigineId)) {
      paidByInv.set(av.factureOrigineId, (paidByInv.get(av.factureOrigineId) || 0) + amt);
    } else {
      unallocatedAvoirs += amt;
    }
  }

  // 2) Imputer les paiements / encaissements affectés à une facture
  let unallocatedPool = unallocatedAvoirs;
  for (const p of payments) {
    const amt = Math.round(p.montant || 0);
    if (p.factureId && sortedInv.some((inv) => inv.id === p.factureId)) {
      paidByInv.set(p.factureId, (paidByInv.get(p.factureId) || 0) + amt);
    } else {
      unallocatedPool += amt;
    }
  }

  // 3) Répartir le solde non affecté en FIFO sur les factures les plus anciennes
  for (const inv of sortedInv) {
    if (unallocatedPool <= 0) break;
    const already = paidByInv.get(inv.id) || 0;
    const remaining = Math.max(0, Math.round(inv.montantTTC || 0) - already);
    if (remaining > 0) {
      const take = Math.min(remaining, unallocatedPool);
      paidByInv.set(inv.id, already + take);
      unallocatedPool -= take;
    }
  }

  const aging: AgingBuckets = {
    bucket0_30: 0,
    bucket31_60: 0,
    bucketPlus60: 0,
    nonEchu: 0,
    totalDu: 0,
  };

  const facturesAvecStatut: FactureWithStatus[] = sortedInv.map((inv) => {
    const ttc = Math.round(inv.montantTTC || 0);
    const regle = Math.min(ttc, paidByInv.get(inv.id) || 0);
    const reste = Math.max(0, ttc - regle);
    const overdueDays = reste > 0 && inv.dateEcheance < todayISO ? diffDaysISO(inv.dateEcheance, todayISO) : 0;

    let statutPaiement: FactureWithStatus['statutPaiement'] = 'Payée';
    if (reste > 0) {
      if (overdueDays > 0) {
        statutPaiement = 'En retard';
      } else if (regle > 0) {
        statutPaiement = 'Partielle';
      } else {
        statutPaiement = 'Impayée';
      }

      if (overdueDays <= 0) {
        aging.nonEchu += reste;
      } else if (overdueDays <= 30) {
        aging.bucket0_30 += reste;
      } else if (overdueDays <= 60) {
        aging.bucket31_60 += reste;
      } else {
        aging.bucketPlus60 += reste;
      }
      aging.totalDu += reste;
    }

    return {
      ...inv,
      montantRegle: regle,
      resteAPayer: reste,
      statutPaiement,
      joursRetard: overdueDays,
    };
  });

  return {
    facturesAvecStatut,
    aging,
    totalFacture,
    totalRegle,
    solde: Math.round(totalFacture - totalRegle),
  };
}

export function computeTiersFinancialSummary(
  tiersId: string,
  factures: FactureTiers[],
  ecritures: EcritureComptable[],
  todayISO: string
): TiersFinancialSummary {
  const tiersFactures = factures.filter((f) => f.tiersId === tiersId);
  const tiersEcritures = ecritures.filter((e) => e.tiersId === tiersId);

  const clientInv = tiersFactures.filter((f) => f.sens === 'Client');
  const clientPay = tiersEcritures.filter((e) => e.type === 'Entrée');
  const clientRes = allocatePaymentsToInvoices(clientInv, clientPay, todayISO);

  const fournInv = tiersFactures.filter((f) => f.sens === 'Fournisseur');
  const fournPay = tiersEcritures.filter((e) => e.type === 'Sortie');
  const fournRes = allocatePaymentsToInvoices(fournInv, fournPay, todayISO);

  const allFactures = [...clientRes.facturesAvecStatut, ...fournRes.facturesAvecStatut].sort((a, b) =>
    b.dateFacture.localeCompare(a.dateFacture)
  );
  const maxJoursRetard = allFactures.reduce((m, f) => Math.max(m, f.joursRetard), 0);
  const enRetardClient = clientRes.facturesAvecStatut.some((f) => f.statutPaiement === 'En retard');
  const enRetardFournisseur = fournRes.facturesAvecStatut.some((f) => f.statutPaiement === 'En retard');

  return {
    factureClient: clientRes.totalFacture,
    encaisseClient: clientRes.totalRegle,
    soldeClient: clientRes.solde,
    factureFournisseur: fournRes.totalFacture,
    payeFournisseur: fournRes.totalRegle,
    soldeFournisseur: fournRes.solde,
    operationsCount: tiersFactures.length + tiersEcritures.length,
    facturesCount: tiersFactures.length,
    ecrituresCount: tiersEcritures.length,
    enRetard: enRetardClient || enRetardFournisseur,
    enRetardClient,
    enRetardFournisseur,
    maxJoursRetard,
    facturesAvecStatut: allFactures,
    agingClient: clientRes.aging,
    agingFournisseur: fournRes.aging,
  };
}

export interface ReleveLigne {
  id: string;
  date: string;
  reference: string;
  typeLigne:
    | 'Facture Client'
    | 'Avoir Client'
    | 'Encaissement Client'
    | 'Facture Fournisseur'
    | 'Avoir Fournisseur'
    | 'Paiement Fournisseur';
  libelle: string;
  debit: number;
  credit: number;
  soldeProgressif: number;
  echeance?: string;
}

export function buildReleveCompteTiers(
  factures: FactureTiers[],
  ecritures: EcritureComptable[]
): ReleveLigne[] {
  type RawItem = Omit<ReleveLigne, 'soldeProgressif'> & { sortOrder: number };
  const items: RawItem[] = [];

  for (const f of factures) {
    const isAvoir = f.nature === 'Avoir';
    const amt = Math.round(f.montantTTC);
    if (f.sens === 'Client') {
      items.push({
        id: f.id,
        date: f.dateFacture,
        reference: f.numeroFacture,
        typeLigne: isAvoir ? 'Avoir Client' : 'Facture Client',
        libelle: f.libelle,
        debit: isAvoir ? 0 : amt,
        credit: isAvoir ? amt : 0,
        echeance: f.dateEcheance,
        sortOrder: isAvoir ? 1 : 0,
      });
    } else {
      items.push({
        id: f.id,
        date: f.dateFacture,
        reference: f.numeroFacture,
        typeLigne: isAvoir ? 'Avoir Fournisseur' : 'Facture Fournisseur',
        libelle: f.libelle,
        debit: isAvoir ? amt : 0,
        credit: isAvoir ? 0 : amt,
        echeance: f.dateEcheance,
        sortOrder: isAvoir ? 1 : 0,
      });
    }
  }

  for (const e of ecritures) {
    items.push({
      id: e.id,
      date: e.dateOperation,
      reference: e.numeroPiece,
      typeLigne: e.type === 'Entrée' ? 'Encaissement Client' : 'Paiement Fournisseur',
      libelle: `${e.libelle} (${e.modePaiement})`,
      debit: e.type === 'Sortie' ? Math.round(e.montant) : 0,
      credit: e.type === 'Entrée' ? Math.round(e.montant) : 0,
      sortOrder: 1,
    });
  }

  items.sort((a, b) => a.date.localeCompare(b.date) || a.sortOrder - b.sortOrder);

  let running = 0;
  return items.map(({ sortOrder: _so, ...rest }) => {
    running += rest.debit - rest.credit;
    return { ...rest, soldeProgressif: running };
  });
}
