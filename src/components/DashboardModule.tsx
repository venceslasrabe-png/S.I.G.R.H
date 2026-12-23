import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpen,
  Boxes,
  Briefcase,
  Building2,
  CalendarDays,
  Clock,
  FileSpreadsheet,
  History,
  Settings,
  Shield,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BRAND_COLORS, ROLE_COLOR_CLASSES } from '../lib/colorCodes';
import { listDepartements } from '../services/departementService';
import { listEcritures, listPaies, listTiers } from '../services/financeService';
import { subscribePassagesGuerite } from '../services/gueriteService';
import { listPresences } from '../services/presenceService';
import {
  listCandidatures,
  listConges,
  listEvaluations,
  listFormations,
} from '../services/rhOperationsService';
import { listSalaries } from '../services/salarieService';
import {
  canReadStockValorisation,
  computeStockKpis,
  getEffectiveMouvementStatut,
  listArticlesStock,
  listDemandesPrixAchat,
  listInventairesEcarts,
  listMouvementsStock,
} from '../services/stockService';
import {
  ArticleStock,
  BulletinPaie,
  calculatePaieBreakdown,
  calculateSeniorityYears,
  Candidature,
  Conge,
  DemandePrixAchat,
  Departement,
  EcritureComptable,
  EtapeRecrutement,
  Evaluation,
  Formation,
  getCurrentMonthISO,
  getMonthLabelFR,
  getTodayISO,
  InventaireEcart,
  ModuleId,
  MouvementStock,
  PassageGuerite,
  Presence,
  ROLE_META,
  ROLE_PERMISSIONS,
  SalarieComplet,
  Tiers,
  TypeContrat,
} from '../types';
import {
  CashflowMonthlyChart,
  ContractDatum,
  ContractDonutChart,
  DepartmentBarChart,
  MonthlyCashDatum,
  PipelineDatum,
  RecruitmentPipelineChart,
} from './DashboardCharts';

interface DashboardModuleProps {
  onNavigate: (moduleId: ModuleId) => void;
}

interface KpiCardItem {
  id: string;
  label: string;
  value: React.ReactNode;
  valueClassName?: string;
  subtext?: string;
  targetModule: ModuleId;
}

const SHORT_MONTHS_FR = [
  'janv.',
  'févr.',
  'mars',
  'avr.',
  'mai',
  'juin',
  'juil.',
  'août',
  'sept.',
  'oct.',
  'nov.',
  'déc.',
];

function formatShortMonthFR(moisIso: string): string {
  const [y, m] = moisIso.split('-').map(Number);
  if (!y || !m) return moisIso;
  return `${SHORT_MONTHS_FR[m - 1] || m} ${y}`;
}

function formatFCFAWrapped(amount: number): React.ReactNode {
  const val = typeof amount === 'number' && !Number.isNaN(amount) ? Math.round(amount) : 0;
  const numStr = val.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return (
    <>
      <span className="whitespace-nowrap">{numStr}</span>{' '}
      <span className="whitespace-nowrap">FCFA</span>
    </>
  );
}

const CONTRACT_CHART_META: Record<
  TypeContrat,
  { fillClass: string; swatchClass: string }
> = {
  CDI: {
    fillClass: 'fill-[#e8590c] dark:fill-[#f0691e]',
    swatchClass: 'bg-[#e8590c] dark:bg-[#f0691e]',
  },
  CDD: {
    fillClass: 'fill-[#4f7d2b] dark:fill-emerald-500',
    swatchClass: 'bg-[#4f7d2b] dark:bg-emerald-500',
  },
  Stage: {
    fillClass: 'fill-amber-500 dark:fill-amber-400',
    swatchClass: 'bg-amber-500 dark:bg-amber-400',
  },
  Prestation: {
    fillClass: 'fill-sky-600 dark:fill-sky-400',
    swatchClass: 'bg-sky-600 dark:bg-sky-400',
  },
  Journalier: {
    fillClass: 'fill-violet-600 dark:fill-violet-400',
    swatchClass: 'bg-violet-600 dark:bg-violet-400',
  },
};

const PIPELINE_ETAPES: EtapeRecrutement[] = [
  'Nouveau',
  'Présélection',
  'Entretien',
  'Offre',
  'Embauché',
  'Refusé',
];

