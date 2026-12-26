import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { MONTANT_MIN_1_ERROR, validateMontantFCFA } from '../lib/fcfa';
import { normalizeCompteNumero } from '../lib/syscohadaPlanComptable';
import {
  assertSufficientTreasuryForBatchOutflow,
  assertSufficientTreasuryForCaisseDelete,
  assertSufficientTreasuryForCaisseSave,
} from '../lib/tresorerieGuard';
import {
  assertEcritureTiersCoherence,
  assertFactureTiersCoherence,
  checkOwnCompanyConflict,
  computeNextCompteSYSCOHADA,
  findDuplicateTiers,
  normalizePhoneTiers,
  normalizeTiersEntity,
  sanitizeFieldAgainstPlaceholder,
  validateEmailTiers,
} from '../lib/syscohadaUtils';
import {
  BulletinPaie,
  calculatePaieBreakdown,
  calculateSeniorityYears,
  ConditionsPaiementTiers,
  EcritureComptable,
  Entreprise,
  FactureTiers,
  getMonthLabelFR,
  getTodayISO,
  ModePaiement,
  Presence,
  ROLE_PERMISSIONS,
  SalarieComplet,
  SensFactureTiers,
  StatutTiers,
  Tiers,
  TypeEcriture,
  TypeTiers,
  UtilisateurEntreprise,
} from '../types';
import { addAuditToBatch, generateSafeId } from './auditService';
import {
  appendAutoEcritureToBatch,
  appendAutoExtourneToBatch,
  appendPaieDoubleEntriesToBatch,
  appendPaiePaiementEntryToBatch,
  appendPaieValidationEntryToBatch,
  buildCaisseOrPaiementDoubleEntryInput,
  buildFactureDoubleEntryInput,
  ensureComptaAutoContext,
  resolveOpenExerciceForDate,
} from './comptaAutoService';

// -----------------------------------------------------------------------------
// Clients & Fournisseurs (Tiers SYSCOHADA)
// -----------------------------------------------------------------------------
function needsLegacyMigration(raw: Partial<Tiers>): boolean {
  if (!raw.statut || !raw.conditionsPaiement) return true;
  const type = raw.type || 'Client';
  if ((type === 'Client' || type === 'Les deux') && !raw.compteClient) return true;
  if ((type === 'Fournisseur' || type === 'Les deux') && !raw.compteFournisseur) return true;
  return false;
}

