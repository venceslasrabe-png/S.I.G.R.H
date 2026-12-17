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
import { Departement, UtilisateurEntreprise } from '../types';
import { addAuditToBatch, generateSafeId } from './auditService';

export const STANDARD_DEPARTEMENTS_SUGGESTIONS: Array<{
  nom: string;
  code: string;
  description: string;
}> = [
  { nom: 'Direction Générale', code: 'DG', description: 'Pilotage stratégique et gouvernance' },
  { nom: 'Administration & RH', code: 'RH', description: 'Gestion du personnel, paie et administration' },
  { nom: 'Finance & Comptabilité', code: 'FIN', description: 'Comptabilité, caisse, trésorerie et contrôle' },
  { nom: 'Commercial & Marketing', code: 'COM', description: 'Ventes, prospection et relation client' },
  { nom: 'Technique & Production', code: 'TECH', description: 'Opérations techniques, maintenance et production' },
  { nom: 'Logistique & Approvisionnement', code: 'LOG', description: 'Achats, stocks, transport et livraisons' },
];

function normalizeDeptName(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

export async function listDepartements(entrepriseId: string): Promise<Departement[]> {
  const path = `entreprises/${entrepriseId}/departements`;
  try {
    const q = query(
      collection(db, 'entreprises', entrepriseId, 'departements'),
      where('entrepriseId', '==', entrepriseId),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Departement)
      .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveDepartement(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  id?: string;
  nom: string;
  code?: string;
  description?: string;
  previousNom?: string;
  existingDepartements?: Departement[];
}): Promise<Departement> {
  if (params.actor.role !== 'admin') {
    throw new Error('Seul l’administrateur peut enregistrer ou modifier les départements.');
  }

  const cleanNom = params.nom.trim().slice(0, 100);
  if (cleanNom.length < 2) {
    throw new Error('Le nom du département doit comporter au moins 2 caractères.');
  }

  const normalized = normalizeDeptName(cleanNom);
  const duplicate = (params.existingDepartements || []).find(
    (d) => d.id !== params.id && normalizeDeptName(d.nom) === normalized
  );
  if (duplicate) {
    throw new Error(`Le département « ${duplicate.nom} » est déjà enregistré.`);
  }

  const cleanCode = (params.code || '').trim().toUpperCase().slice(0, 20);
  const cleanDescription = (params.description || '').trim().slice(0, 250);
  const isEdit = Boolean(params.id);
  const deptId = params.id || generateSafeId('dep');
  const now = serverTimestamp();

  const batch = writeBatch(db);
  const ref = doc(db, 'entreprises', params.entrepriseId, 'departements', deptId);

  if (isEdit) {
    batch.update(ref, {
      nom: cleanNom,
      code: cleanCode,
      description: cleanDescription,
      updatedAt: now,
    });
  } else {
    batch.set(ref, {
      id: deptId,
      entrepriseId: params.entrepriseId,
      nom: cleanNom,
      code: cleanCode,
      description: cleanDescription,
      createdAt: now,
      updatedAt: now,
    });
  }

  addAuditToBatch(batch, {
    entrepriseId: params.entrepriseId,
    acteurUid: params.actor.uid,
    acteurNom: params.actor.nom,
    acteurRole: params.actor.role,
    action: isEdit ? 'MODIFICATION' : 'CREATION',
    module: 'Départements',
    cibleId: deptId,
    cibleLabel: cleanCode ? `${cleanNom} (${cleanCode})` : cleanNom,
    details:
      isEdit && params.previousNom && params.previousNom.trim() !== cleanNom
        ? `Renommage : ${params.previousNom} → ${cleanNom}`
        : cleanDescription || 'Enregistrement du département par l’administrateur.',
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      isEdit ? OperationType.UPDATE : OperationType.CREATE,
      `entreprises/${params.entrepriseId}/departements/${deptId}`
    );
  }

  // Si un département est renommé, synchroniser les fiches salariés, annuaire guérite et candidatures liées
  const oldName = (params.previousNom || '').trim();
  if (isEdit && oldName && oldName !== cleanNom) {
    try {
      const [salSnap, annuaireSnap, candSnap] = await Promise.all([
        getDocs(
          query(
            collection(db, 'entreprises', params.entrepriseId, 'salaries'),
            where('entrepriseId', '==', params.entrepriseId),
            where('departement', '==', oldName),
            limit(150)
          )
        ),
        getDocs(
          query(
            collection(db, 'entreprises', params.entrepriseId, 'annuaire_guerite'),
            where('entrepriseId', '==', params.entrepriseId),
            where('departement', '==', oldName),
            limit(150)
          )
        ),
        getDocs(
          query(
            collection(db, 'entreprises', params.entrepriseId, 'candidatures'),
            where('entrepriseId', '==', params.entrepriseId),
            where('departement', '==', oldName),
            limit(150)
          )
        ),
      ]);

      if (!salSnap.empty || !annuaireSnap.empty || !candSnap.empty) {
        const syncBatch = writeBatch(db);
        const syncNow = serverTimestamp();
        salSnap.docs.forEach((d) => {
          syncBatch.update(d.ref, { departement: cleanNom, updatedAt: syncNow });
        });
        annuaireSnap.docs.forEach((d) => {
          syncBatch.update(d.ref, { departement: cleanNom, updatedAt: syncNow });
        });
        candSnap.docs.forEach((d) => {
          syncBatch.update(d.ref, { departement: cleanNom, updatedAt: syncNow });
        });
        await syncBatch.commit();
      }
    } catch {
      // Non bloquant si la synchronisation secondaire dépasse ou échoue partiellement
    }
  }

  return {
    id: deptId,
    entrepriseId: params.entrepriseId,
    nom: cleanNom,
    code: cleanCode,
    description: cleanDescription,
  };
}

export async function deleteDepartement(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  departement: Departement;
}): Promise<void> {
  if (params.actor.role !== 'admin') {
    throw new Error('Seul l’administrateur peut supprimer un département.');
  }

  const batch = writeBatch(db);
  batch.delete(
    doc(db, 'entreprises', params.entrepriseId, 'departements', params.departement.id)
  );
  addAuditToBatch(batch, {
    entrepriseId: params.entrepriseId,
    acteurUid: params.actor.uid,
    acteurNom: params.actor.nom,
    acteurRole: params.actor.role,
    action: 'SUPPRESSION',
    module: 'Départements',
    cibleId: params.departement.id,
    cibleLabel: params.departement.nom,
    details: 'Suppression du département par l’administrateur.',
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `entreprises/${params.entrepriseId}/departements/${params.departement.id}`
    );
  }
}

export async function importDepartementsBatch(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  items: Array<{ nom: string; code?: string; description?: string }>;
  existingDepartements: Departement[];
}): Promise<number> {
  if (params.actor.role !== 'admin') {
    throw new Error('Seul l’administrateur peut enregistrer les départements.');
  }

  const existingNormalized = new Set(params.existingDepartements.map((d) => normalizeDeptName(d.nom)));
  const toInsert: Array<{ nom: string; code: string; description: string }> = [];

  for (const item of params.items) {
    const cleanNom = item.nom.trim().slice(0, 100);
    if (cleanNom.length < 2) continue;
    const norm = normalizeDeptName(cleanNom);
    if (existingNormalized.has(norm)) continue;
    existingNormalized.add(norm);
    toInsert.push({
      nom: cleanNom,
      code: (item.code || '').trim().toUpperCase().slice(0, 20),
      description: (item.description || '').trim().slice(0, 250),
    });
  }

  if (toInsert.length === 0) return 0;

  const batch = writeBatch(db);
  const now = serverTimestamp();

  for (const item of toInsert) {
    const deptId = generateSafeId('dep');
    batch.set(doc(db, 'entreprises', params.entrepriseId, 'departements', deptId), {
      id: deptId,
      entrepriseId: params.entrepriseId,
      nom: item.nom,
      code: item.code,
      description: item.description,
      createdAt: now,
      updatedAt: now,
    });
  }

  addAuditToBatch(batch, {
    entrepriseId: params.entrepriseId,
    acteurUid: params.actor.uid,
    acteurNom: params.actor.nom,
    acteurRole: params.actor.role,
    action: 'CREATION',
    module: 'Départements',
    cibleId: params.entrepriseId,
    cibleLabel: `${toInsert.length} département(s)`,
    details: `Enregistrement groupé : ${toInsert.map((i) => i.nom).join(', ')}`.slice(0, 500),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `entreprises/${params.entrepriseId}/departements`
    );
  }

  return toInsert.length;
}
