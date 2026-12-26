import { normalizeCompteNumero, resolveTresorerieMapping } from './syscohadaPlanComptable';
import {
  EcritureComptable,
  EcriturePartieDouble,
  formatFCFA,
  LigneEcriturePartieDouble,
  ModePaiement,
} from '../types';

export const TREASURY_ACCOUNT_PREFIXES = ['521', '531', '552', '571', '585'] as const;

export function isTreasuryAccount(compteNumero: string): boolean {
  const num = (compteNumero || '').trim();
  return TREASURY_ACCOUNT_PREFIXES.some((prefix) => num.startsWith(prefix));
}

export function getTreasuryAccountLabel(compteNumero: string): string {
  const num = (compteNumero || '').trim();
  if (num.startsWith('571')) return 'Caisse (Espèces)';
  if (num.startsWith('552')) return 'Monnaie électronique (552)';
  if (num.startsWith('585')) return 'Virements de fonds (585)';
  if (num.startsWith('531')) return 'Chèques postaux (531)';
  if (num.startsWith('521')) return 'Banques locales (Virement / Chèque)';
  return `Trésorerie ${num}`;
}

export function formatInsufficientBalanceError(disponible: number): string {
  return `Solde insuffisant : disponible ${formatFCFA(Math.round(disponible))}`;
}

export interface CaisseTresorerieSummary {
  soldeGlobal: number;
  parMode: Record<ModePaiement, number>;
  parCompte: Record<string, number>;
  negativeModes: Array<{ mode: ModePaiement; solde: number; compteNumero: string }>;
  negativeComptes: Array<{ compteNumero: string; label: string; solde: number }>;
}

export function computeSoldesTresorerieFromCaisse(
  ecritures: EcritureComptable[],
  excludeEcritureId?: string
): CaisseTresorerieSummary {
  let soldeGlobal = 0;
  const parMode: Record<ModePaiement, number> = {
    Espèces: 0,
    'Mobile Money': 0,
    Virement: 0,
    Chèque: 0,
  };
  const parCompte: Record<string, number> = {
    '571': 0,
    '552': 0,
    '585': 0,
    '531': 0,
    '521': 0,
  };

  for (const e of ecritures) {
    if (excludeEcritureId && e.id === excludeEcritureId) continue;
    const montant = Math.round(Number(e.montant) || 0);
    const signed = e.type === 'Entrée' ? montant : -montant;
    soldeGlobal += signed;
    parMode[e.modePaiement] = (parMode[e.modePaiement] || 0) + signed;
    const mapping = resolveTresorerieMapping(e.modePaiement);
    parCompte[mapping.compteNumero] = (parCompte[mapping.compteNumero] || 0) + signed;
  }

  const allModes: ModePaiement[] = ['Espèces', 'Mobile Money', 'Virement', 'Chèque'];
  const negativeModes = allModes
    .filter((m) => parMode[m] < 0)
    .map((m) => ({
      mode: m,
      solde: parMode[m],
      compteNumero: resolveTresorerieMapping(m).compteNumero,
    }));

  const negativeComptes = Object.entries(parCompte)
    .filter(([, solde]) => solde < 0)
    .map(([compteNumero, solde]) => ({
      compteNumero,
      label: getTreasuryAccountLabel(compteNumero),
      solde,
    }));

  return {
    soldeGlobal,
    parMode,
    parCompte,
    negativeModes,
    negativeComptes,
  };
}

export function getDisponibleForMode(
  ecritures: EcritureComptable[],
  mode: ModePaiement,
  excludeEcritureId?: string
): { compteNumero: string; compteIntitule: string; disponible: number; soldeMode: number } {
  const mapping = resolveTresorerieMapping(mode);
  const summary = computeSoldesTresorerieFromCaisse(ecritures, excludeEcritureId);
  const soldeCompte = summary.parCompte[mapping.compteNumero] ?? 0;
  const soldeMode = summary.parMode[mode] ?? 0;
  return {
    compteNumero: mapping.compteNumero,
    compteIntitule: mapping.compteIntitule,
    disponible: soldeCompte,
    soldeMode,
  };
}

