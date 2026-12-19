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
  ModePaiement,
  ROLE_PERMISSIONS,
  Salarie,
  SalarieComplet,
  SalarieRemuneration,
  SituationMatrimoniale,
  StatutSalarie,
  TypeContrat,
  UtilisateurEntreprise,
} from '../types';
import { addAuditToBatch, generateSafeId } from './auditService';

export async function listSalaries(
  entrepriseId: string,
  canReadRemuneration: boolean
): Promise<SalarieComplet[]> {
  const salariesPath = `entreprises/${entrepriseId}/salaries`;
  let salariesSnap;
  try {
    const q = query(
      collection(db, 'entreprises', entrepriseId, 'salaries'),
      where('entrepriseId', '==', entrepriseId),
      limit(200)
    );
    salariesSnap = await getDocs(q);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, salariesPath);
  }

  const salaries = salariesSnap.docs
    .map((d) => d.data() as Salarie)
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));

  // Isolation stricte : le DT ne requête jamais salaries_remuneration (et les règles le lui interdisent)
  const remMap = new Map<string, SalarieRemuneration>();
  if (canReadRemuneration) {
    const remPath = `entreprises/${entrepriseId}/salaries_remuneration`;
    try {
      const remQ = query(
        collection(db, 'entreprises', entrepriseId, 'salaries_remuneration'),
        where('entrepriseId', '==', entrepriseId),
        limit(200)
      );
      const remSnap = await getDocs(remQ);
      for (const docSnap of remSnap.docs) {
        const rem = docSnap.data() as SalarieRemuneration;
        remMap.set(rem.salarieId, rem);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, remPath);
    }
  }

  return salaries.map((sal) => ({
    ...sal,
    remuneration: canReadRemuneration ? remMap.get(sal.id) ?? null : null,
  }));
}

export interface SalarieFormPayload {
  id?: string;
  matricule: string;
  nom: string;
  prenoms: string;
  sexe: 'M' | 'F';
  dateNaissance: string;
  lieuNaissance: string;
  nationalite: string;
  situationMatrimoniale: SituationMatrimoniale;
  nombreEnfants: number;
  nombreParts?: number;
  poste: string;
  departement: string;
  typeContrat: TypeContrat;
  dateEmbauche: string;
  dateFinContrat: string;
  statut: StatutSalarie;
  telephone: string;
  email: string;
  adresse: string;
  numeroCnss: string;
  personneContactUrgence: string;
  photoDataUrl: string;
  salaireBase: number;
  indemniteLogement: number;
  indemniteTransport: number;
  primeFonction: number;
  modePaiement: ModePaiement;
  banque: string;
  rib: string;
  numeroMobileMoney: string;
}

