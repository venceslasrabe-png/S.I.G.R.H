import { Timestamp } from 'firebase/firestore';

export type UserRole =
  | 'admin'
  | 'comptable'
  | 'caissier'
  | 'aide_comptable'
  | 'auditeur'
  | 'lecteur'
  | 'rh'
  | 'dg'
  | 'dt'
  | 'magasinier'
  | 'guerite';

export type ModuleId =
  | 'dashboard'
  | 'salaries'
  | 'conges'
  | 'presences'
  | 'formations_evaluations'
  | 'recrutement'
  | 'paie'
  | 'tiers'
  | 'ventes_achats'
  | 'stock'
  | 'caisse'
  | 'comptabilite'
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
    label: 'Chef Comptable / Comptable',
    shortLabel: 'Comptable',
    description: 'Plan comptable, journaux, exercices, saisie/validation/extourne, tiers, stock et comptabilisation paie (sans accès à la rubrique Caisse & Trésorerie).',
    isReadOnlyGlobal: false,
  },
  caissier: {
    id: 'caissier',
    label: 'Caissier',
    shortLabel: 'Caissier',
    description: 'Accès dédié Caisse & Trésorerie (encaissements, décaissements avec contrôle de solde, reçus PDF) et consultation des tiers, sans accès à la Compta SYSCOHADA.',
    isReadOnlyGlobal: false,
  },
  aide_comptable: {
    id: 'aide_comptable',
    label: 'Aide-Comptable',
    shortLabel: 'Aide-Compta',
    description: 'Saisie et modification des brouillons comptables SYSCOHADA ; consultation plan, journaux et tiers (sans validation, clôture ni rubrique Caisse & Trésorerie).',
    isReadOnlyGlobal: false,
  },
  auditeur: {
    id: 'auditeur',
    label: 'Auditeur / Expert-Comptable',
    shortLabel: 'Auditeur',
    description: 'Révision comptable en lecture seule : consultation/exports SYSCOHADA, tiers, caisse, paie et journal d’audit.',
    isReadOnlyGlobal: true,
  },
  lecteur: {
    id: 'lecteur',
    label: 'Lecteur',
    shortLabel: 'Lecteur',
    description: 'Consultation seule sur l’ensemble des modules autorisés, sans aucun droit de création, modification ni suppression.',
    isReadOnlyGlobal: true,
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
    description: 'Suivi effectifs, congés, présences, formations, guérite et stock en lecture seule (sans salaires).',
    isReadOnlyGlobal: true,
  },
  magasinier: {
    id: 'magasinier',
    label: 'Magasinier',
    shortLabel: 'Magasinier',
    description: 'Gestion opérationnelle du stock (quantités, entrées, sorties, ajustements, comptages) sans accès aux prix d’achat, coûts moyens, marges, caisse ni paie.',
    isReadOnlyGlobal: false,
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
    ventes_achats: 'write',
    stock: 'write',
    caisse: 'write',
    comptabilite: 'write',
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
    ventes_achats: 'write',
    stock: 'write',
    caisse: 'none',
    comptabilite: 'write',
    guerite: 'none',
    utilisateurs: 'none',
    audit: 'none',
    parametres: 'none',
  },
  caissier: {
    dashboard: 'read',
    salaries: 'none',
    conges: 'none',
    presences: 'none',
    formations_evaluations: 'none',
    recrutement: 'none',
    paie: 'none',
    tiers: 'read',
    ventes_achats: 'read',
    stock: 'none',
    caisse: 'write',
    comptabilite: 'none',
    guerite: 'none',
    utilisateurs: 'none',
    audit: 'none',
    parametres: 'none',
  },
  aide_comptable: {
    dashboard: 'read',
    salaries: 'none',
    conges: 'none',
    presences: 'none',
    formations_evaluations: 'none',
    recrutement: 'none',
    paie: 'none',
    tiers: 'read',
    ventes_achats: 'prepare',
    stock: 'none',
    caisse: 'none',
    comptabilite: 'prepare',
    guerite: 'none',
    utilisateurs: 'none',
    audit: 'none',
    parametres: 'none',
  },
  auditeur: {
    dashboard: 'read',
    salaries: 'read',
    conges: 'none',
    presences: 'read',
    formations_evaluations: 'none',
    recrutement: 'none',
    paie: 'read',
    tiers: 'read',
    ventes_achats: 'read',
    stock: 'read',
    caisse: 'read',
    comptabilite: 'read',
    guerite: 'none',
    utilisateurs: 'none',
    audit: 'read',
    parametres: 'none',
  },
  lecteur: {
    dashboard: 'read',
    salaries: 'read',
    conges: 'read',
    presences: 'read',
    formations_evaluations: 'read',
    recrutement: 'read',
    paie: 'read',
    tiers: 'read',
    ventes_achats: 'read',
    stock: 'read',
    caisse: 'read',
    comptabilite: 'read',
    guerite: 'read',
    utilisateurs: 'none',
    audit: 'read',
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
    ventes_achats: 'none',
    stock: 'none',
    caisse: 'none',
    comptabilite: 'none',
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
    ventes_achats: 'read',
    stock: 'read',
    caisse: 'read',
    comptabilite: 'read',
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
    ventes_achats: 'none',
    stock: 'read',
    caisse: 'none',
    comptabilite: 'none',
    guerite: 'read',
    utilisateurs: 'none',
    audit: 'none',
    parametres: 'none',
  },
  magasinier: {
    dashboard: 'read',
    salaries: 'none',
    conges: 'none',
    presences: 'none',
    formations_evaluations: 'none',
    recrutement: 'none',
    paie: 'none',
    tiers: 'none',
    ventes_achats: 'none',
    stock: 'prepare',
    caisse: 'none',
    comptabilite: 'none',
    guerite: 'none',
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
    ventes_achats: 'none',
    stock: 'none',
    caisse: 'none',
    comptabilite: 'none',
    guerite: 'entry_only',
    utilisateurs: 'none',
    audit: 'none',
    parametres: 'none',
  },
};

