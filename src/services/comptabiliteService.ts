import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
  WriteBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { SYSCOHADA_CATALOG_MAP } from '../lib/syscohadaCatalog';
import {
  assertBalancedDoubleEntry,
  buildExtourneLignes,
  DEFAULT_JOURNAUX_SYSCOHADA,
  inferClasseFromNumero,
  isFrenchPcgAccountCode,
  normalizeCompteNumero,
  SYSCOHADA_DEFAULT_COMPTES,
  validateCompteNumero,
} from '../lib/syscohadaPlanComptable';
import {
  assertSufficientTreasuryForDoubleEntry,
  computeTreasuryDeltaByAccount,
} from '../lib/tresorerieGuard';
import {
  CompteComptable,
  EcriturePartieDouble,
  ExerciceComptable,
  formatFCFA,
  getComptaCapabilities,
  getTodayISO,
  JournalComptable,
  LigneEcriturePartieDouble,
  OrigineEcriturePartieDouble,
  SensNormalCompte,
  StatutCompteComptable,
  StatutEcriturePartieDouble,
  StatutExercice,
  Tiers,
  TypeJournalComptable,
  UtilisateurEntreprise,
} from '../types';
import { addAuditToBatch, generateSafeId } from './auditService';
import { listTiers } from './financeService';

async function commitBatchesChunked(
  ops: Array<(batch: WriteBatch) => void>
): Promise<void> {
  const CHUNK_SIZE = 400;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((fn) => fn(batch));
    await batch.commit();
  }
}

// -----------------------------------------------------------------------------
// 1. Exercices comptables (Multi-exercices)
// -----------------------------------------------------------------------------
export async function listExercices(entrepriseId: string): Promise<ExerciceComptable[]> {
  const path = `entreprises/${entrepriseId}/exercices`;
  try {
    const q = query(
      collection(db, 'entreprises', entrepriseId, 'exercices'),
      where('entrepriseId', '==', entrepriseId),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as ExerciceComptable)
      .sort((a, b) => b.code.localeCompare(a.code, 'fr'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveExercice(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  existingExercices: ExerciceComptable[];
  id?: string;
  code: string;
  libelle: string;
  dateDebut: string;
  dateFin: string;
  estCourant: boolean;
}): Promise<ExerciceComptable> {
  const { entrepriseId, actor, existingExercices } = params;
  if (!getComptaCapabilities(actor.role).canManagePlanJournaux) {
    throw new Error('Action réservée à l’Administrateur ou au Chef Comptable.');
  }
  const code = params.code.trim().toUpperCase();
  const libelle = params.libelle.trim();

  if (!/^\d{4}(-[A-Z0-9]{1,6})?$/.test(code)) {
    throw new Error('Le code de l’exercice doit commencer par 4 chiffres (ex. 2026).');
  }
  if (libelle.length < 2) {
    throw new Error('Le libellé de l’exercice est obligatoire.');
  }
  if (!params.dateDebut || !params.dateFin || params.dateFin <= params.dateDebut) {
    throw new Error('La date de fin d’exercice doit être postérieure à la date de début.');
  }

  const duplicate = existingExercices.find(
    (ex) => ex.code.toUpperCase() === code && ex.id !== params.id
  );
  if (duplicate) {
    throw new Error(`Un exercice portant le code « ${code} » existe déjà.`);
  }

  const overlap = existingExercices.find(
    (ex) =>
      ex.id !== params.id &&
      params.dateDebut <= ex.dateFin &&
      params.dateFin >= ex.dateDebut
  );
  if (overlap) {
    throw new Error(
      `Chevauchement de période détecté avec l’exercice « ${overlap.code} » (${overlap.dateDebut} au ${overlap.dateFin}).`
    );
  }

  const isNew = !params.id;
  const id = params.id || generateSafeId('exe');
  const existing = params.id ? existingExercices.find((e) => e.id === params.id) : undefined;
  if (existing && existing.statut === 'Clôturé') {
    throw new Error('Un exercice clôturé ne peut plus être modifié.');
  }

  const now = serverTimestamp();
  const batch = writeBatch(db);

  if (params.estCourant) {
    for (const ex of existingExercices) {
      if (ex.id !== id && ex.estCourant) {
        batch.update(doc(db, 'entreprises', entrepriseId, 'exercices', ex.id), {
          estCourant: false,
          modifieParUid: actor.uid,
          modifieParNom: actor.nom,
          updatedAt: now,
        });
      }
    }
  }

  const ref = doc(db, 'entreprises', entrepriseId, 'exercices', id);
  if (isNew) {
    batch.set(ref, {
      id,
      entrepriseId,
      code,
      libelle,
      dateDebut: params.dateDebut,
      dateFin: params.dateFin,
      statut: 'Ouvert' as StatutExercice,
      estCourant: params.estCourant,
      clotureParNom: '',
      dateCloture: '',
      creeParUid: actor.uid,
      creeParNom: actor.nom,
      modifieParUid: actor.uid,
      modifieParNom: actor.nom,
      createdAt: now,
      updatedAt: now,
    });
  } else {
    batch.update(ref, {
      code,
      libelle,
      dateDebut: params.dateDebut,
      dateFin: params.dateFin,
      estCourant: params.estCourant,
      modifieParUid: actor.uid,
      modifieParNom: actor.nom,
      updatedAt: now,
    });
  }

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: isNew ? 'CREATION' : 'MODIFICATION',
    module: 'Comptabilité SYSCOHADA',
    cibleId: id,
    cibleLabel: `${code} — ${libelle}`,
    details: `Période : ${params.dateDebut} au ${params.dateFin}${params.estCourant ? ' · Exercice courant' : ''}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/exercices/${id}`);
  }

  return {
    id,
    entrepriseId,
    code,
    libelle,
    dateDebut: params.dateDebut,
    dateFin: params.dateFin,
    statut: existing?.statut || 'Ouvert',
    estCourant: params.estCourant,
    creeParUid: existing?.creeParUid || actor.uid,
    creeParNom: existing?.creeParNom || actor.nom,
    modifieParUid: actor.uid,
    modifieParNom: actor.nom,
  };
}

export async function setExerciceCourant(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  exercice: ExerciceComptable;
  allExercices: ExerciceComptable[];
}): Promise<void> {
  const { entrepriseId, actor, exercice, allExercices } = params;
  if (!getComptaCapabilities(actor.role).canManagePlanJournaux) {
    throw new Error('Action réservée à l’Administrateur ou au Chef Comptable.');
  }
  const now = serverTimestamp();
  const batch = writeBatch(db);

  for (const ex of allExercices) {
    const shouldBeCurrent = ex.id === exercice.id;
    if (ex.estCourant !== shouldBeCurrent) {
      batch.update(doc(db, 'entreprises', entrepriseId, 'exercices', ex.id), {
        estCourant: shouldBeCurrent,
        modifieParUid: actor.uid,
        modifieParNom: actor.nom,
        updatedAt: now,
      });
    }
  }

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'ACTIVATION',
    module: 'Comptabilité SYSCOHADA',
    cibleId: exercice.id,
    cibleLabel: `Exercice courant : ${exercice.code}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `entreprises/${entrepriseId}/exercices/${exercice.id}`);
  }
}

export async function toggleClotureExercice(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  exercice: ExerciceComptable;
  nextStatut: StatutExercice;
  ecrituresExercice: EcriturePartieDouble[];
}): Promise<void> {
  const { entrepriseId, actor, exercice, nextStatut, ecrituresExercice } = params;
  const caps = getComptaCapabilities(actor.role);

  if (nextStatut === 'Clôturé') {
    if (!caps.canCloseExercice) {
      throw new Error('Seul l’Administrateur ou le Chef Comptable peut clôturer un exercice.');
    }
    const brouillons = ecrituresExercice.filter(
      (e) => e.exerciceId === exercice.id && e.statut === 'Brouillon'
    );
    if (brouillons.length > 0) {
      throw new Error(
        `Impossible de clôturer l’exercice ${exercice.code} : ${brouillons.length} écriture(s) sont encore en brouillon. Validez-les ou supprimez-les avant la clôture.`
      );
    }
  } else if (!caps.canReopenExercice) {
    throw new Error(
      `Action réservée à l’Administrateur : seul un Administrateur peut réouvrir l’exercice clôturé ${exercice.code}.`
    );
  }

  const now = serverTimestamp();
  const batch = writeBatch(db);
  batch.update(doc(db, 'entreprises', entrepriseId, 'exercices', exercice.id), {
    statut: nextStatut,
    clotureParNom: nextStatut === 'Clôturé' ? actor.nom : '',
    dateCloture: nextStatut === 'Clôturé' ? getTodayISO() : '',
    modifieParUid: actor.uid,
    modifieParNom: actor.nom,
    updatedAt: now,
  });

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: nextStatut === 'Clôturé' ? 'DESACTIVATION' : 'ACTIVATION',
    module: 'Comptabilité SYSCOHADA',
    cibleId: exercice.id,
    cibleLabel: `${nextStatut === 'Clôturé' ? 'Clôture' : 'Réouverture'} exercice ${exercice.code}`,
    avant: `Statut : ${exercice.statut}`,
    apres: `Statut : ${nextStatut}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `entreprises/${entrepriseId}/exercices/${exercice.id}`);
  }
}