export function computeSoldesTresorerieFromPartieDouble(
  ecritures: EcriturePartieDouble[],
  excludeIds: string[] = []
): Map<string, { compteNumero: string; label: string; solde: number; mouvements: number }> {
  const excluded = new Set(excludeIds.filter(Boolean));
  const map = new Map<string, { compteNumero: string; label: string; solde: number; mouvements: number }>();

  for (const e of ecritures) {
    if (e.statut !== 'Validée') continue;
    if (excluded.has(e.id)) continue;
    for (const l of e.lignes || []) {
      const num = normalizeCompteNumero(l.compteNumero || '');
      if (!isTreasuryAccount(num)) continue;
      const debit = Math.round(Number(l.debit) || 0);
      const credit = Math.round(Number(l.credit) || 0);
      const cur = map.get(num) || {
        compteNumero: num,
        label: l.compteIntitule || getTreasuryAccountLabel(num),
        solde: 0,
        mouvements: 0,
      };
      cur.solde += debit - credit;
      cur.mouvements += 1;
      map.set(num, cur);
    }
  }

  return map;
}

export function computeTreasuryDeltaByAccount(
  lignes: LigneEcriturePartieDouble[]
): Map<string, number> {
  const deltas = new Map<string, number>();
  for (const l of lignes || []) {
    const num = normalizeCompteNumero(l.compteNumero || '');
    if (!isTreasuryAccount(num)) continue;
    const debit = Math.round(Number(l.debit) || 0);
    const credit = Math.round(Number(l.credit) || 0);
    deltas.set(num, (deltas.get(num) || 0) + (debit - credit));
  }
  return deltas;
}

/**
 * Contrôle bloquant avant enregistrement/modification d'une opération de caisse ou paiement.
 * Vérifie à la fois le journal de caisse (par compte de trésorerie) et le grand livre SYSCOHADA
 * si ce compte y possède déjà des mouvements validés.
 */
export function assertSufficientTreasuryForCaisseSave(params: {
  ecrituresCaisse: EcritureComptable[];
  ecrituresPartieDouble: EcriturePartieDouble[];
  previousEcriture?: EcritureComptable | null;
  previousAutoComptaId?: string;
  newType: 'Entrée' | 'Sortie';
  newMode: ModePaiement;
  newMontant: number;
}): void {
  const {
    ecrituresCaisse,
    ecrituresPartieDouble,
    previousEcriture,
    previousAutoComptaId,
    newType,
    newMode,
    newMontant,
  } = params;

  const montant = Math.round(Number(newMontant) || 0);
  const newDelta = newType === 'Entrée' ? montant : -montant;
  const newMapping = resolveTresorerieMapping(newMode);
  const newCompte = newMapping.compteNumero;

  const currentCaisse = computeSoldesTresorerieFromCaisse(ecrituresCaisse);
  const baseCaisse = computeSoldesTresorerieFromCaisse(ecrituresCaisse, previousEcriture?.id);

  const currentGL = computeSoldesTresorerieFromPartieDouble(ecrituresPartieDouble);
  const baseGL = computeSoldesTresorerieFromPartieDouble(
    ecrituresPartieDouble,
    previousAutoComptaId ? [previousAutoComptaId] : []
  );

  const affectedComptes = new Set<string>([newCompte]);
  if (previousEcriture) {
    affectedComptes.add(resolveTresorerieMapping(previousEcriture.modePaiement).compteNumero);
  }

  for (const compte of affectedComptes) {
    const appliedDelta = compte === newCompte ? newDelta : 0;

    // 1. Contrôle sur le journal de caisse / paiements
    const curCaisseSolde = currentCaisse.parCompte[compte] ?? 0;
    const baseCaisseSolde = baseCaisse.parCompte[compte] ?? 0;
    const nextCaisseSolde = baseCaisseSolde + appliedDelta;

    const caisseWorsenedOverdraft = nextCaisseSolde < 0 && nextCaisseSolde < curCaisseSolde;
    if (caisseWorsenedOverdraft) {
      // Détermine le disponible réel avant l'opération pour l'afficher dans le message
      const glInfo = baseGL.get(compte);
      const glBaseSolde = glInfo && glInfo.mouvements > 0 ? glInfo.solde : baseCaisseSolde;
      const disponible = Math.min(baseCaisseSolde, glBaseSolde);
      throw new Error(formatInsufficientBalanceError(disponible));
    }

    // 2. Contrôle complémentaire sur le grand livre SYSCOHADA (si compte mouvementé en partie double)
    const glCurInfo = currentGL.get(compte);
    const glBaseInfo = baseGL.get(compte);
    if ((glCurInfo && glCurInfo.mouvements > 0) || (glBaseInfo && glBaseInfo.mouvements > 0)) {
      const curGlSolde = glCurInfo?.solde ?? 0;
      const baseGlSolde = glBaseInfo?.solde ?? 0;
      const nextGlSolde = baseGlSolde + appliedDelta;
      if (nextGlSolde < 0 && nextGlSolde < curGlSolde) {
        const disponible = Math.min(baseCaisseSolde, baseGlSolde);
        throw new Error(formatInsufficientBalanceError(disponible));
      }
    }
  }
}

