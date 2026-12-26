import {
  ClasseSYSCOHADA,
  formatFCFA,
  LigneEcriturePartieDouble,
  SensNormalCompte,
  TypeJournalComptable,
} from '../types';

export const CLASSES_SYSCOHADA: Array<{ classe: ClasseSYSCOHADA; titre: string; court: string }> = [
  { classe: 1, titre: 'Classe 1 — Comptes de ressources durables', court: '1 · Ressources durables' },
  { classe: 2, titre: 'Classe 2 — Comptes d’actif immobilisé', court: '2 · Actif immobilisé' },
  { classe: 3, titre: 'Classe 3 — Comptes de stocks', court: '3 · Stocks' },
  { classe: 4, titre: 'Classe 4 — Comptes de tiers', court: '4 · Tiers' },
  { classe: 5, titre: 'Classe 5 — Comptes de trésorerie', court: '5 · Trésorerie' },
  { classe: 6, titre: 'Classe 6 — Comptes de charges des activités ordinaires', court: '6 · Charges' },
  { classe: 7, titre: 'Classe 7 — Comptes de produits des activités ordinaires', court: '7 · Produits' },
  { classe: 8, titre: 'Classe 8 — Comptes des autres charges et produits (H.A.O.)', court: '8 · H.A.O.' },
];

export type TypeCompteOHADA = 'actif' | 'passif' | 'charge' | 'produit';

export interface DefaultCompteSeed {
  numero: string;
  intitule: string;
  classe: ClasseSYSCOHADA;
  type: TypeCompteOHADA;
  sensNormal: SensNormalCompte;
  lettrable: boolean;
  estCollectif?: boolean;
  estSysteme?: boolean;
}

