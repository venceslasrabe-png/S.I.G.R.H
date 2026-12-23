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
 * Palette BaraPro — Harmonisée avec le logo officiel (#ffffff + #e8590c) :
 *
 * - Barre latérale & Titres : Anthracite profond (#111827 / dark #090d16)
 * - Marque, Actions principales, KPIs & Actif : Orange BaraPro (#e8590c / #c94705)
 * - Positif / Validé / CDD / Entrée : Vert Forêt (#4f7d2b / emerald-700)
 * - Attention / En attente / Retard / Stage : Ambre (amber-700 / amber-400)
 * - Information / Sortie Guérite / Congé : Bleu Ciel (sky-700)
 * - Critique / Sortie caisse / Absent / Refusé / Suppression : Rouge (red-600)
 */

export const BRAND_COLORS = {
  sidebarBg: 'bg-[#111827] dark:bg-[#090d16] text-slate-100',
  sidebarActiveNav: 'bg-[#e8590c] text-white font-semibold shadow-xs',
  sidebarInactiveNav:
    'text-slate-300 hover:bg-white/10 hover:text-white',
  canvasBg: 'bg-[#f6f7f9] dark:bg-slate-950',
  logoBg: 'bg-[#e8590c] dark:bg-[#e8590c] text-white',
  primaryBtn:
    'bg-[#e8590c] hover:bg-[#cf4d07] dark:bg-[#e8590c] dark:hover:bg-[#f0691e] text-white',
  secondaryOutlineBtn:
    'border border-[#e8590c] dark:border-[#ff7a33] text-[#c94705] dark:text-[#ff9254] hover:bg-orange-50 dark:hover:bg-orange-950/40',
  activeNav:
    'bg-orange-50 dark:bg-orange-950/50 text-[#c94705] dark:text-[#ff9254]',
  activeMobileNav: 'text-[#e8590c] dark:text-[#ff8547]',
  activeTabBorder:
    'border-[#e8590c] dark:border-[#ff7a33] text-[#c94705] dark:text-[#ff9254]',
  inputFocus:
    'focus:outline-none focus:ring-2 focus:ring-[#e8590c] dark:focus:ring-[#ff7a33]',
  checkboxAccent: 'accent-[#e8590c] dark:accent-[#ff7a33]',
  cardHover: 'hover:border-[#e8590c] dark:hover:border-[#ff7a33]',
  eyebrowText: 'text-[#c94705] dark:text-[#ff9254]',
  kpiValueText: 'text-[#c94705] dark:text-[#ff9254]',
  readOnlyBanner:
    'bg-orange-50/80 dark:bg-orange-950/35 border-b border-orange-200/80 dark:border-orange-900/50 text-[#111827] dark:text-orange-100',
};

export const ROLE_COLOR_CLASSES: Record<UserRole, string> = {
  admin: 'text-[#c94705] dark:text-[#ff9254]',
  comptable: 'text-[#4f7d2b] dark:text-emerald-400',
  caissier: 'text-orange-700 dark:text-orange-400',
  aide_comptable: 'text-amber-700 dark:text-amber-400',
  auditeur: 'text-indigo-700 dark:text-indigo-400',
  lecteur: 'text-slate-600 dark:text-slate-300',
  rh: 'text-sky-700 dark:text-sky-400',
  dg: 'text-violet-700 dark:text-violet-400',
  dt: 'text-teal-700 dark:text-teal-400',
  magasinier: 'text-cyan-700 dark:text-cyan-400',
  guerite: 'text-amber-800 dark:text-amber-400',
};

export const STATUT_SALARIE_COLOR: Record<StatutSalarie, string> = {
  Actif: 'text-[#4f7d2b] dark:text-emerald-400',
  'En congé': 'text-amber-700 dark:text-amber-400',
  Suspendu: 'text-amber-800 dark:text-amber-300',
  Sorti: 'text-red-600 dark:text-red-400',
};

export const STATUT_PRESENCE_COLOR: Record<StatutPresence, string> = {
  Présent: 'text-[#4f7d2b] dark:text-emerald-400',
  Retard: 'text-amber-700 dark:text-amber-400',
  Absent: 'text-red-600 dark:text-red-400',
  Congé: 'text-sky-700 dark:text-sky-400',
  Mission: 'text-[#c94705] dark:text-[#ff9254]',
};

export const STATUT_CONGE_COLOR: Record<StatutConge, string> = {
  Approuvé: 'text-[#4f7d2b] dark:text-emerald-400',
  'En attente': 'text-amber-700 dark:text-amber-400',
  Refusé: 'text-red-600 dark:text-red-400',
};

export const STATUT_FORMATION_COLOR: Record<StatutFormation, string> = {
  Planifiée: 'text-sky-700 dark:text-sky-400',
  'En cours': 'text-[#c94705] dark:text-[#ff9254]',
  Terminée: 'text-[#4f7d2b] dark:text-emerald-400',
  Annulée: 'text-red-600 dark:text-red-400',
};

export function getEvaluationScoreColor(moyenne: number): string {
  if (moyenne >= 4) return 'text-[#4f7d2b] dark:text-emerald-400';
  if (moyenne >= 3) return 'text-[#c94705] dark:text-[#ff9254]';
  if (moyenne >= 2) return 'text-amber-700 dark:text-amber-400';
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
    columnTop: 'border-t-2 border-t-[#e8590c] dark:border-t-[#ff7a33]',
    headerText: 'text-[#111827] dark:text-orange-200',
    countText: 'text-[#c94705] dark:text-[#ff9254]',
    jobText: 'text-[#c94705] dark:text-[#ff9254]',
  },
  Offre: {
    columnTop: 'border-t-2 border-t-amber-600 dark:border-t-amber-400',
    headerText: 'text-amber-900 dark:text-amber-300',
    countText: 'text-amber-700 dark:text-amber-400',
    jobText: 'text-amber-700 dark:text-amber-400',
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
    activeBtn: 'bg-[#e8590c] text-white border-[#e8590c] dark:bg-[#e8590c] dark:border-[#e8590c]',
    labelText: 'text-[#c94705] dark:text-[#ff9254]',
  },
  'Prestataire/Livreur': {
    activeBtn: 'bg-amber-700 text-white border-amber-700 dark:bg-amber-600 dark:border-amber-600',
    labelText: 'text-amber-700 dark:text-amber-400',
  },
  Véhicule: {
    activeBtn: 'bg-sky-700 text-white border-sky-700 dark:bg-sky-600 dark:border-sky-600',
    labelText: 'text-sky-700 dark:text-sky-400',
  },
};

export const TIERS_TYPE_COLOR: Record<TypeTiers, string> = {
  Client: 'text-[#4f7d2b] dark:text-emerald-400',
  Fournisseur: 'text-[#c94705] dark:text-[#ff9254]',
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
  'Mobile Money': 'text-[#c94705] dark:text-[#ff9254]',
  Virement: 'text-slate-700 dark:text-slate-300',
  Chèque: 'text-sky-700 dark:text-sky-400',
};

export const AUDIT_ACTION_COLOR: Record<AuditAction, string> = {
  CREATION: 'text-[#4f7d2b] dark:text-emerald-400',
  ACTIVATION: 'text-[#4f7d2b] dark:text-emerald-400',
  MODIFICATION: 'text-[#c94705] dark:text-[#ff9254]',
  CORRECTION: 'text-amber-700 dark:text-amber-400',
  SUPPRESSION: 'text-red-600 dark:text-red-400',
  DESACTIVATION: 'text-red-600 dark:text-red-400',
};
