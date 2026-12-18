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

export interface DefaultCompteSeed {
  numero: string;
  intitule: string;
  classe: ClasseSYSCOHADA;
  sensNormal: SensNormalCompte;
  lettrable: boolean;
  estCollectif?: boolean;
  estSysteme?: boolean;
}

export const SYSCOHADA_DEFAULT_COMPTES: DefaultCompteSeed[] = [
  // Classe 1 — Ressources durables
  { numero: '101300', intitule: 'Capital social appelé, versé, non amorti', classe: 1, sensNormal: 'Crédit', lettrable: false, estSysteme: true },
  { numero: '106100', intitule: 'Réserve légale', classe: 1, sensNormal: 'Crédit', lettrable: false },
  { numero: '111000', intitule: 'Report à nouveau créditeur', classe: 1, sensNormal: 'Crédit', lettrable: false },
  { numero: '119000', intitule: 'Report à nouveau débiteur', classe: 1, sensNormal: 'Débit', lettrable: false },
  { numero: '121000', intitule: 'Résultat net : bénéfice', classe: 1, sensNormal: 'Crédit', lettrable: false, estSysteme: true },
  { numero: '129000', intitule: 'Résultat net : perte', classe: 1, sensNormal: 'Débit', lettrable: false, estSysteme: true },
  { numero: '131000', intitule: 'Résultat net : bénéfice en instance d’affectation', classe: 1, sensNormal: 'Crédit', lettrable: false },
  { numero: '162000', intitule: 'Emprunts et dettes auprès des établissements de crédit', classe: 1, sensNormal: 'Crédit', lettrable: false },

  // Classe 2 — Actif immobilisé
  { numero: '213000', intitule: 'Logiciels et sites internet', classe: 2, sensNormal: 'Débit', lettrable: false },
  { numero: '231000', intitule: 'Bâtiments industriels, agricoles, administratifs et commerciaux', classe: 2, sensNormal: 'Débit', lettrable: false },
  { numero: '241000', intitule: 'Matériel et outillage industriel et commercial', classe: 2, sensNormal: 'Débit', lettrable: false },
  { numero: '244100', intitule: 'Matériel de bureau', classe: 2, sensNormal: 'Débit', lettrable: false },
  { numero: '244200', intitule: 'Matériel informatique', classe: 2, sensNormal: 'Débit', lettrable: false },
  { numero: '245000', intitule: 'Matériel de transport', classe: 2, sensNormal: 'Débit', lettrable: false },
  { numero: '275000', intitule: 'Dépôts et cautionnements versés', classe: 2, sensNormal: 'Débit', lettrable: false },
  { numero: '281300', intitule: 'Amortissements des logiciels et sites internet', classe: 2, sensNormal: 'Crédit', lettrable: false },
  { numero: '283100', intitule: 'Amortissements des bâtiments', classe: 2, sensNormal: 'Crédit', lettrable: false },
  { numero: '284100', intitule: 'Amortissements du matériel et outillage', classe: 2, sensNormal: 'Crédit', lettrable: false },
  { numero: '284400', intitule: 'Amortissements du matériel de bureau et informatique', classe: 2, sensNormal: 'Crédit', lettrable: false },
  { numero: '284500', intitule: 'Amortissements du matériel de transport', classe: 2, sensNormal: 'Crédit', lettrable: false },

  // Classe 3 — Stocks
  { numero: '311000', intitule: 'Marchandises', classe: 3, sensNormal: 'Débit', lettrable: false },
  { numero: '321000', intitule: 'Matières premières', classe: 3, sensNormal: 'Débit', lettrable: false },
  { numero: '331000', intitule: 'Matières consommables', classe: 3, sensNormal: 'Débit', lettrable: false },

  // Classe 4 — Tiers (Congo-Brazzaville / OHADA)
  { numero: '401000', intitule: 'Fournisseurs d’exploitation (collectif)', classe: 4, sensNormal: 'Crédit', lettrable: true, estCollectif: true, estSysteme: true },
  { numero: '401100', intitule: 'Fournisseurs ordinaires', classe: 4, sensNormal: 'Crédit', lettrable: true },
  { numero: '408100', intitule: 'Fournisseurs, factures non parvenues', classe: 4, sensNormal: 'Crédit', lettrable: true },
  { numero: '409100', intitule: 'Fournisseurs, avances et acomptes versés', classe: 4, sensNormal: 'Débit', lettrable: true },
  { numero: '411000', intitule: 'Clients (collectif)', classe: 4, sensNormal: 'Débit', lettrable: true, estCollectif: true, estSysteme: true },
  { numero: '411100', intitule: 'Clients ordinaires', classe: 4, sensNormal: 'Débit', lettrable: true },
  { numero: '418100', intitule: 'Clients, produits à recevoir', classe: 4, sensNormal: 'Débit', lettrable: true },
  { numero: '419100', intitule: 'Clients, avances et acomptes reçus', classe: 4, sensNormal: 'Crédit', lettrable: true },
  { numero: '421000', intitule: 'Personnel, rémunérations dues (421)', classe: 4, sensNormal: 'Crédit', lettrable: true, estSysteme: true },
  { numero: '421100', intitule: 'Personnel, avances et acomptes', classe: 4, sensNormal: 'Débit', lettrable: true },
  { numero: '422000', intitule: 'Personnel, rémunérations dues (422 — historique)', classe: 4, sensNormal: 'Crédit', lettrable: true, estSysteme: true },
  { numero: '431000', intitule: 'Sécurité sociale (CNSS)', classe: 4, sensNormal: 'Crédit', lettrable: true, estSysteme: true },
  { numero: '443100', intitule: 'État, TVA facturée sur ventes de biens (18 %)', classe: 4, sensNormal: 'Crédit', lettrable: false, estSysteme: true },
  { numero: '443200', intitule: 'État, TVA facturée sur prestations de services', classe: 4, sensNormal: 'Crédit', lettrable: false, estSysteme: true },
  { numero: '444100', intitule: 'État, TVA due ou crédit de TVA', classe: 4, sensNormal: 'Mixte', lettrable: false },
  { numero: '445100', intitule: 'État, TVA récupérable sur immobilisations', classe: 4, sensNormal: 'Débit', lettrable: false },
  { numero: '445200', intitule: 'État, TVA récupérable sur achats', classe: 4, sensNormal: 'Débit', lettrable: false, estSysteme: true },
  { numero: '445400', intitule: 'État, TVA récupérable sur services extérieurs', classe: 4, sensNormal: 'Débit', lettrable: false },
  { numero: '447000', intitule: 'État, impôts retenus à la source', classe: 4, sensNormal: 'Crédit', lettrable: false, estSysteme: true },
  { numero: '447200', intitule: 'État, impôts sur salaires (ITS / IRPP retenu)', classe: 4, sensNormal: 'Crédit', lettrable: false, estSysteme: true },
  { numero: '447800', intitule: 'État, retenues à la source sur prestations et fournisseurs', classe: 4, sensNormal: 'Mixte', lettrable: false, estSysteme: true },
  { numero: '449200', intitule: 'Centimes additionnels et taxes assimilées', classe: 4, sensNormal: 'Crédit', lettrable: false },
  { numero: '471100', intitule: 'Débiteurs divers', classe: 4, sensNormal: 'Débit', lettrable: true },
  { numero: '471200', intitule: 'Créditeurs divers', classe: 4, sensNormal: 'Crédit', lettrable: true },

  // Classe 5 — Trésorerie
  { numero: '513000', intitule: 'Chèques à encaisser', classe: 5, sensNormal: 'Débit', lettrable: false },
  { numero: '514000', intitule: 'Chèques à l’encaissement', classe: 5, sensNormal: 'Débit', lettrable: false },
  { numero: '521100', intitule: 'Banque locale principale (FCFA)', classe: 5, sensNormal: 'Débit', lettrable: false, estSysteme: true },
  { numero: '521200', intitule: 'Banque locale secondaire (FCFA)', classe: 5, sensNormal: 'Débit', lettrable: false },
  { numero: '531100', intitule: 'Mobile Money (531 — historique)', classe: 5, sensNormal: 'Débit', lettrable: false },
  { numero: '571100', intitule: 'Caisse siège en FCFA', classe: 5, sensNormal: 'Débit', lettrable: false, estSysteme: true },
  { numero: '585000', intitule: 'Mobile Money / Virements de fonds (585)', classe: 5, sensNormal: 'Mixte', lettrable: false, estSysteme: true },
  { numero: '585100', intitule: 'Mobile Money (MTN MoMo / Airtel Money)', classe: 5, sensNormal: 'Débit', lettrable: false },

  // Classe 6 — Charges des activités ordinaires
  { numero: '601100', intitule: 'Achats de marchandises', classe: 6, sensNormal: 'Débit', lettrable: false, estSysteme: true },
  { numero: '602100', intitule: 'Achats de matières premières', classe: 6, sensNormal: 'Débit', lettrable: false },
  { numero: '604100', intitule: 'Achats stockés de matières et fournitures consommables', classe: 6, sensNormal: 'Débit', lettrable: false },
  { numero: '605100', intitule: 'Fournitures non stockables — Eau et électricité', classe: 6, sensNormal: 'Débit', lettrable: false },
  { numero: '605500', intitule: 'Fournitures de bureau non stockables', classe: 6, sensNormal: 'Débit', lettrable: false },
  { numero: '605600', intitule: 'Achats de petit matériel et outillage', classe: 6, sensNormal: 'Débit', lettrable: false },
  { numero: '606100', intitule: 'Achats non stockés d’emballages', classe: 6, sensNormal: 'Débit', lettrable: false },
  { numero: '607100', intitule: 'Achats de travaux, matériels et équipements', classe: 6, sensNormal: 'Débit', lettrable: false },
  { numero: '608100', intitule: 'Achats d’emballages perdus', classe: 6, sensNormal: 'Débit', lettrable: false },
  { numero: '612000', intitule: 'Transports sur ventes', classe: 6, sensNormal: 'Débit', lettrable: false },
  { numero: '622200', intitule: 'Locations et charges locatives de bureaux', classe: 6, sensNormal: 'Débit', lettrable: false },
  { numero: '624200', intitule: 'Entretien, réparations et maintenance', classe: 6, sensNormal: 'Débit', lettrable: false },
  { numero: '625000', intitule: 'Primes d’assurance', classe: 6, sensNormal: 'Débit', lettrable: false },
  { numero: '627000', intitule: 'Publicité, publications et relations publiques', classe: 6, sensNormal: 'Débit', lettrable: false },
  { numero: '628100', intitule: 'Frais de télécommunications et internet', classe: 6, sensNormal: 'Débit', lettrable: false },
  { numero: '631000', intitule: 'Frais bancaires et commissions', classe: 6, sensNormal: 'Débit', lettrable: false },
  { numero: '632400', intitule: 'Honoraires et prestations de services extérieurs', classe: 6, sensNormal: 'Débit', lettrable: false },
  { numero: '641200', intitule: 'Impôts, taxes et droits d’enregistrement', classe: 6, sensNormal: 'Débit', lettrable: false },
  { numero: '658000', intitule: 'Charges diverses de gestion courante', classe: 6, sensNormal: 'Débit', lettrable: false },
  { numero: '661000', intitule: 'Rémunérations directes versées au personnel national', classe: 6, sensNormal: 'Débit', lettrable: false, estSysteme: true },
  { numero: '661100', intitule: 'Appointements, salaires et commissions', classe: 6, sensNormal: 'Débit', lettrable: false, estSysteme: true },
  { numero: '663100', intitule: 'Indemnités de logement, transport et primes', classe: 6, sensNormal: 'Débit', lettrable: false },
  { numero: '664000', intitule: 'Charges sociales', classe: 6, sensNormal: 'Débit', lettrable: false, estSysteme: true },
  { numero: '664100', intitule: 'Charges sociales patronales (CNSS employeur)', classe: 6, sensNormal: 'Débit', lettrable: false, estSysteme: true },
  { numero: '681200', intitule: 'Dotations aux amortissements des immobilisations incorporelles', classe: 6, sensNormal: 'Débit', lettrable: false },
  { numero: '681300', intitule: 'Dotations aux amortissements des immobilisations corporelles', classe: 6, sensNormal: 'Débit', lettrable: false },

  // Classe 7 — Produits des activités ordinaires
  { numero: '701100', intitule: 'Ventes de marchandises', classe: 7, sensNormal: 'Crédit', lettrable: false, estSysteme: true },
  { numero: '706100', intitule: 'Services vendus / Prestations de services', classe: 7, sensNormal: 'Crédit', lettrable: false, estSysteme: true },
  { numero: '707100', intitule: 'Ports et frais accessoires facturés', classe: 7, sensNormal: 'Crédit', lettrable: false },
  { numero: '758000', intitule: 'Produits divers de gestion courante', classe: 7, sensNormal: 'Crédit', lettrable: false },
  { numero: '771000', intitule: 'Intérêts de prêts et produits financiers', classe: 7, sensNormal: 'Crédit', lettrable: false },

  // Classe 8 — Autres charges et produits H.A.O.
  { numero: '812000', intitule: 'Valeurs comptables des cessions d’immobilisations', classe: 8, sensNormal: 'Débit', lettrable: false },
  { numero: '822000', intitule: 'Produits des cessions d’immobilisations', classe: 8, sensNormal: 'Crédit', lettrable: false },
  { numero: '851000', intitule: 'Dotations aux provisions réglementées H.A.O.', classe: 8, sensNormal: 'Débit', lettrable: false },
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
  { code: 'BQ', libelle: 'Journal de Banque', type: 'Trésorerie', compteContrepartie: '521100' },
  { code: 'CAI', libelle: 'Journal de Caisse', type: 'Trésorerie', compteContrepartie: '571100' },
  { code: 'MM', libelle: 'Journal Mobile Money', type: 'Trésorerie', compteContrepartie: '585000' },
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
      { compteNumero: '411000', libelle: 'Client TTC', sens: 'D', montantDefaut: 118000 },
      { compteNumero: '706100', libelle: 'Prestation de services HT', sens: 'C', montantDefaut: 100000 },
      { compteNumero: '443200', libelle: 'TVA facturée 18 %', sens: 'C', montantDefaut: 18000 },
    ],
  },
  {
    id: 'ach_tva',
    titre: 'Achat fournisseur + TVA 18 %',
    journalCode: 'ACH',
    libelle: 'Facture fournisseur frais généraux (+ TVA 18 %)',
    lignes: [
      { compteNumero: '605500', libelle: 'Fournitures / charges HT', sens: 'D', montantDefaut: 100000 },
      { compteNumero: '445200', libelle: 'TVA récupérable 18 %', sens: 'D', montantDefaut: 18000 },
      { compteNumero: '401000', libelle: 'Fournisseur TTC', sens: 'C', montantDefaut: 118000 },
    ],
  },
  {
    id: 'bq_enc',
    titre: 'Encaissement client (Banque)',
    journalCode: 'BQ',
    libelle: 'Encaissement virement client',
    lignes: [
      { compteNumero: '521100', libelle: 'Entrée banque FCFA', sens: 'D', montantDefaut: 100000 },
      { compteNumero: '411000', libelle: 'Règlement facture client', sens: 'C', montantDefaut: 100000 },
    ],
  },
  {
    id: 'cai_reg',
    titre: 'Règlement fournisseur (Caisse)',
    journalCode: 'CAI',
    libelle: 'Règlement espèces fournisseur',
    lignes: [
      { compteNumero: '401000', libelle: 'Apurement dette fournisseur', sens: 'D', montantDefaut: 50000 },
      { compteNumero: '571100', libelle: 'Sortie caisse siège FCFA', sens: 'C', montantDefaut: 50000 },
    ],
  },
  {
    id: 'cai_vente_ttc',
    titre: 'Vente espèces 118 000 TTC (TVA 18 %)',
    journalCode: 'CAI',
    libelle: 'Vente prestation encaissée en espèces (+ TVA 18 %)',
    lignes: [
      { compteNumero: '571100', libelle: 'Entrée caisse siège TTC', sens: 'D', montantDefaut: 118000 },
      { compteNumero: '706100', libelle: 'Prestation de services HT', sens: 'C', montantDefaut: 100000 },
      { compteNumero: '443200', libelle: 'TVA collectée services 18 %', sens: 'C', montantDefaut: 18000 },
    ],
  },
  {
    id: 'mm_enc',
    titre: 'Encaissement Mobile Money (585)',
    journalCode: 'MM',
    libelle: 'Encaissement client via Mobile Money',
    lignes: [
      { compteNumero: '585000', libelle: 'Entrée Mobile Money FCFA', sens: 'D', montantDefaut: 50000 },
      { compteNumero: '411000', libelle: 'Règlement facture client', sens: 'C', montantDefaut: 50000 },
    ],
  },
];