export async function listTiersWithMeta(
  entrepriseId: string
): Promise<{ tiers: Tiers[]; legacyCount: number }> {
  const path = `entreprises/${entrepriseId}/tiers`;
  try {
    const q = query(
      collection(db, 'entreprises', entrepriseId, 'tiers'),
      where('entrepriseId', '==', entrepriseId),
      limit(300)
    );
    const snap = await getDocs(q);
    let legacyCount = 0;
    const rawList = snap.docs
      .map((d) => {
        const data = d.data() as Tiers;
        if (needsLegacyMigration(data)) legacyCount += 1;
        return data;
      })
      .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));

    const tiers = rawList.map((raw, idx) => normalizeTiersEntity(raw, idx));
    return { tiers, legacyCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listTiers(entrepriseId: string): Promise<Tiers[]> {
  const res = await listTiersWithMeta(entrepriseId);
  return res.tiers;
}

export async function migrateLegacyTiers(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
}): Promise<number> {
  const { entrepriseId, actor } = params;
  const path = `entreprises/${entrepriseId}/tiers`;
  try {
    const q = query(
      collection(db, 'entreprises', entrepriseId, 'tiers'),
      where('entrepriseId', '==', entrepriseId),
      limit(300)
    );
    const snap = await getDocs(q);
    const docsData = snap.docs
      .map((d) => d.data() as Tiers)
      .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));

    const batch = writeBatch(db);
    const now = serverTimestamp();
    let updatedCount = 0;

    // On construit la liste au fur et à mesure pour éviter les doublons de comptes 411/401
    const workingList = [...docsData];
    for (let i = 0; i < workingList.length; i += 1) {
      const raw = workingList[i];
      if (!needsLegacyMigration(raw)) continue;

      const type: TypeTiers =
        raw.type === 'Fournisseur' || raw.type === 'Les deux' ? raw.type : 'Client';
      const needClient = type === 'Client' || type === 'Les deux';
      const needFourn = type === 'Fournisseur' || type === 'Les deux';

      const compteClient = needClient
        ? raw.compteClient || computeNextCompteSYSCOHADA('411', workingList, raw.id)
        : raw.compteClient || '';
      const compteFournisseur = needFourn
        ? raw.compteFournisseur || computeNextCompteSYSCOHADA('401', workingList, raw.id)
        : raw.compteFournisseur || '';

      workingList[i] = {
        ...raw,
        compteClient,
        compteFournisseur,
        conditionsPaiement: raw.conditionsPaiement || 'comptant',
        statut: raw.statut || 'Actif',
      };

      const telRes = normalizePhoneTiers(raw.telephone || '');
      batch.update(doc(db, 'entreprises', entrepriseId, 'tiers', raw.id), {
        type,
        nom: raw.nom.trim(),
        nomCommercial: sanitizeFieldAgainstPlaceholder(raw.nomCommercial),
        contactNom: sanitizeFieldAgainstPlaceholder(raw.contactNom),
        telephone: telRes.valid ? telRes.formatted : (raw.telephone || '').trim(),
        email: sanitizeFieldAgainstPlaceholder(raw.email),
        adresse: sanitizeFieldAgainstPlaceholder(raw.adresse),
        ville: sanitizeFieldAgainstPlaceholder(raw.ville),
        rccm: sanitizeFieldAgainstPlaceholder(raw.rccm),
        ifu: sanitizeFieldAgainstPlaceholder(raw.ifu),
        conditionsPaiement: raw.conditionsPaiement || 'comptant',
        compteClient,
        compteFournisseur,
        statut: raw.statut || 'Actif',
        notes: (raw.notes || '').trim(),
        modifieParNom: actor.nom,
        updatedAt: now,
      });
      updatedCount += 1;
    }

    if (updatedCount > 0) {
      addAuditToBatch(batch, {
        entrepriseId,
        acteurUid: actor.uid,
        acteurNom: actor.nom,
        acteurRole: actor.role,
        action: 'MODIFICATION',
        module: 'Clients & Fournisseurs',
        cibleId: entrepriseId,
        cibleLabel: 'Migration SYSCOHADA des tiers',
        details: `${updatedCount} fiche(s) tiers existante(s) complétée(s) sans perte de données.`,
      });
      await batch.commit();
    }
    return updatedCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveTiers(params: {
  entreprise: Entreprise;
  actor: UtilisateurEntreprise;
  existingTiers: Tiers[];
  id?: string;
  type: TypeTiers;
  nom: string;
  nomCommercial: string;
  contactNom: string;
  telephone: string;
  email: string;
  adresse: string;
  ville: string;
  rccm: string;
  ifu: string;
  conditionsPaiement: ConditionsPaiementTiers;
  statut: StatutTiers;
  notes: string;
}): Promise<void> {
  const { entreprise, actor, existingTiers } = params;
  if (ROLE_PERMISSIONS[actor.role].tiers !== 'write') {
    throw new Error('Action refusée : votre rôle ne permet pas de créer ou modifier des tiers.');
  }
  const entrepriseId = entreprise.id;
  const isNew = !params.id;
  const id = params.id || generateSafeId('trs');
  const now = serverTimestamp();

  const nom = sanitizeFieldAgainstPlaceholder(params.nom);
  const nomCommercial = sanitizeFieldAgainstPlaceholder(params.nomCommercial);
  const contactNom = sanitizeFieldAgainstPlaceholder(params.contactNom);
  const email = sanitizeFieldAgainstPlaceholder(params.email);
  const adresse = sanitizeFieldAgainstPlaceholder(params.adresse);
  const ville = sanitizeFieldAgainstPlaceholder(params.ville);
  const rccm = sanitizeFieldAgainstPlaceholder(params.rccm);
  const ifu = sanitizeFieldAgainstPlaceholder(params.ifu);
  const notes = sanitizeFieldAgainstPlaceholder(params.notes);

  if (nom.length < 2) {
    throw new Error('La raison sociale / le nom du tiers doit comporter au moins 2 caractères.');
  }

  const ownConflict = checkOwnCompanyConflict(entreprise, { nom, nomCommercial, ifu, rccm });
  if (ownConflict) {
    throw new Error(ownConflict);
  }

  // Blocage strict des doublons sur IFU/NIU ou RCCM
  const dupMatches = findDuplicateTiers(existingTiers, {
    id: params.id,
    nom,
    ifu,
    rccm,
    telephone: params.telephone,
  });
  const blockingIfu = dupMatches.find((m) => m.reasons.includes('ifu'));
  if (blockingIfu) {
    throw new Error(
      `Doublon bloquant : l’IFU/NIU « ${ifu} » est déjà attribué au tiers « ${blockingIfu.tiers.nom} ».`
    );
  }
  const blockingRccm = dupMatches.find((m) => m.reasons.includes('rccm'));
  if (blockingRccm) {
    throw new Error(
      `Doublon bloquant : le RCCM « ${rccm} » est déjà attribué au tiers « ${blockingRccm.tiers.nom} ».`
    );
  }

  const phoneCheck = normalizePhoneTiers(params.telephone);
  if (!phoneCheck.valid) {
    throw new Error(phoneCheck.error || 'Numéro de téléphone invalide.');
  }

  if (!validateEmailTiers(email)) {
    throw new Error('L’adresse e-mail saisie n’est pas valide.');
  }

  const previous = params.id ? existingTiers.find((t) => t.id === params.id) : undefined;
  const needsClient = params.type === 'Client' || params.type === 'Les deux';
  const needsFourn = params.type === 'Fournisseur' || params.type === 'Les deux';

  const compteClient = needsClient
    ? previous?.compteClient || computeNextCompteSYSCOHADA('411', existingTiers, id)
    : '';
  const compteFournisseur = needsFourn
    ? previous?.compteFournisseur || computeNextCompteSYSCOHADA('401', existingTiers, id)
    : '';

  const statut: StatutTiers = params.statut === 'Archivé' ? 'Archivé' : 'Actif';
  const archiveMeta =
    statut === 'Archivé'
      ? {
          archiveParNom: previous?.archiveParNom || actor.nom,
          archiveLe: previous?.archiveLe || getTodayISO(),
        }
      : {
          archiveParNom: '',
          archiveLe: '',
        };

  const payload = {
    type: params.type,
    nom,
    nomCommercial,
    contactNom,
    telephone: phoneCheck.formatted,
    email,
    adresse,
    ville,
    rccm,
    ifu,
    conditionsPaiement: params.conditionsPaiement,
    compteClient,
    compteFournisseur,
    statut,
    notes,
    ...archiveMeta,
    updatedAt: now,
  };

  const batch = writeBatch(db);
  const ref = doc(db, 'entreprises', entrepriseId, 'tiers', id);
  if (isNew) {
    batch.set(ref, {
      id,
      entrepriseId,
      ...payload,
      creeParNom: actor.nom,
      modifieParNom: actor.nom,
      createdAt: now,
    });
  } else {
    batch.update(ref, {
      ...payload,
      modifieParNom: actor.nom,
    });
  }

  await syncTiersAccountsToPlanComptable({
    batch,
    entrepriseId,
    actor,
    tiersId: id,
    tiersNom: nom,
    compteClient,
    compteFournisseur,
    statutTiers: statut,
    now,
  });

  const comptesLabel = [compteClient, compteFournisseur].filter(Boolean).join(' / ');
  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: isNew ? 'CREATION' : 'MODIFICATION',
    module: 'Clients & Fournisseurs',
    cibleId: id,
    cibleLabel: `${payload.type} — ${payload.nom}`,
    details: `Compte SYSCOHADA : ${comptesLabel || '—'} · Conditions : ${payload.conditionsPaiement} · Statut : ${statut}`,
    avant: previous ? `${previous.nom} (${previous.type}, ${previous.statut}, IFU:${previous.ifu || '—'}, RCCM:${previous.rccm || '—'})` : '',
    apres: `${payload.nom} (${payload.type}, ${statut}, IFU:${payload.ifu || '—'}, RCCM:${payload.rccm || '—'})`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/tiers/${id}`);
  }
}

async function syncTiersAccountsToPlanComptable(params: {
  batch: ReturnType<typeof writeBatch>;
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  tiersId: string;
  tiersNom: string;
  compteClient?: string;
  compteFournisseur?: string;
  statutTiers: StatutTiers;
  now: ReturnType<typeof serverTimestamp>;
}) {
  const { batch, entrepriseId, actor, tiersId, tiersNom, compteClient, compteFournisseur, statutTiers, now } = params;
  const targets: Array<{ numero: string; prefix: string; sens: 'Débit' | 'Crédit' }> = [];
  if (compteClient && /^[1-8][0-9]{1,11}$/.test(compteClient)) {
    targets.push({ numero: compteClient, prefix: 'Client', sens: 'Débit' });
  }
  if (compteFournisseur && /^[1-8][0-9]{1,11}$/.test(compteFournisseur)) {
    targets.push({ numero: compteFournisseur, prefix: 'Fournisseur', sens: 'Crédit' });
  }
  for (const t of targets) {
    const cptId = `cpt_${t.numero}`;
    const ref = doc(db, 'entreprises', entrepriseId, 'comptes_comptables', cptId);
    const snap = await getDoc(ref);
    const intitule = `${t.prefix} — ${tiersNom}`.slice(0, 180);
    const statut = statutTiers === 'Archivé' ? 'Inactif' : 'Actif';
    if (!snap.exists()) {
      batch.set(ref, {
        id: cptId,
        entrepriseId,
        numero: t.numero,
        intitule,
        classe: 4,
        sensNormal: t.sens,
        lettrable: true,
        estCollectif: false,
        tiersId,
        statut,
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
        intitule,
        statut,
        tiersId,
        modifieParUid: actor.uid,
        modifieParNom: actor.nom,
        updatedAt: now,
      });
    }
  }
}

export async function archiveOrRestoreTiers(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  tiers: Tiers;
  nextStatut: StatutTiers;
}): Promise<void> {
  const { entrepriseId, actor, tiers, nextStatut } = params;
  if (ROLE_PERMISSIONS[actor.role].tiers !== 'write') {
    throw new Error('Action refusée : votre rôle ne permet pas d’archiver ou réactiver un tiers.');
  }
  const now = serverTimestamp();
  const batch = writeBatch(db);
  const ref = doc(db, 'entreprises', entrepriseId, 'tiers', tiers.id);

  batch.update(ref, {
    statut: nextStatut,
    archiveParNom: nextStatut === 'Archivé' ? actor.nom : '',
    archiveLe: nextStatut === 'Archivé' ? getTodayISO() : '',
    modifieParNom: actor.nom,
    updatedAt: now,
  });

  await syncTiersAccountsToPlanComptable({
    batch,
    entrepriseId,
    actor,
    tiersId: tiers.id,
    tiersNom: tiers.nom,
    compteClient: tiers.compteClient,
    compteFournisseur: tiers.compteFournisseur,
    statutTiers: nextStatut,
    now,
  });

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: nextStatut === 'Archivé' ? 'DESACTIVATION' : 'ACTIVATION',
    module: 'Clients & Fournisseurs',
    cibleId: tiers.id,
    cibleLabel: `${tiers.type} — ${tiers.nom}`,
    details:
      nextStatut === 'Archivé'
        ? 'Tiers archivé (conservé dans l’historique et les rapports). Compte auxiliaire passé Inactif.'
        : 'Tiers réactivé. Compte auxiliaire repassé Actif.',
    avant: `Statut : ${tiers.statut}`,
    apres: `Statut : ${nextStatut}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `entreprises/${entrepriseId}/tiers/${tiers.id}`);
  }
}