export function DashboardModule({ onNavigate }: DashboardModuleProps) {
  const { session } = useAuth();
  const [salaries, setSalaries] = useState<SalarieComplet[]>([]);
  const [departements, setDepartements] = useState<Departement[]>([]);
  const [conges, setConges] = useState<Conge[]>([]);
  const [presences, setPresences] = useState<Presence[]>([]);
  const [formations, setFormations] = useState<Formation[]>([]);
  const [evaluations, setEvaluations] = useState<Evaluation[]>([]);
  const [candidatures, setCandidatures] = useState<Candidature[]>([]);
  const [ecritures, setEcritures] = useState<EcritureComptable[]>([]);
  const [paies, setPaies] = useState<BulletinPaie[]>([]);
  const [tiers, setTiers] = useState<Tiers[]>([]);
  const [passages, setPassages] = useState<PassageGuerite[]>([]);
  const [articlesStock, setArticlesStock] = useState<ArticleStock[]>([]);
  const [mouvementsStock, setMouvementsStock] = useState<MouvementStock[]>([]);
  const [ecartsStock, setEcartsStock] = useState<InventaireEcart[]>([]);
  const [demandesPrixStock, setDemandesPrixStock] = useState<DemandePrixAchat[]>([]);
  const [loading, setLoading] = useState(true);

  const role = session?.utilisateur.role;
  const perms = role ? ROLE_PERMISSIONS[role] : null;
  const canViewSalaryNumbers = Boolean(
    perms && (perms.salaries === 'write' || perms.salaries === 'read')
  );
  const canViewStockVal = role ? canReadStockValorisation(role) : false;

  useEffect(() => {
    if (!session || !perms) {
      setLoading(false);
      return;
    }

    const entId = session.entreprise.id;
    let mounted = true;
    setLoading(true);

    const tasks: Promise<void>[] = [];

    if (perms.salaries !== 'none') {
      tasks.push(
        listSalaries(entId, canViewSalaryNumbers)
          .then((res) => {
            if (mounted) setSalaries(res);
          })
          .catch(() => {})
      );
      tasks.push(
        listDepartements(entId)
          .then((res) => {
            if (mounted) setDepartements(res);
          })
          .catch(() => {})
      );
    }
    if (perms.conges !== 'none') {
      tasks.push(
        listConges(entId)
          .then((res) => {
            if (mounted) setConges(res);
          })
          .catch(() => {})
      );
    }
    if (perms.presences !== 'none') {
      tasks.push(
        listPresences(entId)
          .then((res) => {
            if (mounted) setPresences(res);
          })
          .catch(() => {})
      );
    }
    if (perms.formations_evaluations !== 'none') {
      tasks.push(
        listFormations(entId)
          .then((res) => {
            if (mounted) setFormations(res);
          })
          .catch(() => {})
      );
      tasks.push(
        listEvaluations(entId)
          .then((res) => {
            if (mounted) setEvaluations(res);
          })
          .catch(() => {})
      );
    }
    if (perms.recrutement !== 'none') {
      tasks.push(
        listCandidatures(entId)
          .then((res) => {
            if (mounted) setCandidatures(res);
          })
          .catch(() => {})
      );
    }
    if (perms.caisse !== 'none') {
      tasks.push(
        listEcritures(entId)
          .then((res) => {
            if (mounted) setEcritures(res);
          })
          .catch(() => {})
      );
    }
    if (perms.paie !== 'none') {
      tasks.push(
        listPaies(entId)
          .then((res) => {
            if (mounted) setPaies(res);
          })
          .catch(() => {})
      );
    }
    if (perms.tiers !== 'none') {
      tasks.push(
        listTiers(entId)
          .then((res) => {
            if (mounted) setTiers(res);
          })
          .catch(() => {})
      );
    }
    if (perms.stock !== 'none') {
      tasks.push(
        listArticlesStock(entId, canViewStockVal)
          .then((res) => {
            if (mounted) setArticlesStock(res);
          })
          .catch(() => {})
      );
      tasks.push(
        listMouvementsStock(entId, canViewStockVal)
          .then((res) => {
            if (mounted) setMouvementsStock(res);
          })
          .catch(() => {})
      );
      tasks.push(
        listInventairesEcarts(entId)
          .then((res) => {
            if (mounted) setEcartsStock(res);
          })
          .catch(() => {})
      );
      if (canViewStockVal) {
        tasks.push(
          listDemandesPrixAchat(entId)
            .then((res) => {
              if (mounted) setDemandesPrixStock(res);
            })
            .catch(() => {})
        );
      } else {
        setDemandesPrixStock([]);
      }
    }

    let unsubGuerite: (() => void) | undefined;
    if (perms.guerite !== 'none') {
      unsubGuerite = subscribePassagesGuerite(entId, (list) => {
        if (mounted) setPassages(list);
      });
    }

    Promise.all(tasks).finally(() => {
      if (mounted) setLoading(false);
    });

    return () => {
      mounted = false;
      if (unsubGuerite) unsubGuerite();
    };
  }, [session, perms, canViewSalaryNumbers, canViewStockVal]);

  const moisCourant = getCurrentMonthISO();
  const today = getTodayISO();
  const currentYear = today.slice(0, 4);
  const parametres = session?.entreprise.parametres;

  const metrics = useMemo(() => {
    const activeSalaries = salaries.filter((s) => s.statut !== 'Sorti');
    const actifs = salaries.filter((s) => s.statut === 'Actif').length;
    const enCongeSal = salaries.filter((s) => s.statut === 'En congé').length;
    const cdiCount = salaries.filter((s) => s.typeContrat === 'CDI').length;

    const todayMs = new Date(`${today}T00:00:00`).getTime();
    const expiringContractsCount = activeSalaries.filter((s) => {
      if (!s.dateFinContrat) return false;
      const finMs = new Date(`${s.dateFinContrat}T00:00:00`).getTime();
      if (Number.isNaN(finMs)) return false;
      const daysLeft = Math.ceil((finMs - todayMs) / 86400000);
      return daysLeft <= 30;
    }).length;

    // Ancienneté moyenne (en années, sur les salariés non sortis)
    const nowMs = Date.now();
    const validHireDates = activeSalaries
      .map((s) => new Date(`${s.dateEmbauche}T00:00:00`).getTime())
      .filter((t) => !Number.isNaN(t));
    const ancienneteMoyenne =
      validHireDates.length > 0
        ? validHireDates.reduce(
            (sum, t) => sum + Math.max(0, (nowMs - t) / (1000 * 60 * 60 * 24 * 365.25)),
            0
          ) / validHireDates.length
        : 0;

    // Part de femmes (%)
    const femmesCount = activeSalaries.filter((s) => s.sexe === 'F').length;
    const partFemmesPct =
      activeSalaries.length > 0 ? Math.round((femmesCount / activeSalaries.length) * 100) : 0;

    // Salaire de base moyen & masse brute fixe estimée
    const salariesWithRem = activeSalaries.filter((s) => Boolean(s.remuneration));
    const salaireBaseMoyen =
      canViewSalaryNumbers && salariesWithRem.length > 0
        ? Math.round(
            salariesWithRem.reduce((sum, s) => sum + (s.remuneration?.salaireBase || 0), 0) /
              salariesWithRem.length
          )
        : 0;

    // Paie : bulletins du mois courant, ou dernier mois préparé, ou prévision depuis fiches salariés
    const availablePaieMonths = Array.from(new Set(paies.map((p) => p.mois))).sort().reverse();
    const refPaieMonth = paies.some((p) => p.mois === moisCourant)
      ? moisCourant
      : availablePaieMonths[0] || moisCourant;
    const paiesRef = paies.filter((p) => p.mois === refPaieMonth);
    const hasBulletins = paiesRef.length > 0;

    let masseBrute = 0;
    let coutEmployeur = 0;
    let paieMoisNet = 0;

    if (canViewSalaryNumbers) {
      if (hasBulletins) {
        masseBrute = paiesRef.reduce((s, b) => s + b.salaireBrut, 0);
        coutEmployeur = paiesRef.reduce((s, b) => s + b.coutEmployeur, 0);
        paieMoisNet = paiesRef.reduce((s, b) => s + b.netAPayer, 0);
      } else if (parametres) {
        for (const sal of salariesWithRem) {
          const r = sal.remuneration!;
          const anc = calculateSeniorityYears(sal.dateEmbauche, moisCourant);
          const pctAnc = anc >= 2 ? Math.min(25, anc) : 0;
          const primeAnc = Math.round((r.salaireBase * pctAnc) / 100);
          const calc = calculatePaieBreakdown({
            salaireBase: r.salaireBase,
            indemniteLogement: r.indemniteLogement,
            indemniteTransport: r.indemniteTransport,
            primeFonction: r.primeFonction,
            primeAnciennete: primeAnc,
            heuresSupMontant: 0,
            retenueAbsences: 0,
            autresRetenues: 0,
            parametres,
          });
          masseBrute += calc.salaireBrut;
          coutEmployeur += calc.coutEmployeur;
          paieMoisNet += calc.netAPayer;
        }
      }
    }

    // Congés : en congé aujourd'hui + demandes en attente
    const enCongeIds = new Set<string>();
    conges.forEach((c) => {
      if (c.statut === 'Approuvé' && c.dateDebut <= today && c.dateFin >= today) {
        enCongeIds.add(c.salarieId);
      }
    });
    salaries.forEach((s) => {
      if (s.statut === 'En congé') enCongeIds.add(s.id);
    });
    const enCongeAujourdHui = enCongeIds.size;
    const congesEnAttente = conges.filter((c) => c.statut === 'En attente').length;

    // Formations : budget année courante (hors annulées)
    const formationsAnnee = formations.filter(
      (f) => f.statut !== 'Annulée' && (!f.dateDebut || f.dateDebut.startsWith(currentYear))
    );
    const budgetFormationAnnee = (formationsAnnee.length > 0 ? formationsAnnee : formations.filter((f) => f.statut !== 'Annulée'))
      .reduce((sum, f) => sum + (f.budget || 0), 0);

    // Évaluations : moyenne et année la plus récente
    let evalAverage: number | null = null;
    let evalPeriodLabel = currentYear;
    if (evaluations.length > 0) {
      const yearsFound = evaluations
        .map((e) => /\b(20\d{2})\b/.exec(e.periode || '')?.[1])
        .filter((y): y is string => Boolean(y))
        .sort()
        .reverse();
      const targetYear = yearsFound[0];
      const evalSubset = targetYear
        ? evaluations.filter((e) => (e.periode || '').includes(targetYear))
        : evaluations;
      evalAverage =
        evalSubset.reduce((sum, e) => sum + (e.moyenne || 0), 0) / evalSubset.length;
      evalPeriodLabel = targetYear || evaluations[0].periode || currentYear;
    }

    // Présences & Guérite
    const presMois = presences.filter((p) => p.mois === moisCourant);
    const retardsMois = presMois.filter((p) => p.statut === 'Retard' || p.retardMinutes > 0).length;
    const absencesMois = presMois.filter((p) => p.statut === 'Absent').length;
    const presentsAujourdHui = presences.filter(
      (p) => p.dateJour === today && (p.statut === 'Présent' || p.statut === 'Retard')
    ).length;

    const surSite = passages.filter((p) => p.statut === 'sur_site').length;
    const entreesJour = passages.filter((p) => p.dateJour === today).length;

    // Caisse & Tiers
    const tresorerie = ecritures.reduce(
      (s, e) => s + (e.type === 'Entrée' ? e.montant : -e.montant),
      0
    );
    const entreesMois = ecritures
      .filter((e) => e.mois === moisCourant && e.type === 'Entrée')
      .reduce((s, e) => s + e.montant, 0);
    const sortiesMois = ecritures
      .filter((e) => e.mois === moisCourant && e.type === 'Sortie')
      .reduce((s, e) => s + e.montant, 0);

    const activeTiers = tiers.filter((t) => t.statut !== 'Archivé');
    const clientsCount = activeTiers.filter((t) => t.type === 'Client' || t.type === 'Les deux').length;
    const fournisseursCount = activeTiers.filter((t) => t.type === 'Fournisseur' || t.type === 'Les deux').length;

    // Graphique 1 : Effectif par département
    const deptCounts = new Map<string, number>();
    departements.forEach((d) => {
      if (d.nom) deptCounts.set(d.nom.trim(), 0);
    });
    activeSalaries.forEach((s) => {
      const dept = (s.departement || 'Non affecté').trim();
      deptCounts.set(dept, (deptCounts.get(dept) || 0) + 1);
    });
    const deptData = Array.from(deptCounts.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'fr'));

    // Graphique 2 : Types de contrat
    const contratOrder: TypeContrat[] = ['CDI', 'CDD', 'Stage', 'Prestation', 'Journalier'];
    const contractData: ContractDatum[] = contratOrder.map((type) => ({
      type,
      count: activeSalaries.filter((s) => s.typeContrat === type).length,
      fillClass: CONTRACT_CHART_META[type].fillClass,
      swatchClass: CONTRACT_CHART_META[type].swatchClass,
    }));

    // Graphique 3 : Pipeline de recrutement
    const pipelineData: PipelineDatum[] = PIPELINE_ETAPES.map((stage) => ({
      stage,
      count: candidatures.filter((c) => c.etape === stage).length,
    }));

    // Graphique alternatif Comptable : Flux de caisse sur les 6 derniers mois actifs
    const moisMap = new Map<string, { entrees: number; sorties: number }>();
    ecritures.forEach((e) => {
      const cur = moisMap.get(e.mois) || { entrees: 0, sorties: 0 };
      if (e.type === 'Entrée') cur.entrees += e.montant;
      else cur.sorties += e.montant;
      moisMap.set(e.mois, cur);
    });
    const cashflowMonthly: MonthlyCashDatum[] = Array.from(moisMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-6)
      .map(([m, vals]) => ({
        moisLabel: formatShortMonthFR(m),
        entrees: vals.entrees,
        sorties: vals.sorties,
      }));

    return {
      actifs,
      totalActive: activeSalaries.length,
      enCongeSal,
      cdiCount,
      ancienneteMoyenne,
      partFemmesPct,
      salaireBaseMoyen,
      masseBrute,
      coutEmployeur,
      paieMoisNet,
      hasBulletins,
      refPaieMonth,
      enCongeAujourdHui,
      congesEnAttente,
      budgetFormationAnnee,
      evalAverage,
      evalPeriodLabel,
      retardsMois,
      absencesMois,
      presentsAujourdHui,
      surSite,
      entreesJour,
      tresorerie,
      entreesMois,
      sortiesMois,
      clientsCount,
      fournisseursCount,
      deptData,
      contractData,
      pipelineData,
      cashflowMonthly,
      expiringContractsCount,
    };
  }, [
    salaries,
    departements,
    conges,
    presences,
    passages,
    formations,
    evaluations,
    candidatures,
    ecritures,
    paies,
    tiers,
    canViewSalaryNumbers,
    parametres,
    moisCourant,
    today,
    currentYear,
  ]);

  const currentUid = session?.utilisateur.uid || '';
  const stockStats = useMemo(() => {
    const k = computeStockKpis(articlesStock, mouvementsStock, false);
    const mouvementsSaisis = mouvementsStock.filter(
      (m) => getEffectiveMouvementStatut(m) === 'Saisi'
    ).length;
    const ecartsAttente = ecartsStock.filter((e) => e.statut === 'EN_ATTENTE').length;
    const demandesPrixAttente = canViewStockVal
      ? demandesPrixStock.filter((d) => d.statut === 'Saisi').length
      : 0;
    const totalAValider = mouvementsSaisis + ecartsAttente + demandesPrixAttente;
    const mesRefus =
      mouvementsStock.filter(
        (m) => m.creeParUid === currentUid && getEffectiveMouvementStatut(m) === 'Refusé'
      ).length +
      ecartsStock.filter((e) => e.saisiParUid === currentUid && e.statut === 'REFUSE').length;
    const totalUnites = articlesStock
      .filter((a) => a.actif)
      .reduce((sum, a) => sum + (Number(a.stockActuel) || 0), 0);
    return {
      nbArticles: k.nbArticles,
      nbAlerte: k.nbAlerte,
      nbMouvements: mouvementsStock.length,
      mouvementsSaisis,
      ecartsAttente,
      demandesPrixAttente,
      totalAValider,
      mesRefus,
      totalUnites: Math.round(totalUnites * 1000) / 1000,
    };
  }, [articlesStock, mouvementsStock, ecartsStock, demandesPrixStock, canViewStockVal, currentUid]);

  if (!session || !perms) return null;
  const { entreprise, utilisateur } = session;
  const roleMeta = ROLE_META[utilisateur.role];

  const now = new Date();
  const fullDateFR = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(now);

  const [fH, fM] = entreprise.parametres.heureFermetureSite.split(':').map(Number);
  const fermetureDepassee =
    now.getHours() > (fH || 19) || (now.getHours() === (fH || 19) && now.getMinutes() >= (fM || 0));

  const isComptable = utilisateur.role === 'comptable' || utilisateur.role === 'aide_comptable';
  const isAuditeur = utilisateur.role === 'auditeur';
  const isRH = utilisateur.role === 'rh';
  const isDT = utilisateur.role === 'dt';
  const isMagasinier = utilisateur.role === 'magasinier';

  const dashboardTitle = isMagasinier
    ? 'Tableau de bord Stock'
    : isComptable
      ? 'Tableau de bord financier'
      : isAuditeur
        ? 'Tableau de bord Audit & Révision'
        : isDT
          ? 'Tableau de bord Direction Technique'
          : isRH
            ? 'Tableau de bord RH'
            : 'Tableau de bord RH & Direction';

  // Construction des cartes KPI strictement filtrées par les droits du rôle
  const kpiCards: KpiCardItem[] = [];
  const valBlue = BRAND_COLORS.kpiValueText;

  if (perms.salaries !== 'none') {
    kpiCards.push({
      id: 'effectif',
      label: 'Effectif actif',
      value: loading ? '—' : metrics.actifs,
      valueClassName: valBlue,
      targetModule: 'salaries',
    });
  }

  if (canViewSalaryNumbers && perms.paie !== 'none') {
    kpiCards.push({
      id: 'masse-brute',
      label: `Masse salariale brute (${
        metrics.hasBulletins ? formatShortMonthFR(metrics.refPaieMonth) : 'estim.'
      })`,
      value: loading ? '—' : formatFCFAWrapped(metrics.masseBrute),
      valueClassName: valBlue,
      targetModule: 'paie',
    });
    kpiCards.push({
      id: 'cout-employeur',
      label: 'Coût total employeur',
      value: loading ? '—' : formatFCFAWrapped(metrics.coutEmployeur),
      valueClassName: valBlue,
      targetModule: 'paie',
    });
  }

  if (canViewSalaryNumbers && perms.salaries !== 'none') {
    kpiCards.push({
      id: 'salaire-moyen',
      label: 'Salaire de base moyen',
      value: loading ? '—' : formatFCFAWrapped(metrics.salaireBaseMoyen),
      valueClassName: valBlue,
      targetModule: 'salaries',
    });
  }

  if (perms.salaries !== 'none' && !isComptable) {
    kpiCards.push({
      id: 'anciennete',
      label: 'Ancienneté moyenne',
      value: loading ? '—' : `${metrics.ancienneteMoyenne.toFixed(1)} ans`,
      valueClassName: valBlue,
      targetModule: 'salaries',
    });
    kpiCards.push({
      id: 'part-femmes',
      label: 'Part de femmes',
      value: loading ? '—' : `${metrics.partFemmesPct} %`,
      valueClassName: valBlue,
      targetModule: 'salaries',
    });
  }

  if (perms.conges !== 'none') {
    kpiCards.push({
      id: 'en-conge',
      label: 'En congé aujourd’hui',
      value: loading ? '—' : metrics.enCongeAujourdHui,
      valueClassName: valBlue,
      targetModule: 'conges',
    });
    kpiCards.push({
      id: 'conges-attente',
      label: 'Demandes en attente',
      value: loading ? '—' : metrics.congesEnAttente,
      valueClassName: valBlue,
      targetModule: 'conges',
    });
  }

  if (perms.formations_evaluations !== 'none') {
    kpiCards.push({
      id: 'budget-formation',
      label: `Budget formation ${currentYear}`,
      value: loading ? '—' : formatFCFAWrapped(metrics.budgetFormationAnnee),
      valueClassName: valBlue,
      targetModule: 'formations_evaluations',
    });
    kpiCards.push({
      id: 'note-eval',
      label: 'Note moyenne évaluations',
      value: loading
        ? '—'
        : metrics.evalAverage !== null
          ? `${metrics.evalAverage.toFixed(1)} / 5 (${metrics.evalPeriodLabel})`
          : 'Aucune',
      valueClassName: valBlue,
      targetModule: 'formations_evaluations',
    });
  }

  if (perms.tiers !== 'none') {
    kpiCards.push({
      id: 'tiers',
      label: 'Clients / fournisseurs',
      value: loading ? '—' : `${metrics.clientsCount} / ${metrics.fournisseursCount}`,
      valueClassName: valBlue,
      targetModule: 'tiers',
    });
  }

  if (perms.caisse !== 'none') {
    kpiCards.push({
      id: 'tresorerie',
      label: 'Trésorerie (caisse)',
      value: loading ? '—' : formatFCFAWrapped(metrics.tresorerie),
      valueClassName: valBlue,
      targetModule: 'caisse',
    });
  }

  if (isComptable && perms.caisse !== 'none') {
    kpiCards.push({
      id: 'entrees-mois',
      label: `Entrées (${formatShortMonthFR(moisCourant)})`,
      value: loading ? '—' : formatFCFAWrapped(metrics.entreesMois),
      valueClassName: 'text-[#4f7d2b] dark:text-emerald-400',
      targetModule: 'caisse',
    });
    kpiCards.push({
      id: 'sorties-mois',
      label: `Sorties (${formatShortMonthFR(moisCourant)})`,
      value: loading ? '—' : formatFCFAWrapped(metrics.sortiesMois),
      valueClassName: 'text-red-600 dark:text-red-400',
      targetModule: 'caisse',
    });
  }

  if (isDT || isRH) {
    if (perms.guerite !== 'none') {
      kpiCards.push({
        id: 'guerite-site',
        label: 'Sur site (Guérite)',
        value: metrics.surSite,
        valueClassName: valBlue,
        targetModule: 'guerite',
      });
    }
    if (perms.presences !== 'none') {
      kpiCards.push({
        id: 'retards-mois',
        label: `Retards (${formatShortMonthFR(moisCourant)})`,
        value: metrics.retardsMois,
        valueClassName:
          metrics.retardsMois > 0 ? 'text-amber-700 dark:text-amber-400' : valBlue,
        targetModule: 'presences',
      });
    }
  }

  // Indicateurs de quantités Stock uniquement pour le Magasinier (zéro donnée financière)
  if (isMagasinier) {
    kpiCards.push(
      {
        id: 'stock-articles',
        label: 'Articles actifs',
        value: loading ? '—' : stockStats.nbArticles,
        valueClassName: valBlue,
        targetModule: 'stock',
      },
      {
        id: 'stock-unites',
        label: 'Quantité totale en stock',
        value: loading ? '—' : stockStats.totalUnites.toLocaleString('fr-FR'),
        valueClassName: valBlue,
        targetModule: 'stock',
      },
      {
        id: 'stock-alertes',
        label: 'Stock bas ou rupture',
        value: loading ? '—' : stockStats.nbAlerte,
        valueClassName:
          stockStats.nbAlerte > 0 ? 'text-[#c2410c] dark:text-orange-400' : valBlue,
        targetModule: 'stock',
      },
      {
        id: 'stock-ecarts',
        label: 'En attente de contrôle',
        value: loading ? '—' : stockStats.totalAValider,
        valueClassName:
          stockStats.totalAValider > 0 ? 'text-[#c2410c] dark:text-orange-400' : valBlue,
        targetModule: 'stock',
      },
      {
        id: 'stock-mouvements',
        label: 'Mouvements enregistrés',
        value: loading ? '—' : stockStats.nbMouvements,
        valueClassName: valBlue,
        targetModule: 'stock',
      }
    );
    if (stockStats.mesRefus > 0) {
      kpiCards.push({
        id: 'stock-refus',
        label: 'Saisies refusées',
        value: loading ? '—' : stockStats.mesRefus,
        valueClassName: 'text-red-600 dark:text-red-400',
        targetModule: 'stock',
      });
    }
  } else if (perms.stock !== 'none' && (utilisateur.role === 'admin' || utilisateur.role === 'comptable')) {
    kpiCards.push({
      id: 'stock-ecarts-val',
      label: 'Stock à valider',
      value: loading ? '—' : stockStats.totalAValider,
      valueClassName:
        stockStats.totalAValider > 0 ? 'text-[#c2410c] dark:text-orange-400' : valBlue,
      targetModule: 'stock',
    });
  }

  const quickLinks: {
    id: ModuleId;
    title: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    {
      id: 'salaries',
      title: 'Salariés',
      desc:
        perms.salaries === 'write'
          ? 'Gérer les fiches du personnel.'
          : perms.salaries === 'read_no_salary'
            ? 'Consultation effectifs (sans salaires).'
            : 'Consultation des dossiers salariés.',
      icon: Users,
    },
    {
      id: 'conges',
      title: 'Congés',
      desc: perms.conges === 'write' ? 'Demandes, soldes et approbations.' : 'Consultation des congés.',
      icon: CalendarDays,
    },
    {
      id: 'presences',
      title: 'Présences',
      desc: perms.presences === 'write' ? 'Pointages, retards et heures sup.' : 'Synthèse des présences.',
      icon: Clock,
    },
    {
      id: 'formations_evaluations',
      title: 'Formations & Éval.',
      desc:
        perms.formations_evaluations === 'write'
          ? 'Plan de formation et notations.'
          : 'Consultation formations et évaluations.',
      icon: Award,
    },
    {
      id: 'recrutement',
      title: 'Recrutement',
      desc: perms.recrutement === 'write' ? 'Suivi Kanban des candidatures.' : 'Consultation des candidatures.',
      icon: Briefcase,
    },
    {
      id: 'paie',
      title: 'Paie & Bulletins',
      desc:
        perms.paie === 'accountant'
          ? 'Contrôle et comptabilisation mensuelle.'
          : perms.paie === 'read'
            ? 'Consultation des bulletins FCFA.'
            : 'Préparation des bulletins FCFA.',
      icon: FileSpreadsheet,
    },
    {
      id: 'tiers',
      title: 'Clients & Fournisseurs',
      desc: perms.tiers === 'write' ? 'Fiches tiers et totaux opérations.' : 'Consultation des tiers.',
      icon: Building2,
    },
    {
      id: 'stock',
      title: 'Stock & Inventaire',
      desc: isMagasinier
        ? 'Quantités, alertes de stock, mouvements et comptages.'
        : perms.stock === 'write'
          ? 'Valorisation CMUP, marges et validation des écarts.'
          : 'Consultation du catalogue et des mouvements de stock.',
      icon: Boxes,
    },
    {
      id: 'caisse',
      title: 'Caisse & Trésorerie',
      desc: perms.caisse === 'write' ? 'Journal de caisse, trésorerie et reçus PDF.' : 'Consultation de la trésorerie.',
      icon: Wallet,
    },
    {
      id: 'comptabilite',
      title: 'Comptabilité SYSCOHADA',
      desc:
        perms.comptabilite === 'write'
          ? 'Plan comptable, journaux, exercices & partie double.'
          : perms.comptabilite === 'prepare'
            ? 'Saisie des brouillons en partie double & consultation.'
            : 'Consultation et export du grand journal SYSCOHADA.',
      icon: BookOpen,
    },
    {
      id: 'guerite',
      title: 'Guérite',
      desc:
        perms.guerite === 'correct' || perms.guerite === 'write'
          ? 'Registre des passages et corrections.'
          : 'Consultation des entrées/sorties.',
      icon: Shield,
    },
    {
      id: 'utilisateurs',
      title: 'Utilisateurs & Rôles',
      desc: 'Créer et administrer les accès.',
      icon: UserCheck,
    },
    {
      id: 'audit',
      title: 'Journal d’audit',
      desc: 'Traçabilité immuable des actions.',
      icon: History,
    },
    {
      id: 'parametres',
      title: 'Paramètres',
      desc: 'Horaires, CNSS, IRPP et infos légales.',
      icon: Settings,
    },
  ];

  const visibleLinks = quickLinks.filter((l) => perms[l.id] !== 'none');

  return (
    <div className="space-y-6">
      {/* En-tête épuré façon cockpit */}
      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            {dashboardTitle}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            <span className={`font-semibold ${ROLE_COLOR_CLASSES[utilisateur.role]}`}>
              {roleMeta.label}
            </span>
            {' · '}
            {entreprise.nom}
            {' · '}
            Période : <span className="font-medium text-slate-700 dark:text-slate-200">{getMonthLabelFR(moisCourant)}</span>
          </p>
        </div>
        <p className="text-sm text-slate-500 dark:text-slate-400 shrink-0">
          {fullDateFR}
        </p>
      </div>

      {/* Alerte fermeture site Guérite (pour Admin, RH, DG, DT) */}
      {perms.guerite !== 'none' && metrics.surSite > 0 && fermetureDepassee && (
        <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-5 h-5 shrink-0 text-amber-600" />
            <span>
              <strong>{metrics.surSite} personne(s)</strong> encore enregistrée(s) sur site après l’heure de fermeture ({entreprise.parametres.heureFermetureSite}).
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('guerite')}
            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-amber-700 text-white text-xs font-medium shrink-0 self-start sm:self-auto"
          >
            Voir Guérite
          </button>
        </div>
      )}

      {/* Alerte contrats CDD / Stage à échéance <= 30 jours */}
      {perms.salaries !== 'none' && metrics.expiringContractsCount > 0 && (
        <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-5 h-5 shrink-0 text-amber-600" />
            <span>
              <strong>{metrics.expiringContractsCount} contrat(s)</strong> (CDD / Stage) arrivent à échéance dans moins de 30 jours ou sont expirés.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('salaries')}
            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-amber-700 text-white text-xs font-medium shrink-0 self-start sm:self-auto"
          >
            Voir Salariés
          </button>
        </div>
      )}

      {/* Grille des indicateurs clés (2 rangées × 6 colonnes sur grand écran) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-3.5">
        {kpiCards.map((card) => (
          <button
            key={card.id}
            type="button"
            onClick={() => onNavigate(card.targetModule)}
            className={`min-w-0 text-left min-h-[104px] p-3.5 sm:p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs ${BRAND_COLORS.cardHover} transition-colors flex flex-col justify-between`}
          >
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 leading-snug">
              {card.label}
            </p>
            <p
              className={`text-base sm:text-lg font-bold font-mono tabular-nums tracking-tight mt-2 leading-tight break-words ${
                card.valueClassName || valBlue
              }`}
            >
              {card.value}
            </p>
          </button>
        ))}
      </div>

      {/* Ligne des graphiques analytiques (masquée pour le rôle Magasinier) */}
      {!isMagasinier && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {perms.salaries !== 'none' && (
            <DepartmentBarChart
              data={metrics.deptData}
              onClickChart={() => onNavigate('salaries')}
            />
          )}

          {perms.salaries !== 'none' && (
            <ContractDonutChart
              data={metrics.contractData}
              onClickChart={() => onNavigate('salaries')}
            />
          )}

          {perms.recrutement !== 'none' ? (
            <RecruitmentPipelineChart
              data={metrics.pipelineData}
              onClickChart={() => onNavigate('recrutement')}
            />
          ) : perms.caisse !== 'none' ? (
            <CashflowMonthlyChart
              data={metrics.cashflowMonthly}
              onClickChart={() => onNavigate('caisse')}
            />
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-5 shadow-xs flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Présences &amp; Guérite
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigate('presences')}
                  className="text-xs font-medium text-slate-400 hover:text-[#c94705] dark:hover:text-[#ff9254]"
                >
                  Détails
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3 my-auto">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Présents aujourd’hui</p>
                  <p className="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                    {metrics.presentsAujourdHui}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Sur site (Guérite)</p>
                  <p className="text-xl font-bold font-mono tabular-nums text-sky-700 dark:text-sky-400 mt-1">
                    {metrics.surSite}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Retards ce mois</p>
                  <p className="text-xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
                    {metrics.retardsMois}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Absences ce mois</p>
                  <p className="text-xl font-bold font-mono tabular-nums text-red-600 dark:text-red-400 mt-1">
                    {metrics.absencesMois}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Accès rapides aux modules autorisés */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Accès rapides aux modules
          </h3>
          {perms.guerite !== 'none' && (
            <button
              type="button"
              onClick={() => onNavigate('guerite')}
              className="text-left sm:text-right text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-[#c94705] dark:hover:text-[#ff9254] tabular-nums"
            >
              Guérite : <strong className="text-sky-700 dark:text-sky-400">{metrics.surSite} sur site</strong> · {metrics.entreesJour} passage(s) aujourd’hui
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {visibleLinks.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`text-left p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs ${BRAND_COLORS.cardHover} transition-colors space-y-1.5`}
              >
                <div className={`flex items-center justify-between ${BRAND_COLORS.eyebrowText}`}>
                  <Icon className="w-4 h-4" />
                  <ArrowRight className="w-4 h-4" />
                </div>
                <p className="font-semibold text-sm text-slate-900 dark:text-white">{item.title}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">{item.desc}</p>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
