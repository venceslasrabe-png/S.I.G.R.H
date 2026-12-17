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
import {
  BulletinPaie,
  calculatePaieBreakdown,
  calculateSeniorityYears,
  EcritureComptable,
  Entreprise,
  getMonthLabelFR,
  getTodayISO,
  ModePaiement,
  Presence,
  SalarieComplet,
  Tiers,
  TypeEcriture,
  TypeTiers,
  UtilisateurEntreprise,
} from '../types';
import { addAuditToBatch, generateSafeId } from './auditService';

// -----------------------------------------------------------------------------
// Clients & Fournisseurs (Tiers)
// -----------------------------------------------------------------------------
export async function listTiers(entrepriseId: string): Promise<Tiers[]> {
  const path = `entreprises/${entrepriseId}/tiers`;
  try {
    const q = query(
      collection(db, 'entreprises', entrepriseId, 'tiers'),
      where('entrepriseId', '==', entrepriseId),
      limit(300)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Tiers)
      .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveTiers(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  id?: string;
  type: TypeTiers;
  nom: string;
  contactNom: string;
  telephone: string;
  email: string;
  adresse: string;
  ifu: string;
  notes: string;
}): Promise<void> {
  const { entrepriseId, actor } = params;
  const isNew = !params.id;
  const id = params.id || generateSafeId('trs');
  const now = serverTimestamp();

  const payload = {
    type: params.type,
    nom: params.nom.trim(),
    contactNom: params.contactNom.trim(),
    telephone: params.telephone.trim(),
    email: params.email.trim(),
    adresse: params.adresse.trim(),
    ifu: params.ifu.trim(),
    notes: params.notes.trim(),
    updatedAt: now,
  };

  const batch = writeBatch(db);
  const ref = doc(db, 'entreprises', entrepriseId, 'tiers', id);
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
    module: 'Clients & Fournisseurs',
    cibleId: id,
    cibleLabel: `${payload.type} — ${payload.nom}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/tiers/${id}`);
  }
}

export async function deleteTiers(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  tiers: Tiers;
}): Promise<void> {
  const { entrepriseId, actor, tiers } = params;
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
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `entreprises/${entrepriseId}/tiers/${tiers.id}`);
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
}): Promise<void> {
  const { entrepriseId, actor } = params;
  const isNew = !params.id;
  const id = params.id || generateSafeId('ecr');
  const now = serverTimestamp();

  const payload = {
    dateOperation: params.dateOperation,
    mois: params.dateOperation.slice(0, 7),
    type: params.type,
    categorie: params.categorie.trim(),
    modePaiement: params.modePaiement,
    numeroPiece: params.numeroPiece.trim(),
    libelle: params.libelle.trim(),
    montant: Math.max(0, Math.round(Number(params.montant) || 0)),
    tiersId: params.tiersId,
    tiersNom: params.tiersNom,
    updatedAt: now,
  };

  const batch = writeBatch(db);
  const ref = doc(db, 'entreprises', entrepriseId, 'ecritures', id);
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
    details: `${payload.type} · ${payload.montant} FCFA (${payload.modePaiement})`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/ecritures/${id}`);
  }
}

export async function deleteEcriture(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  ecriture: EcritureComptable;
}): Promise<void> {
  const { entrepriseId, actor, ecriture } = params;
  const batch = writeBatch(db);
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
    details: `Montant : ${ecriture.montant} FCFA`,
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
      // Ne jamais écraser un bulletin déjà comptabilisé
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
}): Promise<{ count: number; totalNet: number; totalCharges: number }> {
  const { entrepriseId, actor, mois } = params;

  const [paiesAll, ecrituresAll] = await Promise.all([
    listPaies(entrepriseId),
    listEcritures(entrepriseId),
  ]);

  // Contrôle anti-doublon strict
  const dejaComptabilise = ecrituresAll.some((e) => e.paieMoisRef === mois);
  if (dejaComptabilise) {
    throw new Error(`La paie de ${getMonthLabelFR(mois)} a déjà été comptabilisée en caisse/comptabilité.`);
  }

  const bulletins = paiesAll.filter((b) => b.mois === mois && !b.comptabilise);
  if (bulletins.length === 0) {
    throw new Error(`Aucun bulletin à comptabiliser pour ${getMonthLabelFR(mois)}. Préparez d’abord la paie du mois.`);
  }

  const totalNet = bulletins.reduce((s, b) => s + b.netAPayer, 0);
  const totalCharges = bulletins.reduce((s, b) => s + b.cnssSalarie + b.cnssEmployeur + b.irpp, 0);
  const today = getTodayISO();
  const now = serverTimestamp();

  const ecritureNetId = generateSafeId('ecr');
  const ecritureChgId = generateSafeId('ecr');

  const batch = writeBatch(db);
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
    paieMoisRef: mois,
    creeParNom: actor.nom,
    createdAt: now,
    updatedAt: now,
  });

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
      paieMoisRef: mois,
      creeParNom: actor.nom,
      createdAt: now,
      updatedAt: now,
    });
  }

  for (const b of bulletins) {
    batch.update(doc(db, 'entreprises', entrepriseId, 'paies', b.id), {
      comptabilise: true,
      ecritureId: ecritureNetId,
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
    cibleId: ecritureNetId,
    cibleLabel: `Comptabilisation paie ${getMonthLabelFR(mois)}`,
    details: `${bulletins.length} bulletins · Nets : ${totalNet} FCFA · Charges : ${totalCharges} FCFA`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/ecritures`);
  }

  return { count: bulletins.length, totalNet, totalCharges };
}
