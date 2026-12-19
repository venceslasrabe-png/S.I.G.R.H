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
import { validateMontantFCFA } from '../lib/fcfa';
import {
  Candidature,
  Conge,
  CriteresEvaluation,
  EtapeRecrutement,
  Evaluation,
  Formation,
  StatutConge,
  StatutFormation,
  TypeConge,
  UtilisateurEntreprise,
} from '../types';
import { addAuditToBatch, generateSafeId } from './auditService';

// -----------------------------------------------------------------------------
// Congés
// -----------------------------------------------------------------------------
export async function listConges(entrepriseId: string): Promise<Conge[]> {
  const path = `entreprises/${entrepriseId}/conges`;
  try {
    const q = query(
      collection(db, 'entreprises', entrepriseId, 'conges'),
      where('entrepriseId', '==', entrepriseId),
      limit(300)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Conge)
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createConge(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  salarieId: string;
  matricule: string;
  nomComplet: string;
  departement: string;
  type: TypeConge;
  dateDebut: string;
  dateFin: string;
  joursOuvres: number;
  motif: string;
}): Promise<void> {
  const { entrepriseId, actor } = params;
  const id = generateSafeId('cng');
  const now = serverTimestamp();

  const batch = writeBatch(db);
  batch.set(doc(db, 'entreprises', entrepriseId, 'conges', id), {
    id,
    entrepriseId,
    salarieId: params.salarieId,
    matricule: params.matricule,
    nomComplet: params.nomComplet,
    departement: params.departement,
    type: params.type,
    dateDebut: params.dateDebut,
    dateFin: params.dateFin,
    joursOuvres: params.joursOuvres,
    motif: params.motif.trim(),
    statut: 'En attente' as StatutConge,
    decideurNom: '',
    commentaireDecision: '',
    createdAt: now,
    updatedAt: now,
  });

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'CREATION',
    module: 'Congés',
    cibleId: id,
    cibleLabel: `${params.nomComplet} (${params.type})`,
    details: `Du ${params.dateDebut} au ${params.dateFin} (${params.joursOuvres} j ouvrés)`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `entreprises/${entrepriseId}/conges/${id}`);
  }
}

export async function decideConge(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  conge: Conge;
  statut: 'Approuvé' | 'Refusé';
  commentaireDecision?: string;
}): Promise<void> {
  const { entrepriseId, actor, conge, statut } = params;
  const batch = writeBatch(db);
  batch.update(doc(db, 'entreprises', entrepriseId, 'conges', conge.id), {
    statut,
    decideurNom: actor.nom,
    commentaireDecision: (params.commentaireDecision || '').trim(),
    updatedAt: serverTimestamp(),
  });

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'MODIFICATION',
    module: 'Congés',
    cibleId: conge.id,
    cibleLabel: `${conge.nomComplet} (${conge.type})`,
    details: `Décision : ${statut} (${conge.joursOuvres} j)`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `entreprises/${entrepriseId}/conges/${conge.id}`);
  }
}