export interface ComptaRoleCapabilities {
  canView: boolean;
  canDraft: boolean;
  canValidate: boolean;
  canExtourne: boolean;
  canManagePlanJournaux: boolean;
  canCloseExercice: boolean;
  canReopenExercice: boolean;
  canViewAudit: boolean;
  canManageRoles: boolean;
}

export function getComptaCapabilities(role?: UserRole): ComptaRoleCapabilities {
  switch (role) {
    case 'admin':
      return {
        canView: true,
        canDraft: true,
        canValidate: true,
        canExtourne: true,
        canManagePlanJournaux: true,
        canCloseExercice: true,
        canReopenExercice: true,
        canViewAudit: true,
        canManageRoles: true,
      };
    case 'comptable':
      return {
        canView: true,
        canDraft: true,
        canValidate: true,
        canExtourne: true,
        canManagePlanJournaux: true,
        canCloseExercice: true,
        canReopenExercice: false,
        canViewAudit: false,
        canManageRoles: false,
      };
    case 'aide_comptable':
      return {
        canView: true,
        canDraft: true,
        canValidate: false,
        canExtourne: false,
        canManagePlanJournaux: false,
        canCloseExercice: false,
        canReopenExercice: false,
        canViewAudit: false,
        canManageRoles: false,
      };
    case 'auditeur':
      return {
        canView: true,
        canDraft: false,
        canValidate: false,
        canExtourne: false,
        canManagePlanJournaux: false,
        canCloseExercice: false,
        canReopenExercice: false,
        canViewAudit: true,
        canManageRoles: false,
      };
    case 'lecteur':
      return {
        canView: true,
        canDraft: false,
        canValidate: false,
        canExtourne: false,
        canManagePlanJournaux: false,
        canCloseExercice: false,
        canReopenExercice: false,
        canViewAudit: true,
        canManageRoles: false,
      };
    case 'dg':
      return {
        canView: true,
        canDraft: false,
        canValidate: false,
        canExtourne: false,
        canManagePlanJournaux: false,
        canCloseExercice: false,
        canReopenExercice: false,
        canViewAudit: false,
        canManageRoles: false,
      };
    default:
      return {
        canView: false,
        canDraft: false,
        canValidate: false,
        canExtourne: false,
        canManagePlanJournaux: false,
        canCloseExercice: false,
        canReopenExercice: false,
        canViewAudit: false,
        canManageRoles: false,
      };
  }
}