export function validateCompteNumero(raw: string): string {
  const clean = (raw || '').replace(/\s+/g, '').trim();
  if (!/^[1-8][0-9]{1,11}$/.test(clean)) {
    throw new Error(
      'Le numéro de compte SYSCOHADA doit comporter 2 à 12 chiffres et commencer par une classe comprise entre 1 et 8 (ex. 411001, 571100).'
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
  { numero: '706100', intitule: 'Services vendus / Prestations de services', tvaCompte: '443200' },
  { numero: '701100', intitule: 'Ventes de marchandises', tvaCompte: '443100' },
  { numero: '707100', intitule: 'Ports et frais accessoires facturés', tvaCompte: '443100' },
  { numero: '758000', intitule: 'Produits divers de gestion courante', tvaCompte: '443200' },
];

export const COMPTES_IMPUTATION_ACHAT: Array<{ numero: string; intitule: string; tvaCompte: string }> = [
  { numero: '601100', intitule: 'Achats de marchandises', tvaCompte: '445200' },
  { numero: '602100', intitule: 'Achats de matières premières', tvaCompte: '445200' },
  { numero: '605500', intitule: 'Fournitures de bureau non stockables', tvaCompte: '445200' },
  { numero: '605100', intitule: 'Fournitures non stockables — Eau et électricité', tvaCompte: '445400' },
  { numero: '622200', intitule: 'Locations et charges locatives de bureaux', tvaCompte: '445400' },
  { numero: '624200', intitule: 'Entretien, réparations et maintenance', tvaCompte: '445400' },
  { numero: '628100', intitule: 'Frais de télécommunications et internet', tvaCompte: '445400' },
  { numero: '632400', intitule: 'Honoraires et prestations de services extérieurs', tvaCompte: '445400' },
  { numero: '612000', intitule: 'Transports sur ventes', tvaCompte: '445400' },
  { numero: '658000', intitule: 'Charges diverses de gestion courante', tvaCompte: '445400' },
];

export const CAISSE_CATEGORIE_COMPTES: Record<string, { numero: string; intitule: string }> = {
  Ventes: { numero: '701100', intitule: 'Ventes de marchandises' },
  'Prestations de services': { numero: '706100', intitule: 'Services vendus / Prestations de services' },
  'Encaissement client': { numero: '411000', intitule: 'Clients (collectif)' },
  'Apport / Financement': { numero: '101300', intitule: 'Capital social appelé, versé, non amorti' },
  'Autres recettes': { numero: '758000', intitule: 'Produits divers de gestion courante' },
  'Achats marchandises': { numero: '601100', intitule: 'Achats de marchandises' },
  'Fournitures & Bureau': { numero: '605500', intitule: 'Fournitures de bureau non stockables' },
  'Loyer & Charges': { numero: '622200', intitule: 'Locations et charges locatives de bureaux' },
  'Énergie & Télécom': { numero: '605100', intitule: 'Fournitures non stockables — Eau et électricité' },
  'Salaires & Paie': { numero: '422000', intitule: 'Personnel, rémunérations dues' },
  'Impôts & CNSS': { numero: '447200', intitule: 'État, impôts sur salaires (IRPP / ITS retenu)' },
  'Transport & Logistique': { numero: '612000', intitule: 'Transports sur ventes' },
  'Autres dépenses': { numero: '658000', intitule: 'Charges diverses de gestion courante' },
};

export function resolveTresorerieMapping(modePaiement: string): {
  journalCode: string;
  compteNumero: string;
  compteIntitule: string;
} {
  if (modePaiement === 'Espèces') {
    return { journalCode: 'CAI', compteNumero: '571100', compteIntitule: 'Caisse siège en FCFA' };
  }
  if (modePaiement === 'Mobile Money') {
    return {
      journalCode: 'MM',
      compteNumero: '585000',
      compteIntitule: 'Mobile Money / Virements de fonds (585)',
    };
  }
  return {
    journalCode: 'BQ',
    compteNumero: '521100',
    compteIntitule: 'Banque locale principale (FCFA)',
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
      const cur = map.get(l.compteNumero) || {
        compteNumero: l.compteNumero,
        compteIntitule: l.compteIntitule,
        totalDebit: 0,
        totalCredit: 0,
        soldeDebiteur: 0,
        soldeCrediteur: 0,
      };
      cur.totalDebit += Math.round(Number(l.debit) || 0);
      cur.totalCredit += Math.round(Number(l.credit) || 0);
      map.set(l.compteNumero, cur);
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