// -----------------------------------------------------------------------------
// 2. Plan Comptable Général SYSCOHADA révisé
// -----------------------------------------------------------------------------
export async function listComptesComptables(entrepriseId: string): Promise<CompteComptable[]> {
  const path = `entreprises/${entrepriseId}/comptes_comptables`;
  try {
    const q = query(
      collection(db, 'entreprises', entrepriseId, 'comptes_comptables'),
      where('entrepriseId', '==', entrepriseId),
      limit(600)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const c = d.data() as CompteComptable;
        return { ...c, numero: normalizeCompteNumero(c.numero) };
      })
      .sort((a, b) => a.numero.localeCompare(b.numero, 'fr'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCompteComptable(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  existingComptes: CompteComptable[];
  existingEcritures?: EcriturePartieDouble[];
  id?: string;
  numero: string;
  intitule: string;
  sensNormal: SensNormalCompte;
  lettrable: boolean;
  statut: StatutCompteComptable;
}): Promise<void> {
  const { entrepriseId, actor, existingComptes, existingEcritures } = params;
  if (!getComptaCapabilities(actor.role).canManagePlanJournaux) {
    throw new Error('Action réservée à l’Administrateur ou au Chef Comptable.');
  }
  const numero = validateCompteNumero(params.numero);
  const intitule = params.intitule.trim();
  if (intitule.length < 2) {
    throw new Error('L’intitulé du compte doit contenir au moins 2 caractères.');
  }

  const duplicate = existingComptes.find((c) => c.numero === numero && c.id !== params.id);
  if (duplicate) {
    throw new Error(`Le compte SYSCOHADA « ${numero} — ${duplicate.intitule} » existe déjà.`);
  }

  const existing = params.id ? existingComptes.find((c) => c.id === params.id) : undefined;
  if (existing && existing.numero !== numero) {
    if (existing.estSysteme) {
      throw new Error(`Le numéro d’un compte système (${existing.numero}) ne peut pas être modifié.`);
    }
    const used = (existingEcritures || []).some((e) =>
      e.lignes.some((l) => l.compteNumero === existing.numero)
    );
    if (used) {
      throw new Error(
        `Le compte ${existing.numero} est déjà mouvementé en comptabilité : son numéro ne peut plus être modifié.`
      );
    }
  }

  const classe = inferClasseFromNumero(numero);
  const isNew = !params.id;
  const id = params.id || generateSafeId('cpt');
  const now = serverTimestamp();
  const batch = writeBatch(db);
  const ref = doc(db, 'entreprises', entrepriseId, 'comptes_comptables', id);

  if (isNew) {
    batch.set(ref, {
      id,
      entrepriseId,
      numero,
      intitule,
      classe,
      sensNormal: params.sensNormal,
      lettrable: params.lettrable,
      estCollectif: false,
      tiersId: '',
      statut: params.statut,
      estSysteme: false,
      creeParUid: actor.uid,
      creeParNom: actor.nom,
      modifieParUid: actor.uid,
      modifieParNom: actor.nom,
      createdAt: now,
      updatedAt: now,
    });
  } else {
    batch.update(ref, {
      numero,
      intitule,
      classe,
      sensNormal: params.sensNormal,
      lettrable: params.lettrable,
      statut: params.statut,
      modifieParUid: actor.uid,
      modifieParNom: actor.nom,
      updatedAt: now,
    });
  }

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: isNew ? 'CREATION' : 'MODIFICATION',
    module: 'Plan Comptable SYSCOHADA',
    cibleId: id,
    cibleLabel: `${numero} — ${intitule}`,
    details: `Classe ${classe} · Sens ${params.sensNormal} · Statut ${params.statut}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/comptes_comptables/${id}`);
  }
}