export async function deleteTiers(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  tiers: Tiers;
}): Promise<void> {
  const { entrepriseId, actor, tiers } = params;
  if (ROLE_PERMISSIONS[actor.role].tiers !== 'write') {
    throw new Error('Action refusée : votre rôle ne permet pas de supprimer un tiers.');
  }

  // Contrôle d'intégrité : interdire la suppression si au moins une opération ou un document commercial existe
  const [ecrituresSnap, facturesSnap, docsComSnap] = await Promise.all([
    getDocs(
      query(
        collection(db, 'entreprises', entrepriseId, 'ecritures'),
        where('entrepriseId', '==', entrepriseId),
        where('tiersId', '==', tiers.id),
        limit(1)
      )
    ),
    getDocs(
      query(
        collection(db, 'entreprises', entrepriseId, 'factures_tiers'),
        where('entrepriseId', '==', entrepriseId),
        where('tiersId', '==', tiers.id),
        limit(1)
      )
    ),
    getDocs(
      query(
        collection(db, 'entreprises', entrepriseId, 'documents_commerciaux'),
        where('entrepriseId', '==', entrepriseId),
        where('tiersId', '==', tiers.id),
        limit(1)
      )
    ),
  ]);

  if (!ecrituresSnap.empty || !facturesSnap.empty || !docsComSnap.empty) {
    throw new Error(
      `Suppression interdite : « ${tiers.nom} » possède déjà des devis, factures, avoirs ou opérations comptables. Utilisez le bouton « Archiver » pour le retirer des listes actives tout en préservant l’historique.`
    );
  }

  const batch = writeBatch(db);
  batch.delete(doc(db, 'entreprises', entrepriseId, 'tiers', tiers.id));
  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'SUPPRESSION',
    module: 'Clients & Fournisseurs',
    cibleId: tiers.id,
    cibleLabel: `${tiers.type} — ${tiers.nom}`,
    details: 'Suppression définitive (aucune opération liée).',
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `entreprises/${entrepriseId}/tiers/${tiers.id}`);
  }
}

