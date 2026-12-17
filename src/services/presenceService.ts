import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { Presence, StatutPresence, UtilisateurEntreprise } from '../types';
import { addAuditToBatch } from './auditService';

export async function listPresences(entrepriseId: string): Promise<Presence[]> {
  const path = `entreprises/${entrepriseId}/presences`;
  try {
    const q = query(
      collection(db, 'entreprises', entrepriseId, 'presences'),
      where('entrepriseId', '==', entrepriseId),
      limit(500)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Presence)
      .sort((a, b) => b.dateJour.localeCompare(a.dateJour));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function savePresenceManuelle(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  salarieId: string;
  matricule: string;
  nomComplet: string;
  departement: string;
  dateJour: string;
  statut: StatutPresence;
  heureArrivee: string;
  heureSortie: string;
  retardMinutes: number;
  heuresSup: number;
  observations: string;
  isNew: boolean;
}): Promise<void> {
  const { entrepriseId, actor } = params;
  const id = `${params.dateJour}_${params.salarieId}`;
  const now = serverTimestamp();

  const batch = writeBatch(db);
  const ref = doc(db, 'entreprises', entrepriseId, 'presences', id);

  batch.set(
    ref,
    {
      id,
      entrepriseId,
      salarieId: params.salarieId,
      matricule: params.matricule,
      nomComplet: params.nomComplet,
      departement: params.departement,
      dateJour: params.dateJour,
      mois: params.dateJour.slice(0, 7),
      statut: params.statut,
      heureArrivee: params.heureArrivee.trim(),
      heureSortie: params.heureSortie.trim(),
      retardMinutes: Math.max(0, Number(params.retardMinutes) || 0),
      heuresSup: Math.max(0, Number(params.heuresSup) || 0),
      source: 'manuel',
      observations: params.observations.trim(),
      createdAt: now,
      updatedAt: now,
    },
    { merge: true }
  );

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: params.isNew ? 'CREATION' : 'MODIFICATION',
    module: 'Présences',
    cibleId: id,
    cibleLabel: `${params.matricule} — ${params.nomComplet}`,
    details: `Date ${params.dateJour} · Statut : ${params.statut} · Retards : ${params.retardMinutes} min · H. Sup : ${params.heuresSup} h`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/presences/${id}`);
  }
}

export async function deletePresence(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  presence: Presence;
}): Promise<void> {
  const { entrepriseId, actor, presence } = params;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'entreprises', entrepriseId, 'presences', presence.id));
  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'SUPPRESSION',
    module: 'Présences',
    cibleId: presence.id,
    cibleLabel: `${presence.matricule} — ${presence.nomComplet}`,
    details: `Suppression pointage du ${presence.dateJour}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `entreprises/${entrepriseId}/presences/${presence.id}`);
  }
}