export async function deleteCompteComptable(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  compte: CompteComptable;
  ecritures: EcriturePartieDouble[];
}): Promise<void> {
  const { entrepriseId, actor, compte, ecritures } = params;
  if (!getComptaCapabilities(actor.role).canManagePlanJournaux) {
    throw new Error('Action réservée à l’Administrateur ou au Chef Comptable.');
  }
  if (compte.estSysteme) {
    throw new Error(`Le compte système ${compte.numero} ne peut pas être supprimé. Vous pouvez le passer en statut Inactif.`);
  }

  // Vérification fraîche côté Firestore + mémoire pour interdire la suppression d'un compte déjà mouvementé
  let allEcritures = ecritures;
  try {
    const freshSnap = await getDocs(
      query(
        collection(db, 'entreprises', entrepriseId, 'ecritures_comptables'),
        where('entrepriseId', '==', entrepriseId),
        limit(1000)
      )
    );
    allEcritures = freshSnap.docs.map((d) => d.data() as EcriturePartieDouble);
  } catch {
    // Fallback sur la liste locale si hors ligne
  }

  const used = allEcritures.some((e) => (e.lignes || []).some((l) => l.compteNumero === compte.numero));
  if (used) {
    throw new Error(
      `Suppression interdite : le compte ${compte.numero} est déjà mouvementé dans une écriture comptable. Passez-le en statut Inactif.`
    );
  }

  const batch = writeBatch(db);
  batch.delete(doc(db, 'entreprises', entrepriseId, 'comptes_comptables', compte.id));
  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'SUPPRESSION',
    module: 'Plan Comptable SYSCOHADA',
    cibleId: compte.id,
    cibleLabel: `${compte.numero} — ${compte.intitule}`,
    avant: `${compte.numero} — ${compte.intitule} (${compte.statut})`,
    apres: 'Supprimé',
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `entreprises/${entrepriseId}/comptes_comptables/${compte.id}`);
  }
}

// -----------------------------------------------------------------------------
// 3. Journaux auxiliaires comptables
// -----------------------------------------------------------------------------
export async function listJournaux(entrepriseId: string): Promise<JournalComptable[]> {
  const path = `entreprises/${entrepriseId}/journaux`;
  try {
    const q = query(
      collection(db, 'entreprises', entrepriseId, 'journaux'),
      where('entrepriseId', '==', entrepriseId),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const j = d.data() as JournalComptable;
        return {
          ...j,
          compteContrepartie: j.compteContrepartie
            ? normalizeCompteNumero(j.compteContrepartie)
            : '',
        };
      })
      .sort((a, b) => a.code.localeCompare(b.code, 'fr'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveJournal(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  existingJournaux: JournalComptable[];
  existingComptes?: CompteComptable[];
  existingEcritures?: EcriturePartieDouble[];
  id?: string;
  code: string;
  libelle: string;
  type: TypeJournalComptable;
  compteContrepartie: string;
  statut: StatutCompteComptable;
}): Promise<void> {
  const { entrepriseId, actor, existingJournaux, existingComptes, existingEcritures } = params;
  if (!getComptaCapabilities(actor.role).canManagePlanJournaux) {
    throw new Error('Action réservée à l’Administrateur ou au Chef Comptable.');
  }
  const code = params.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const libelle = params.libelle.trim();

  if (!/^[A-Z0-9]{2,12}$/.test(code)) {
    throw new Error('Le code journal doit comporter 2 à 12 lettres/chiffres majuscules (ex. ACH, VTE, BQ).');
  }
  if (libelle.length < 2) {
    throw new Error('Le libellé du journal est obligatoire.');
  }

  const duplicate = existingJournaux.find((j) => j.code === code && j.id !== params.id);
  if (duplicate) {
    throw new Error(`Un journal portant le code « ${code} » existe déjà.`);
  }

  const existing = params.id ? existingJournaux.find((j) => j.id === params.id) : undefined;
  if (existing && existing.code !== code) {
    const used = (existingEcritures || []).some((e) => e.journalId === existing.id || e.journalCode === existing.code);
    if (used) {
      throw new Error(`Le journal ${existing.code} contient déjà des écritures : son code ne peut plus être modifié.`);
    }
  }

  const compteContrepartie = params.compteContrepartie.trim()
    ? validateCompteNumero(params.compteContrepartie)
    : '';
  if (compteContrepartie && existingComptes && existingComptes.length > 0) {
    const cptExists = existingComptes.some((c) => c.numero === compteContrepartie && c.statut === 'Actif');
    if (!cptExists) {
      throw new Error(`Le compte de contrepartie ${compteContrepartie} doit exister et être actif dans le Plan comptable.`);
    }
  }

  const isNew = !params.id;
  const id = params.id || generateSafeId('jrn');
  const now = serverTimestamp();
  const batch = writeBatch(db);
  const ref = doc(db, 'entreprises', entrepriseId, 'journaux', id);

  if (isNew) {
    batch.set(ref, {
      id,
      entrepriseId,
      code,
      libelle,
      type: params.type,
      compteContrepartie,
      statut: params.statut,
      creeParUid: actor.uid,
      creeParNom: actor.nom,
      modifieParUid: actor.uid,
      modifieParNom: actor.nom,
      createdAt: now,
      updatedAt: now,
    });
  } else {
    batch.update(ref, {
      code,
      libelle,
      type: params.type,
      compteContrepartie,
      statut: params.statut,
      modifieParUid: actor.uid,
      modifieParNom: actor.nom,
      updatedAt: now,
    });
  }

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: isNew ? 'CREATION' : 'MODIFICATION',
    module: 'Journaux Comptables',
    cibleId: id,
    cibleLabel: `${code} — ${libelle}`,
    details: `Type : ${params.type} · Statut : ${params.statut}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/journaux/${id}`);
  }
}

