import {
  AuditAction,
  CategoriePassage,
  EtapeRecrutement,
  ModePaiement,
  StatutConge,
  StatutFormation,
  StatutPresence,
  StatutSalarie,
  TypeEcriture,
  TypeTiers,
  UserRole,
} from '../types';

/**
 * Palette S.I.G.R.H — Alignée sur les codes couleur de référence :
 *
 * - Barre latérale & Titres : Bleu Marine (#1c355e)
 * - Marque, Actions principales, KPIs & Effectifs : Bleu Cobalt (#275195 / #1f4e93)
 * - Positif / Validé / Pipeline / CDD / Entrée : Vert Forêt (#4f7d2b / emerald-700)
 * - Stage / Attention / En attente / Retard / Correction : Terracotta / Ambre (#c2410c / amber-700)
 * - Information / Sortie Guérite / Fournisseur / Congé : Bleu Ciel (sky-700)
 * - Critique / Sortie caisse / Absent / Refusé / Suppression : Rouge (red-600)
 */

export const BRAND_COLORS = {
  sidebarBg: 'bg-[#1c355e] dark:bg-[#0f1f3a] text-slate-100',
  sidebarActiveNav: 'bg-white/15 text-white font-semibold',
  sidebarInactiveNav:
    'text-slate-200/90 hover:bg-white/10 hover:text-white',
  canvasBg: 'bg-[#f4f6fa] dark:bg-slate-950',
  logoBg: 'bg-[#275195] dark:bg-[#3664b0] text-white',
  primaryBtn:
    'bg-[#275195] hover:bg-[#1c3e75] dark:bg-[#3664b0] dark:hover:bg-[#4677c7] text-white',
  secondaryOutlineBtn:
    'border border-[#275195] dark:border-[#5b8ae0] text-[#1f4e93] dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40',
  activeNav:
    'bg-blue-50 dark:bg-blue-950/60 text-[#1f4e93] dark:text-blue-300',
  activeMobileNav: 'text-[#1f4e93] dark:text-blue-400',
  activeTabBorder:
    'border-[#275195] dark:border-blue-400 text-[#1f4e93] dark:text-blue-300',
  inputFocus:
    'focus:outline-none focus:ring-2 focus:ring-[#275195] dark:focus:ring-blue-400',
  checkboxAccent: 'accent-[#275195] dark:accent-blue-500',
  cardHover: 'hover:border-[#275195] dark:hover:border-blue-500',
  eyebrowText: 'text-[#1f4e93] dark:text-blue-300',
  kpiValueText: 'text-[#1f4e93] dark:text-[#7da7f8]',
  readOnlyBanner:
    'bg-blue-50 dark:bg-blue-950/40 border-b border-blue-200 dark:border-blue-900/60 text-[#1c355e] dark:text-blue-200',
};

export const ROLE_COLOR_CLASSES: Record<UserRole, string> = {
  admin: 'text-[#1f4e93] dark:text-blue-300',
  comptable: 'text-[#4f7d2b] dark:text-emerald-400',
  caissier: 'text-orange-700 dark:text-orange-400',
  aide_comptable: 'text-amber-700 dark:text-amber-400',
  auditeur: 'text-indigo-700 dark:text-indigo-400',
  lecteur: 'text-slate-600 dark:text-slate-300',
  rh: 'text-sky-700 dark:text-sky-400',
  dg: 'text-violet-700 dark:text-violet-400',
  dt: 'text-teal-700 dark:text-teal-400',
  magasinier: 'text-cyan-700 dark:text-cyan-400',
  guerite: 'text-[#c2410c] dark:text-orange-400',
};

export const STATUT_SALARIE_COLOR: Record<StatutSalarie, string> = {
  Actif: 'text-[#4f7d2b] dark:text-emerald-400',
  'En congé': 'text-[#c2410c] dark:text-orange-400',
  Suspendu: 'text-amber-700 dark:text-amber-400',
  Sorti: 'text-red-600 dark:text-red-400',
};

export const STATUT_PRESENCE_COLOR: Record<StatutPresence, string> = {
  Présent: 'text-[#4f7d2b] dark:text-emerald-400',
  Retard: 'text-[#c2410c] dark:text-orange-400',
  Absent: 'text-red-600 dark:text-red-400',
  Congé: 'text-sky-700 dark:text-sky-400',
  Mission: 'text-[#1f4e93] dark:text-blue-300',
};

export const STATUT_CONGE_COLOR: Record<StatutConge, string> = {
  Approuvé: 'text-[#4f7d2b] dark:text-emerald-400',
  'En attente': 'text-[#c2410c] dark:text-orange-400',
  Refusé: 'text-red-600 dark:text-red-400',
};

export const STATUT_FORMATION_COLOR: Record<StatutFormation, string> = {
  Planifiée: 'text-sky-700 dark:text-sky-400',
  'En cours': 'text-[#1f4e93] dark:text-blue-300',
  Terminée: 'text-[#4f7d2b] dark:text-emerald-400',
  Annulée: 'text-red-600 dark:text-red-400',
};