export async function deleteConge(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  conge: Conge;
}): Promise<void> {
  const { entrepriseId, actor, conge } = params;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'entreprises', entrepriseId, 'conges', conge.id));
  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'SUPPRESSION',
    module: 'Congés',
    cibleId: conge.id,
    cibleLabel: `${conge.nomComplet} (${conge.type})`,
    details: `Suppression demande du ${conge.dateDebut}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `entreprises/${entrepriseId}/conges/${conge.id}`);
  }
}

// -----------------------------------------------------------------------------
// Formations
// -----------------------------------------------------------------------------
export async function listFormations(entrepriseId: string): Promise<Formation[]> {
  const path = `entreprises/${entrepriseId}/formations`;
  try {
    const q = query(
      collection(db, 'entreprises', entrepriseId, 'formations'),
      where('entrepriseId', '==', entrepriseId),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Formation)
      .sort((a, b) => b.dateDebut.localeCompare(a.dateDebut));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveFormation(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  id?: string;
  titre: string;
  organisme: string;
  formateur: string;
  dateDebut: string;
  dateFin: string;
  budget: number;
  participantsIds: string[];
  participantsNoms: string[];
  statut: StatutFormation;
  observations: string;
}): Promise<void> {
  const { entrepriseId, actor } = params;
  const isNew = !params.id;
  const id = params.id || generateSafeId('frm');
  const now = serverTimestamp();

  const budgetCheck = validateMontantFCFA(params.budget, { allowZero: true });
  if (!budgetCheck.valid) {
    throw new Error(`Budget formation : ${budgetCheck.error}`);
  }

  const payload = {
    titre: params.titre.trim(),
    organisme: params.organisme.trim(),
    formateur: params.formateur.trim(),
    dateDebut: params.dateDebut,
    dateFin: params.dateFin,
    budget: budgetCheck.value,
    participantsIds: params.participantsIds,
    participantsNoms: params.participantsNoms,
    statut: params.statut,
    observations: params.observations.trim(),
    updatedAt: now,
  };

  const batch = writeBatch(db);
  const ref = doc(db, 'entreprises', entrepriseId, 'formations', id);
  if (isNew) {
    batch.set(ref, { id, entrepriseId, ...payload, createdAt: now });
  } else {
    batch.update(ref, payload);
  }

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: isNew ? 'CREATION' : 'MODIFICATION',
    module: 'Formations',
    cibleId: id,
    cibleLabel: payload.titre,
    details: `Organisme : ${payload.organisme} · Statut : ${payload.statut}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/formations/${id}`);
  }
}

export async function deleteFormation(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  formation: Formation;
}): Promise<void> {
  const { entrepriseId, actor, formation } = params;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'entreprises', entrepriseId, 'formations', formation.id));
  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'SUPPRESSION',
    module: 'Formations',
    cibleId: formation.id,
    cibleLabel: formation.titre,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `entreprises/${entrepriseId}/formations/${formation.id}`);
  }
}

// -----------------------------------------------------------------------------
// Évaluations (5 critères de 1 à 5)
// -----------------------------------------------------------------------------
export async function listEvaluations(entrepriseId: string): Promise<Evaluation[]> {
  const path = `entreprises/${entrepriseId}/evaluations`;
  try {
    const q = query(
      collection(db, 'entreprises', entrepriseId, 'evaluations'),
      where('entrepriseId', '==', entrepriseId),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Evaluation)
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createEvaluation(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  salarieId: string;
  matricule: string;
  nomComplet: string;
  poste: string;
  periode: string;
  criteres: CriteresEvaluation;
  commentaires: string;
}): Promise<void> {
  const { entrepriseId, actor, criteres } = params;
  const id = generateSafeId('evl');
  const now = serverTimestamp();

  const vals = [
    criteres.competenceTechnique,
    criteres.ponctualiteAssiduite,
    criteres.qualiteTravail,
    criteres.espritEquipe,
    criteres.initiativeAutonomie,
  ];
  const moyenne = Number((vals.reduce((s, v) => s + v, 0) / 5).toFixed(2));
  const appreciation =
    moyenne >= 4.5
      ? 'Exceptionnel'
      : moyenne >= 3.8
        ? 'Très satisfaisant'
        : moyenne >= 3.0
          ? 'Satisfaisant'
          : moyenne >= 2.0
            ? 'À améliorer'
            : 'Insuffisant';

  const batch = writeBatch(db);
  batch.set(doc(db, 'entreprises', entrepriseId, 'evaluations', id), {
    id,
    entrepriseId,
    salarieId: params.salarieId,
    matricule: params.matricule,
    nomComplet: params.nomComplet,
    poste: params.poste,
    periode: params.periode.trim(),
    evaluateurNom: actor.nom,
    criteres,
    moyenne,
    appreciation,
    commentaires: params.commentaires.trim(),
    createdAt: now,
    updatedAt: now,
  });

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'CREATION',
    module: 'Évaluations',
    cibleId: id,
    cibleLabel: `${params.nomComplet} (${params.periode})`,
    details: `Moyenne : ${moyenne}/5 · ${appreciation}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `entreprises/${entrepriseId}/evaluations/${id}`);
  }
}

