import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  AnnuaireGueriteItem,
  CategoriePassage,
  Entreprise,
  getTodayISO,
  PassageGuerite,
  UtilisateurEntreprise,
} from '../types';
import { addAuditToBatch, generateSafeId } from './auditService';

export async function listAnnuaireGuerite(entrepriseId: string): Promise<AnnuaireGueriteItem[]> {
  const path = `entreprises/${entrepriseId}/annuaire_guerite`;
  try {
    const q = query(
      collection(db, 'entreprises', entrepriseId, 'annuaire_guerite'),
      where('entrepriseId', '==', entrepriseId),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as AnnuaireGueriteItem)
      .sort((a, b) => a.nomComplet.localeCompare(b.nomComplet, 'fr'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribePassagesGuerite(
  entrepriseId: string,
  onData: (passages: PassageGuerite[]) => void
): () => void {
  const path = `entreprises/${entrepriseId}/guerite`;
  const q = query(
    collection(db, 'entreprises', entrepriseId, 'guerite'),
    where('entrepriseId', '==', entrepriseId),
    limit(300)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as PassageGuerite)
        .sort((a, b) => (b.heureEntree?.toMillis() ?? 0) - (a.heureEntree?.toMillis() ?? 0));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

function computeRetardMinutes(heureArriveeAttendue: string, toleranceMin: number): number {
  const now = new Date();
  const [hStr, mStr] = heureArriveeAttendue.split(':');
  const expected = new Date(now);
  expected.setHours(Number(hStr) || 8, Number(mStr) || 0, 0, 0);
  const diffMin = Math.floor((now.getTime() - expected.getTime()) / 60000);
  return diffMin > toleranceMin ? diffMin : 0;
}

export interface EntreeGueriteInput {
  entreprise: Entreprise;
  actor: UtilisateurEntreprise;
  categorie: CategoriePassage;
  salarie?: AnnuaireGueriteItem | null;
  nom: string;
  societe: string;
  personneVisitee: string;
  motif: string;
  typePiece: string;
  numeroPiece: string;
  numeroBadge: string;
  plaqueVehicule: string;
  typeVehicule: string;
  observations: string;
}

export async function enregistrerEntreeGuerite(input: EntreeGueriteInput): Promise<void> {
  const { entreprise, actor, categorie, salarie } = input;
  const entrepriseId = entreprise.id;
  const passageId = generateSafeId('pas');
  const dateJour = getTodayISO();
  const now = serverTimestamp();

  const nowLocal = new Date();
  const hhmm = `${String(nowLocal.getHours()).padStart(2, '0')}:${String(nowLocal.getMinutes()).padStart(2, '0')}`;

  const isSalarie = categorie === 'Salarié' && Boolean(salarie);
  const retardMinutes = isSalarie
    ? computeRetardMinutes(
        entreprise.parametres.heureArriveeAttendue,
        entreprise.parametres.toleranceRetardMin
      )
    : 0;

  const finalNom = isSalarie && salarie ? salarie.nomComplet : input.nom.trim();
  const finalSociete = isSalarie && salarie ? salarie.departement : input.societe.trim();

  const batch = writeBatch(db);
  const passageRef = doc(db, 'entreprises', entrepriseId, 'guerite', passageId);

  batch.set(passageRef, {
    id: passageId,
    entrepriseId,
    categorie,
    salarieId: isSalarie && salarie ? salarie.salarieId : '',
    matricule: isSalarie && salarie ? salarie.matricule : '',
    nom: finalNom,
    societe: finalSociete,
    personneVisitee: input.personneVisitee.trim(),
    motif: input.motif.trim() || (isSalarie ? 'Prise de service' : ''),
    typePiece: input.typePiece.trim(),
    numeroPiece: input.numeroPiece.trim(),
    numeroBadge: input.numeroBadge.trim(),
    plaqueVehicule: input.plaqueVehicule.trim().toUpperCase(),
    typeVehicule: input.typeVehicule.trim(),
    observations: input.observations.trim(),
    observationsSortie: '',
    statut: 'sur_site',
    dateJour,
    heureEntree: now,
    enRetard: retardMinutes > 0,
    retardMinutes,
    agentEntreeNom: actor.nom,
    corrige: false,
    createdAt: now,
    updatedAt: now,
  });

  // Alimentation automatique du module Présences si salarié
  if (isSalarie && salarie) {
    const presenceId = `${dateJour}_${salarie.salarieId}`;
    const presenceRef = doc(db, 'entreprises', entrepriseId, 'presences', presenceId);
    const existingPresence = await getDoc(presenceRef);
    if (!existingPresence.exists()) {
      batch.set(presenceRef, {
        id: presenceId,
        entrepriseId,
        salarieId: salarie.salarieId,
        matricule: salarie.matricule,
        nomComplet: salarie.nomComplet,
        departement: salarie.departement,
        dateJour,
        mois: dateJour.slice(0, 7),
        statut: retardMinutes > 0 ? 'Retard' : 'Présent',
        heureArrivee: hhmm,
        heureSortie: '',
        retardMinutes,
        heuresSup: 0,
        source: 'guerite',
        observations: input.observations.trim(),
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'CREATION',
    module: 'Guérite',
    cibleId: passageId,
    cibleLabel: `${categorie} — ${finalNom}`,
    details: isSalarie
      ? `Entrée salarié à ${hhmm}${retardMinutes > 0 ? ` (Retard ${retardMinutes} min)` : ''}`
      : `Entrée ${categorie}${input.plaqueVehicule ? ` · Plaque ${input.plaqueVehicule}` : ''}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `entreprises/${entrepriseId}/guerite/${passageId}`);
  }
}

export async function enregistrerSortieGuerite(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  passage: PassageGuerite;
  observationsSortie?: string;
}): Promise<void> {
  const { entrepriseId, actor, passage, observationsSortie } = params;
  const now = serverTimestamp();
  const nowLocal = new Date();
  const hhmm = `${String(nowLocal.getHours()).padStart(2, '0')}:${String(nowLocal.getMinutes()).padStart(2, '0')}`;

  const batch = writeBatch(db);
  const passageRef = doc(db, 'entreprises', entrepriseId, 'guerite', passage.id);

  batch.update(passageRef, {
    statut: 'sorti',
    heureSortie: now,
    observationsSortie: (observationsSortie || '').trim(),
    agentSortieNom: actor.nom,
    updatedAt: now,
  });

  if (passage.categorie === 'Salarié' && passage.salarieId) {
    const presenceId = `${passage.dateJour}_${passage.salarieId}`;
    const presenceRef = doc(db, 'entreprises', entrepriseId, 'presences', presenceId);
    const presenceSnap = await getDoc(presenceRef);
    if (presenceSnap.exists()) {
      batch.update(presenceRef, {
        heureSortie: hhmm,
        updatedAt: now,
      });
    }
  }

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'MODIFICATION',
    module: 'Guérite',
    cibleId: passage.id,
    cibleLabel: `${passage.categorie} — ${passage.nom}`,
    details: `Sortie enregistrée à ${hhmm}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `entreprises/${entrepriseId}/guerite/${passage.id}`);
  }
}

export async function corrigerPassageGuerite(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  passage: PassageGuerite;
  nom: string;
  societe: string;
  personneVisitee: string;
  motif: string;
  plaqueVehicule: string;
  observations: string;
  statut: 'sur_site' | 'sorti';
  motifCorrection: string;
}): Promise<void> {
  const { entrepriseId, actor, passage } = params;
  const now = serverTimestamp();
  const batch = writeBatch(db);
  const ref = doc(db, 'entreprises', entrepriseId, 'guerite', passage.id);

  batch.update(ref, {
    nom: params.nom.trim(),
    societe: params.societe.trim(),
    personneVisitee: params.personneVisitee.trim(),
    motif: params.motif.trim(),
    plaqueVehicule: params.plaqueVehicule.trim().toUpperCase(),
    observations: params.observations.trim(),
    statut: params.statut,
    corrige: true,
    motifCorrection: params.motifCorrection.trim(),
    updatedAt: now,
  });

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'CORRECTION',
    module: 'Guérite',
    cibleId: passage.id,
    cibleLabel: `${passage.categorie} — ${params.nom.trim()}`,
    details: `Correction : ${params.motifCorrection.trim()}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `entreprises/${entrepriseId}/guerite/${passage.id}`);
  }
}

export async function supprimerPassageGuerite(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  passage: PassageGuerite;
}): Promise<void> {
  const { entrepriseId, actor, passage } = params;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'entreprises', entrepriseId, 'guerite', passage.id));

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'SUPPRESSION',
    module: 'Guérite',
    cibleId: passage.id,
    cibleLabel: `${passage.categorie} — ${passage.nom}`,
    details: `Suppression d’un enregistrement guérite du ${passage.dateJour}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `entreprises/${entrepriseId}/guerite/${passage.id}`);
  }
}