// -----------------------------------------------------------------------------
// 4. Moteur d'écritures en partie double (Immutabilité + Extourne)
// -----------------------------------------------------------------------------
export async function listEcrituresPartieDouble(
  entrepriseId: string,
  exerciceId?: string
): Promise<EcriturePartieDouble[]> {
  const path = `entreprises/${entrepriseId}/ecritures_comptables`;
  try {
    const q = exerciceId
      ? query(
          collection(db, 'entreprises', entrepriseId, 'ecritures_comptables'),
          where('entrepriseId', '==', entrepriseId),
          where('exerciceId', '==', exerciceId),
          limit(600)
        )
      : query(
          collection(db, 'entreprises', entrepriseId, 'ecritures_comptables'),
          where('entrepriseId', '==', entrepriseId),
          limit(600)
        );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const e = d.data() as EcriturePartieDouble;
        return {
          ...e,
          lignes: (e.lignes || []).map((l) => ({
            ...l,
            compteNumero: normalizeCompteNumero(l.compteNumero),
          })),
        };
      })
      .sort(
        (a, b) =>
          b.dateEcriture.localeCompare(a.dateEcriture) ||
          b.numeroPiece.localeCompare(a.numeroPiece, 'fr')
      );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function generateNextNumeroPiece(
  journalCode: string,
  exerciceCode: string,
  existingEcritures: EcriturePartieDouble[]
): string {
  const prefix = `${journalCode}-${exerciceCode}-`;
  let maxSeq = 0;
  for (const e of existingEcritures) {
    if ((e.numeroPiece || '').startsWith(prefix)) {
      const tail = Number(e.numeroPiece.slice(prefix.length));
      if (!Number.isNaN(tail) && tail > maxSeq) {
        maxSeq = tail;
      }
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

export async function saveEcriturePartieDouble(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  exercice: ExerciceComptable;
  journal: JournalComptable;
  existingEcritures: EcriturePartieDouble[];
  activeComptes?: CompteComptable[];
  id?: string;
  dateEcriture: string;
  libelle: string;
  referenceExterne?: string;
  lignes: LigneEcriturePartieDouble[];
  statutTarget: StatutEcriturePartieDouble;
  origine?: OrigineEcriturePartieDouble;
  sourceRefId?: string;
}): Promise<EcriturePartieDouble> {
  const { entrepriseId, actor, exercice, journal, existingEcritures } = params;
  const caps = getComptaCapabilities(actor.role);

  if (params.statutTarget === 'Validée' && !caps.canValidate) {
    throw new Error(
      'Votre rôle permet uniquement l’enregistrement en Brouillon. La validation définitive est réservée au Chef Comptable ou à l’Administrateur.'
    );
  }
  if (!caps.canDraft) {
    throw new Error('Votre profil est en lecture seule et ne permet pas la saisie d’écritures.');
  }

  if (exercice.statut !== 'Ouvert') {
    throw new Error(
      `Exercice ${exercice.code} clôturé : toute saisie ou modification d’écriture est bloquée.`
    );
  }
  if (journal.statut !== 'Actif') {
    throw new Error(`Le journal ${journal.code} est inactif.`);
  }
  if (!params.dateEcriture) {
    throw new Error('La date d’écriture est obligatoire.');
  }
  if (params.dateEcriture < exercice.dateDebut || params.dateEcriture > exercice.dateFin) {
    throw new Error(
      `La date (${params.dateEcriture}) est hors de la période de l’exercice ${exercice.code} (${exercice.dateDebut} au ${exercice.dateFin}).`
    );
  }

  const libelle = params.libelle.trim();
  if (libelle.length < 2) {
    throw new Error('Le libellé général de l’écriture est obligatoire.');
  }

  // Contrôle bloquant de l'équilibre Débit = Crédit en FCFA sans décimales
  const { lignes, totalDebit, totalCredit } = assertBalancedDoubleEntry(params.lignes);

  if (params.activeComptes && params.activeComptes.length > 0) {
    const activeNums = new Set(params.activeComptes.map((c) => c.numero));
    for (const l of lignes) {
      if (!activeNums.has(l.compteNumero) && !SYSCOHADA_CATALOG_MAP.has(l.compteNumero)) {
        throw new Error(
          `Le compte ${l.compteNumero} n’existe pas ou est inactif dans le Plan comptable SYSCOHADA.`
        );
      }
    }
  }

  const isNew = !params.id;
  const id = params.id || generateSafeId('epd');
  let existingDoc: EcriturePartieDouble | undefined;

  if (!isNew) {
    const snap = await getDoc(doc(db, 'entreprises', entrepriseId, 'ecritures_comptables', id));
    if (!snap.exists()) {
      throw new Error('Écriture introuvable.');
    }
    existingDoc = snap.data() as EcriturePartieDouble;
    if (existingDoc.statut === 'Validée') {
      throw new Error(
        `Action refusée : l’écriture ${existingDoc.numeroPiece} est déjà VALIDÉE et immuable. Utilisez le bouton « Extourner » pour effectuer une contre-passation.`
      );
    }
  }

  const numeroPiece =
    existingDoc?.numeroPiece ||
    generateNextNumeroPiece(journal.code, exercice.code, existingEcritures);

  const now = serverTimestamp();
  const today = getTodayISO();
  const valider = params.statutTarget === 'Validée';

  if (valider && computeTreasuryDeltaByAccount(lignes).size > 0) {
    const freshSnap = await getDocs(
      query(
        collection(db, 'entreprises', entrepriseId, 'ecritures_comptables'),
        where('entrepriseId', '==', entrepriseId),
        limit(1000)
      )
    );
    const freshEcritures = freshSnap.docs.map((d) => d.data() as EcriturePartieDouble);
    assertSufficientTreasuryForDoubleEntry({
      existingEcritures: freshEcritures,
      lignes,
      excludeIds: existingDoc ? [existingDoc.id] : [],
    });
  }

  const payload = {
    id,
    entrepriseId,
    exerciceId: exercice.id,
    exerciceCode: exercice.code,
    journalId: journal.id,
    journalCode: journal.code,
    numeroPiece,
    dateEcriture: params.dateEcriture,
    mois: params.dateEcriture.slice(0, 7),
    libelle: libelle.slice(0, 250),
    referenceExterne: (params.referenceExterne || '').trim().slice(0, 80),
    lignes,
    totalDebit,
    totalCredit,
    statut: params.statutTarget,
    origine: params.origine || existingDoc?.origine || 'MANUELLE',
    sourceRefId: (params.sourceRefId || existingDoc?.sourceRefId || '').slice(0, 128),
    estExtourne: false,
    ecritureOrigineId: '',
    ecritureOriginePiece: '',
    extourneeParId: '',
    extourneeParPiece: '',
    motifExtourne: '',
    valideeParUid: valider ? actor.uid : '',
    valideeParNom: valider ? actor.nom : '',
    valideeLe: valider ? today : '',
    creeParUid: existingDoc?.creeParUid || actor.uid,
    creeParNom: existingDoc?.creeParNom || actor.nom,
    modifieParUid: actor.uid,
    modifieParNom: actor.nom,
    updatedAt: now,
  };

  const batch = writeBatch(db);
  const ref = doc(db, 'entreprises', entrepriseId, 'ecritures_comptables', id);
  if (isNew) {
    batch.set(ref, {
      ...payload,
      createdAt: now,
    });
  } else {
    batch.update(ref, payload);
  }

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: valider ? 'ACTIVATION' : isNew ? 'CREATION' : 'MODIFICATION',
    module: 'Comptabilité Partie Double',
    cibleId: id,
    cibleLabel: `${numeroPiece} — ${libelle}`,
    details: `${params.statutTarget} · Débit/Crédit : ${formatFCFA(totalDebit)} (${lignes.length} lignes)`,
    avant: existingDoc
      ? `${existingDoc.statut} · ${formatFCFA(existingDoc.totalDebit)} (${existingDoc.lignes.length} lignes)`
      : '',
    apres: `${params.statutTarget} · ${formatFCFA(totalDebit)} (${lignes.length} lignes)`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/ecritures_comptables/${id}`);
  }

  return {
    ...payload,
    createdAt: existingDoc?.createdAt || Timestamp.now(),
    updatedAt: Timestamp.now(),
  };
}

export async function validerEcriturePartieDouble(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  exercice: ExerciceComptable;
  ecriture: EcriturePartieDouble;
}): Promise<void> {
  const { entrepriseId, actor, exercice, ecriture } = params;
  if (!getComptaCapabilities(actor.role).canValidate) {
    throw new Error('Validation refusée : seul un Chef Comptable ou Administrateur peut valider définitivement une écriture.');
  }
  if (exercice.statut !== 'Ouvert') {
    throw new Error(`Exercice ${exercice.code} clôturé : validation impossible.`);
  }
  if (ecriture.statut !== 'Brouillon') {
    throw new Error(`L’écriture ${ecriture.numeroPiece} est déjà validée.`);
  }

  assertBalancedDoubleEntry(ecriture.lignes);

  const freshSnap = await getDocs(
    query(
      collection(db, 'entreprises', entrepriseId, 'ecritures_comptables'),
      where('entrepriseId', '==', entrepriseId),
      limit(1000)
    )
  );
  const freshEcritures = freshSnap.docs.map((d) => d.data() as EcriturePartieDouble);
  assertSufficientTreasuryForDoubleEntry({
    existingEcritures: freshEcritures,
    lignes: ecriture.lignes,
    excludeIds: [ecriture.id],
  });

  const now = serverTimestamp();
  const batch = writeBatch(db);
  batch.update(doc(db, 'entreprises', entrepriseId, 'ecritures_comptables', ecriture.id), {
    statut: 'Validée',
    valideeParUid: actor.uid,
    valideeParNom: actor.nom,
    valideeLe: getTodayISO(),
    modifieParUid: actor.uid,
    modifieParNom: actor.nom,
    updatedAt: now,
  });

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'ACTIVATION',
    module: 'Comptabilité Partie Double',
    cibleId: ecriture.id,
    cibleLabel: `Validation ${ecriture.numeroPiece}`,
    details: `Écriture rendue immuable (${formatFCFA(ecriture.totalDebit)}).`,
    avant: `Statut : Brouillon · ${formatFCFA(ecriture.totalDebit)}`,
    apres: `Statut : Validée (immuable) · ${formatFCFA(ecriture.totalDebit)}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `entreprises/${entrepriseId}/ecritures_comptables/${ecriture.id}`
    );
  }
}

