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
import {
  assertEcritureTiersCoherence,
  assertFactureTiersCoherence,
  checkOwnCompanyConflict,
  computeNextCompteSYSCOHADA,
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
        ? 'Tiers archivé (conservé dans l’historique et les rapports).'
        : 'Tiers réactivé.',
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
      .map((d) => d.data() as FactureTiers)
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
      .map((d) => d.data() as EcritureComptable)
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
}): Promise<{ numeroPieceCompta: string }> {
  const { entrepriseId, actor } = params;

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

  const context = await ensureComptaAutoContext(
    entrepriseId,
    actor,
    params.dateOperation.slice(0, 4)
  );
  const exercice = resolveOpenExerciceForDate(context.exercices, params.dateOperation);

  const isNew = !params.id;
  const id = params.id || generateSafeId('ecr');
  const now = serverTimestamp();

  const batch = writeBatch(db);
  const ref = doc(db, 'entreprises', entrepriseId, 'ecritures', id);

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
        motif: `Modification opération ${params.numeroPiece}`,
        dateExtourne: params.dateOperation,
      });
    }
  }

  const entryInput = buildCaisseOrPaiementDoubleEntryInput({
    type: params.type,
    categorie: params.categorie.trim(),
    modePaiement: params.modePaiement,
    numeroPiece: params.numeroPiece.trim(),
    libelle: params.libelle.trim(),
    montant,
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
    compteContrepartie: entryInput.compteContrepartie,
    ecritureComptaId: autoEcriture.id,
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
    module: 'Caisse & Comptabilité',
    cibleId: id,
    cibleLabel: `${payload.numeroPiece} — ${payload.libelle}`,
    details: `${payload.type} · ${payload.montant} FCFA (${payload.modePaiement}) · Pièce partie double : ${autoEcriture.numeroPiece}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/ecritures/${id}`);
  }

  return { numeroPieceCompta: autoEcriture.numeroPiece };
}

export async function deleteEcriture(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  ecriture: EcritureComptable;
}): Promise<void> {
  const { entrepriseId, actor, ecriture } = params;
  const context = await ensureComptaAutoContext(
    entrepriseId,
    actor,
    ecriture.dateOperation.slice(0, 4)
  );
  const linkedAuto = context.ecritures.find(
    (e) =>
      (e.id === ecriture.ecritureComptaId || e.sourceRefId === ecriture.id) &&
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
    module: 'Caisse & Comptabilité',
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
  const actifs = salaries.filter((s) => s.statut !== 'Sorti' && s.remuneration);
  if (actifs.length === 0) return 0;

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

    const tauxHoraire = rem.salaireBase / 173.33;
    const heuresSupMontant = Math.round(heuresSupNombre * tauxHoraire * 1.25);
    const retenueAbsences = Math.round(joursAbsence * (rem.salaireBase / 26));

    const anneesAnc = calculateSeniorityYears(sal.dateEmbauche, mois);
    const pctAnciennete = anneesAnc >= 2 ? Math.min(25, anneesAnc) : 0;
    const primeAnciennete = Math.round((rem.salaireBase * pctAnciennete) / 100);

    const calc = calculatePaieBreakdown({
      salaireBase: rem.salaireBase,
      indemniteLogement: rem.indemniteLogement,
      indemniteTransport: rem.indemniteTransport,
      primeFonction: rem.primeFonction,
      primeAnciennete,
      heuresSupMontant,
      retenueAbsences,
      autresRetenues: prev?.autresRetenues || 0,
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
      numeroCnss: sal.numeroCnss || '',
      modePaiement: rem.modePaiement,
      salaireBase: rem.salaireBase,
      indemniteLogement: rem.indemniteLogement,
      indemniteTransport: rem.indemniteTransport,
      primeFonction: rem.primeFonction,
      primeAnciennete,
      heuresSupMontant,
      heuresSupNombre,
      retenueAbsences,
      joursAbsence,
      ...calc,
      autresRetenues: prev?.autresRetenues || 0,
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
  const calc = calculatePaieBreakdown({
    salaireBase: bulletin.salaireBase,
    indemniteLogement: bulletin.indemniteLogement,
    indemniteTransport: bulletin.indemniteTransport,
    primeFonction: bulletin.primeFonction,
    primeAnciennete: params.primeAnciennete,
    heuresSupMontant: params.heuresSupMontant,
    retenueAbsences: params.retenueAbsences,
    autresRetenues: params.autresRetenues,
    parametres: entreprise.parametres,
  });

  const batch = writeBatch(db);
  batch.update(doc(db, 'entreprises', entreprise.id, 'paies', bulletin.id), {
    primeAnciennete: params.primeAnciennete,
    heuresSupNombre: params.heuresSupNombre,
    heuresSupMontant: params.heuresSupMontant,
    joursAbsence: params.joursAbsence,
    retenueAbsences: params.retenueAbsences,
    autresRetenues: params.autresRetenues,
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

export async function comptabiliserPaieDuMois(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  mois: string;
}): Promise<{ count: number; totalNet: number; totalCharges: number; numeroPiecePaie: string }> {
  const { entrepriseId, actor, mois } = params;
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
      compteContrepartie: '422000',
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
      libelle: `Cotisations CNSS (sal. + emp.) et IRPP — ${getMonthLabelFR(mois)}`,
      montant: totalCharges,
      tiersId: '',
      tiersNom: 'CNSS & Administration fiscale',
      factureId: '',
      paieMoisRef: mois,
      compteContrepartie: '431000',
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