export const SYSCOHADA_DEFAULT_COMPTES: DefaultCompteSeed[] = [
  // Classe 1 — Ressources durables (passif)
  { numero: '101', intitule: 'Capital social', classe: 1, type: 'passif', sensNormal: 'Crédit', lettrable: false, estSysteme: true },
  { numero: '104', intitule: 'Compte de l’exploitant', classe: 1, type: 'passif', sensNormal: 'Crédit', lettrable: false },
  { numero: '111', intitule: 'Réserve légale', classe: 1, type: 'passif', sensNormal: 'Crédit', lettrable: false },
  { numero: '118', intitule: 'Autres réserves', classe: 1, type: 'passif', sensNormal: 'Crédit', lettrable: false },
  { numero: '121', intitule: 'Report à nouveau créditeur', classe: 1, type: 'passif', sensNormal: 'Crédit', lettrable: false },
  { numero: '129', intitule: 'Report à nouveau débiteur', classe: 1, type: 'passif', sensNormal: 'Débit', lettrable: false },
  { numero: '131', intitule: 'Résultat net : Bénéfice', classe: 1, type: 'passif', sensNormal: 'Crédit', lettrable: false, estSysteme: true },
  { numero: '139', intitule: 'Résultat net : Perte', classe: 1, type: 'passif', sensNormal: 'Débit', lettrable: false, estSysteme: true },
  { numero: '162', intitule: 'Emprunts et dettes auprès des établissements de crédit', classe: 1, type: 'passif', sensNormal: 'Crédit', lettrable: false },

  // Classe 2 — Actif immobilisé
  { numero: '213', intitule: 'Logiciels et sites internet', classe: 2, type: 'actif', sensNormal: 'Débit', lettrable: false },
  { numero: '215', intitule: 'Fonds commercial et droit au bail', classe: 2, type: 'actif', sensNormal: 'Débit', lettrable: false },
  { numero: '222', intitule: 'Terrains nus', classe: 2, type: 'actif', sensNormal: 'Débit', lettrable: false },
  { numero: '231', intitule: 'Bâtiments industriels, agricoles, administratifs et commerciaux', classe: 2, type: 'actif', sensNormal: 'Débit', lettrable: false },
  { numero: '241', intitule: 'Matériel et outillage industriel et commercial', classe: 2, type: 'actif', sensNormal: 'Débit', lettrable: false },
  { numero: '244', intitule: 'Matériel et mobilier', classe: 2, type: 'actif', sensNormal: 'Débit', lettrable: false },
  { numero: '245', intitule: 'Matériel de transport', classe: 2, type: 'actif', sensNormal: 'Débit', lettrable: false },
  { numero: '275', intitule: 'Dépôts et cautionnements versés', classe: 2, type: 'actif', sensNormal: 'Débit', lettrable: false },
  { numero: '281', intitule: 'Amortissements des immobilisations incorporelles', classe: 2, type: 'actif', sensNormal: 'Crédit', lettrable: false },
  { numero: '283', intitule: 'Amortissements des bâtiments', classe: 2, type: 'actif', sensNormal: 'Crédit', lettrable: false },
  { numero: '284', intitule: 'Amortissements du matériel', classe: 2, type: 'actif', sensNormal: 'Crédit', lettrable: false },

  // Classe 3 — Stocks
  { numero: '311', intitule: 'Marchandises', classe: 3, type: 'actif', sensNormal: 'Débit', lettrable: false },
  { numero: '321', intitule: 'Matières premières', classe: 3, type: 'actif', sensNormal: 'Débit', lettrable: false },
  { numero: '331', intitule: 'Matières consommables', classe: 3, type: 'actif', sensNormal: 'Débit', lettrable: false },
  { numero: '361', intitule: 'Produits finis', classe: 3, type: 'actif', sensNormal: 'Débit', lettrable: false },

  // Classe 4 — Tiers
  { numero: '401', intitule: 'Fournisseurs, dettes en compte', classe: 4, type: 'passif', sensNormal: 'Crédit', lettrable: true, estCollectif: true, estSysteme: true },
  { numero: '408', intitule: 'Fournisseurs, factures non parvenues', classe: 4, type: 'passif', sensNormal: 'Crédit', lettrable: true },
  { numero: '409', intitule: 'Fournisseurs débiteurs', classe: 4, type: 'actif', sensNormal: 'Débit', lettrable: true },
  { numero: '411', intitule: 'Clients', classe: 4, type: 'actif', sensNormal: 'Débit', lettrable: true, estCollectif: true, estSysteme: true },
  { numero: '416', intitule: 'Créances clients litigieuses ou douteuses', classe: 4, type: 'actif', sensNormal: 'Débit', lettrable: true },
  { numero: '418', intitule: 'Clients, produits à recevoir', classe: 4, type: 'actif', sensNormal: 'Débit', lettrable: true },
  { numero: '419', intitule: 'Clients créditeurs', classe: 4, type: 'passif', sensNormal: 'Crédit', lettrable: true },
  { numero: '421', intitule: 'Personnel, avances et acomptes', classe: 4, type: 'actif', sensNormal: 'Débit', lettrable: true },
  { numero: '422', intitule: 'Personnel, rémunérations dues', classe: 4, type: 'passif', sensNormal: 'Crédit', lettrable: true, estSysteme: true },
  { numero: '431', intitule: 'Sécurité sociale', classe: 4, type: 'passif', sensNormal: 'Crédit', lettrable: true, estSysteme: true },
  { numero: '441', intitule: 'État, impôt sur les bénéfices', classe: 4, type: 'passif', sensNormal: 'Crédit', lettrable: false },
  { numero: '4431', intitule: 'TVA facturée sur ventes', classe: 4, type: 'passif', sensNormal: 'Crédit', lettrable: false, estSysteme: true },
  { numero: '4432', intitule: 'TVA facturée sur prestations de services', classe: 4, type: 'passif', sensNormal: 'Crédit', lettrable: false, estSysteme: true },
  { numero: '4452', intitule: 'TVA récupérable sur achats', classe: 4, type: 'actif', sensNormal: 'Débit', lettrable: false, estSysteme: true },
  { numero: '4454', intitule: 'TVA récupérable sur services extérieurs et autres charges', classe: 4, type: 'actif', sensNormal: 'Débit', lettrable: false },
  { numero: '447', intitule: 'État, impôts retenus à la source', classe: 4, type: 'passif', sensNormal: 'Crédit', lettrable: false, estSysteme: true },
  { numero: '462', intitule: 'Associés, comptes courants', classe: 4, type: 'passif', sensNormal: 'Crédit', lettrable: true },
  { numero: '4711', intitule: 'Débiteurs divers', classe: 4, type: 'actif', sensNormal: 'Débit', lettrable: true },
  { numero: '4712', intitule: 'Créditeurs divers', classe: 4, type: 'passif', sensNormal: 'Crédit', lettrable: true },

  // Classe 5 — Trésorerie
  { numero: '521', intitule: 'Banques locales', classe: 5, type: 'actif', sensNormal: 'Débit', lettrable: false, estSysteme: true },
  { numero: '531', intitule: 'Chèques postaux', classe: 5, type: 'actif', sensNormal: 'Débit', lettrable: false },
  { numero: '552', intitule: 'Monnaie électronique', classe: 5, type: 'actif', sensNormal: 'Débit', lettrable: false, estSysteme: true },
  { numero: '571', intitule: 'Caisse', classe: 5, type: 'actif', sensNormal: 'Débit', lettrable: false, estSysteme: true },
  { numero: '585', intitule: 'Virements de fonds', classe: 5, type: 'actif', sensNormal: 'Débit', lettrable: false },

  // Classe 6 — Charges
  { numero: '601', intitule: 'Achats de marchandises', classe: 6, type: 'charge', sensNormal: 'Débit', lettrable: false, estSysteme: true },
  { numero: '602', intitule: 'Achats de matières premières et fournitures liées', classe: 6, type: 'charge', sensNormal: 'Débit', lettrable: false },
  { numero: '604', intitule: 'Achats stockés de matières et fournitures consommables', classe: 6, type: 'charge', sensNormal: 'Débit', lettrable: false },
  { numero: '605', intitule: 'Autres achats', classe: 6, type: 'charge', sensNormal: 'Débit', lettrable: false },
  { numero: '611', intitule: 'Transports sur achats', classe: 6, type: 'charge', sensNormal: 'Débit', lettrable: false },
  { numero: '612', intitule: 'Transports sur ventes', classe: 6, type: 'charge', sensNormal: 'Débit', lettrable: false },
  { numero: '622', intitule: 'Locations et charges locatives', classe: 6, type: 'charge', sensNormal: 'Débit', lettrable: false },
  { numero: '624', intitule: 'Entretien, réparations et maintenance', classe: 6, type: 'charge', sensNormal: 'Débit', lettrable: false },
  { numero: '625', intitule: 'Primes d’assurance', classe: 6, type: 'charge', sensNormal: 'Débit', lettrable: false },
  { numero: '627', intitule: 'Publicité, publications, relations publiques', classe: 6, type: 'charge', sensNormal: 'Débit', lettrable: false },
  { numero: '628', intitule: 'Frais de télécommunications', classe: 6, type: 'charge', sensNormal: 'Débit', lettrable: false },
  { numero: '631', intitule: 'Frais bancaires', classe: 6, type: 'charge', sensNormal: 'Débit', lettrable: false },
  { numero: '632', intitule: 'Rémunérations d’intermédiaires et de conseils', classe: 6, type: 'charge', sensNormal: 'Débit', lettrable: false },
  { numero: '641', intitule: 'Impôts et taxes directs', classe: 6, type: 'charge', sensNormal: 'Débit', lettrable: false },
  { numero: '661', intitule: 'Rémunérations directes versées au personnel national', classe: 6, type: 'charge', sensNormal: 'Débit', lettrable: false, estSysteme: true },
  { numero: '664', intitule: 'Charges sociales', classe: 6, type: 'charge', sensNormal: 'Débit', lettrable: false, estSysteme: true },
  { numero: '681', intitule: 'Dotations aux amortissements d’exploitation', classe: 6, type: 'charge', sensNormal: 'Débit', lettrable: false },

  // Classe 7 — Produits
  { numero: '701', intitule: 'Ventes de marchandises', classe: 7, type: 'produit', sensNormal: 'Crédit', lettrable: false, estSysteme: true },
  { numero: '702', intitule: 'Ventes de produits finis', classe: 7, type: 'produit', sensNormal: 'Crédit', lettrable: false },
  { numero: '706', intitule: 'Services vendus', classe: 7, type: 'produit', sensNormal: 'Crédit', lettrable: false, estSysteme: true },
  { numero: '707', intitule: 'Produits accessoires', classe: 7, type: 'produit', sensNormal: 'Crédit', lettrable: false },
  { numero: '736', intitule: 'Variations des stocks de produits finis', classe: 7, type: 'produit', sensNormal: 'Crédit', lettrable: false },
  { numero: '771', intitule: 'Intérêts de prêts et créances diverses', classe: 7, type: 'produit', sensNormal: 'Crédit', lettrable: false },
];