/**
 * Contrôle bloquant avant suppression d'une entrée de caisse (qui réduirait le solde).
 */
export function assertSufficientTreasuryForCaisseDelete(params: {
  ecrituresCaisse: EcritureComptable[];
  ecrituresPartieDouble: EcriturePartieDouble[];
  ecriture: EcritureComptable;
}): void {
  const { ecrituresCaisse, ecrituresPartieDouble, ecriture } = params;
  // Supprimer une sortie augmente le solde : toujours autorisé
  if (ecriture.type !== 'Entrée') return;

  const montant = Math.round(Number(ecriture.montant) || 0);
  const compte = resolveTresorerieMapping(ecriture.modePaiement).compteNumero;

  const currentCaisse = computeSoldesTresorerieFromCaisse(ecrituresCaisse);
  const curCaisseSolde = currentCaisse.parCompte[compte] ?? 0;
  const nextCaisseSolde = curCaisseSolde - montant;

  const currentGL = computeSoldesTresorerieFromPartieDouble(ecrituresPartieDouble);
  const glInfo = currentGL.get(compte);
  const curGlSolde = glInfo && glInfo.mouvements > 0 ? glInfo.solde : curCaisseSolde;
  const nextGlSolde = curGlSolde - montant;

  if (nextCaisseSolde < 0 || nextGlSolde < 0) {
    const disponible = Math.min(curCaisseSolde, curGlSolde);
    throw new Error(formatInsufficientBalanceError(disponible));
  }
}

/**
 * Contrôle bloquant avant un décaissement groupé (ex. comptabilisation de la paie du mois).
 */
export function assertSufficientTreasuryForBatchOutflow(params: {
  ecrituresCaisse: EcritureComptable[];
  ecrituresPartieDouble: EcriturePartieDouble[];
  mode: ModePaiement;
  montantTotal: number;
}): void {
  const { ecrituresCaisse, ecrituresPartieDouble, mode, montantTotal } = params;
  const total = Math.round(Number(montantTotal) || 0);
  if (total <= 0) return;

  const compte = resolveTresorerieMapping(mode).compteNumero;
  const currentCaisse = computeSoldesTresorerieFromCaisse(ecrituresCaisse);
  const caisseSolde = currentCaisse.parCompte[compte] ?? 0;

  const currentGL = computeSoldesTresorerieFromPartieDouble(ecrituresPartieDouble);
  const glInfo = currentGL.get(compte);
  const glSolde = glInfo && glInfo.mouvements > 0 ? glInfo.solde : caisseSolde;

  const disponible = Math.min(caisseSolde, glSolde);
  if (total > disponible || disponible - total < 0) {
    throw new Error(formatInsufficientBalanceError(disponible));
  }
}

/**
 * Contrôle bloquant avant validation d'une écriture en partie double ou d'une extourne.
 * Vérifie que chaque compte de trésorerie (521*, 531*, 571*) débité/crédité
 * dispose d'un solde suffisant.
 */
export function assertSufficientTreasuryForDoubleEntry(params: {
  existingEcritures: EcriturePartieDouble[];
  lignes: LigneEcriturePartieDouble[];
  excludeIds?: string[];
}): void {
  const { existingEcritures, lignes, excludeIds = [] } = params;
  const deltas = computeTreasuryDeltaByAccount(lignes);
  if (deltas.size === 0) return;

  const currentSoldes = computeSoldesTresorerieFromPartieDouble(existingEcritures);
  const baseSoldes =
    excludeIds.length > 0
      ? computeSoldesTresorerieFromPartieDouble(existingEcritures, excludeIds)
      : currentSoldes;

  for (const [compte, delta] of deltas.entries()) {
    if (delta >= 0) continue; // Entrée ou mouvement neutre
    const curSolde = currentSoldes.get(compte)?.solde ?? 0;
    const baseSolde = baseSoldes.get(compte)?.solde ?? 0;
    const nextSolde = baseSolde + delta;
    if (nextSolde < 0 && nextSolde < curSolde) {
      throw new Error(formatInsufficientBalanceError(baseSolde));
    }
  }
}