export interface TrancheIrpp {
  min: number;
  max: number;
  taux: number;
  forfait?: number; // Forfait annuel fixe en FCFA (ex. 1 200 FCFA sur 0 - 615 000)
}

export interface EntrepriseParametres {
  heureArriveeAttendue: string;
  toleranceRetardMin: number;
  heureFermetureSite: string;
  cnssSalariePct: number;
  cnssEmployeurPct: number;
  plafondCnss: number;
  abattementIrppPct: number;
  modeCalculIts?: 'annuel_par_part' | 'mensuel';
  baremeIrpp: TrancheIrpp[];
}

export const OFFICIAL_CONGO_ITS_BAREME: TrancheIrpp[] = [
  { min: 0, max: 615000, taux: 0, forfait: 1200 },
  { min: 615000, max: 1500000, taux: 10, forfait: 0 },
  { min: 1500000, max: 3500000, taux: 15, forfait: 0 },
  { min: 3500000, max: 5000000, taux: 20, forfait: 0 },
  { min: 5000000, max: 999999999, taux: 30, forfait: 0 },
];

export const DEFAULT_PARAMETRES: EntrepriseParametres = {
  heureArriveeAttendue: '08:00',
  toleranceRetardMin: 15,
  heureFermetureSite: '19:00',
  cnssSalariePct: 4,
  cnssEmployeurPct: 16.5,
  plafondCnss: 1200000,
  abattementIrppPct: 20,
  modeCalculIts: 'annuel_par_part',
  baremeIrpp: OFFICIAL_CONGO_ITS_BAREME.map((t) => ({ ...t })),
};

export function isLegacyMonthlyItsBareme(parametres?: EntrepriseParametres | null): boolean {
  if (!parametres) return false;
  if (parametres.modeCalculIts === 'annuel_par_part') return false;
  const b = parametres.baremeIrpp || [];
  if (b.length === 0) return true;
  const hasForfait = b.some((t) => (t.forfait || 0) > 0);
  const firstMax = b[0]?.max ?? 0;
  return !hasForfait && firstMax <= 400000;
}

export function normalizeItsParametres(parametres?: EntrepriseParametres | null): EntrepriseParametres {
  if (!parametres) return { ...DEFAULT_PARAMETRES, baremeIrpp: OFFICIAL_CONGO_ITS_BAREME.map((t) => ({ ...t })) };
  return {
    ...DEFAULT_PARAMETRES,
    ...parametres,
    modeCalculIts:
      parametres.modeCalculIts ||
      (isLegacyMonthlyItsBareme(parametres) ? 'mensuel' : 'annuel_par_part'),
    baremeIrpp:
      parametres.baremeIrpp && parametres.baremeIrpp.length > 0
        ? parametres.baremeIrpp
        : OFFICIAL_CONGO_ITS_BAREME.map((t) => ({ ...t })),
  };
}