export interface DefaultJournalSeed {
  code: string;
  libelle: string;
  type: TypeJournalComptable;
  compteContrepartie?: string;
}

export const DEFAULT_JOURNAUX_SYSCOHADA: DefaultJournalSeed[] = [
  { code: 'ACH', libelle: 'Journal des Achats', type: 'Achats' },
  { code: 'VTE', libelle: 'Journal des Ventes', type: 'Ventes' },
  { code: 'BQ', libelle: 'Journal de Banque', type: 'Trésorerie', compteContrepartie: '521' },
  { code: 'CAI', libelle: 'Journal de Caisse', type: 'Trésorerie', compteContrepartie: '571' },
  { code: 'MM', libelle: 'Journal Mobile Money', type: 'Trésorerie', compteContrepartie: '552' },
  { code: 'PAIE', libelle: 'Journal de Paie & Charges Sociales', type: 'Paie' },
  { code: 'OD', libelle: 'Journal des Opérations Diverses', type: 'Opérations Diverses' },
  { code: 'AN', libelle: 'Journal des À-Nouveaux', type: 'À Nouveaux' },
];

export interface ModeleSaisieSYSCOHADA {
  id: string;
  titre: string;
  journalCode: string;
  libelle: string;
  lignes: Array<{ compteNumero: string; libelle: string; sens: 'D' | 'C'; montantDefaut: number }>;
}