export async function saveSalarie(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  form: SalarieFormPayload;
}): Promise<string> {
  const { entrepriseId, actor, form } = params;
  if (ROLE_PERMISSIONS[actor.role].salaries !== 'write') {
    throw new Error('Action refusée : votre rôle ne permet pas de créer ou modifier un salarié.');
  }
  const numeroCnss = form.numeroCnss.trim();
  if (form.statut !== 'Sorti' && !numeroCnss) {
    throw new Error('Le numéro CNSS est obligatoire pour tout salarié actif.');
  }
  const rawParts = Number(form.nombreParts);
  const nombreParts = Number.isFinite(rawParts) && rawParts >= 1 ? rawParts : 1;

  const isNew = !form.id;
  const salarieId = form.id || generateSafeId('sal');
  const now = serverTimestamp();

  const salarieFields = {
    matricule: form.matricule.trim().toUpperCase(),
    nom: form.nom.trim(),
    prenoms: form.prenoms.trim(),
    sexe: form.sexe,
    dateNaissance: form.dateNaissance.trim(),
    lieuNaissance: form.lieuNaissance.trim(),
    nationalite: form.nationalite.trim(),
    situationMatrimoniale: form.situationMatrimoniale,
    nombreEnfants: Number(form.nombreEnfants) || 0,
    nombreParts,
    poste: form.poste.trim(),
    departement: form.departement.trim(),
    typeContrat: form.typeContrat,
    dateEmbauche: form.dateEmbauche.trim(),
    dateFinContrat: form.dateFinContrat.trim(),
    statut: form.statut,
    telephone: form.telephone.trim(),
    email: form.email.trim(),
    adresse: form.adresse.trim(),
    numeroCnss,
    personneContactUrgence: form.personneContactUrgence.trim(),
    photoDataUrl: form.photoDataUrl.trim(),
    updatedAt: now,
  };

  const allowZeroSalaire = form.typeContrat === 'Stage';
  const salaireBaseCheck = validateMontantFCFA(form.salaireBase, { allowZero: allowZeroSalaire });
  if (!salaireBaseCheck.valid) {
    throw new Error(`Salaire de base : ${salaireBaseCheck.error}`);
  }
  const logementCheck = validateMontantFCFA(form.indemniteLogement, { allowZero: true });
  if (!logementCheck.valid) {
    throw new Error(`Indemnité de logement : ${logementCheck.error}`);
  }
  const transportCheck = validateMontantFCFA(form.indemniteTransport, { allowZero: true });
  if (!transportCheck.valid) {
    throw new Error(`Indemnité de transport : ${transportCheck.error}`);
  }
  const primeCheck = validateMontantFCFA(form.primeFonction, { allowZero: true });
  if (!primeCheck.valid) {
    throw new Error(`Prime de fonction : ${primeCheck.error}`);
  }

  const remFields = {
    salaireBase: salaireBaseCheck.value,
    indemniteLogement: logementCheck.value,
    indemniteTransport: transportCheck.value,
    primeFonction: primeCheck.value,
    modePaiement: form.modePaiement,
    banque: form.banque.trim(),
    rib: form.rib.trim(),
    numeroMobileMoney: form.numeroMobileMoney.trim(),
    updatedAt: now,
  };

  const annuaireFields = {
    salarieId,
    entrepriseId,
    matricule: salarieFields.matricule,
    nomComplet: `${salarieFields.prenoms} ${salarieFields.nom}`.slice(0, 200),
    poste: salarieFields.poste,
    departement: salarieFields.departement,
    statut: salarieFields.statut,
    photoDataUrl: salarieFields.photoDataUrl,
    updatedAt: now,
  };

  const batch = writeBatch(db);
  const salRef = doc(db, 'entreprises', entrepriseId, 'salaries', salarieId);
  const remRef = doc(db, 'entreprises', entrepriseId, 'salaries_remuneration', salarieId);
  const annRef = doc(db, 'entreprises', entrepriseId, 'annuaire_guerite', salarieId);

  if (isNew) {
    batch.set(salRef, {
      id: salarieId,
      entrepriseId,
      ...salarieFields,
      createdAt: now,
    });
    batch.set(remRef, {
      salarieId,
      entrepriseId,
      devise: 'FCFA',
      ...remFields,
      createdAt: now,
    });
    batch.set(annRef, annuaireFields);
  } else {
    batch.update(salRef, salarieFields);
    batch.update(remRef, remFields);
    batch.set(annRef, annuaireFields);
  }

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: isNew ? 'CREATION' : 'MODIFICATION',
    module: 'Salariés',
    cibleId: salarieId,
    cibleLabel: `${salarieFields.matricule} — ${salarieFields.prenoms} ${salarieFields.nom}`,
    details: `${salarieFields.poste} (${salarieFields.departement}) · Statut : ${salarieFields.statut}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      `entreprises/${entrepriseId}/salaries/${salarieId}`
    );
  }

  return salarieId;
}

export async function deleteSalarie(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  salarie: Salarie;
}): Promise<void> {
  const { entrepriseId, actor, salarie } = params;
  if (ROLE_PERMISSIONS[actor.role].salaries !== 'write') {
    throw new Error('Action refusée : votre rôle ne permet pas de supprimer un salarié.');
  }
  const batch = writeBatch(db);
  batch.delete(doc(db, 'entreprises', entrepriseId, 'salaries', salarie.id));
  batch.delete(doc(db, 'entreprises', entrepriseId, 'salaries_remuneration', salarie.id));
  batch.delete(doc(db, 'entreprises', entrepriseId, 'annuaire_guerite', salarie.id));

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'SUPPRESSION',
    module: 'Salariés',
    cibleId: salarie.id,
    cibleLabel: `${salarie.matricule} — ${salarie.prenoms} ${salarie.nom}`,
    details: `Suppression du dossier salarié (${salarie.poste})`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `entreprises/${entrepriseId}/salaries/${salarie.id}`
    );
  }
}