export function getEvaluationScoreColor(moyenne: number): string {
  if (moyenne >= 4) return 'text-[#4f7d2b] dark:text-emerald-400';
  if (moyenne >= 3) return 'text-[#1f4e93] dark:text-blue-300';
  if (moyenne >= 2) return 'text-[#c2410c] dark:text-orange-400';
  return 'text-red-600 dark:text-red-400';
}

export const KANBAN_ETAPE_STYLE: Record<
  EtapeRecrutement,
  { columnTop: string; headerText: string; countText: string; jobText: string }
> = {
  Nouveau: {
    columnTop: 'border-t-2 border-t-slate-400 dark:border-t-slate-500',
    headerText: 'text-slate-700 dark:text-slate-200',
    countText: 'text-slate-500 dark:text-slate-400',
    jobText: 'text-slate-600 dark:text-slate-300',
  },
  Présélection: {
    columnTop: 'border-t-2 border-t-sky-600 dark:border-t-sky-400',
    headerText: 'text-sky-800 dark:text-sky-300',
    countText: 'text-sky-700 dark:text-sky-400',
    jobText: 'text-sky-700 dark:text-sky-400',
  },
  Entretien: {
    columnTop: 'border-t-2 border-t-[#275195] dark:border-t-blue-400',
    headerText: 'text-[#1c355e] dark:text-blue-300',
    countText: 'text-[#1f4e93] dark:text-blue-300',
    jobText: 'text-[#1f4e93] dark:text-blue-300',
  },
  Offre: {
    columnTop: 'border-t-2 border-t-[#c2410c] dark:border-t-orange-400',
    headerText: 'text-[#9a3412] dark:text-orange-300',
    countText: 'text-[#c2410c] dark:text-orange-400',
    jobText: 'text-[#c2410c] dark:text-orange-400',
  },
  Embauché: {
    columnTop: 'border-t-2 border-t-[#4f7d2b] dark:border-t-emerald-400',
    headerText: 'text-[#3a5e1f] dark:text-emerald-300',
    countText: 'text-[#4f7d2b] dark:text-emerald-400',
    jobText: 'text-[#4f7d2b] dark:text-emerald-400',
  },
  Refusé: {
    columnTop: 'border-t-2 border-t-red-600 dark:border-t-red-400',
    headerText: 'text-red-700 dark:text-red-300',
    countText: 'text-red-600 dark:text-red-400',
    jobText: 'text-red-600 dark:text-red-400',
  },
};

export const GUERITE_CATEGORIE_STYLE: Record<
  CategoriePassage,
  { activeBtn: string; labelText: string }
> = {
  Salarié: {
    activeBtn: 'bg-[#4f7d2b] text-white border-[#4f7d2b] dark:bg-emerald-600 dark:border-emerald-600',
    labelText: 'text-[#4f7d2b] dark:text-emerald-400',
  },
  Visiteur: {
    activeBtn: 'bg-[#275195] text-white border-[#275195] dark:bg-blue-600 dark:border-blue-600',
    labelText: 'text-[#1f4e93] dark:text-blue-300',
  },
  'Prestataire/Livreur': {
    activeBtn: 'bg-[#c2410c] text-white border-[#c2410c] dark:bg-orange-600 dark:border-orange-600',
    labelText: 'text-[#c2410c] dark:text-orange-400',
  },
  Véhicule: {
    activeBtn: 'bg-sky-700 text-white border-sky-700 dark:bg-sky-600 dark:border-sky-600',
    labelText: 'text-sky-700 dark:text-sky-400',
  },
};

export const TIERS_TYPE_COLOR: Record<TypeTiers, string> = {
  Client: 'text-[#4f7d2b] dark:text-emerald-400',
  Fournisseur: 'text-[#1f4e93] dark:text-blue-300',
  'Les deux': 'text-violet-700 dark:text-violet-400',
};

export const STATUT_TIERS_COLOR = {
  Actif: 'text-[#4f7d2b] dark:text-emerald-400',
  Archivé: 'text-slate-500 dark:text-slate-400',
} as const;

export const ECRITURE_TYPE_COLOR: Record<TypeEcriture, string> = {
  Entrée: 'text-[#4f7d2b] dark:text-emerald-400',
  Sortie: 'text-red-600 dark:text-red-400',
};

export const MODE_PAIEMENT_COLOR: Record<ModePaiement, string> = {
  Espèces: 'text-[#4f7d2b] dark:text-emerald-400',
  'Mobile Money': 'text-[#c2410c] dark:text-orange-400',
  Virement: 'text-[#1f4e93] dark:text-blue-300',
  Chèque: 'text-sky-700 dark:text-sky-400',
};

export const AUDIT_ACTION_COLOR: Record<AuditAction, string> = {
  CREATION: 'text-[#4f7d2b] dark:text-emerald-400',
  ACTIVATION: 'text-[#4f7d2b] dark:text-emerald-400',
  MODIFICATION: 'text-[#1f4e93] dark:text-blue-300',
  CORRECTION: 'text-[#c2410c] dark:text-orange-400',
  SUPPRESSION: 'text-red-600 dark:text-red-400',
  DESACTIVATION: 'text-red-600 dark:text-red-400',
};