export const MODELES_SAISIE_SYSCOHADA: ModeleSaisieSYSCOHADA[] = [
  {
    id: 'vte_tva',
    titre: 'Vente prestation + TVA 18 %',
    journalCode: 'VTE',
    libelle: 'Facture prestation de services (+ TVA 18 %)',
    lignes: [
      { compteNumero: '411', libelle: 'Client TTC', sens: 'D', montantDefaut: 118000 },
      { compteNumero: '706', libelle: 'Services vendus HT', sens: 'C', montantDefaut: 100000 },
      { compteNumero: '4432', libelle: 'TVA facturée sur prestations de services', sens: 'C', montantDefaut: 18000 },
    ],
  },
  {
    id: 'ach_tva',
    titre: 'Achat fournisseur + TVA 18 %',
    journalCode: 'ACH',
    libelle: 'Facture fournisseur (+ TVA 18 %)',
    lignes: [
      { compteNumero: '605', libelle: 'Autres achats HT', sens: 'D', montantDefaut: 100000 },
      { compteNumero: '4452', libelle: 'TVA récupérable sur achats', sens: 'D', montantDefaut: 18000 },
      { compteNumero: '401', libelle: 'Fournisseur TTC', sens: 'C', montantDefaut: 118000 },
    ],
  },
  {
    id: 'bq_enc',
    titre: 'Encaissement client (Banque)',
    journalCode: 'BQ',
    libelle: 'Encaissement virement client',
    lignes: [
      { compteNumero: '521', libelle: 'Entrée banques locales FCFA', sens: 'D', montantDefaut: 100000 },
      { compteNumero: '411', libelle: 'Règlement facture client', sens: 'C', montantDefaut: 100000 },
    ],
  },
  {
    id: 'cai_reg',
    titre: 'Règlement fournisseur (Caisse)',
    journalCode: 'CAI',
    libelle: 'Règlement espèces fournisseur',
    lignes: [
      { compteNumero: '401', libelle: 'Apurement dette fournisseur', sens: 'D', montantDefaut: 50000 },
      { compteNumero: '571', libelle: 'Sortie caisse FCFA', sens: 'C', montantDefaut: 50000 },
    ],
  },
  {
    id: 'cai_vente_ttc',
    titre: 'Vente espèces 118 000 TTC (TVA 18 %)',
    journalCode: 'CAI',
    libelle: 'Vente prestation encaissée en espèces (+ TVA 18 %)',
    lignes: [
      { compteNumero: '571', libelle: 'Entrée caisse TTC', sens: 'D', montantDefaut: 118000 },
      { compteNumero: '706', libelle: 'Services vendus HT', sens: 'C', montantDefaut: 100000 },
      { compteNumero: '4432', libelle: 'TVA facturée sur prestations de services', sens: 'C', montantDefaut: 18000 },
    ],
  },
  {
    id: 'mm_enc',
    titre: 'Encaissement Monnaie électronique (552)',
    journalCode: 'MM',
    libelle: 'Encaissement client via Mobile Money',
    lignes: [
      { compteNumero: '552', libelle: 'Entrée monnaie électronique FCFA', sens: 'D', montantDefaut: 50000 },
      { compteNumero: '411', libelle: 'Règlement facture client', sens: 'C', montantDefaut: 50000 },
    ],
  },
];