export interface Entreprise {
  id: string;
  nom: string;
  secteur?: string;
  adresse?: string;
  telephone?: string;
  email?: string;
  ifu?: string;
  rccm?: string;
  capitalSocial?: string;
  banqueNom?: string;
  ribIban?: string;
  conditionsPaiementDefaut?: string;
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
  avant?: string;
  apres?: string;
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
  nombreParts?: number; // Nombre de parts fiscales (quotient familial ITS Congo, min 1)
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
// Module Clients, Fournisseurs (SYSCOHADA) & Caisse / Comptabilité
// -----------------------------------------------------------------------------
export type TypeTiers = 'Client' | 'Fournisseur' | 'Les deux';
export type ConditionsPaiementTiers = 'comptant' | '15 j' | '30 j' | '60 j';
export type StatutTiers = 'Actif' | 'Archivé';
export type SensFactureTiers = 'Client' | 'Fournisseur';

export interface Tiers {
  id: string;
  entrepriseId: string;
  type: TypeTiers;
  nom: string; // Raison sociale / Nom
  nomCommercial?: string;
  contactNom?: string; // Interlocuteur
  telephone?: string;
  email?: string;
  adresse?: string;
  ville?: string;
  rccm?: string;
  ifu?: string; // IFU / NIU (champ distinct du RCCM)
  conditionsPaiement?: ConditionsPaiementTiers;
  compteClient?: string; // 411xxx
  compteFournisseur?: string; // 401xxx
  statut?: StatutTiers;
  notes?: string;
  creeParNom?: string;
  modifieParNom?: string;
  archiveParNom?: string;
  archiveLe?: string; // YYYY-MM-DD
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface FactureTiers {
  id: string;
  entrepriseId: string;
  tiersId: string;
  tiersNom: string;
  sens: SensFactureTiers; // 'Client' (facture émise) | 'Fournisseur' (facture reçue)
  nature?: 'Facture' | 'Avoir'; // Par défaut 'Facture'
  numeroFacture: string;
  dateFacture: string; // YYYY-MM-DD
  dateEcheance: string; // YYYY-MM-DD
  libelle: string;
  montantTTC: number; // FCFA sans décimales
  tauxTva?: number; // 0 ou 18 (Congo-Brazzaville)
  montantHT?: number; // FCFA sans décimales
  montantTVA?: number; // FCFA sans décimales
  compteImputation?: string; // ex. 706100, 601100
  ecritureComptaId?: string; // Réf. pièce partie double générée
  documentCommercialId?: string; // Réf. DocumentCommercial (Module 3)
  factureOrigineId?: string; // Pour un Avoir : facture rattachée
  notes?: string;
  creeParNom: string;
  modifieParNom?: string;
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
  factureId?: string;
  paieMoisRef?: string;
  compteContrepartie?: string; // Compte SYSCOHADA hors tiers (ex. 622200, 706100)
  ecritureComptaId?: string; // Réf. pièce partie double générée
  creeParNom: string;
  modifieParNom?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

// -----------------------------------------------------------------------------
// Module Comptabilité Complète SYSCOHADA Révisé (Phase 1 : Socle comptable)
// -----------------------------------------------------------------------------
export interface UserDossier {
  entrepriseId: string;
  entrepriseNom: string;
  role: UserRole;
  creeParUid: string;
  creeParNom: string;
  modifieParUid: string;
  modifieParNom: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type StatutExercice = 'Ouvert' | 'Clôturé';

export interface ExerciceComptable {
  id: string;
  entrepriseId: string;
  code: string; // ex. "2026"
  libelle: string; // ex. "Exercice 2026"
  dateDebut: string; // YYYY-MM-DD
  dateFin: string; // YYYY-MM-DD
  statut: StatutExercice;
  estCourant: boolean;
  clotureParNom?: string;
  dateCloture?: string;
  creeParUid: string;
  creeParNom: string;
  modifieParUid: string;
  modifieParNom: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type ClasseSYSCOHADA = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type SensNormalCompte = 'Débit' | 'Crédit' | 'Mixte';
export type StatutCompteComptable = 'Actif' | 'Inactif';

export interface CompteComptable {
  id: string;
  entrepriseId: string;
  numero: string; // 2 à 12 chiffres, ex. 411001
  intitule: string;
  classe: ClasseSYSCOHADA;
  sensNormal: SensNormalCompte;
  lettrable: boolean;
  estCollectif?: boolean;
  tiersId?: string;
  statut: StatutCompteComptable;
  estSysteme?: boolean;
  creeParUid: string;
  creeParNom: string;
  modifieParUid: string;
  modifieParNom: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type TypeJournalComptable =
  | 'Achats'
  | 'Ventes'
  | 'Trésorerie'
  | 'Paie'
  | 'Opérations Diverses'
  | 'À Nouveaux';

export interface JournalComptable {
  id: string;
  entrepriseId: string;
  code: string; // ACH, VTE, BQ, CAI, PAIE, OD, AN
  libelle: string;
  type: TypeJournalComptable;
  compteContrepartie?: string;
  statut: StatutCompteComptable;
  creeParUid: string;
  creeParNom: string;
  modifieParUid: string;
  modifieParNom: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type StatutEcriturePartieDouble = 'Brouillon' | 'Validée';
export type OrigineEcriturePartieDouble =
  | 'MANUELLE'
  | 'EXTOURNE'
  | 'DEMO'
  | 'FACTURE'
  | 'PAIEMENT'
  | 'PAIE'
  | 'CAISSE';

export interface LigneEcriturePartieDouble {
  ordre: number;
  compteNumero: string;
  compteIntitule: string;
  tiersId?: string;
  tiersNom?: string;
  libelle: string;
  debit: number; // FCFA sans décimales
  credit: number; // FCFA sans décimales
}

export interface EcriturePartieDouble {
  id: string;
  entrepriseId: string;
  exerciceId: string;
  exerciceCode: string;
  journalId: string;
  journalCode: string;
  numeroPiece: string;
  dateEcriture: string; // YYYY-MM-DD
  mois: string; // YYYY-MM
  libelle: string;
  referenceExterne?: string;
  lignes: LigneEcriturePartieDouble[];
  totalDebit: number;
  totalCredit: number;
  statut: StatutEcriturePartieDouble;
  origine: OrigineEcriturePartieDouble;
  sourceRefId?: string;
  estExtourne: boolean;
  ecritureOrigineId?: string;
  ecritureOriginePiece?: string;
  extourneeParId?: string;
  extourneeParPiece?: string;
  motifExtourne?: string;
  valideeParUid?: string;
  valideeParNom?: string;
  valideeLe?: string;
  creeParUid: string;
  creeParNom: string;
  modifieParUid: string;
  modifieParNom: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

// -----------------------------------------------------------------------------
// Module 3 : Ventes, Achats & TVA (SYSCOHADA révisé)
// -----------------------------------------------------------------------------
export type TypeDocumentCommercial =
  | 'DEVIS'
  | 'FACTURE_VENTE'
  | 'AVOIR_VENTE'
  | 'BON_COMMANDE'
  | 'FACTURE_ACHAT'
  | 'AVOIR_ACHAT';

export type StatutDocumentCommercial =
  | 'Brouillon'
  | 'Validé'
  | 'Converti'
  | 'Annulé par avoir';

export type RegimeTvaLigne = 'TVA_18' | 'EXONERE' | 'TAUX_ZERO';

export interface LigneDocumentCommercial {
  ordre: number;
  designation: string;
  quantite: number;
  unite?: string;
  prixUnitaireHT: number; // FCFA sans décimales
  remisePct: number; // 0 à 100
  regimeTva: RegimeTvaLigne;
  tauxTva: number; // 18 ou 0
  compteImputation: string; // 70x ou 60x-62x
  montantHT: number; // FCFA sans décimales
  montantTVA: number; // FCFA sans décimales
  montantTTC: number; // FCFA sans décimales
}

export interface DocumentCommercial {
  id: string;
  entrepriseId: string;
  flux: 'Vente' | 'Achat';
  type: TypeDocumentCommercial;
  annee: string; // YYYY
  sequence: number;
  numero: string; // ex. DV-2026-0001, FA-2026-0001, AV-2026-0001, BC-2026-0001, FF-2026-0001, AF-2026-0001
  referenceFournisseur?: string; // N° facture papier du fournisseur
  tiersId: string;
  tiersNom: string;
  tiersIfu?: string;
  tiersRccm?: string;
  tiersAdresse?: string;
  dateEmission: string; // YYYY-MM-DD
  dateEcheance: string; // YYYY-MM-DD
  mois: string; // YYYY-MM
  conditionsPaiement: ConditionsPaiementTiers;
  objet: string;
  lignes: LigneDocumentCommercial[];
  totalHT: number;
  totalTVA18: number;
  totalExonere: number;
  totalTauxZero: number;
  totalTTC: number;
  retenueSourcePct: number;
  retenueSourceNature?: string;
  retenueSourceMontant: number;
  netAPayer: number; // totalTTC - retenueSourceMontant
  statut: StatutDocumentCommercial;
  docOrigineId?: string; // Devis/BC -> Facture ou Facture -> Avoir
  docOrigineNumero?: string;
  convertiEnId?: string;
  convertiEnNumero?: string;
  ecritureComptaId?: string;
  ecritureComptaPiece?: string;
  factureTiersId?: string;
  relancesCount?: number;
  derniereRelanceLe?: string;
  notes?: string;
  creeParUid: string;
  creeParNom: string;
  modifieParUid: string;
  modifieParNom: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface RelanceClient {
  id: string;
  entrepriseId: string;
  documentId: string;
  numeroFacture: string;
  tiersId: string;
  tiersNom: string;
  dateRelance: string; // YYYY-MM-DD
  canal: 'PDF / Courrier' | 'E-mail' | 'Téléphone' | 'WhatsApp';
  niveau: number;
  montantDu: number;
  message: string;
  creeParUid: string;
  creeParNom: string;
  createdAt?: Timestamp;
}

export interface CompteurComptaAnnuel {
  annee: string;
  entrepriseId: string;
  DEVIS: number;
  FACTURE_VENTE: number;
  AVOIR_VENTE: number;
  BON_COMMANDE: number;
  FACTURE_ACHAT: number;
  AVOIR_ACHAT: number;
  updatedAt?: Timestamp;
}

// -----------------------------------------------------------------------------
// Module Paie & Bulletins
// -----------------------------------------------------------------------------
export interface ItsTrancheDetail {
  min: number;
  max: number;
  taux: number;
  forfait: number;
  baseImposee: number;
  impot: number;
}

export interface ItsDetail {
  modeCalcul: 'annuel_par_part' | 'mensuel';
  brutTaxable: number;
  abattementItsPct: number;
  abattementIts: number;
  baseMensuelle: number;
  baseAnnuelle: number;
  nombreParts: number;
  quotientFamilial: number;
  impotParTranche: ItsTrancheDetail[];
  impotParPartAnnuel: number;
  impotAnnuel: number;
  impotMensuel: number;
}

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
  nombreParts?: number;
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
  itsDetail?: ItsDetail;
  autresRetenues: number;
  netAPayer: number;
  coutEmployeur: number;
  comptabilise: boolean;
  ecritureId?: string;
  dateComptabilisation?: string;
  paye?: boolean;
  datePaiement?: string;
  ecriturePaiementId?: string;
  modePaiementReel?: ModePaiement;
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
  nombreParts?: number;
  parametres: EntrepriseParametres;
}) {
  const effectiveParams = normalizeItsParametres(params.parametres);
  const brutAvantRetenue =
    params.salaireBase +
    params.indemniteLogement +
    params.indemniteTransport +
    params.primeFonction +
    params.primeAnciennete +
    params.heuresSupMontant;

  const salaireBrut = Math.max(0, Math.round(brutAvantRetenue - params.retenueAbsences));
  const plafond = effectiveParams.plafondCnss > 0 ? Math.round(effectiveParams.plafondCnss) : salaireBrut;
  const baseCnss = Math.round(Math.min(salaireBrut, plafond));

  const cnssSalarie = Math.round((baseCnss * effectiveParams.cnssSalariePct) / 100);
  const cnssEmployeur = Math.round((baseCnss * effectiveParams.cnssEmployeurPct) / 100);

  const brutTaxable = Math.max(0, Math.round(salaireBrut - cnssSalarie));
  const abattementIts = Math.round((brutTaxable * effectiveParams.abattementIrppPct) / 100);
  const baseMensuelle = Math.max(0, Math.round(brutTaxable - abattementIts));
  const baseImposableIrpp = baseMensuelle;

  const rawParts = Number(params.nombreParts);
  const nombreParts = Number.isFinite(rawParts) && rawParts >= 1 ? rawParts : 1;

  const modeCalcul = effectiveParams.modeCalculIts || 'annuel_par_part';
  const sorted = [...effectiveParams.baremeIrpp].sort((a, b) => a.min - b.min);
  const impotParTranche: ItsTrancheDetail[] = [];

  let baseAnnuelle = Math.round(baseMensuelle * 12);
  let quotientFamilial = modeCalcul === 'annuel_par_part' ? Math.round(baseAnnuelle / nombreParts) : baseMensuelle;
  let impotParPartAnnuel = 0;
  let impotAnnuel = 0;
  let irpp = 0;

  if (modeCalcul === 'annuel_par_part') {
    let sumTranches = 0;
    for (const tranche of sorted) {
      const forfait = Math.max(0, Math.round(tranche.forfait || 0));
      if (quotientFamilial > tranche.min || (tranche.min === 0 && quotientFamilial > 0 && forfait > 0)) {
        const taxableInTranche = Math.max(0, Math.min(quotientFamilial, tranche.max) - tranche.min);
        const impotPct = (taxableInTranche * tranche.taux) / 100;
        const impotTranche = Math.round(forfait + impotPct);
        sumTranches += forfait + impotPct;
        impotParTranche.push({
          min: Math.round(tranche.min),
          max: Math.round(tranche.max),
          taux: tranche.taux,
          forfait,
          baseImposee: Math.round(taxableInTranche),
          impot: impotTranche,
        });
      }
    }
    impotParPartAnnuel = Math.round(sumTranches);
    impotAnnuel = Math.round(impotParPartAnnuel * nombreParts);
    irpp = Math.round(impotAnnuel / 12);
  } else {
    // Barème mensuel hérité (conservé uniquement si explicitement configuré sur un ancien dossier)
    let sumMensuel = 0;
    for (const tranche of sorted) {
      if (baseMensuelle > tranche.min) {
        const taxableInTranche = Math.max(0, Math.min(baseMensuelle, tranche.max) - tranche.min);
        const impotTranche = (taxableInTranche * tranche.taux) / 100;
        sumMensuel += impotTranche;
        impotParTranche.push({
          min: Math.round(tranche.min),
          max: Math.round(tranche.max),
          taux: tranche.taux,
          forfait: 0,
          baseImposee: Math.round(taxableInTranche),
          impot: Math.round(impotTranche),
        });
      }
    }
    irpp = Math.round(sumMensuel);
    impotAnnuel = Math.round(irpp * 12);
    impotParPartAnnuel = impotAnnuel;
    quotientFamilial = baseMensuelle;
    baseAnnuelle = Math.round(baseMensuelle * 12);
  }

  const itsDetail: ItsDetail = {
    modeCalcul,
    brutTaxable,
    abattementItsPct: effectiveParams.abattementIrppPct,
    abattementIts,
    baseMensuelle,
    baseAnnuelle,
    nombreParts,
    quotientFamilial,
    impotParTranche,
    impotParPartAnnuel,
    impotAnnuel,
    impotMensuel: irpp,
  };

  const netAPayer = Math.max(0, Math.round(salaireBrut - cnssSalarie - irpp - params.autresRetenues));
  const coutEmployeur = Math.round(salaireBrut + cnssEmployeur);

  return {
    salaireBrut,
    baseCnss,
    cnssSalarie,
    cnssEmployeur,
    baseImposableIrpp,
    irpp,
    itsDetail,
    nombreParts,
    netAPayer,
    coutEmployeur,
  };
}

// -----------------------------------------------------------------------------
// Module Stock & Inventaire (CMUP — FCFA entiers, séparation RBAC stricte)
// -----------------------------------------------------------------------------
export type TypeMouvementStock =
  | 'ENTREE'
  | 'SORTIE'
  | 'AJUSTEMENT_PLUS'
  | 'AJUSTEMENT_MOINS'
  | 'INVENTAIRE';

export type EtatStock = 'Rupture' | 'Stock bas' | 'Disponible';

export type StatutEcartInventaire = 'EN_ATTENTE' | 'VALIDE' | 'REFUSE';

export type StatutMouvementStock = 'Saisi' | 'Validé' | 'Refusé';

/**
 * Données opérationnelles non sensibles d'un article (lisibles par Magasinier).
 * Les données financières (coutMoyen, dernierPrixAchat) sont isolées dans `articles_stock_valorisation`.
 */
export interface ArticleStock {
  id: string;
  entrepriseId: string;
  reference: string;
  designation: string;
  categorie: string;
  unite: string;
  stockActuel: number;
  seuilAlerte: number;
  prixVenteHT: number;
  compteStock: string;
  actif: boolean;
  creeParUid: string;
  creeParNom: string;
  modifieParUid: string;
  modifieParNom: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  /** Champs fusionnés côté client uniquement pour les rôles autorisés à lire la valorisation. */
  coutMoyen?: number;
  dernierPrixAchat?: number;
}

export interface ArticleStockValorisation {
  articleId: string;
  entrepriseId: string;
  coutMoyen: number;
  dernierPrixAchat: number;
  updatedAt?: Timestamp;
}

/**
 * Mouvement opérationnel non sensible (lisible par Magasinier).
 * Les coûts d'achat, CMUP et marges sont isolés dans `mouvements_stock_valorisation`.
 */
export interface MouvementStock {
  id: string;
  entrepriseId: string;
  numero: string;
  dateMouvement: string;
  annee: string;
  sequence: number;
  articleId: string;
  articleRef: string;
  articleDesignation: string;
  type: TypeMouvementStock;
  quantite: number;
  stockAvant: number;
  stockApres: number;
  prixVenteUnitaire: number;
  montantVente: number;
  tiersId: string;
  tiersNom: string;
  reference: string;
  motif: string;
  creeParUid: string;
  creeParNom: string;
  createdAt?: Timestamp;
  /** Workflow de validation à deux niveaux (optionnel pour compatibilité avec les anciens mouvements = Validé). */
  statut?: StatutMouvementStock;
  effetStockApplique?: boolean;
  motifDecision?: string;
  valideParUid?: string;
  valideParNom?: string;
  dateDecision?: string;
  ecritureCaisseId?: string;
  mouvementOrigineId?: string;
  estContrepassation?: boolean;
  /** Champs fusionnés côté client uniquement pour les rôles autorisés à lire la valorisation. */
  prixAchatUnitaire?: number;
  coutMoyenApres?: number;
  montantCout?: number;
  marge?: number;
  valorise?: boolean;
}

export interface MouvementStockValorisation {
  mouvementId: string;
  entrepriseId: string;
  articleId: string;
  type: TypeMouvementStock;
  prixAchatUnitaire: number;
  coutMoyenApres: number;
  montantCout: number;
  marge: number;
  valideParUid: string;
  valideParNom: string;
  updatedAt?: Timestamp;
}

export interface InventaireEcart {
  id: string;
  entrepriseId: string;
  lotId: string;
  dateComptage: string;
  articleId: string;
  articleRef: string;
  articleDesignation: string;
  unite: string;
  stockTheorique: number;
  stockPhysique: number;
  ecart: number;
  statut: StatutEcartInventaire;
  motifComptage: string;
  saisiParUid: string;
  saisiParNom: string;
  motifDecision: string;
  valideParUid: string;
  valideParNom: string;
  dateDecision: string;
  mouvementId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

/**
 * Demande de changement de prix d'achat / CMUP (donnée sensible, interdite au Magasinier).
 * N'a aucun effet sur la valeur du stock tant qu'elle n'est pas validée par un autre comptable/admin.
 */
export interface DemandePrixAchat {
  id: string;
  entrepriseId: string;
  articleId: string;
  articleRef: string;
  articleDesignation: string;
  ancienPrixAchat: number;
  nouveauPrixAchat: number;
  ancienCmup: number;
  nouveauCmup: number;
  motif: string;
  statut: StatutMouvementStock;
  creeParUid: string;
  creeParNom: string;
  motifDecision: string;
  valideParUid: string;
  valideParNom: string;
  dateDecision: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ParametresStock {
  entrepriseId: string;
  delaiAlerteJours: number;
  modifieParUid: string;
  modifieParNom: string;
  updatedAt?: Timestamp;
}