// -----------------------------------------------------------------------------
// Factures Tiers (Clients & Fournisseurs)
// -----------------------------------------------------------------------------
export async function listFacturesTiers(entrepriseId: string): Promise<FactureTiers[]> {
  const path = `entreprises/${entrepriseId}/factures_tiers`;
  try {
    const q = query(
      collection(db, 'entreprises', entrepriseId, 'factures_tiers'),
      where('entrepriseId', '==', entrepriseId),
      limit(500)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const f = d.data() as FactureTiers;
        return f.compteImputation
          ? { ...f, compteImputation: normalizeCompteNumero(f.compteImputation) }
          : f;
      })
      .sort((a, b) => b.dateFacture.localeCompare(a.dateFacture));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveFactureTiers(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  tiers: Tiers;
  id?: string;
  sens: SensFactureTiers;
  numeroFacture: string;
  dateFacture: string;
  dateEcheance: string;
  libelle: string;
  montantTTC: number;
  tauxTva?: number;
  compteImputation?: string;
  notes: string;
}): Promise<{ numeroPieceCompta: string }> {
  const { entrepriseId, actor, tiers } = params;
  if (ROLE_PERMISSIONS[actor.role].tiers !== 'write') {
    throw new Error('Action refusée : votre rôle ne permet pas d’émettre ou modifier des factures.');
  }
  assertFactureTiersCoherence(params.sens, tiers);

  const numeroFacture = params.numeroFacture.trim();
  const libelle = params.libelle.trim();
  const montantCheck = validateMontantFCFA(params.montantTTC);

  if (!numeroFacture) throw new Error('Le numéro de facture est obligatoire.');
  if (!libelle) throw new Error('Le libellé de la facture est obligatoire.');
  if (!montantCheck.valid) throw new Error(MONTANT_MIN_1_ERROR);
  const montantTTC = montantCheck.value;
  if (!params.dateFacture || !params.dateEcheance) {
    throw new Error('Les dates de facture et d’échéance sont obligatoires.');
  }
  if (params.dateEcheance < params.dateFacture) {
    throw new Error('La date d’échéance ne peut pas être antérieure à la date de facture.');
  }

  const context = await ensureComptaAutoContext(
    entrepriseId,
    actor,
    params.dateFacture.slice(0, 4)
  );
  const exercice = resolveOpenExerciceForDate(context.exercices, params.dateFacture);

  const isNew = !params.id;
  const id = params.id || generateSafeId('fac');
  const now = serverTimestamp();

  const batch = writeBatch(db);
  const ref = doc(db, 'entreprises', entrepriseId, 'factures_tiers', id);

  if (!isNew) {
    const prevAuto = context.ecritures.find(
      (e) => e.sourceRefId === id && !e.estExtourne && !e.extourneeParId
    );
    if (prevAuto) {
      appendAutoExtourneToBatch({
        batch,
        entrepriseId,
        actor,
        context,
        ecritureOrigine: prevAuto,
        motif: `Modification facture ${numeroFacture}`,
        dateExtourne: params.dateFacture,
      });
    }
  }

  const entryInput = buildFactureDoubleEntryInput({
    factureId: id,
    sens: params.sens,
    tiers,
    numeroFacture,
    dateFacture: params.dateFacture,
    libelle,
    montantTTC,
    tauxTva: params.tauxTva,
    compteImputation: params.compteImputation,
    comptesMap: context.comptesMap,
  });

  const autoEcriture = appendAutoEcritureToBatch({
    batch,
    entrepriseId,
    actor,
    context,
    exercice,
    journalCode: entryInput.journalCode,
    dateEcriture: params.dateFacture,
    libelle: entryInput.libelle,
    referenceExterne: entryInput.referenceExterne,
    lignes: entryInput.lignes,
    origine: 'FACTURE',
    sourceRefId: id,
  });

  if (isNew) {
    batch.set(ref, {
      id,
      entrepriseId,
      tiersId: tiers.id,
      tiersNom: tiers.nom,
      sens: params.sens,
      numeroFacture,
      dateFacture: params.dateFacture,
      dateEcheance: params.dateEcheance,
      libelle,
      montantTTC,
      tauxTva: entryInput.tauxTva,
      montantHT: entryInput.montantHT,
      montantTVA: entryInput.montantTVA,
      compteImputation: entryInput.compteImputation,
      ecritureComptaId: autoEcriture.id,
      notes: params.notes.trim(),
      creeParNom: actor.nom,
      modifieParNom: actor.nom,
      createdAt: now,
      updatedAt: now,
    });
  } else {
    batch.update(ref, {
      tiersNom: tiers.nom,
      numeroFacture,
      dateFacture: params.dateFacture,
      dateEcheance: params.dateEcheance,
      libelle,
      montantTTC,
      tauxTva: entryInput.tauxTva,
      montantHT: entryInput.montantHT,
      montantTVA: entryInput.montantTVA,
      compteImputation: entryInput.compteImputation,
      ecritureComptaId: autoEcriture.id,
      notes: params.notes.trim(),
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
    module: 'Facturation Tiers',
    cibleId: id,
    cibleLabel: `${numeroFacture} — ${tiers.nom}`,
    details: `Facture ${params.sens} · ${montantTTC} FCFA · Pièce partie double : ${autoEcriture.numeroPiece}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/factures_tiers/${id}`);
  }

  return { numeroPieceCompta: autoEcriture.numeroPiece };
}

export async function deleteFactureTiers(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  facture: FactureTiers;
}): Promise<void> {
  const { entrepriseId, actor, facture } = params;
  if (facture.documentCommercialId || facture.ecritureComptaId) {
    throw new Error(
      `Suppression interdite (conformité SYSCOHADA) : la pièce ${facture.numeroFacture} est déjà comptabilisée et numérotée. Émettez un Avoir dans le module « Ventes, Achats & TVA » pour l’annuler ou la corriger.`
    );
  }
  const context = await ensureComptaAutoContext(
    entrepriseId,
    actor,
    facture.dateFacture.slice(0, 4)
  );
  const linkedAuto = context.ecritures.find(
    (e) =>
      (e.id === facture.ecritureComptaId || e.sourceRefId === facture.id) &&
      !e.estExtourne &&
      !e.extourneeParId
  );

  const batch = writeBatch(db);
  let extPiece = '';
  if (linkedAuto) {
    const ext = appendAutoExtourneToBatch({
      batch,
      entrepriseId,
      actor,
      context,
      ecritureOrigine: linkedAuto,
      motif: `Annulation facture ${facture.numeroFacture}`,
      dateExtourne: getTodayISO(),
    });
    extPiece = ext?.numeroPiece || '';
  }

  batch.delete(doc(db, 'entreprises', entrepriseId, 'factures_tiers', facture.id));
  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'SUPPRESSION',
    module: 'Facturation Tiers',
    cibleId: facture.id,
    cibleLabel: `${facture.numeroFacture} — ${facture.tiersNom}`,
    details: `Montant : ${facture.montantTTC} FCFA${extPiece ? ` · Extourne générée : ${extPiece}` : ''}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `entreprises/${entrepriseId}/factures_tiers/${facture.id}`);
  }
}

// -----------------------------------------------------------------------------
// Caisse & Comptabilité
// -----------------------------------------------------------------------------
export async function listEcritures(entrepriseId: string): Promise<EcritureComptable[]> {
  const path = `entreprises/${entrepriseId}/ecritures`;
  try {
    const q = query(
      collection(db, 'entreprises', entrepriseId, 'ecritures'),
      where('entrepriseId', '==', entrepriseId),
      limit(500)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const e = d.data() as EcritureComptable;
        return e.compteContrepartie
          ? { ...e, compteContrepartie: normalizeCompteNumero(e.compteContrepartie) }
          : e;
      })
      .sort((a, b) => b.dateOperation.localeCompare(a.dateOperation));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveEcriture(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  id?: string;
  dateOperation: string;
  type: TypeEcriture;
  categorie: string;
  modePaiement: ModePaiement;
  numeroPiece: string;
  libelle: string;
  montant: number;
  tiersId: string;
  tiersNom: string;
  tiersObj?: Tiers | null;
  factureId?: string;
  compteContrepartie?: string;
  tauxTva?: number;
  sourceModule?: 'caisse' | 'tiers';
}): Promise<{ numeroPieceCompta: string }> {
  const { entrepriseId, actor, sourceModule = 'caisse' } = params;
  const isAllowed =
    sourceModule === 'tiers'
      ? ROLE_PERMISSIONS[actor.role].tiers === 'write'
      : ROLE_PERMISSIONS[actor.role].caisse === 'write';
  if (!isAllowed) {
    throw new Error('Action refusée : votre rôle ne permet pas de saisir ou modifier des opérations de trésorerie.');
  }

  const montantCheck = validateMontantFCFA(params.montant);
  if (!montantCheck.valid) {
    throw new Error(MONTANT_MIN_1_ERROR);
  }
  const montant = montantCheck.value;
  if (!params.dateOperation) {
    throw new Error('La date d’opération est obligatoire.');
  }

  // Contrôle strict de cohérence comptable Client/Fournisseur
  let targetTiers: Tiers | null = params.tiersObj || null;
  if (params.tiersId) {
    if (!targetTiers) {
      const snap = await getDoc(doc(db, 'entreprises', entrepriseId, 'tiers', params.tiersId));
      if (snap.exists()) {
        targetTiers = normalizeTiersEntity(snap.data() as Tiers);
      }
    }
    assertEcritureTiersCoherence(params.type, targetTiers);
  }

  const canSyncCompta = ROLE_PERMISSIONS[actor.role].comptabilite === 'write';
  const [ecrituresAll, context] = await Promise.all([
    listEcritures(entrepriseId),
    canSyncCompta
      ? ensureComptaAutoContext(entrepriseId, actor, params.dateOperation.slice(0, 4))
      : Promise.resolve(null),
  ]);
  const exercice = context
    ? resolveOpenExerciceForDate(context.exercices, params.dateOperation)
    : null;

  const isNew = !params.id;
  const id = params.id || generateSafeId('ecr');
  const now = serverTimestamp();

  const previousEcriture = !isNew ? ecrituresAll.find((e) => e.id === id) || null : null;
  const prevAuto =
    !isNew && context
      ? context.ecritures.find(
          (e) => e.sourceRefId === id && !e.estExtourne && !e.extourneeParId
        )
      : undefined;

  if (!isNew && !canSyncCompta && previousEcriture?.ecritureComptaId) {
    throw new Error(
      'Modification refusée : une opération de caisse déjà reprise en Compta SYSCOHADA ne peut être modifiée/extournée que par un Comptable ou un Administrateur.'
    );
  }

  // Contrôle bloquant côté logique métier (création ET modification) : refus si découvert
  assertSufficientTreasuryForCaisseSave({
    ecrituresCaisse: ecrituresAll,
    ecrituresPartieDouble: context ? context.ecritures : [],
    previousEcriture,
    previousAutoComptaId: prevAuto?.id,
    newType: params.type,
    newMode: params.modePaiement,
    newMontant: montant,
  });

  const batch = writeBatch(db);
  const ref = doc(db, 'entreprises', entrepriseId, 'ecritures', id);

  let autoEcritureId = '';
  let autoNumeroPiece = '';
  let compteContrepartie = (params.compteContrepartie || '').trim();

  if (canSyncCompta && context && exercice) {
    if (!isNew && prevAuto) {
      appendAutoExtourneToBatch({
        batch,
        entrepriseId,
        actor,
        context,
        ecritureOrigine: prevAuto,
        motif: `Modification opération ${params.numeroPiece}`,
        dateExtourne: params.dateOperation,
      });
    }

    const entryInput = buildCaisseOrPaiementDoubleEntryInput({
      type: params.type,
      categorie: params.categorie.trim(),
      modePaiement: params.modePaiement,
      numeroPiece: params.numeroPiece.trim(),
      libelle: params.libelle.trim(),
      montant,
      tauxTva: params.tauxTva,
      tiers: targetTiers,
      compteContrepartie: params.compteContrepartie,
      comptesMap: context.comptesMap,
    });

    const autoEcriture = appendAutoEcritureToBatch({
      batch,
      entrepriseId,
      actor,
      context,
      exercice,
      journalCode: entryInput.journalCode,
      dateEcriture: params.dateOperation,
      libelle: entryInput.libelle,
      referenceExterne: entryInput.referenceExterne,
      lignes: entryInput.lignes,
      origine: entryInput.origine,
      sourceRefId: id,
    });

    autoEcritureId = autoEcriture.id;
    autoNumeroPiece = autoEcriture.numeroPiece;
    compteContrepartie = entryInput.compteContrepartie;
  } else {
    compteContrepartie = '';
  }

  const payload = {
    dateOperation: params.dateOperation,
    mois: params.dateOperation.slice(0, 7),
    type: params.type,
    categorie: params.categorie.trim(),
    modePaiement: params.modePaiement,
    numeroPiece: params.numeroPiece.trim(),
    libelle: params.libelle.trim(),
    montant,
    tiersId: params.tiersId,
    tiersNom: params.tiersNom,
    factureId: params.factureId || '',
    compteContrepartie,
    ecritureComptaId: autoEcritureId,
    modifieParNom: actor.nom,
    updatedAt: now,
  };

  if (isNew) {
    batch.set(ref, {
      id,
      entrepriseId,
      ...payload,
      paieMoisRef: '',
      creeParNom: actor.nom,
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
    action: isNew ? 'CREATION' : 'MODIFICATION',
    module: 'Caisse & Trésorerie',
    cibleId: id,
    cibleLabel: `${payload.numeroPiece} — ${payload.libelle}`,
    details: `${payload.type} · ${payload.montant} FCFA (${payload.modePaiement})${
      autoNumeroPiece
        ? ` · Pièce partie double : ${autoNumeroPiece}`
        : ' · En attente de reprise comptable SYSCOHADA'
    }`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/ecritures/${id}`);
  }

  return { numeroPieceCompta: autoNumeroPiece };
}