const OHADA_PROTECTED_CODES = new Set<string>([
  ...SYSCOHADA_DEFAULT_COMPTES.map((c) => c.numero),
  '4441',
]);

/**
 * Codes comptables propres au PCG français (absents du PDF officiel SYSCOHADA révisé Classes 1–8).
 * Aucun compte du catalogue officiel SYSCOHADA ni le compte auxiliaire 4441 n'en fait partie.
 */
export const FRENCH_PCG_ONLY_CODES = new Set<string>([
  // Classe 3 (PCG : 370 Marchandises — SYSCOHADA utilise 311)
  '370',
  // Classe 4 (PCG : TVA 4455/4456/4457/4458, 437, 4671/4672, 4710/4718)
  '437',
  '4455', '44551', '4456', '44562', '44566', '44567', '4457', '44571', '4458',
  '4671', '4672', '4710', '4718',
  // Classe 5 (PCG : 5120/5121/5122 Banques, 530 Caisse, 580 Virements internes)
  '5120', '5121', '5122', '530', '5300', '5310', '580', '5800',
  // Classe 6 (PCG : 606, 607, 615, 6451-6454, 6580, 695)
  '606', '6061', '6062', '6063', '6064', '6068', '607', '6070',
  '615', '6451', '6452', '6453', '6454', '6580', '695',
  // Classe 7 (PCG : 708, 7085, 7580)
  '708', '7085', '7580',
]);

export function isFrenchPcgAccountCode(raw: string): boolean {
  const clean = normalizeCompteNumero(raw);
  if (!clean || OHADA_PROTECTED_CODES.has(clean)) return false;
  return FRENCH_PCG_ONLY_CODES.has(clean);
}

/**
 * Supprime les deux zéros finaux superflus d'anciens codes à 6 chiffres déjà saisis.
 * Idempotent et sans effet sur les codes OHADA (3 ou 4 chiffres) ni sur les sous-comptes spécifiques.
 */
export function normalizeCompteNumero(raw: string): string {
  const clean = (raw || '').replace(/\s+/g, '').trim();
  if (/^[1-8][0-9]{3}00$/.test(clean)) {
    return clean.slice(0, 4);
  }
  return clean;
}

export function validateCompteNumero(raw: string): string {
  const clean = normalizeCompteNumero(raw);
  if (!/^[1-8][0-9]{1,11}$/.test(clean)) {
    throw new Error(
      'Le numéro de compte SYSCOHADA doit comporter 2 à 12 chiffres et commencer par une classe comprise entre 1 et 8 (ex. 411, 571, 4431, 411001).'
    );
  }
  return clean;
}

export function inferClasseFromNumero(numero: string): ClasseSYSCOHADA {
  const first = Number(numero.charAt(0));
  if (first >= 1 && first <= 8) return first as ClasseSYSCOHADA;
  throw new Error('Classe comptable SYSCOHADA invalide (1 à 8 attendue).');
}