export async function deleteBrouillonPartieDouble(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  ecriture: EcriturePartieDouble;
}): Promise<void> {
  const { entrepriseId, actor, ecriture } = params;
  if (!getComptaCapabilities(actor.role).canDraft) {
    throw new Error('Action refusée : votre rôle est en lecture seule.');
  }
  if (ecriture.statut !== 'Brouillon') {
    throw new Error(
      `Suppression interdite : l’écriture ${ecriture.numeroPiece} est validée et immuable. Utilisez la fonction « Extourner ».`
    );
  }

  const batch = writeBatch(db);
  batch.delete(doc(db, 'entreprises', entrepriseId, 'ecritures_comptables', ecriture.id));
  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'SUPPRESSION',
    module: 'Comptabilité Partie Double',
    cibleId: ecriture.id,
    cibleLabel: `Brouillon ${ecriture.numeroPiece} — ${ecriture.libelle}`,
    details: `Montant : ${formatFCFA(ecriture.totalDebit)}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `entreprises/${entrepriseId}/ecritures_comptables/${ecriture.id}`
    );
  }
}

export async function extournerEcriturePartieDouble(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  exercice: ExerciceComptable;
  ecritureOrigine: EcriturePartieDouble;
  existingEcritures: EcriturePartieDouble[];
  dateExtourne: string;
  motif: string;
}): Promise<EcriturePartieDouble> {
  const { entrepriseId, actor, exercice, ecritureOrigine, existingEcritures } = params;
  if (!getComptaCapabilities(actor.role).canExtourne) {
    throw new Error('Contre-passation refusée : seul un Chef Comptable ou Administrateur peut extourner une écriture validée.');
  }

  if (exercice.statut !== 'Ouvert') {
    throw new Error(`Exercice ${exercice.code} clôturé : contre-passation impossible.`);
  }
  if (ecritureOrigine.statut !== 'Validée') {
    throw new Error('Seule une écriture VALIDÉE fait l’objet d’une extourne. Un brouillon peut être directement modifié ou supprimé.');
  }
  if (ecritureOrigine.extourneeParId) {
    throw new Error(
      `L’écriture ${ecritureOrigine.numeroPiece} a déjà été extournée par la pièce ${ecritureOrigine.extourneeParPiece || ecritureOrigine.extourneeParId}.`
    );
  }
  if (ecritureOrigine.estExtourne) {
    throw new Error('Une écriture d’extourne ne peut pas être extournée à son tour.');
  }

  const motif = params.motif.trim();
  if (motif.length < 3) {
    throw new Error('Veuillez saisir le motif de l’extourne (contre-passation).');
  }
  if (params.dateExtourne < exercice.dateDebut || params.dateExtourne > exercice.dateFin) {
    throw new Error(
      `La date d’extourne (${params.dateExtourne}) doit appartenir à l’exercice ouvert ${exercice.code}.`
    );
  }

  const extourneLignesRaw = buildExtourneLignes(ecritureOrigine.lignes, ecritureOrigine.numeroPiece);
  const { lignes, totalDebit, totalCredit } = assertBalancedDoubleEntry(extourneLignesRaw);

  const freshSnap = await getDocs(
    query(
      collection(db, 'entreprises', entrepriseId, 'ecritures_comptables'),
      where('entrepriseId', '==', entrepriseId),
      limit(1000)
    )
  );
  const freshEcritures = freshSnap.docs.map((d) => d.data() as EcriturePartieDouble);
  assertSufficientTreasuryForDoubleEntry({
    existingEcritures: freshEcritures,
    lignes,
  });

  const extourneId = generateSafeId('ext');
  const extournePiece = generateNextNumeroPiece(
    ecritureOrigine.journalCode,
    exercice.code,
    existingEcritures
  );
  const now = serverTimestamp();
  const today = getTodayISO();

  const extournePayload: Omit<EcriturePartieDouble, 'createdAt' | 'updatedAt'> & {
    createdAt: ReturnType<typeof serverTimestamp>;
    updatedAt: ReturnType<typeof serverTimestamp>;
  } = {
    id: extourneId,
    entrepriseId,
    exerciceId: exercice.id,
    exerciceCode: exercice.code,
    journalId: ecritureOrigine.journalId,
    journalCode: ecritureOrigine.journalCode,
    numeroPiece: extournePiece,
    dateEcriture: params.dateExtourne,
    mois: params.dateExtourne.slice(0, 7),
    libelle: `Extourne ${ecritureOrigine.numeroPiece} — ${motif}`.slice(0, 240),
    referenceExterne: ecritureOrigine.numeroPiece,
    lignes,
    totalDebit,
    totalCredit,
    statut: 'Validée',
    origine: 'EXTOURNE',
    sourceRefId: ecritureOrigine.id,
    estExtourne: true,
    ecritureOrigineId: ecritureOrigine.id,
    ecritureOriginePiece: ecritureOrigine.numeroPiece,
    extourneeParId: '',
    extourneeParPiece: '',
    motifExtourne: motif,
    valideeParUid: actor.uid,
    valideeParNom: actor.nom,
    valideeLe: today,
    creeParUid: actor.uid,
    creeParNom: actor.nom,
    modifieParUid: actor.uid,
    modifieParNom: actor.nom,
    createdAt: now,
    updatedAt: now,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'entreprises', entrepriseId, 'ecritures_comptables', extourneId), extournePayload);
  batch.update(doc(db, 'entreprises', entrepriseId, 'ecritures_comptables', ecritureOrigine.id), {
    extourneeParId: extourneId,
    extourneeParPiece: extournePiece,
    modifieParUid: actor.uid,
    modifieParNom: actor.nom,
    updatedAt: now,
  });

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'CORRECTION',
    module: 'Comptabilité Partie Double',
    cibleId: ecritureOrigine.id,
    cibleLabel: `Extourne ${ecritureOrigine.numeroPiece} → ${extournePiece}`,
    details: `Motif : ${motif} · Montant contre-passé : ${formatFCFA(totalDebit)}`,
    avant: `${ecritureOrigine.numeroPiece} active (${formatFCFA(ecritureOrigine.totalDebit)})`,
    apres: `Extournée par ${extournePiece} (${formatFCFA(totalDebit)})`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `entreprises/${entrepriseId}/ecritures_comptables/${extourneId}`
    );
  }

  return {
    ...extournePayload,
    createdAt: undefined,
    updatedAt: undefined,
  };
}

// -----------------------------------------------------------------------------
// 5. Migration BD idempotente sans perte de données (Initialisation Phase 1)
// -----------------------------------------------------------------------------
export interface MigrationPhase1Report {
  exerciceCree: string | null;
  comptesAjoutes: number;
  comptesTiersSynchronises: number;
  journauxAjoutes: number;
}

export async function initOrMigrateComptabiliteSYSCOHADA(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
}): Promise<MigrationPhase1Report> {
  const { entrepriseId, actor } = params;
  if (!getComptaCapabilities(actor.role).canManagePlanJournaux) {
    throw new Error('Action réservée à l’Administrateur ou au Chef Comptable.');
  }

  const [exercices, comptes, journaux, tiersList, ecritures] = await Promise.all([
    listExercices(entrepriseId),
    listComptesComptables(entrepriseId),
    listJournaux(entrepriseId),
    listTiers(entrepriseId),
    listEcrituresPartieDouble(entrepriseId),
  ]);

  const ops: Array<(batch: WriteBatch) => void> = [];
  const now = serverTimestamp();
  const currentYear = String(new Date().getFullYear());

  let exerciceCree: string | null = null;
  if (exercices.length === 0) {
    const exeId = `exe_${currentYear}`;
    exerciceCree = currentYear;
    ops.push((batch) => {
      batch.set(doc(db, 'entreprises', entrepriseId, 'exercices', exeId), {
        id: exeId,
        entrepriseId,
        code: currentYear,
        libelle: `Exercice ${currentYear}`,
        dateDebut: `${currentYear}-01-01`,
        dateFin: `${currentYear}-12-31`,
        statut: 'Ouvert',
        estCourant: true,
        clotureParNom: '',
        dateCloture: '',
        creeParUid: actor.uid,
        creeParNom: actor.nom,
        modifieParUid: actor.uid,
        modifieParNom: actor.nom,
        createdAt: now,
        updatedAt: now,
      });
    });
  }

  const usedNums = new Set<string>();
  ecritures.forEach((e) =>
    (e.lignes || []).forEach((l) => usedNums.add(normalizeCompteNumero(l.compteNumero)))
  );

  // Nettoyage des comptes PCG français non utilisés dans les écritures historiques
  for (const c of comptes) {
    if (isFrenchPcgAccountCode(c.numero) && !usedNums.has(c.numero)) {
      if (!c.estSysteme) {
        ops.push((batch) => {
          batch.delete(doc(db, 'entreprises', entrepriseId, 'comptes_comptables', c.id));
        });
      } else if (c.statut !== 'Inactif') {
        ops.push((batch) => {
          batch.update(doc(db, 'entreprises', entrepriseId, 'comptes_comptables', c.id), {
            statut: 'Inactif',
            modifieParUid: actor.uid,
            modifieParNom: actor.nom,
            updatedAt: now,
          });
        });
      }
    }
  }

  const existingNums = new Set(
    comptes.filter((c) => !isFrenchPcgAccountCode(c.numero) || usedNums.has(c.numero)).map((c) => c.numero)
  );
  let comptesAjoutes = 0;

  for (const seed of SYSCOHADA_DEFAULT_COMPTES) {
    if (existingNums.has(seed.numero)) continue;
    existingNums.add(seed.numero);
    const cptId = `cpt_${seed.numero}`;
    comptesAjoutes += 1;
    ops.push((batch) => {
      batch.set(doc(db, 'entreprises', entrepriseId, 'comptes_comptables', cptId), {
        id: cptId,
        entrepriseId,
        numero: seed.numero,
        intitule: seed.intitule,
        classe: seed.classe,
        sensNormal: seed.sensNormal,
        lettrable: seed.lettrable,
        estCollectif: Boolean(seed.estCollectif),
        tiersId: '',
        statut: 'Actif',
        estSysteme: Boolean(seed.estSysteme),
        creeParUid: actor.uid,
        creeParNom: actor.nom,
        modifieParUid: actor.uid,
        modifieParNom: actor.nom,
        createdAt: now,
        updatedAt: now,
      });
    });
  }

  // Synchronisation sans perte des comptes auxiliaires 411xxx / 401xxx issus des Tiers existants
  let comptesTiersSynchronises = 0;
  for (const t of tiersList as Tiers[]) {
    if (t.compteClient && !existingNums.has(t.compteClient) && /^[1-8][0-9]{1,11}$/.test(t.compteClient)) {
      existingNums.add(t.compteClient);
      const cptId = `cpt_${t.compteClient}`;
      comptesTiersSynchronises += 1;
      ops.push((batch) => {
        batch.set(doc(db, 'entreprises', entrepriseId, 'comptes_comptables', cptId), {
          id: cptId,
          entrepriseId,
          numero: t.compteClient!,
          intitule: `Client — ${t.nom}`.slice(0, 180),
          classe: 4,
          sensNormal: 'Débit',
          lettrable: true,
          estCollectif: false,
          tiersId: t.id,
          statut: t.statut === 'Archivé' ? 'Inactif' : 'Actif',
          estSysteme: false,
          creeParUid: actor.uid,
          creeParNom: actor.nom,
          modifieParUid: actor.uid,
          modifieParNom: actor.nom,
          createdAt: now,
          updatedAt: now,
        });
      });
    }
    if (
      t.compteFournisseur &&
      !existingNums.has(t.compteFournisseur) &&
      /^[1-8][0-9]{1,11}$/.test(t.compteFournisseur)
    ) {
      existingNums.add(t.compteFournisseur);
      const cptId = `cpt_${t.compteFournisseur}`;
      comptesTiersSynchronises += 1;
      ops.push((batch) => {
        batch.set(doc(db, 'entreprises', entrepriseId, 'comptes_comptables', cptId), {
          id: cptId,
          entrepriseId,
          numero: t.compteFournisseur!,
          intitule: `Fournisseur — ${t.nom}`.slice(0, 180),
          classe: 4,
          sensNormal: 'Crédit',
          lettrable: true,
          estCollectif: false,
          tiersId: t.id,
          statut: t.statut === 'Archivé' ? 'Inactif' : 'Actif',
          estSysteme: false,
          creeParUid: actor.uid,
          creeParNom: actor.nom,
          modifieParUid: actor.uid,
          modifieParNom: actor.nom,
          createdAt: now,
          updatedAt: now,
        });
      });
    }
  }

  const existingJournalCodes = new Set(journaux.map((j) => j.code));
  let journauxAjoutes = 0;
  for (const j of DEFAULT_JOURNAUX_SYSCOHADA) {
    if (existingJournalCodes.has(j.code)) continue;
    existingJournalCodes.add(j.code);
    const jrnId = `jrn_${j.code.toLowerCase()}`;
    journauxAjoutes += 1;
    ops.push((batch) => {
      batch.set(doc(db, 'entreprises', entrepriseId, 'journaux', jrnId), {
        id: jrnId,
        entrepriseId,
        code: j.code,
        libelle: j.libelle,
        type: j.type,
        compteContrepartie: j.compteContrepartie || '',
        statut: 'Actif',
        creeParUid: actor.uid,
        creeParNom: actor.nom,
        modifieParUid: actor.uid,
        modifieParNom: actor.nom,
        createdAt: now,
        updatedAt: now,
      });
    });
  }

  if (ops.length > 0) {
    ops.push((batch) => {
      addAuditToBatch(batch, {
        entrepriseId,
        acteurUid: actor.uid,
        acteurNom: actor.nom,
        acteurRole: actor.role,
        action: 'CREATION',
        module: 'Comptabilité SYSCOHADA',
        cibleId: entrepriseId,
        cibleLabel: 'Initialisation / Migration SYSCOHADA révisé (Phase 1)',
        details: `Exercice: ${exerciceCree || 'existant'} · Comptes ajoutés: ${comptesAjoutes} (+${comptesTiersSynchronises} tiers) · Journaux: ${journauxAjoutes}`,
      });
    });

    try {
      await commitBatchesChunked(ops);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/comptes_comptables`);
    }
  }

  return {
    exerciceCree,
    comptesAjoutes,
    comptesTiersSynchronises,
    journauxAjoutes,
  };
}

