import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
  WriteBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { UtilisateurEntreprise } from '../types';
import { addAuditToBatch } from './auditService';

export const RESET_CONFIRM_WORD = 'REINITIALISER';

/**
 * La réinitialisation des données de test est strictement désactivée
 * dans un build de production (`vite build` -> import.meta.env.PROD === true).
 */
export function isProductionEnvironment(): boolean {
  return import.meta.env.PROD === true;
}

export interface ResetTestDataReport {
  ecrituresSupprimees: number;
  ecrituresComptaSupprimees: number;
  facturesTiersSupprimees: number;
  documentsCommerciauxSupprimes: number;
  compteursSupprimes: number;
  relancesSupprimees: number;
  tiersSupprimes: number;
  comptesTiersSupprimes: number;
  paiesReinitialisees: number;
}

async function commitOpsChunked(ops: Array<(batch: WriteBatch) => void>, path: string): Promise<void> {
  const CHUNK_SIZE = 150;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((fn) => fn(batch));
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }
}

export async function resetTestDataForEntreprise(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  confirmText: string;
}): Promise<ResetTestDataReport> {
  const { entrepriseId, actor, confirmText } = params;

  if (actor.role !== 'admin') {
    throw new Error('Action réservée exclusivement à l’Administrateur.');
  }

  if (isProductionEnvironment()) {
    throw new Error('La réinitialisation des données de test est désactivée en production.');
  }

  if (confirmText.trim().toUpperCase() !== RESET_CONFIRM_WORD) {
    throw new Error(`Veuillez saisir exactement « ${RESET_CONFIRM_WORD} » pour confirmer.`);
  }

  const colNames = [
    'ecritures',
    'ecritures_comptables',
    'factures_tiers',
    'documents_commerciaux',
    'compteurs_compta',
    'relances_clients',
    'tiers',
    'comptes_comptables',
    'paies',
  ] as const;

  const snaps = await Promise.all(
    colNames.map((name) =>
      getDocs(
        query(
          collection(db, 'entreprises', entrepriseId, name),
          where('entrepriseId', '==', entrepriseId),
          limit(1000)
        )
      )
    )
  );

  const [
    ecrituresSnap,
    ecrituresComptaSnap,
    facturesTiersSnap,
    docsCommerciauxSnap,
    compteursSnap,
    relancesSnap,
    tiersSnap,
    comptesSnap,
    paiesSnap,
  ] = snaps;

  const deleteOps: Array<(batch: WriteBatch) => void> = [];

  for (const d of ecrituresSnap.docs) {
    deleteOps.push((batch) => batch.delete(d.ref));
  }
  for (const d of ecrituresComptaSnap.docs) {
    deleteOps.push((batch) => batch.delete(d.ref));
  }
  for (const d of facturesTiersSnap.docs) {
    deleteOps.push((batch) => batch.delete(d.ref));
  }
  for (const d of docsCommerciauxSnap.docs) {
    deleteOps.push((batch) => batch.delete(d.ref));
  }
  for (const d of compteursSnap.docs) {
    deleteOps.push((batch) => batch.delete(d.ref));
  }
  for (const d of relancesSnap.docs) {
    deleteOps.push((batch) => batch.delete(d.ref));
  }
  for (const d of tiersSnap.docs) {
    deleteOps.push((batch) => batch.delete(d.ref));
  }

  // Supprime uniquement les comptes auxiliaires tiers créés automatiquement (conserve le plan SYSCOHADA système)
  const comptesTiersDocs = comptesSnap.docs.filter((d) => {
    const data = d.data() as { tiersId?: string; estSysteme?: boolean };
    return Boolean(data.tiersId) && !data.estSysteme;
  });
  for (const d of comptesTiersDocs) {
    deleteOps.push((batch) => batch.delete(d.ref));
  }

  // Décomptabilise les bulletins de paie pour repartir d'une trésorerie propre sans perdre les salariés
  const now = serverTimestamp();
  const paiesToReset = paiesSnap.docs.filter((d) => {
    const data = d.data() as { comptabilise?: boolean; ecritureId?: string };
    return Boolean(data.comptabilise) || Boolean(data.ecritureId);
  });
  for (const d of paiesToReset) {
    deleteOps.push((batch) =>
      batch.update(d.ref, {
        comptabilise: false,
        ecritureId: '',
        dateComptabilisation: '',
        updatedAt: now,
      })
    );
  }

  const report: ResetTestDataReport = {
    ecrituresSupprimees: ecrituresSnap.size,
    ecrituresComptaSupprimees: ecrituresComptaSnap.size,
    facturesTiersSupprimees: facturesTiersSnap.size,
    documentsCommerciauxSupprimes: docsCommerciauxSnap.size,
    compteursSupprimes: compteursSnap.size,
    relancesSupprimees: relancesSnap.size,
    tiersSupprimes: tiersSnap.size,
    comptesTiersSupprimes: comptesTiersDocs.length,
    paiesReinitialisees: paiesToReset.length,
  };

  // Enregistrement immuable dans le journal d'audit
  deleteOps.push((batch) => {
    addAuditToBatch(batch, {
      entrepriseId,
      acteurUid: actor.uid,
      acteurNom: actor.nom,
      acteurRole: actor.role,
      action: 'SUPPRESSION',
      module: 'Administration',
      cibleId: entrepriseId,
      cibleLabel: 'Réinitialisation des données de test',
      details: [
        `Caisse: ${report.ecrituresSupprimees}`,
        `Partie double: ${report.ecrituresComptaSupprimees}`,
        `Factures tiers: ${report.facturesTiersSupprimees}`,
        `Docs commerciaux: ${report.documentsCommerciauxSupprimes}`,
        `Tiers: ${report.tiersSupprimes}`,
        `Paies décomptabilisées: ${report.paiesReinitialisees}`,
      ].join(' · '),
    });
  });

  // Toujours créer une entrée audit même si aucune donnée n'était présente
  if (deleteOps.length === 1) {
    const batch = writeBatch(db);
    deleteOps[0](batch);
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/audit`);
    }
    return report;
  }

  // S'assure que les opérations de suppression sont exécutées par lots
  const batchOnlyAudit = deleteOps.pop()!;
  await commitOpsChunked(deleteOps, `entreprises/${entrepriseId}`);
  const auditBatch = writeBatch(db);
  batchOnlyAudit(auditBatch);
  try {
    await auditBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/audit`);
  }

  return report;
}