export function inferSensNormalFromClasse(classe: ClasseSYSCOHADA): SensNormalCompte {
  switch (classe) {
    case 1:
    case 7:
      return 'Crédit';
    case 2:
    case 3:
    case 5:
    case 6:
      return 'Débit';
    case 4:
    case 8:
    default:
      return 'Mixte';
  }
}

export function assertBalancedDoubleEntry(lignesInput: LigneEcriturePartieDouble[]): {
  lignes: LigneEcriturePartieDouble[];
  totalDebit: number;
  totalCredit: number;
} {
  if (!Array.isArray(lignesInput) || lignesInput.length < 2) {
    throw new Error('Une écriture en partie double doit comporter au moins 2 lignes (débit et crédit).');
  }
  if (lignesInput.length > 50) {
    throw new Error('Une écriture ne peut pas dépasser 50 lignes.');
  }

  let totalDebit = 0;
  let totalCredit = 0;

  const lignes: LigneEcriturePartieDouble[] = lignesInput.map((l, idx) => {
    const compteNumero = validateCompteNumero(l.compteNumero);
    const compteIntitule = (l.compteIntitule || '').trim();
    if (compteIntitule.length < 2) {
      throw new Error(`Ligne ${idx + 1} : intitulé de compte SYSCOHADA manquant.`);
    }
    const libelle = (l.libelle || '').trim();
    if (libelle.length < 2) {
      throw new Error(`Ligne ${idx + 1} : libellé de ligne obligatoire.`);
    }

    const rawDebit = Number(l.debit ?? 0);
    const rawCredit = Number(l.credit ?? 0);
    if (!Number.isFinite(rawDebit) || !Number.isInteger(rawDebit) || !Number.isFinite(rawCredit) || !Number.isInteger(rawCredit)) {
      throw new Error(`Ligne ${idx + 1} (${compteNumero}) : le montant doit être un entier en FCFA (sans décimales).`);
    }

    const debit = rawDebit;
    const credit = rawCredit;

    if (debit < 0 || credit < 0) {
      throw new Error(`Ligne ${idx + 1} : les montants Débit et Crédit doivent être positifs.`);
    }
    if (debit > 0 && credit > 0) {
      throw new Error(`Ligne ${idx + 1} (${compteNumero}) : une même ligne ne peut pas porter à la fois un débit et un crédit.`);
    }
    if (debit === 0 && credit === 0) {
      throw new Error(`Ligne ${idx + 1} (${compteNumero}) : saisissez un montant au Débit ou au Crédit (entier supérieur ou égal à 1 FCFA).`);
    }

    totalDebit += debit;
    totalCredit += credit;

    return {
      ordre: idx + 1,
      compteNumero,
      compteIntitule,
      tiersId: l.tiersId || '',
      tiersNom: l.tiersNom || '',
      libelle,
      debit,
      credit,
    };
  });

  if (totalDebit <= 0 || totalCredit <= 0) {
    throw new Error('Le total Débit et le total Crédit doivent être strictement supérieurs à 0 FCFA.');
  }

  if (totalDebit !== totalCredit) {
    const ecart = Math.abs(totalDebit - totalCredit);
    throw new Error(
      `Écriture déséquilibrée : écart de ${formatFCFA(ecart)} (Total Débit ${formatFCFA(totalDebit)} ≠ Total Crédit ${formatFCFA(totalCredit)}). Enregistrement bloqué conformément au principe de la partie double.`
    );
  }

  return { lignes, totalDebit, totalCredit };
}

export function buildExtourneLignes(
  lignes: LigneEcriturePartieDouble[],
  pieceOrigine: string
): LigneEcriturePartieDouble[] {
  return lignes.map((l, idx) => ({
    ordre: idx + 1,
    compteNumero: l.compteNumero,
    compteIntitule: l.compteIntitule,
    tiersId: l.tiersId || '',
    tiersNom: l.tiersNom || '',
    libelle: `Extourne ${pieceOrigine} — ${l.libelle}`.slice(0, 200),
    debit: Math.round(Number(l.credit) || 0),
    credit: Math.round(Number(l.debit) || 0),
  }));
}