// -----------------------------------------------------------------------------
// 6. Données de démo Phase 1 (Congo-Brazzaville / FCFA)
// -----------------------------------------------------------------------------
export async function seedDemoComptabilitePhase1(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  exercice: ExerciceComptable;
  journaux: JournalComptable[];
  existingEcritures: EcriturePartieDouble[];
}): Promise<number> {
  const { entrepriseId, actor, exercice, journaux, existingEcritures } = params;
  if (!getComptaCapabilities(actor.role).canValidate) {
    throw new Error('Action réservée à l’Administrateur ou au Chef Comptable.');
  }

  if (exercice.statut !== 'Ouvert') {
    throw new Error(`Impossible de charger des écritures de démo sur l’exercice clôturé ${exercice.code}.`);
  }

  const alreadySeeded = existingEcritures.some((e) => e.origine === 'DEMO' || (e.sourceRefId || '').startsWith('demo_p1_'));
  if (alreadySeeded) {
    throw new Error(`Le jeu de démonstration Phase 1 est déjà présent sur l’exercice ${exercice.code}.`);
  }

  const findJournal = (code: string) => journaux.find((j) => j.code === code) || journaux[0];
  const jAN = findJournal('AN');
  const jVTE = findJournal('VTE');
  const jBQ = findJournal('BQ');
  const jACH = findJournal('ACH');
  const jOD = findJournal('OD');

  if (!jAN || !jVTE || !jBQ || !jACH || !jOD) {
    throw new Error('Veuillez d’abord initialiser les journaux comptables SYSCOHADA.');
  }

  const year = exercice.code.slice(0, 4);
  const now = serverTimestamp();
  const today = getTodayISO();

  const d1 = `${year}-01-05`;
  const d2 = `${year}-02-12`;
  const d3 = `${year}-02-18`;
  const d4 = `${year}-03-04`;
  const d5 = `${year}-03-05`;
  const d6 = `${year}-03-20`;

  const demoSpecs: Array<{
    id: string;
    sourceRefId: string;
    journal: JournalComptable;
    numeroPiece: string;
    dateEcriture: string;
    libelle: string;
    referenceExterne: string;
    statut: StatutEcriturePartieDouble;
    estExtourne: boolean;
    ecritureOrigineId?: string;
    ecritureOriginePiece?: string;
    extourneeParId?: string;
    extourneeParPiece?: string;
    motifExtourne?: string;
    lignes: LigneEcriturePartieDouble[];
  }> = [
    {
      id: generateSafeId('epd'),
      sourceRefId: 'demo_p1_ouverture',
      journal: jAN,
      numeroPiece: `AN-${exercice.code}-0001`,
      dateEcriture: d1,
      libelle: 'À-nouveaux d’ouverture — Capital social et trésorerie initiale',
      referenceExterne: 'PV-AG-001',
      statut: 'Validée',
      estExtourne: false,
      lignes: [
        { ordre: 1, compteNumero: '521', compteIntitule: 'Banques locales', tiersId: '', tiersNom: '', libelle: 'Solde banque d’ouverture', debit: 5000000, credit: 0 },
        { ordre: 2, compteNumero: '571', compteIntitule: 'Caisse', tiersId: '', tiersNom: '', libelle: 'Encaisse siège d’ouverture', debit: 500000, credit: 0 },
        { ordre: 3, compteNumero: '101', compteIntitule: 'Capital social', tiersId: '', tiersNom: '', libelle: 'Capital social libéré', debit: 0, credit: 5500000 },
      ],
    },
    {
      id: generateSafeId('epd'),
      sourceRefId: 'demo_p1_vente',
      journal: jVTE,
      numeroPiece: `VTE-${exercice.code}-0001`,
      dateEcriture: d2,
      libelle: 'Facture prestation de services — Client Brazza Services SARL (TVA 18 %)',
      referenceExterne: `FA-${year}-001`,
      statut: 'Validée',
      estExtourne: false,
      lignes: [
        { ordre: 1, compteNumero: '411', compteIntitule: 'Clients', tiersId: '', tiersNom: 'Brazza Services SARL', libelle: 'Créance TTC Brazza Services', debit: 1180000, credit: 0 },
        { ordre: 2, compteNumero: '706', compteIntitule: 'Services vendus', tiersId: '', tiersNom: '', libelle: 'Prestation conseil HT', debit: 0, credit: 1000000 },
        { ordre: 3, compteNumero: '4432', compteIntitule: 'TVA facturée sur prestations de services', tiersId: '', tiersNom: '', libelle: 'TVA collectée 18 %', debit: 0, credit: 180000 },
      ],
    },
    {
      id: generateSafeId('epd'),
      sourceRefId: 'demo_p1_encaissement',
      journal: jBQ,
      numeroPiece: `BQ-${exercice.code}-0001`,
      dateEcriture: d3,
      libelle: 'Encaissement virement client Brazza Services SARL',
      referenceExterne: 'VIR-BZV-442',
      statut: 'Validée',
      estExtourne: false,
      lignes: [
        { ordre: 1, compteNumero: '521', compteIntitule: 'Banques locales', tiersId: '', tiersNom: '', libelle: 'Virement reçu Brazza Services', debit: 1180000, credit: 0 },
        { ordre: 2, compteNumero: '411', compteIntitule: 'Clients', tiersId: '', tiersNom: 'Brazza Services SARL', libelle: 'Règlement FA-001', debit: 0, credit: 1180000 },
      ],
    },
  ];

  // Paire Achat + Extourne de démonstration
  const achatOrigId = generateSafeId('epd');
  const achatExtId = generateSafeId('ext');
  const achatOrigPiece = `ACH-${exercice.code}-0001`;
  const achatExtPiece = `ACH-${exercice.code}-0002`;

  demoSpecs.push({
    id: achatOrigId,
    sourceRefId: 'demo_p1_achat_err',
    journal: jACH,
    numeroPiece: achatOrigPiece,
    dateEcriture: d4,
    libelle: 'Achat fournitures informatiques (erreur de compte corrigée par extourne)',
    referenceExterne: `FF-${year}-019`,
    statut: 'Validée',
    estExtourne: false,
    extourneeParId: achatExtId,
    extourneeParPiece: achatExtPiece,
    lignes: [
      { ordre: 1, compteNumero: '601', compteIntitule: 'Achats de marchandises', tiersId: '', tiersNom: '', libelle: 'Imputation erronée en 601', debit: 250000, credit: 0 },
      { ordre: 2, compteNumero: '4452', compteIntitule: 'TVA récupérable sur achats', tiersId: '', tiersNom: '', libelle: 'TVA déductible 18 %', debit: 45000, credit: 0 },
      { ordre: 3, compteNumero: '401', compteIntitule: 'Fournisseurs, dettes en compte', tiersId: '', tiersNom: 'Congo Bureautique', libelle: 'Dette fournisseur TTC', debit: 0, credit: 295000 },
    ],
  });

  demoSpecs.push({
    id: achatExtId,
    sourceRefId: 'demo_p1_achat_ext',
    journal: jACH,
    numeroPiece: achatExtPiece,
    dateEcriture: d5,
    libelle: `Extourne ${achatOrigPiece} — Reclassement vers 605 Autres achats`,
    referenceExterne: achatOrigPiece,
    statut: 'Validée',
    estExtourne: true,
    ecritureOrigineId: achatOrigId,
    ecritureOriginePiece: achatOrigPiece,
    motifExtourne: 'Reclassement vers 605 Autres achats',
    lignes: [
      { ordre: 1, compteNumero: '601', compteIntitule: 'Achats de marchandises', tiersId: '', tiersNom: '', libelle: `Extourne ${achatOrigPiece} — Imputation erronée en 601`, debit: 0, credit: 250000 },
      { ordre: 2, compteNumero: '4452', compteIntitule: 'TVA récupérable sur achats', tiersId: '', tiersNom: '', libelle: `Extourne ${achatOrigPiece} — TVA déductible 18 %`, debit: 0, credit: 45000 },
      { ordre: 3, compteNumero: '401', compteIntitule: 'Fournisseurs, dettes en compte', tiersId: '', tiersNom: 'Congo Bureautique', libelle: `Extourne ${achatOrigPiece} — Dette fournisseur TTC`, debit: 295000, credit: 0 },
    ],
  });

  demoSpecs.push({
    id: generateSafeId('epd'),
    sourceRefId: 'demo_p1_brouillon_od',
    journal: jOD,
    numeroPiece: `OD-${exercice.code}-0001`,
    dateEcriture: d6,
    libelle: 'Loyer mensuel bureaux siège (Brouillon à valider)',
    referenceExterne: `LOY-${year}-03`,
    statut: 'Brouillon',
    estExtourne: false,
    lignes: [
      { ordre: 1, compteNumero: '622', compteIntitule: 'Locations et charges locatives', tiersId: '', tiersNom: '', libelle: 'Loyer bureaux mars', debit: 350000, credit: 0 },
      { ordre: 2, compteNumero: '401', compteIntitule: 'Fournisseurs, dettes en compte', tiersId: '', tiersNom: 'SCI Centre-Ville', libelle: 'Loyer à payer bailleur', debit: 0, credit: 350000 },
    ],
  });

  const batch = writeBatch(db);
  for (const spec of demoSpecs) {
    const checked = assertBalancedDoubleEntry(spec.lignes);
    batch.set(doc(db, 'entreprises', entrepriseId, 'ecritures_comptables', spec.id), {
      id: spec.id,
      entrepriseId,
      exerciceId: exercice.id,
      exerciceCode: exercice.code,
      journalId: spec.journal.id,
      journalCode: spec.journal.code,
      numeroPiece: spec.numeroPiece,
      dateEcriture: spec.dateEcriture,
      mois: spec.dateEcriture.slice(0, 7),
      libelle: spec.libelle,
      referenceExterne: spec.referenceExterne,
      lignes: checked.lignes,
      totalDebit: checked.totalDebit,
      totalCredit: checked.totalCredit,
      statut: spec.statut,
      origine: spec.estExtourne ? 'EXTOURNE' : 'DEMO',
      sourceRefId: spec.sourceRefId,
      estExtourne: spec.estExtourne,
      ecritureOrigineId: spec.ecritureOrigineId || '',
      ecritureOriginePiece: spec.ecritureOriginePiece || '',
      extourneeParId: spec.extourneeParId || '',
      extourneeParPiece: spec.extourneeParPiece || '',
      motifExtourne: spec.motifExtourne || '',
      valideeParUid: spec.statut === 'Validée' ? actor.uid : '',
      valideeParNom: spec.statut === 'Validée' ? actor.nom : '',
      valideeLe: spec.statut === 'Validée' ? today : '',
      creeParUid: actor.uid,
      creeParNom: actor.nom,
      modifieParUid: actor.uid,
      modifieParNom: actor.nom,
      createdAt: now,
      updatedAt: now,
    });
  }

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'CREATION',
    module: 'Comptabilité SYSCOHADA',
    cibleId: exercice.id,
    cibleLabel: `Jeu de démo Phase 1 — Exercice ${exercice.code}`,
    details: `${demoSpecs.length} écritures en partie double équilibrées créées (dont 1 extourne et 1 brouillon).`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/ecritures_comptables`);
  }

  return demoSpecs.length;
}
