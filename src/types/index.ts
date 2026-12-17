import { Timestamp } from 'firebase/firestore';

export type UserRole = 'admin' | 'comptable' | 'rh' | 'dg' | 'dt' | 'guerite';

export type ModuleId =
  | 'dashboard'
  | 'salaries'
  | 'conges'
  | 'presences'
  | 'formations_evaluations'
  | 'recrutement'
  | 'paie'
  | 'tiers'
  | 'caisse'
  | 'guerite'
  | 'utilisateurs'
  | 'audit'
  | 'parametres';

export type AccessLevel =
  | 'none'
  | 'read'
  | 'read_no_salary'
  | 'write'
  | 'prepare'
  | 'accountant'
  | 'correct'
  | 'entry_only';

export interface RoleMeta {
  id: UserRole;
  label: string;
  shortLabel: string;
  description: string;
  isReadOnlyGlobal: boolean;
}

export const ROLE_META: Record<UserRole, RoleMeta> = {
  admin: {
    id: 'admin',
    label: 'Administrateur',
    shortLabel: 'Admin',
    description: 'Accès complet à tous les modules, utilisateurs, paramètres et journal d’audit.',
    isReadOnlyGlobal: false,
  },
  comptable: {
    id: 'comptable',
    label: 'Comptable',
    shortLabel: 'Comptable',
    description: 'Caisse, clients/fournisseurs, comptabilisation de la paie et lecture salariés/présences.',
    isReadOnlyGlobal: false,
  },
  rh: {
    id: 'rh',
    label: 'Ressources Humaines',
    shortLabel: 'RH',
    description: 'Gestion du personnel, congés, présences, formations, recrutement, paie et corrections guérite.',
    isReadOnlyGlobal: false,
  },
  dg: {
    id: 'dg',
    label: 'Directeur Général',
    shortLabel: 'DG',
    description: 'Supervision globale en lecture seule sur tous les modules opérationnels et financiers.',
    isReadOnlyGlobal: true,
  },
  dt: {
    id: 'dt',
    label: 'Directeur Technique',
    shortLabel: 'DT',
    description: 'Suivi effectifs, congés, présences, formations et guérite en lecture seule (sans salaires).',
    isReadOnlyGlobal: true,
  },
  guerite: {
    id: 'guerite',
    label: 'Agent Guérite',
    shortLabel: 'Guérite',
    description: 'Interface dédiée de saisie des entrées et sorties sur site.',
    isReadOnlyGlobal: false,
  },
};

export const ROLE_PERMISSIONS: Record<UserRole, Record<ModuleId, AccessLevel>> = {
  admin: {
    dashboard: 'write',
    salaries: 'write',
    conges: 'write',
    presences: 'write',
    formations_evaluations: 'write',
    recrutement: 'write',
    paie: 'write',
    tiers: 'write',
    caisse: 'write',
    guerite: 'write',
    utilisateurs: 'write',
    audit: 'read',
    parametres: 'write',
  },
  comptable: {
    dashboard: 'read',
    salaries: 'read',
    conges: 'none',
    presences: 'read',
    formations_evaluations: 'none',
    recrutement: 'none',
    paie: 'accountant',
    tiers: 'write',
    caisse: 'write',
    guerite: 'none',
    utilisateurs: 'none',
    audit: 'none',
    parametres: 'none',
  },
  rh: {
    dashboard: 'read',
    salaries: 'write',
    conges: 'write',
    presences: 'write',
    formations_evaluations: 'write',
    recrutement: 'write',
    paie: 'prepare',
    tiers: 'none',
    caisse: 'none',
    guerite: 'correct',
    utilisateurs: 'none',
    audit: 'none',
    parametres: 'none',
  },
  dg: {
    dashboard: 'read',
    salaries: 'read',
    conges: 'read',
    presences: 'read',
    formations_evaluations: 'read',
    recrutement: 'read',
    paie: 'read',
    tiers: 'read',
    caisse: 'read',
    guerite: 'read',
    utilisateurs: 'none',
    audit: 'none',
    parametres: 'none',
  },
  dt: {
    dashboard: 'read',
    salaries: 'read_no_salary',
    conges: 'read',
    presences: 'read',
    formations_evaluations: 'read',
    recrutement: 'none',
    paie: 'none',
    tiers: 'none',
    caisse: 'none',
    guerite: 'read',
    utilisateurs: 'none',
    audit: 'none',
    parametres: 'none',
  },
  guerite: {
    dashboard: 'none',
    salaries: 'none',
    conges: 'none',
    presences: 'none',
    formations_evaluations: 'none',
    recrutement: 'none',
    paie: 'none',
    tiers: 'none',
    caisse: 'none',
    guerite: 'entry_only',
    utilisateurs: 'none',
    audit: 'none',
    parametres: 'none',
  },
};