export const COMPTES_IMPUTATION_VENTE: Array<{ numero: string; intitule: string; tvaCompte: string }> = [
  { numero: '706', intitule: 'Services vendus', tvaCompte: '4432' },
  { numero: '701', intitule: 'Ventes de marchandises', tvaCompte: '4431' },
  { numero: '702', intitule: 'Ventes de produits finis', tvaCompte: '4431' },
  { numero: '707', intitule: 'Produits accessoires', tvaCompte: '4431' },
];

export const COMPTES_IMPUTATION_ACHAT: Array<{ numero: string; intitule: string; tvaCompte: string }> = [
  { numero: '601', intitule: 'Achats de marchandises', tvaCompte: '4452' },
  { numero: '602', intitule: 'Achats de matières premières et fournitures liées', tvaCompte: '4452' },
  { numero: '604', intitule: 'Achats stockés de matières et fournitures consommables', tvaCompte: '4452' },
  { numero: '605', intitule: 'Autres achats', tvaCompte: '4452' },
  { numero: '611', intitule: 'Transports sur achats', tvaCompte: '4454' },
  { numero: '612', intitule: 'Transports sur ventes', tvaCompte: '4454' },
  { numero: '622', intitule: 'Locations et charges locatives', tvaCompte: '4454' },
  { numero: '624', intitule: 'Entretien, réparations et maintenance', tvaCompte: '4454' },
  { numero: '625', intitule: 'Primes d’assurance', tvaCompte: '4454' },
  { numero: '627', intitule: 'Publicité, publications, relations publiques', tvaCompte: '4454' },
  { numero: '628', intitule: 'Frais de télécommunications', tvaCompte: '4454' },
  { numero: '631', intitule: 'Frais bancaires', tvaCompte: '4454' },
  { numero: '632', intitule: 'Rémunérations d’intermédiaires et de conseils', tvaCompte: '4454' },
];

export const CAISSE_CATEGORIE_COMPTES: Record<string, { numero: string; intitule: string }> = {
  Ventes: { numero: '701', intitule: 'Ventes de marchandises' },
  'Prestations de services': { numero: '706', intitule: 'Services vendus' },
  'Encaissement client': { numero: '411', intitule: 'Clients' },
  'Apport / Financement': { numero: '101', intitule: 'Capital social' },
  'Autres recettes': { numero: '707', intitule: 'Produits accessoires' },
  'Achats marchandises': { numero: '601', intitule: 'Achats de marchandises' },
  'Fournitures & Bureau': { numero: '605', intitule: 'Autres achats' },
  'Loyer & Charges': { numero: '622', intitule: 'Locations et charges locatives' },
  'Énergie & Télécom': { numero: '628', intitule: 'Frais de télécommunications' },
  'Salaires & Paie': { numero: '422', intitule: 'Personnel, rémunérations dues' },
  'Impôts & CNSS': { numero: '447', intitule: 'État, impôts retenus à la source' },
  'Transport & Logistique': { numero: '612', intitule: 'Transports sur ventes' },
  'Autres dépenses': { numero: '605', intitule: 'Autres achats' },
};

export function resolveTresorerieMapping(modePaiement: string): {
  journalCode: string;
  compteNumero: string;
  compteIntitule: string;
} {
  if (modePaiement === 'Espèces') {
    return { journalCode: 'CAI', compteNumero: '571', compteIntitule: 'Caisse' };
  }
  if (modePaiement === 'Mobile Money') {
    return {
      journalCode: 'MM',
      compteNumero: '552',
      compteIntitule: 'Monnaie électronique',
    };
  }
  return {
    journalCode: 'BQ',
    compteNumero: '521',
    compteIntitule: 'Banques locales',
  };
}

export function resolveTvaFromTTC(montantTTC: number, tauxTva?: number): {
  tauxTva: number;
  montantHT: number;
  montantTVA: number;
  montantTTC: number;
} {
  const ttc = Math.max(0, Math.round(Number(montantTTC) || 0));
  const taux = tauxTva && tauxTva > 0 ? Math.round(tauxTva) : 0;
  if (taux <= 0 || ttc <= 0) {
    return { tauxTva: 0, montantHT: ttc, montantTVA: 0, montantTTC: ttc };
  }
  const ht = Math.round(ttc / (1 + taux / 100));
  const tva = Math.max(0, ttc - ht);
  return { tauxTva: taux, montantHT: ht, montantTVA: tva, montantTTC: ttc };
}