export async function deleteEvaluation(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  evaluation: Evaluation;
}): Promise<void> {
  const { entrepriseId, actor, evaluation } = params;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'entreprises', entrepriseId, 'evaluations', evaluation.id));
  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'SUPPRESSION',
    module: 'Évaluations',
    cibleId: evaluation.id,
    cibleLabel: `${evaluation.nomComplet} (${evaluation.periode})`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `entreprises/${entrepriseId}/evaluations/${evaluation.id}`);
  }
}

// -----------------------------------------------------------------------------
// Recrutement (Kanban)
// -----------------------------------------------------------------------------
export async function listCandidatures(entrepriseId: string): Promise<Candidature[]> {
  const path = `entreprises/${entrepriseId}/candidatures`;
  try {
    const q = query(
      collection(db, 'entreprises', entrepriseId, 'candidatures'),
      where('entrepriseId', '==', entrepriseId),
      limit(300)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Candidature)
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCandidature(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  id?: string;
  nomComplet: string;
  posteVise: string;
  departement: string;
  telephone: string;
  email: string;
  source: string;
  pretentionSalariale: number;
  etape: EtapeRecrutement;
  notes: string;
}): Promise<void> {
  const { entrepriseId, actor } = params;
  const isNew = !params.id;
  const id = params.id || generateSafeId('cnd');
  const now = serverTimestamp();

  const pretentionCheck = validateMontantFCFA(params.pretentionSalariale, { allowZero: true });
  if (!pretentionCheck.valid) {
    throw new Error(`Prétention salariale : ${pretentionCheck.error}`);
  }

  const payload = {
    nomComplet: params.nomComplet.trim(),
    posteVise: params.posteVise.trim(),
    departement: params.departement.trim(),
    telephone: params.telephone.trim(),
    email: params.email.trim(),
    source: params.source.trim(),
    pretentionSalariale: pretentionCheck.value,
    etape: params.etape,
    notes: params.notes.trim(),
    updatedAt: now,
  };

  const batch = writeBatch(db);
  const ref = doc(db, 'entreprises', entrepriseId, 'candidatures', id);
  if (isNew) {
    batch.set(ref, { id, entrepriseId, ...payload, createdAt: now });
  } else {
    batch.update(ref, payload);
  }

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: isNew ? 'CREATION' : 'MODIFICATION',
    module: 'Recrutement',
    cibleId: id,
    cibleLabel: `${payload.nomComplet} — ${payload.posteVise}`,
    details: `Étape : ${payload.etape}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/candidatures/${id}`);
  }
}

export async function moveCandidatureEtape(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  candidature: Candidature;
  nouvelleEtape: EtapeRecrutement;
}): Promise<void> {
  const { entrepriseId, actor, candidature, nouvelleEtape } = params;
  const batch = writeBatch(db);
  batch.update(doc(db, 'entreprises', entrepriseId, 'candidatures', candidature.id), {
    etape: nouvelleEtape,
    updatedAt: serverTimestamp(),
  });
  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'MODIFICATION',
    module: 'Recrutement',
    cibleId: candidature.id,
    cibleLabel: `${candidature.nomComplet} — ${candidature.posteVise}`,
    details: `Passage de ${candidature.etape} à ${nouvelleEtape}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `entreprises/${entrepriseId}/candidatures/${candidature.id}`);
  }
}

export async function deleteCandidature(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  candidature: Candidature;
}): Promise<void> {
  const { entrepriseId, actor, candidature } = params;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'entreprises', entrepriseId, 'candidatures', candidature.id));
  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'SUPPRESSION',
    module: 'Recrutement',
    cibleId: candidature.id,
    cibleLabel: `${candidature.nomComplet} — ${candidature.posteVise}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `entreprises/${entrepriseId}/candidatures/${candidature.id}`);
  }
}