export async function deleteEcriture(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  ecriture: EcritureComptable;
}): Promise<void> {
  const { entrepriseId, actor, ecriture } = params;
  if (ROLE_PERMISSIONS[actor.role].caisse !== 'write') {
    throw new Error('Action refusée : votre rôle ne permet pas de supprimer une écriture de trésorerie.');
  }
  const canSyncCompta = ROLE_PERMISSIONS[actor.role].comptabilite === 'write';
  const [ecrituresAll, context] = await Promise.all([
    listEcritures(entrepriseId),
    canSyncCompta
      ? ensureComptaAutoContext(entrepriseId, actor, ecriture.dateOperation.slice(0, 4))
      : Promise.resolve(null),
  ]);

  // Empêche la suppression d'une entrée déjà dépensée qui rendrait la trésorerie négative
  assertSufficientTreasuryForCaisseDelete({
    ecrituresCaisse: ecrituresAll,
    ecrituresPartieDouble: context ? context.ecritures : [],
    ecriture,
  });

  const linkedAuto = context
    ? context.ecritures.find(
        (e) =>
          (e.id === ecriture.ecritureComptaId || e.sourceRefId === ecriture.id) &&
          !e.estExtourne &&
          !e.extourneeParId
      )
    : undefined;

  const batch = writeBatch(db);
  let extPiece = '';
  if (linkedAuto && context) {
    const ext = appendAutoExtourneToBatch({
      batch,
      entrepriseId,
      actor,
      context,
      ecritureOrigine: linkedAuto,
      motif: `Annulation pièce ${ecriture.numeroPiece}`,
      dateExtourne: getTodayISO(),
    });
    extPiece = ext?.numeroPiece || '';
  }

  batch.delete(doc(db, 'entreprises', entrepriseId, 'ecritures', ecriture.id));
  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'SUPPRESSION',
    module: 'Caisse & Trésorerie',
    cibleId: ecriture.id,
    cibleLabel: `${ecriture.numeroPiece} — ${ecriture.libelle}`,
    details: `Montant : ${ecriture.montant} FCFA${extPiece ? ` · Extourne générée : ${extPiece}` : ''}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `entreprises/${entrepriseId}/ecritures/${ecriture.id}`);
  }
}

// -----------------------------------------------------------------------------
// Paie & Bulletins + Comptabilisation sans doublon
// -----------------------------------------------------------------------------
export async function listPaies(entrepriseId: string): Promise<BulletinPaie[]> {
  const path = `entreprises/${entrepriseId}/paies`;
  try {
    const q = query(
      collection(db, 'entreprises', entrepriseId, 'paies'),
      where('entrepriseId', '==', entrepriseId),
      limit(500)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as BulletinPaie)
      .sort((a, b) => a.nomComplet.localeCompare(b.nomComplet, 'fr'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function generateOrUpdateMonthPaies(params: {
  entreprise: Entreprise;
  actor: UtilisateurEntreprise;
  mois: string;
  salaries: SalarieComplet[];
  presences: Presence[];
  existingBulletins: BulletinPaie[];
}): Promise<number> {
  const { entreprise, actor, mois, salaries, presences, existingBulletins } = params;
  const paieAccess = ROLE_PERMISSIONS[actor.role].paie;
  if (paieAccess !== 'write' && paieAccess !== 'prepare') {
    throw new Error('Action refusée : votre rôle ne permet pas de générer ou modifier des bulletins de paie.');
  }
  const actifs = salaries.filter((s) => s.statut !== 'Sorti' && s.remuneration);
  if (actifs.length === 0) return 0;

  const missingCnss = actifs.filter((s) => !(s.numeroCnss || '').trim());
  if (missingCnss.length > 0) {
    const names = missingCnss.map((s) => `${s.prenoms} ${s.nom}`).join(', ');
    throw new Error(
      `Numéro CNSS obligatoire avant préparation de la paie. Complétez la fiche salarié pour : ${names}.`
    );
  }

  const existingBySal = new Map(
    existingBulletins.filter((b) => b.mois === mois).map((b) => [b.salarieId, b])
  );

  const batch = writeBatch(db);
  const now = serverTimestamp();
  let count = 0;

  for (const sal of actifs) {
    const prev = existingBySal.get(sal.id);
    if (prev?.comptabilise) {
      continue;
    }

    const rem = sal.remuneration!;
    const salPres = presences.filter((p) => p.salarieId === sal.id && p.mois === mois);
    const heuresSupNombre = salPres.reduce((s, p) => s + (p.heuresSup || 0), 0);
    const joursAbsence = salPres.filter((p) => p.statut === 'Absent').length;

    const salaireBase = Math.round(rem.salaireBase || 0);
    const indemniteLogement = Math.round(rem.indemniteLogement || 0);
    const indemniteTransport = Math.round(rem.indemniteTransport || 0);
    const primeFonction = Math.round(rem.primeFonction || 0);
    const autresRetenues = Math.round(prev?.autresRetenues || 0);

    const tauxHoraire = salaireBase / 173.33;
    const heuresSupMontant = Math.round(heuresSupNombre * tauxHoraire * 1.25);
    const retenueAbsences = Math.round(joursAbsence * (salaireBase / 26));

    const anneesAnc = calculateSeniorityYears(sal.dateEmbauche, mois);
    const pctAnciennete = anneesAnc >= 2 ? Math.min(25, anneesAnc) : 0;
    const primeAnciennete = Math.round((salaireBase * pctAnciennete) / 100);
    const nombreParts = sal.nombreParts && sal.nombreParts >= 1 ? sal.nombreParts : 1;

    const calc = calculatePaieBreakdown({
      salaireBase,
      indemniteLogement,
      indemniteTransport,
      primeFonction,
      primeAnciennete,
      heuresSupMontant,
      retenueAbsences,
      autresRetenues,
      nombreParts,
      parametres: entreprise.parametres,
    });

    const bulletinId = `${mois}_${sal.id}`;
    const ref = doc(db, 'entreprises', entreprise.id, 'paies', bulletinId);
    batch.set(ref, {
      id: bulletinId,
      entrepriseId: entreprise.id,
      mois,
      salarieId: sal.id,
      matricule: sal.matricule,
      nomComplet: `${sal.prenoms} ${sal.nom}`,
      poste: sal.poste,
      departement: sal.departement,
      numeroCnss: sal.numeroCnss!.trim(),
      modePaiement: rem.modePaiement,
      salaireBase,
      indemniteLogement,
      indemniteTransport,
      primeFonction,
      primeAnciennete,
      heuresSupMontant,
      heuresSupNombre,
      retenueAbsences,
      joursAbsence,
      ...calc,
      autresRetenues,
      comptabilise: false,
      ecritureId: '',
      dateComptabilisation: '',
      genereParNom: actor.nom,
      createdAt: prev?.createdAt || now,
      updatedAt: now,
    });
    count += 1;
  }

  if (count > 0) {
    addAuditToBatch(batch, {
      entrepriseId: entreprise.id,
      acteurUid: actor.uid,
      acteurNom: actor.nom,
      acteurRole: actor.role,
      action: 'CREATION',
      module: 'Paie',
      cibleId: mois,
      cibleLabel: `Préparation paie ${getMonthLabelFR(mois)}`,
      details: `${count} bulletin(s) généré(s) ou recalculé(s).`,
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `entreprises/${entreprise.id}/paies`);
    }
  }
  return count;
}

export async function updateBulletinVariables(params: {
  entreprise: Entreprise;
  actor: UtilisateurEntreprise;
  bulletin: BulletinPaie;
  primeAnciennete: number;
  heuresSupNombre: number;
  heuresSupMontant: number;
  joursAbsence: number;
  retenueAbsences: number;
  autresRetenues: number;
}): Promise<void> {
  const { entreprise, actor, bulletin } = params;
  const paieAccess = ROLE_PERMISSIONS[actor.role].paie;
  if (paieAccess !== 'write' && paieAccess !== 'prepare') {
    throw new Error('Action refusée : votre rôle ne permet pas de modifier un bulletin de paie.');
  }
  const primeAncCheck = validateMontantFCFA(params.primeAnciennete, { allowZero: true });
  if (!primeAncCheck.valid) {
    throw new Error(`Prime d’ancienneté : ${primeAncCheck.error}`);
  }
  const hsMontantCheck = validateMontantFCFA(params.heuresSupMontant, { allowZero: true });
  if (!hsMontantCheck.valid) {
    throw new Error(`Montant heures supplémentaires : ${hsMontantCheck.error}`);
  }
  const retenueAbsCheck = validateMontantFCFA(params.retenueAbsences, { allowZero: true });
  if (!retenueAbsCheck.valid) {
    throw new Error(`Retenue absences : ${retenueAbsCheck.error}`);
  }
  const autresRetenuesCheck = validateMontantFCFA(params.autresRetenues, { allowZero: true });
  if (!autresRetenuesCheck.valid) {
    throw new Error(`Autres retenues : ${autresRetenuesCheck.error}`);
  }

  const calc = calculatePaieBreakdown({
    salaireBase: Math.round(bulletin.salaireBase),
    indemniteLogement: Math.round(bulletin.indemniteLogement),
    indemniteTransport: Math.round(bulletin.indemniteTransport),
    primeFonction: Math.round(bulletin.primeFonction),
    primeAnciennete: primeAncCheck.value,
    heuresSupMontant: hsMontantCheck.value,
    retenueAbsences: retenueAbsCheck.value,
    autresRetenues: autresRetenuesCheck.value,
    nombreParts: bulletin.nombreParts || 1,
    parametres: entreprise.parametres,
  });

  const batch = writeBatch(db);
  batch.update(doc(db, 'entreprises', entreprise.id, 'paies', bulletin.id), {
    primeAnciennete: primeAncCheck.value,
    heuresSupNombre: params.heuresSupNombre,
    heuresSupMontant: hsMontantCheck.value,
    joursAbsence: params.joursAbsence,
    retenueAbsences: retenueAbsCheck.value,
    autresRetenues: autresRetenuesCheck.value,
    ...calc,
    updatedAt: serverTimestamp(),
  });

  addAuditToBatch(batch, {
    entrepriseId: entreprise.id,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'MODIFICATION',
    module: 'Paie',
    cibleId: bulletin.id,
    cibleLabel: `${bulletin.nomComplet} (${bulletin.mois})`,
    details: `Net à payer ajusté à ${calc.netAPayer} FCFA`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `entreprises/${entreprise.id}/paies/${bulletin.id}`);
  }
}

export async function deleteBulletinPaie(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  bulletin: BulletinPaie;
}): Promise<void> {
  const { entrepriseId, actor, bulletin } = params;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'entreprises', entrepriseId, 'paies', bulletin.id));
  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'SUPPRESSION',
    module: 'Paie',
    cibleId: bulletin.id,
    cibleLabel: `${bulletin.nomComplet} (${bulletin.mois})`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `entreprises/${entrepriseId}/paies/${bulletin.id}`);
  }
}

export async function validerPaieDuMois(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  mois: string;
}): Promise<{ count: number; totalBrut: number; totalNet: number; totalCharges: number; numeroPiecePaie: string }> {
  const { entrepriseId, actor, mois } = params;
  const paieAccess = ROLE_PERMISSIONS[actor.role].paie;
  if (paieAccess !== 'write' && paieAccess !== 'accountant') {
    throw new Error('Action refusée : la validation comptable de la paie est réservée à l’Administrateur ou au Comptable.');
  }
  const today = getTodayISO();
  const [paiesAll, context] = await Promise.all([
    listPaies(entrepriseId),
    ensureComptaAutoContext(entrepriseId, actor, today.slice(0, 4)),
  ]);

  const dejaValide = context.ecritures.some(
    (e) => e.sourceRefId === `paie_${mois}` && !e.estExtourne && !e.extourneeParId
  );
  if (dejaValide) {
    throw new Error(`La paie de ${getMonthLabelFR(mois)} a déjà été validée en comptabilité.`);
  }

  const bulletins = paiesAll.filter((b) => b.mois === mois && !b.comptabilise);
  if (bulletins.length === 0) {
    throw new Error(`Aucun bulletin à valider pour ${getMonthLabelFR(mois)}. Préparez d’abord la paie du mois.`);
  }

  const exercice = resolveOpenExerciceForDate(context.exercices, today);
  const totalBrut = bulletins.reduce((s, b) => s + b.salaireBrut, 0);
  const totalNet = bulletins.reduce((s, b) => s + b.netAPayer, 0);
  const totalCharges = bulletins.reduce((s, b) => s + b.cnssSalarie + b.cnssEmployeur + b.irpp, 0);

  const now = serverTimestamp();
  const batch = writeBatch(db);
  const { constatationId, numeroPiece } = appendPaieValidationEntryToBatch({
    batch,
    entrepriseId,
    actor,
    context,
    exercice,
    mois,
    dateOperation: today,
    bulletins,
  });

  for (const b of bulletins) {
    batch.update(doc(db, 'entreprises', entrepriseId, 'paies', b.id), {
      comptabilise: true,
      ecritureId: constatationId,
      dateComptabilisation: today,
      paye: false,
      updatedAt: now,
    });
  }

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'ACTIVATION',
    module: 'Paie',
    cibleId: constatationId,
    cibleLabel: `Validation paie ${getMonthLabelFR(mois)} (${numeroPiece})`,
    details: `${bulletins.length} bulletins · 661/664 D / 421,431,447 C · Nets : ${totalNet} FCFA · Charges : ${totalCharges} FCFA`,
    avant: `${bulletins.length} bulletins en préparation`,
    apres: `Validée en journal PAIE (${numeroPiece}) — en attente de paiement`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/ecritures_comptables`);
  }

  return { count: bulletins.length, totalBrut, totalNet, totalCharges, numeroPiecePaie: numeroPiece };
}