export function getTauxFromRegimeTva(regime: 'TVA_18' | 'EXONERE' | 'TAUX_ZERO'): number {
  return regime === 'TVA_18' ? 18 : 0;
}

export function getRegimeTvaLabel(regime: 'TVA_18' | 'EXONERE' | 'TAUX_ZERO'): string {
  switch (regime) {
    case 'TVA_18':
      return 'TVA 18 %';
    case 'EXONERE':
      return 'Exonéré';
    case 'TAUX_ZERO':
      return 'Taux zéro (0 %)';
  }
}

export function computeLigneMontantsFCFA(params: {
  quantite: number;
  prixUnitaireHT: number;
  remisePct: number;
  regimeTva: 'TVA_18' | 'EXONERE' | 'TAUX_ZERO';
}): { tauxTva: number; montantHT: number; montantTVA: number; montantTTC: number } {
  const qte = Math.max(0, Number(params.quantite) || 0);
  const pu = Math.max(0, Math.round(Number(params.prixUnitaireHT) || 0));
  const remise = Math.min(100, Math.max(0, Number(params.remisePct) || 0));
  const brutHT = qte * pu;
  const netHT = Math.round(brutHT * (1 - remise / 100));
  const tauxTva = getTauxFromRegimeTva(params.regimeTva);
  const montantTVA = tauxTva > 0 ? Math.round((netHT * tauxTva) / 100) : 0;
  return {
    tauxTva,
    montantHT: netHT,
    montantTVA,
    montantTTC: netHT + montantTVA,
  };
}

export interface BalanceGeneraleLigne {
  compteNumero: string;
  compteIntitule: string;
  totalDebit: number;
  totalCredit: number;
  soldeDebiteur: number;
  soldeCrediteur: number;
}

export function computeBalanceGenerale(
  ecritures: Array<{ statut: string; lignes: LigneEcriturePartieDouble[] }>
): {
  lignes: BalanceGeneraleLigne[];
  totalMouvementDebit: number;
  totalMouvementCredit: number;
  totalSoldeDebiteur: number;
  totalSoldeCrediteur: number;
  equilibree: boolean;
} {
  const map = new Map<string, BalanceGeneraleLigne>();
  for (const e of ecritures) {
    if (e.statut !== 'Validée') continue;
    for (const l of e.lignes || []) {
      const compteNumero = normalizeCompteNumero(l.compteNumero);
      const cur = map.get(compteNumero) || {
        compteNumero,
        compteIntitule: l.compteIntitule,
        totalDebit: 0,
        totalCredit: 0,
        soldeDebiteur: 0,
        soldeCrediteur: 0,
      };
      cur.totalDebit += Math.round(Number(l.debit) || 0);
      cur.totalCredit += Math.round(Number(l.credit) || 0);
      map.set(compteNumero, cur);
    }
  }

  let totalMouvementDebit = 0;
  let totalMouvementCredit = 0;
  let totalSoldeDebiteur = 0;
  let totalSoldeCrediteur = 0;

  const lignes = Array.from(map.values())
    .sort((a, b) => a.compteNumero.localeCompare(b.compteNumero, 'fr'))
    .map((row) => {
      const diff = row.totalDebit - row.totalCredit;
      const soldeDebiteur = diff > 0 ? diff : 0;
      const soldeCrediteur = diff < 0 ? -diff : 0;
      totalMouvementDebit += row.totalDebit;
      totalMouvementCredit += row.totalCredit;
      totalSoldeDebiteur += soldeDebiteur;
      totalSoldeCrediteur += soldeCrediteur;
      return { ...row, soldeDebiteur, soldeCrediteur };
    });

  return {
    lignes,
    totalMouvementDebit,
    totalMouvementCredit,
    totalSoldeDebiteur,
    totalSoldeCrediteur,
    equilibree:
      totalMouvementDebit === totalMouvementCredit &&
      totalSoldeDebiteur === totalSoldeCrediteur,
  };
}