export interface TrancheIrpp {
  min: number;
  max: number;
  taux: number;
}

export interface EntrepriseParametres {
  heureArriveeAttendue: string;
  toleranceRetardMin: number;
  heureFermetureSite: string;
  cnssSalariePct: number;
  cnssEmployeurPct: number;
  plafondCnss: number;
  abattementIrppPct: number;
  baremeIrpp: TrancheIrpp[];
}

export const DEFAULT_PARAMETRES: EntrepriseParametres = {
  heureArriveeAttendue: '08:00',
  toleranceRetardMin: 15,
  heureFermetureSite: '19:00',
  cnssSalariePct: 4,
  cnssEmployeurPct: 16.5,
  plafondCnss: 1200000,
  abattementIrppPct: 20,
  baremeIrpp: [
    { min: 0, max: 300000, taux: 1 },
    { min: 300001, max: 600000, taux: 10 },
    { min: 600001, max: 1200000, taux: 25 },
    { min: 1200001, max: 999999999, taux: 40 },
  ],
};

export interface Entreprise {
  id: string;
  nom: string;
  secteur?: string;
  adresse?: string;
  telephone?: string;
  email?: string;
  ifu?: string;
  rccm?: string;
  logoDataUrl?: string;
  devise: 'FCFA';
  ownerId: string;
  ownerEmail: string;
  parametres: EntrepriseParametres;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface UtilisateurEntreprise {
  uid: string;
  entrepriseId: string;
  role: UserRole;
  nom: string;
  email: string;
  actif: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Departement {
  id: string;
  entrepriseId: string;
  nom: string;
  code?: string;
  description?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type AuditAction =
  | 'CREATION'
  | 'MODIFICATION'
  | 'SUPPRESSION'
  | 'ACTIVATION'
  | 'DESACTIVATION'
  | 'CORRECTION';

export interface AuditEntry {
  id: string;
  entrepriseId: string;
  acteurUid: string;
  acteurNom: string;
  acteurRole: UserRole;
  action: AuditAction;
  module: string;
  cibleId: string;
  cibleLabel: string;
  details?: string;
  createdAt?: Timestamp;
}

export type TypeContrat = 'CDI' | 'CDD' | 'Stage' | 'Prestation' | 'Journalier';
export type StatutSalarie = 'Actif' | 'En congé' | 'Suspendu' | 'Sorti';
export type SituationMatrimoniale = 'Célibataire' | 'Marié(e)' | 'Divorcé(e)' | 'Veuf(ve)';
export type ModePaiement = 'Virement' | 'Mobile Money' | 'Espèces' | 'Chèque';

export interface Salarie {
  id: string;
  entrepriseId: string;
  matricule: string;
  nom: string;
  prenoms: string;
  sexe: 'M' | 'F';
  dateNaissance?: string;
  lieuNaissance?: string;
  nationalite?: string;
  situationMatrimoniale?: SituationMatrimoniale;
  nombreEnfants?: number;
  poste: string;
  departement: string;
  typeContrat: TypeContrat;
  dateEmbauche: string;
  dateFinContrat?: string;
  statut: StatutSalarie;
  telephone?: string;
  email?: string;
  adresse?: string;
  numeroCnss?: string;
  personneContactUrgence?: string;
  photoDataUrl?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface SalarieRemuneration {
  salarieId: string;
  entrepriseId: string;
  salaireBase: number;
  indemniteLogement: number;
  indemniteTransport: number;
  primeFonction: number;
  modePaiement: ModePaiement;
  banque?: string;
  rib?: string;
  numeroMobileMoney?: string;
  devise: 'FCFA';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface SalarieComplet extends Salarie {
  remuneration?: SalarieRemuneration | null;
}

export interface AnnuaireGueriteItem {
  salarieId: string;
  entrepriseId: string;
  matricule: string;
  nomComplet: string;
  poste: string;
  departement: string;
  statut: StatutSalarie;
  photoDataUrl?: string;
}

// -----------------------------------------------------------------------------
// Module Guérite & Présences
// -----------------------------------------------------------------------------
export type CategoriePassage = 'Salarié' | 'Visiteur' | 'Prestataire/Livreur' | 'Véhicule';
export type StatutPassage = 'sur_site' | 'sorti';

export interface PassageGuerite {
  id: string;
  entrepriseId: string;
  categorie: CategoriePassage;
  salarieId?: string;
  matricule?: string;
  nom: string;
  societe?: string;
  personneVisitee?: string;
  motif?: string;
  typePiece?: string;
  numeroPiece?: string;
  numeroBadge?: string;
  plaqueVehicule?: string;
  typeVehicule?: string;
  observations?: string;
  observationsSortie?: string;
  statut: StatutPassage;
  dateJour: string; // YYYY-MM-DD
  heureEntree?: Timestamp;
  heureSortie?: Timestamp;
  enRetard?: boolean;
  retardMinutes?: number;
  agentEntreeNom: string;
  agentSortieNom?: string;
  corrige?: boolean;
  motifCorrection?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type StatutPresence = 'Présent' | 'Retard' | 'Absent' | 'Congé' | 'Mission';

export interface Presence {
  id: string; // YYYY-MM-DD_salarieId
  entrepriseId: string;
  salarieId: string;
  matricule: string;
  nomComplet: string;
  departement: string;
  dateJour: string; // YYYY-MM-DD
  mois: string; // YYYY-MM
  statut: StatutPresence;
  heureArrivee?: string; // HH:mm
  heureSortie?: string; // HH:mm
  retardMinutes: number;
  heuresSup: number;
  source: 'guerite' | 'manuel';
  observations?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

// -----------------------------------------------------------------------------
// Module Congés, Formations, Évaluations, Recrutement
// -----------------------------------------------------------------------------
export type TypeConge = 'Annuel' | 'Maladie' | 'Maternité/Paternité' | 'Permission' | 'Sans solde';
export type StatutConge = 'En attente' | 'Approuvé' | 'Refusé';

export interface Conge {
  id: string;
  entrepriseId: string;
  salarieId: string;
  matricule: string;
  nomComplet: string;
  departement: string;
  type: TypeConge;
  dateDebut: string;
  dateFin: string;
  joursOuvres: number;
  motif?: string;
  statut: StatutConge;
  decideurNom?: string;
  commentaireDecision?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type StatutFormation = 'Planifiée' | 'En cours' | 'Terminée' | 'Annulée';

export interface Formation {
  id: string;
  entrepriseId: string;
  titre: string;
  organisme: string;
  formateur?: string;
  dateDebut: string;
  dateFin: string;
  budget: number;
  participantsIds: string[];
  participantsNoms: string[];
  statut: StatutFormation;
  observations?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CriteresEvaluation {
  competenceTechnique: number;
  ponctualiteAssiduite: number;
  qualiteTravail: number;
  espritEquipe: number;
  initiativeAutonomie: number;
}

export interface Evaluation {
  id: string;
  entrepriseId: string;
  salarieId: string;
  matricule: string;
  nomComplet: string;
  poste: string;
  periode: string;
  evaluateurNom: string;
  criteres: CriteresEvaluation;
  moyenne: number;
  appreciation: string;
  commentaires?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type EtapeRecrutement = 'Nouveau' | 'Présélection' | 'Entretien' | 'Offre' | 'Embauché' | 'Refusé';

export interface Candidature {
  id: string;
  entrepriseId: string;
  nomComplet: string;
  posteVise: string;
  departement: string;
  telephone: string;
  email?: string;
  source?: string;
  pretentionSalariale?: number;
  etape: EtapeRecrutement;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

// -----------------------------------------------------------------------------
// Module Clients, Fournisseurs & Caisse / Comptabilité
// -----------------------------------------------------------------------------
export type TypeTiers = 'Client' | 'Fournisseur';

export interface Tiers {
  id: string;
  entrepriseId: string;
  type: TypeTiers;
  nom: string;
  contactNom?: string;
  telephone?: string;
  email?: string;
  adresse?: string;
  ifu?: string;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type TypeEcriture = 'Entrée' | 'Sortie';

export interface EcritureComptable {
  id: string;
  entrepriseId: string;
  dateOperation: string; // YYYY-MM-DD
  mois: string; // YYYY-MM
  type: TypeEcriture;
  categorie: string;
  modePaiement: ModePaiement;
  numeroPiece: string;
  libelle: string;
  montant: number;
  tiersId?: string;
  tiersNom?: string;
  paieMoisRef?: string;
  creeParNom: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

// -----------------------------------------------------------------------------
// Module Paie & Bulletins
// -----------------------------------------------------------------------------
export interface BulletinPaie {
  id: string; // YYYY-MM_salarieId
  entrepriseId: string;
  mois: string; // YYYY-MM
  salarieId: string;
  matricule: string;
  nomComplet: string;
  poste: string;
  departement: string;
  numeroCnss?: string;
  modePaiement: ModePaiement;
  salaireBase: number;
  indemniteLogement: number;
  indemniteTransport: number;
  primeFonction: number;
  primeAnciennete: number;
  heuresSupMontant: number;
  heuresSupNombre: number;
  retenueAbsences: number;
  joursAbsence: number;
  salaireBrut: number;
  baseCnss: number;
  cnssSalarie: number;
  cnssEmployeur: number;
  baseImposableIrpp: number;
  irpp: number;
  autresRetenues: number;
  netAPayer: number;
  coutEmployeur: number;
  comptabilise: boolean;
  ecritureId?: string;
  dateComptabilisation?: string;
  genereParNom: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

// -----------------------------------------------------------------------------
// Utilitaires FCFA, dates JJ/MM/AAAA et calcul de paie
// -----------------------------------------------------------------------------
export function formatFCFA(amount: number | undefined | null): string {
  const val = typeof amount === 'number' && !Number.isNaN(amount) ? Math.round(amount) : 0;
  return `${val.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} FCFA`;
}

export function formatDateFR(input?: string | Date | Timestamp | null): string {
  if (!input) return '—';
  let d: Date | null = null;
  if (input instanceof Timestamp) {
    d = input.toDate();
  } else if (input instanceof Date) {
    d = input;
  } else if (typeof input === 'string') {
    const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(input.trim());
    if (isoMatch) {
      return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
    }
    const parsed = new Date(input);
    if (!Number.isNaN(parsed.getTime())) {
      d = parsed;
    }
  }
  if (!d || Number.isNaN(d.getTime())) return '—';
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
}

export function formatDateTimeFR(input?: Timestamp | Date | null): string {
  if (!input) return '—';
  const d = input instanceof Timestamp ? input.toDate() : input;
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return '—';
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  const hours = String(d.getHours()).padStart(2, '0');
  const mins = String(d.getMinutes()).padStart(2, '0');
  return `${day}/${month}/${year} ${hours}:${mins}`;
}

export function formatTimeFR(input?: Timestamp | Date | null): string {
  if (!input) return '—';
  const d = input instanceof Timestamp ? input.toDate() : input;
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return '—';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function getTodayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function getCurrentMonthISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function getMonthLabelFR(moisIso: string): string {
  const [y, m] = moisIso.split('-').map(Number);
  if (!y || !m) return moisIso;
  const noms = [
    'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
    'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre',
  ];
  return `${noms[m - 1] || m} ${y}`;
}

export function calculateWorkingDays(dateDebut: string, dateFin: string): number {
  if (!dateDebut || !dateFin) return 0;
  const start = new Date(`${dateDebut}T00:00:00`);
  const end = new Date(`${dateFin}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return 0;
  let count = 0;
  const cur = new Date(start);
  while (cur <= end) {
    const day = cur.getDay();
    if (day !== 0 && day !== 6) {
      count += 1;
    }
    cur.setDate(cur.getDate() + 1);
  }
  return count;
}

export function calculateSeniorityYears(dateEmbauche: string, referenceMois?: string): number {
  if (!dateEmbauche) return 0;
  const hire = new Date(`${dateEmbauche}T00:00:00`);
  if (Number.isNaN(hire.getTime())) return 0;
  const ref = referenceMois ? new Date(`${referenceMois}-28T00:00:00`) : new Date();
  const diffYears = (ref.getTime() - hire.getTime()) / (1000 * 60 * 60 * 24 * 365.25);
  return Math.max(0, Math.floor(diffYears));
}

export function calculatePaieBreakdown(params: {
  salaireBase: number;
  indemniteLogement: number;
  indemniteTransport: number;
  primeFonction: number;
  primeAnciennete: number;
  heuresSupMontant: number;
  retenueAbsences: number;
  autresRetenues: number;
  parametres: EntrepriseParametres;
}) {
  const brutAvantRetenue =
    params.salaireBase +
    params.indemniteLogement +
    params.indemniteTransport +
    params.primeFonction +
    params.primeAnciennete +
    params.heuresSupMontant;

  const salaireBrut = Math.max(0, Math.round(brutAvantRetenue - params.retenueAbsences));
  const plafond = params.parametres.plafondCnss > 0 ? params.parametres.plafondCnss : salaireBrut;
  const baseCnss = Math.min(salaireBrut, plafond);

  const cnssSalarie = Math.round((baseCnss * params.parametres.cnssSalariePct) / 100);
  const cnssEmployeur = Math.round((baseCnss * params.parametres.cnssEmployeurPct) / 100);

  const apresCnss = Math.max(0, salaireBrut - cnssSalarie);
  const abattement = Math.round((apresCnss * params.parametres.abattementIrppPct) / 100);
  const baseImposableIrpp = Math.max(0, apresCnss - abattement);

  let irpp = 0;
  const sorted = [...params.parametres.baremeIrpp].sort((a, b) => a.min - b.min);
  for (const tranche of sorted) {
    if (baseImposableIrpp > tranche.min) {
      const taxableInTranche = Math.min(baseImposableIrpp, tranche.max) - tranche.min;
      if (taxableInTranche > 0) {
        irpp += (taxableInTranche * tranche.taux) / 100;
      }
    }
  }
  irpp = Math.round(irpp);

  const netAPayer = Math.max(0, Math.round(salaireBrut - cnssSalarie - irpp - params.autresRetenues));
  const coutEmployeur = Math.round(salaireBrut + cnssEmployeur);

  return {
    salaireBrut,
    baseCnss,
    cnssSalarie,
    cnssEmployeur,
    baseImposableIrpp,
    irpp,
    netAPayer,
    coutEmployeur,
  };
}