export async function payerPaieDuMois(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  mois: string;
  modePaiement: ModePaiement;
  inclureChargesSociales?: boolean;
}): Promise<{ count: number; totalNet: number; totalChargesPayees: number; numeroPiecePaiement: string }> {
  const { entrepriseId, actor, mois, modePaiement, inclureChargesSociales = true } = params;
  const paieAccess = ROLE_PERMISSIONS[actor.role].paie;
  if (paieAccess !== 'write' && paieAccess !== 'accountant') {
    throw new Error('Action refusée : le paiement comptable de la paie est réservé à l’Administrateur ou au Comptable.');
  }
  const today = getTodayISO();

  const [paiesAll, ecrituresAll, context] = await Promise.all([
    listPaies(entrepriseId),
    listEcritures(entrepriseId),
    ensureComptaAutoContext(entrepriseId, actor, today.slice(0, 4)),
  ]);

  const dejaPaye = ecrituresAll.some((e) => e.paieMoisRef === mois);
  if (dejaPaye) {
    throw new Error(`La paie de ${getMonthLabelFR(mois)} a déjà été payée.`);
  }

  const bulletins = paiesAll.filter((b) => b.mois === mois && b.comptabilise && !b.paye);
  if (bulletins.length === 0) {
    throw new Error(`Validez d’abord la paie de ${getMonthLabelFR(mois)} avant d’enregistrer le paiement.`);
  }

  const exercice = resolveOpenExerciceForDate(context.exercices, today);
  const totalNet = bulletins.reduce((s, b) => s + b.netAPayer, 0);
  const totalCnss = inclureChargesSociales
    ? bulletins.reduce((s, b) => s + b.cnssSalarie + b.cnssEmployeur, 0)
    : 0;
  const totalIts = inclureChargesSociales ? bulletins.reduce((s, b) => s + b.irpp, 0) : 0;
  const totalChargesPayees = totalCnss + totalIts;

  // Contrôle bloquant avant décaissement (521 / 571 / 585)
  assertSufficientTreasuryForBatchOutflow({
    ecrituresCaisse: ecrituresAll,
    ecrituresPartieDouble: context.ecritures,
    mode: modePaiement,
    montantTotal: totalNet + totalChargesPayees,
  });

  const now = serverTimestamp();
  const ecritureNetId = generateSafeId('ecr');
  const ecritureChgId = generateSafeId('ecr');

  const batch = writeBatch(db);
  const { paiementNetId, numeroPiece } = appendPaiePaiementEntryToBatch({
    batch,
    entrepriseId,
    actor,
    context,
    exercice,
    mois,
    dateOperation: today,
    modePaiement,
    totalNet,
    totalCnss,
    totalIts,
    ecritureNetId,
    ecritureChgId: totalChargesPayees > 0 ? ecritureChgId : undefined,
  });

  if (totalNet > 0) {
    batch.set(doc(db, 'entreprises', entrepriseId, 'ecritures', ecritureNetId), {
      id: ecritureNetId,
      entrepriseId,
      dateOperation: today,
      mois,
      type: 'Sortie',
      categorie: 'Salaires & Paie',
      modePaiement,
      numeroPiece: `PAIE-${mois}-NET`,
      libelle: `Salaires nets du mois de ${getMonthLabelFR(mois)} (${bulletins.length} salarié(s))`,
      montant: totalNet,
      tiersId: '',
      tiersNom: 'Personnel salarié',
      factureId: '',
      paieMoisRef: mois,
      compteContrepartie: '422',
      ecritureComptaId: paiementNetId,
      creeParNom: actor.nom,
      modifieParNom: actor.nom,
      createdAt: now,
      updatedAt: now,
    });
  }

  if (totalChargesPayees > 0) {
    batch.set(doc(db, 'entreprises', entrepriseId, 'ecritures', ecritureChgId), {
      id: ecritureChgId,
      entrepriseId,
      dateOperation: today,
      mois,
      type: 'Sortie',
      categorie: 'Impôts & CNSS',
      modePaiement,
      numeroPiece: `PAIE-${mois}-SOC`,
      libelle: `Cotisations CNSS (sal. + emp.) et ITS — ${getMonthLabelFR(mois)}`,
      montant: totalChargesPayees,
      tiersId: '',
      tiersNom: 'CNSS & Administration fiscale',
      factureId: '',
      paieMoisRef: mois,
      compteContrepartie: '431',
      ecritureComptaId: paiementNetId,
      creeParNom: actor.nom,
      modifieParNom: actor.nom,
      createdAt: now,
      updatedAt: now,
    });
  }

  for (const b of bulletins) {
    batch.update(doc(db, 'entreprises', entrepriseId, 'paies', b.id), {
      paye: true,
      datePaiement: today,
      ecriturePaiementId: paiementNetId,
      modePaiementReel: modePaiement,
      updatedAt: now,
    });
  }

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'CREATION',
    module: 'Caisse & Paie',
    cibleId: paiementNetId || ecritureNetId,
    cibleLabel: `Paiement paie ${getMonthLabelFR(mois)} (${modePaiement})`,
    details: `${bulletins.length} bulletins · Nets : ${totalNet} FCFA · Charges : ${totalChargesPayees} FCFA`,
    avant: 'Validée (en attente de paiement)',
    apres: `Payée via ${modePaiement} (${numeroPiece || '—'})`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/ecritures`);
  }

  return { count: bulletins.length, totalNet, totalChargesPayees, numeroPiecePaiement: numeroPiece };
}

export async function comptabiliserPaieDuMois(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  mois: string;
}): Promise<{ count: number; totalNet: number; totalCharges: number; numeroPiecePaie: string }> {
  const { entrepriseId, actor, mois } = params;
  const paieAccess = ROLE_PERMISSIONS[actor.role].paie;
  if (paieAccess !== 'write' && paieAccess !== 'accountant') {
    throw new Error('Action refusée : la comptabilisation de la paie est réservée à l’Administrateur ou au Comptable.');
  }
  const today = getTodayISO();

  const [paiesAll, ecrituresAll, context] = await Promise.all([
    listPaies(entrepriseId),
    listEcritures(entrepriseId),
    ensureComptaAutoContext(entrepriseId, actor, today.slice(0, 4)),
  ]);

  const dejaComptabilise =
    ecrituresAll.some((e) => e.paieMoisRef === mois) ||
    context.ecritures.some((e) => e.sourceRefId === `paie_${mois}` && !e.estExtourne && !e.extourneeParId);
  if (dejaComptabilise) {
    throw new Error(`La paie de ${getMonthLabelFR(mois)} a déjà été comptabilisée en caisse/comptabilité.`);
  }

  const bulletins = paiesAll.filter((b) => b.mois === mois && !b.comptabilise);
  if (bulletins.length === 0) {
    throw new Error(`Aucun bulletin à comptabiliser pour ${getMonthLabelFR(mois)}. Préparez d’abord la paie du mois.`);
  }

  const exercice = resolveOpenExerciceForDate(context.exercices, today);
  const totalNet = bulletins.reduce((s, b) => s + b.netAPayer, 0);
  const totalCharges = bulletins.reduce((s, b) => s + b.cnssSalarie + b.cnssEmployeur + b.irpp, 0);

  // Contrôle bloquant avant décaissement de la paie (Virement -> compte 521)
  assertSufficientTreasuryForBatchOutflow({
    ecrituresCaisse: ecrituresAll,
    ecrituresPartieDouble: context.ecritures,
    mode: 'Virement',
    montantTotal: totalNet + totalCharges,
  });

  const now = serverTimestamp();

  const ecritureNetId = generateSafeId('ecr');
  const ecritureChgId = generateSafeId('ecr');

  const batch = writeBatch(db);
  const { constatationId } = appendPaieDoubleEntriesToBatch({
    batch,
    entrepriseId,
    actor,
    context,
    exercice,
    mois,
    dateOperation: today,
    bulletins,
    ecritureNetId,
    ecritureChgId,
  });

  const constatationPiece =
    context.ecritures.find((e) => e.id === constatationId)?.numeroPiece || `PAIE-${mois}`;

  if (totalNet > 0) {
    batch.set(doc(db, 'entreprises', entrepriseId, 'ecritures', ecritureNetId), {
      id: ecritureNetId,
      entrepriseId,
      dateOperation: today,
      mois,
      type: 'Sortie',
      categorie: 'Salaires & Paie',
      modePaiement: 'Virement',
      numeroPiece: `PAIE-${mois}-NET`,
      libelle: `Salaires nets du mois de ${getMonthLabelFR(mois)} (${bulletins.length} salarié(s))`,
      montant: totalNet,
      tiersId: '',
      tiersNom: 'Personnel salarié',
      factureId: '',
      paieMoisRef: mois,
      compteContrepartie: '422',
      ecritureComptaId: constatationId,
      creeParNom: actor.nom,
      modifieParNom: actor.nom,
      createdAt: now,
      updatedAt: now,
    });
  }

  if (totalCharges > 0) {
    batch.set(doc(db, 'entreprises', entrepriseId, 'ecritures', ecritureChgId), {
      id: ecritureChgId,
      entrepriseId,
      dateOperation: today,
      mois,
      type: 'Sortie',
      categorie: 'Impôts & CNSS',
      modePaiement: 'Virement',
      numeroPiece: `PAIE-${mois}-SOC`,
      libelle: `Cotisations CNSS (sal. + emp.) et ITS — ${getMonthLabelFR(mois)}`,
      montant: totalCharges,
      tiersId: '',
      tiersNom: 'CNSS & Administration fiscale',
      factureId: '',
      paieMoisRef: mois,
      compteContrepartie: '431',
      ecritureComptaId: constatationId,
      creeParNom: actor.nom,
      modifieParNom: actor.nom,
      createdAt: now,
      updatedAt: now,
    });
  }

  for (const b of bulletins) {
    batch.update(doc(db, 'entreprises', entrepriseId, 'paies', b.id), {
      comptabilise: true,
      ecritureId: constatationId,
      dateComptabilisation: today,
      paye: true,
      datePaiement: today,
      ecriturePaiementId: constatationId,
      modePaiementReel: 'Virement',
      updatedAt: now,
    });
  }

  addAuditToBatch(batch, {
    entrepriseId,
    acteurUid: actor.uid,
    acteurNom: actor.nom,
    acteurRole: actor.role,
    action: 'CREATION',
    module: 'Caisse & Paie',
    cibleId: constatationId,
    cibleLabel: `Comptabilisation paie ${getMonthLabelFR(mois)} (${constatationPiece})`,
    details: `${bulletins.length} bulletins · Nets : ${totalNet} FCFA · Charges : ${totalCharges} FCFA`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/ecritures`);
  }

  return { count: bulletins.length, totalNet, totalCharges, numeroPiecePaie: constatationPiece };
}
