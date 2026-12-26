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
import {
  assertBalancedDoubleEntry,
  buildExtourneLignes,
  CAISSE_CATEGORIE_COMPTES,
  COMPTES_IMPUTATION_ACHAT,
  COMPTES_IMPUTATION_VENTE,
  DEFAULT_JOURNAUX_SYSCOHADA,
  isFrenchPcgAccountCode,
  normalizeCompteNumero,
  resolveTresorerieMapping,
  resolveTvaFromTTC,
  SYSCOHADA_DEFAULT_COMPTES,
} from '../lib/syscohadaPlanComptable';
import {
  BulletinPaie,
  CompteComptable,
  EcritureComptable,
  EcriturePartieDouble,
  ExerciceComptable,
  FactureTiers,
  formatFCFA,
  getMonthLabelFR,
  getTodayISO,
  JournalComptable,
  LigneEcriturePartieDouble,
  OrigineEcriturePartieDouble,
  Tiers,
  UtilisateurEntreprise,
} from '../types';
import { addAuditToBatch, generateSafeId } from './auditService';

export interface ComptaAutoContext {
  exercices: ExerciceComptable[];
  comptesMap: Map<string, CompteComptable>;
  journauxByCode: Map<string, JournalComptable>;
  ecritures: EcriturePartieDouble[];
}

export function nextNumeroPieceInList(
  journalCode: string,
  exerciceCode: string,
  ecritures: EcriturePartieDouble[]
): string {
  const prefix = `${journalCode}-${exerciceCode}-`;
  let maxSeq = 0;
  for (const e of ecritures) {
    if ((e.numeroPiece || '').startsWith(prefix)) {
      const tail = Number(e.numeroPiece.slice(prefix.length));
      if (!Number.isNaN(tail) && tail > maxSeq) {
        maxSeq = tail;
      }
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

async function commitOpsChunked(ops: Array<(batch: WriteBatch) => void>): Promise<void> {
  const CHUNK_SIZE = 120;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((fn) => fn(batch));
    await batch.commit();
  }
}

export async function ensureComptaAutoContext(
  entrepriseId: string,
  actor: UtilisateurEntreprise,
  preferredYear?: string
): Promise<ComptaAutoContext> {
  const [exSnap, cptSnap, jrnSnap, ecrSnap] = await Promise.all([
    getDocs(
      query(
        collection(db, 'entreprises', entrepriseId, 'exercices'),
        where('entrepriseId', '==', entrepriseId),
        limit(50)
      )
    ),
    getDocs(
      query(
        collection(db, 'entreprises', entrepriseId, 'comptes_comptables'),
        where('entrepriseId', '==', entrepriseId),
        limit(600)
      )
    ),
    getDocs(
      query(
        collection(db, 'entreprises', entrepriseId, 'journaux'),
        where('entrepriseId', '==', entrepriseId),
        limit(100)
      )
    ),
    getDocs(
      query(
        collection(db, 'entreprises', entrepriseId, 'ecritures_comptables'),
        where('entrepriseId', '==', entrepriseId),
        limit(600)
      )
    ),
  ]);

  const exercices = exSnap.docs.map((d) => d.data() as ExerciceComptable);
  const rawComptes = cptSnap.docs.map((d) => d.data() as CompteComptable);
  const rawJournaux = jrnSnap.docs.map((d) => d.data() as JournalComptable);
  const ecritures = ecrSnap.docs.map((d) => {
    const e = d.data() as EcriturePartieDouble;
    return {
      ...e,
      lignes: (e.lignes || []).map((l) => ({
        ...l,
        compteNumero: normalizeCompteNumero(l.compteNumero),
      })),
    };
  });

  const ops: Array<(batch: WriteBatch) => void> = [];
  const now = serverTimestamp();

  // Collecte des comptes déjà mouvementés afin de préserver l'intégrité des écritures historiques
  const usedCompteNums = new Set<string>();
  ecritures.forEach((e) =>
    (e.lignes || []).forEach((l) => usedCompteNums.add(normalizeCompteNumero(l.compteNumero)))
  );

  // Normalisation non destructive des anciens codes finissant par 00 et suppression des codes PCG français non utilisés
  const comptes: CompteComptable[] = [];
  for (const c of rawComptes) {
    const norm = normalizeCompteNumero(c.numero);
    if (isFrenchPcgAccountCode(norm) && !usedCompteNums.has(norm) && !usedCompteNums.has(c.numero)) {
      if (!c.estSysteme) {
        ops.push((batch) => {
          batch.delete(doc(db, 'entreprises', entrepriseId, 'comptes_comptables', c.id));
        });
        continue;
      }
      if (c.statut !== 'Inactif') {
        ops.push((batch) => {
          batch.update(doc(db, 'entreprises', entrepriseId, 'comptes_comptables', c.id), {
            statut: 'Inactif',
            modifieParUid: actor.uid,
            modifieParNom: actor.nom,
            updatedAt: now,
          });
        });
        comptes.push({ ...c, numero: norm, statut: 'Inactif' });
        continue;
      }
    }
    if (norm !== c.numero) {
      ops.push((batch) => {
        batch.update(doc(db, 'entreprises', entrepriseId, 'comptes_comptables', c.id), {
          numero: norm,
          modifieParUid: actor.uid,
          modifieParNom: actor.nom,
          updatedAt: now,
        });
      });
      comptes.push({ ...c, numero: norm });
    } else {
      comptes.push(c);
    }
  }

  const journaux: JournalComptable[] = rawJournaux.map((j) => {
    const rawCp = j.compteContrepartie || '';
    const normCp = rawCp ? normalizeCompteNumero(rawCp) : '';
    if (rawCp && normCp !== rawCp) {
      ops.push((batch) => {
        batch.update(doc(db, 'entreprises', entrepriseId, 'journaux', j.id), {
          compteContrepartie: normCp,
          modifieParUid: actor.uid,
          modifieParNom: actor.nom,
          updatedAt: now,
        });
      });
      return { ...j, compteContrepartie: normCp };
    }
    return j;
  });

  const existingCompteNums = new Set(comptes.map((c) => c.numero));
  const existingJrnCodes = new Set(journaux.map((j) => j.code));

  // Bootstrap minimal uniquement si l'infrastructure SYSCOHADA n'est pas encore initialisée
  if (exercices.length === 0) {
    const year =
      preferredYear && /^\d{4}$/.test(preferredYear)
        ? preferredYear
        : String(new Date().getFullYear());
    const exeId = `exe_${year}`;
    const newExe: ExerciceComptable = {
      id: exeId,
      entrepriseId,
      code: year,
      libelle: `Exercice ${year}`,
      dateDebut: `${year}-01-01`,
      dateFin: `${year}-12-31`,
      statut: 'Ouvert',
      estCourant: true,
      clotureParNom: '',
      dateCloture: '',
      creeParUid: actor.uid,
      creeParNom: actor.nom,
      modifieParUid: actor.uid,
      modifieParNom: actor.nom,
    };
    exercices.push(newExe);
    ops.push((batch) => {
      batch.set(doc(db, 'entreprises', entrepriseId, 'exercices', exeId), {
        ...newExe,
        createdAt: now,
        updatedAt: now,
      });
    });
  }

  for (const seed of SYSCOHADA_DEFAULT_COMPTES) {
    if (existingCompteNums.has(seed.numero)) continue;
    existingCompteNums.add(seed.numero);
    const cptId = `cpt_${seed.numero}`;
    const item: CompteComptable = {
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
    };
    comptes.push(item);
    ops.push((batch) => {
      batch.set(doc(db, 'entreprises', entrepriseId, 'comptes_comptables', cptId), {
        ...item,
        createdAt: now,
        updatedAt: now,
      });
    });
  }

  for (const j of DEFAULT_JOURNAUX_SYSCOHADA) {
    if (existingJrnCodes.has(j.code)) continue;
    existingJrnCodes.add(j.code);
    const jrnId = `jrn_${j.code.toLowerCase()}`;
    const item: JournalComptable = {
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
    };
    journaux.push(item);
    ops.push((batch) => {
      batch.set(doc(db, 'entreprises', entrepriseId, 'journaux', jrnId), {
        ...item,
        createdAt: now,
        updatedAt: now,
      });
    });
  }

  const canBootstrapCompta = actor.role === 'admin' || actor.role === 'comptable';
  if (ops.length > 0 && canBootstrapCompta) {
    await commitOpsChunked(ops);
  }

  const comptesMap = new Map<string, CompteComptable>();
  comptes.forEach((c) => comptesMap.set(c.numero, c));

  const journauxByCode = new Map<string, JournalComptable>();
  journaux.forEach((j) => journauxByCode.set(j.code, j));

  return { exercices, comptesMap, journauxByCode, ecritures };
}

export function resolveOpenExerciceForDate(
  exercices: ExerciceComptable[],
  dateOperation: string
): ExerciceComptable {
  const matching = exercices.find(
    (ex) => dateOperation >= ex.dateDebut && dateOperation <= ex.dateFin
  );
  if (!matching) {
    const year = dateOperation.slice(0, 4);
    throw new Error(
      `Aucun exercice comptable ne couvre la date ${dateOperation}. Ouvrez d’abord l’exercice ${year} dans le module Comptabilité SYSCOHADA.`
    );
  }
  if (matching.statut !== 'Ouvert') {
    throw new Error(
      `Exercice ${matching.code} clôturé : toute écriture ou modification à la date ${dateOperation} est bloquée.`
    );
  }
  return matching;
}

export function appendAutoEcritureToBatch(params: {
  batch: WriteBatch;
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  context: ComptaAutoContext;
  exercice: ExerciceComptable;
  journalCode: string;
  dateEcriture: string;
  libelle: string;
  referenceExterne?: string;
  lignes: LigneEcriturePartieDouble[];
  origine: OrigineEcriturePartieDouble;
  sourceRefId: string;
}): EcriturePartieDouble {
  const { batch, entrepriseId, actor, context, exercice } = params;
  const journal =
    context.journauxByCode.get(params.journalCode) ||
    context.journauxByCode.get('OD') ||
    Array.from(context.journauxByCode.values())[0];

  if (!journal) {
    throw new Error('Aucun journal comptable SYSCOHADA actif disponible.');
  }

  const checked = assertBalancedDoubleEntry(params.lignes);
  const id = generateSafeId('epd');
  const numeroPiece = nextNumeroPieceInList(journal.code, exercice.code, context.ecritures);
  const now = serverTimestamp();
  const today = getTodayISO();

  const record: Omit<EcriturePartieDouble, 'createdAt' | 'updatedAt'> = {
    id,
    entrepriseId,
    exerciceId: exercice.id,
    exerciceCode: exercice.code,
    journalId: journal.id,
    journalCode: journal.code,
    numeroPiece,
    dateEcriture: params.dateEcriture,
    mois: params.dateEcriture.slice(0, 7),
    libelle: params.libelle.trim().slice(0, 240),
    referenceExterne: (params.referenceExterne || '').trim().slice(0, 80),
    lignes: checked.lignes,
    totalDebit: checked.totalDebit,
    totalCredit: checked.totalCredit,
    statut: 'Validée',
    origine: params.origine,
    sourceRefId: params.sourceRefId,
    estExtourne: false,
    ecritureOrigineId: '',
    ecritureOriginePiece: '',
    extourneeParId: '',
    extourneeParPiece: '',
    motifExtourne: '',
    valideeParUid: actor.uid,
    valideeParNom: actor.nom,
    valideeLe: today,
    creeParUid: actor.uid,
    creeParNom: actor.nom,
    modifieParUid: actor.uid,
    modifieParNom: actor.nom,
  };

  batch.set(doc(db, 'entreprises', entrepriseId, 'ecritures_comptables', id), {
    ...record,
    createdAt: now,
    updatedAt: now,
  });

  context.ecritures.push(record);
  return record;
}

export function appendAutoExtourneToBatch(params: {
  batch: WriteBatch;
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  context: ComptaAutoContext;
  ecritureOrigine: EcriturePartieDouble;
  motif: string;
  dateExtourne?: string;
}): EcriturePartieDouble | null {
  const { batch, entrepriseId, actor, context, ecritureOrigine, motif } = params;
  if (ecritureOrigine.estExtourne || ecritureOrigine.extourneeParId) {
    return null;
  }

  if (ecritureOrigine.statut === 'Brouillon') {
    batch.delete(doc(db, 'entreprises', entrepriseId, 'ecritures_comptables', ecritureOrigine.id));
    return null;
  }

  const exercice = context.exercices.find((ex) => ex.id === ecritureOrigine.exerciceId);
  if (!exercice || exercice.statut !== 'Ouvert') {
    throw new Error(
      `Exercice ${ecritureOrigine.exerciceCode} clôturé : impossible d’extourner la pièce ${ecritureOrigine.numeroPiece}.`
    );
  }

  const today = getTodayISO();
  const candidateDate = params.dateExtourne || today;
  const dateExtourne =
    candidateDate >= exercice.dateDebut && candidateDate <= exercice.dateFin
      ? candidateDate
      : exercice.dateFin;

  const extId = generateSafeId('ext');
  const extPiece = nextNumeroPieceInList(
    ecritureOrigine.journalCode,
    exercice.code,
    context.ecritures
  );
  const extLignesRaw = buildExtourneLignes(ecritureOrigine.lignes, ecritureOrigine.numeroPiece);
  const checked = assertBalancedDoubleEntry(extLignesRaw);
  const now = serverTimestamp();

  const extRecord: Omit<EcriturePartieDouble, 'createdAt' | 'updatedAt'> = {
    id: extId,
    entrepriseId,
    exerciceId: exercice.id,
    exerciceCode: exercice.code,
    journalId: ecritureOrigine.journalId,
    journalCode: ecritureOrigine.journalCode,
    numeroPiece: extPiece,
    dateEcriture: dateExtourne,
    mois: dateExtourne.slice(0, 7),
    libelle: `Extourne ${ecritureOrigine.numeroPiece} — ${motif}`.slice(0, 240),
    referenceExterne: ecritureOrigine.numeroPiece,
    lignes: checked.lignes,
    totalDebit: checked.totalDebit,
    totalCredit: checked.totalCredit,
    statut: 'Validée',
    origine: 'EXTOURNE',
    sourceRefId: ecritureOrigine.id,
    estExtourne: true,
    ecritureOrigineId: ecritureOrigine.id,
    ecritureOriginePiece: ecritureOrigine.numeroPiece,
    extourneeParId: '',
    extourneeParPiece: '',
    motifExtourne: motif.slice(0, 240),
    valideeParUid: actor.uid,
    valideeParNom: actor.nom,
    valideeLe: today,
    creeParUid: actor.uid,
    creeParNom: actor.nom,
    modifieParUid: actor.uid,
    modifieParNom: actor.nom,
  };

  batch.set(doc(db, 'entreprises', entrepriseId, 'ecritures_comptables', extId), {
    ...extRecord,
    createdAt: now,
    updatedAt: now,
  });

  batch.update(doc(db, 'entreprises', entrepriseId, 'ecritures_comptables', ecritureOrigine.id), {
    extourneeParId: extId,
    extourneeParPiece: extPiece,
    modifieParUid: actor.uid,
    modifieParNom: actor.nom,
    updatedAt: now,
  });

  ecritureOrigine.extourneeParId = extId;
  ecritureOrigine.extourneeParPiece = extPiece;
  context.ecritures.push(extRecord);
  return extRecord;
}

export function buildFactureDoubleEntryInput(params: {
  factureId: string;
  sens: 'Client' | 'Fournisseur';
  tiers: Tiers;
  numeroFacture: string;
  dateFacture: string;
  libelle: string;
  montantTTC: number;
  tauxTva?: number;
  compteImputation?: string;
  comptesMap: Map<string, CompteComptable>;
}): {
  journalCode: string;
  libelle: string;
  referenceExterne: string;
  lignes: LigneEcriturePartieDouble[];
  tauxTva: number;
  montantHT: number;
  montantTVA: number;
  compteImputation: string;
} {
  const { tiers, sens, numeroFacture, libelle, comptesMap } = params;
  const breakdown = resolveTvaFromTTC(params.montantTTC, params.tauxTva);

  if (sens === 'Client') {
    const compteTiers =
      tiers.compteClient && comptesMap.has(tiers.compteClient) ? tiers.compteClient : '411';
    const intituleTiers = comptesMap.get(compteTiers)?.intitule || `Client — ${tiers.nom}`;
    const defaultVente = COMPTES_IMPUTATION_VENTE[0];
    const compteProd =
      params.compteImputation && comptesMap.has(params.compteImputation)
        ? params.compteImputation
        : defaultVente.numero;
    const prodInfo = COMPTES_IMPUTATION_VENTE.find((c) => c.numero === compteProd);
    const intituleProd =
      comptesMap.get(compteProd)?.intitule || prodInfo?.intitule || defaultVente.intitule;
    const tvaCompte = prodInfo?.tvaCompte || '4432';
    const intituleTva =
      comptesMap.get(tvaCompte)?.intitule || 'État, TVA facturée sur prestations de services';

    const lignes: LigneEcriturePartieDouble[] = [
      {
        ordre: 1,
        compteNumero: compteTiers,
        compteIntitule: intituleTiers,
        tiersId: tiers.id,
        tiersNom: tiers.nom,
        libelle: `Facture client ${numeroFacture} — ${tiers.nom}`,
        debit: breakdown.montantTTC,
        credit: 0,
      },
      {
        ordre: 2,
        compteNumero: compteProd,
        compteIntitule: intituleProd,
        tiersId: tiers.id,
        tiersNom: tiers.nom,
        libelle: `${libelle} (HT)`,
        debit: 0,
        credit: breakdown.montantHT,
      },
    ];

    if (breakdown.montantTVA > 0) {
      lignes.push({
        ordre: 3,
        compteNumero: tvaCompte,
        compteIntitule: intituleTva,
        tiersId: tiers.id,
        tiersNom: tiers.nom,
        libelle: `TVA facturée ${breakdown.tauxTva} % — ${numeroFacture}`,
        debit: 0,
        credit: breakdown.montantTVA,
      });
    }

    return {
      journalCode: 'VTE',
      libelle: `Facture vente ${numeroFacture} — ${tiers.nom} (${libelle})`,
      referenceExterne: numeroFacture,
      lignes,
      tauxTva: breakdown.tauxTva,
      montantHT: breakdown.montantHT,
      montantTVA: breakdown.montantTVA,
      compteImputation: compteProd,
    };
  }

  // Facture Fournisseur
  const compteTiers =
    tiers.compteFournisseur && comptesMap.has(tiers.compteFournisseur)
      ? tiers.compteFournisseur
      : '401';
  const intituleTiers = comptesMap.get(compteTiers)?.intitule || `Fournisseur — ${tiers.nom}`;
  const defaultAchat = COMPTES_IMPUTATION_ACHAT[0];
  const compteCharge =
    params.compteImputation && comptesMap.has(params.compteImputation)
      ? params.compteImputation
      : defaultAchat.numero;
  const achatInfo = COMPTES_IMPUTATION_ACHAT.find((c) => c.numero === compteCharge);
  const intituleCharge =
    comptesMap.get(compteCharge)?.intitule || achatInfo?.intitule || defaultAchat.intitule;
  const tvaCompte = achatInfo?.tvaCompte || '4452';
  const intituleTva = comptesMap.get(tvaCompte)?.intitule || 'État, TVA récupérable sur achats';

  const lignes: LigneEcriturePartieDouble[] = [
    {
      ordre: 1,
      compteNumero: compteCharge,
      compteIntitule: intituleCharge,
      tiersId: tiers.id,
      tiersNom: tiers.nom,
      libelle: `${libelle} (HT)`,
      debit: breakdown.montantHT,
      credit: 0,
    },
  ];

  if (breakdown.montantTVA > 0) {
    lignes.push({
      ordre: 2,
      compteNumero: tvaCompte,
      compteIntitule: intituleTva,
      tiersId: tiers.id,
      tiersNom: tiers.nom,
      libelle: `TVA déductible ${breakdown.tauxTva} % — ${numeroFacture}`,
      debit: breakdown.montantTVA,
      credit: 0,
    });
  }

  lignes.push({
    ordre: lignes.length + 1,
    compteNumero: compteTiers,
    compteIntitule: intituleTiers,
    tiersId: tiers.id,
    tiersNom: tiers.nom,
    libelle: `Facture fournisseur ${numeroFacture} — ${tiers.nom}`,
    debit: 0,
    credit: breakdown.montantTTC,
  });

  return {
    journalCode: 'ACH',
    libelle: `Facture achat ${numeroFacture} — ${tiers.nom} (${libelle})`,
    referenceExterne: numeroFacture,
    lignes,
    tauxTva: breakdown.tauxTva,
    montantHT: breakdown.montantHT,
    montantTVA: breakdown.montantTVA,
    compteImputation: compteCharge,
  };
}

export function buildCaisseOrPaiementDoubleEntryInput(params: {
  type: 'Entrée' | 'Sortie';
  categorie: string;
  modePaiement: string;
  numeroPiece: string;
  libelle: string;
  montant: number;
  tauxTva?: number;
  tiers?: Tiers | null;
  compteContrepartie?: string;
  comptesMap: Map<string, CompteComptable>;
}): {
  journalCode: string;
  origine: OrigineEcriturePartieDouble;
  libelle: string;
  referenceExterne: string;
  lignes: LigneEcriturePartieDouble[];
  compteContrepartie: string;
} {
  const { type, categorie, modePaiement, numeroPiece, libelle, montant, tiers, comptesMap } = params;
  const amount = Math.max(0, Math.round(Number(montant) || 0));
  const treso = resolveTresorerieMapping(modePaiement);
  const tresoIntitule = comptesMap.get(treso.compteNumero)?.intitule || treso.compteIntitule;

  let cpNum = '';
  let cpIntitule = '';

  if (tiers) {
    if (type === 'Entrée') {
      cpNum = tiers.compteClient && comptesMap.has(tiers.compteClient) ? tiers.compteClient : '411';
      cpIntitule = comptesMap.get(cpNum)?.intitule || `Client — ${tiers.nom}`;
    } else {
      cpNum =
        tiers.compteFournisseur && comptesMap.has(tiers.compteFournisseur)
          ? tiers.compteFournisseur
          : '401';
      cpIntitule = comptesMap.get(cpNum)?.intitule || `Fournisseur — ${tiers.nom}`;
    }
  } else if (params.compteContrepartie && comptesMap.has(params.compteContrepartie)) {
    cpNum = params.compteContrepartie;
    cpIntitule = comptesMap.get(cpNum)!.intitule;
  } else {
    const mapped = CAISSE_CATEGORIE_COMPTES[categorie];
    const fallbackNum = mapped?.numero || (type === 'Entrée' ? '707' : '605');
    cpNum = comptesMap.has(fallbackNum) ? fallbackNum : type === 'Entrée' ? '707' : '605';
    cpIntitule = comptesMap.get(cpNum)?.intitule || mapped?.intitule || 'Compte de gestion courante';
  }

  const tiersId = tiers?.id || '';
  const tiersNom = tiers?.nom || '';

  // Ventilation TVA uniquement pour les ventes/achats comptants sans tiers (sinon règlement pur 411/401 sans double CA)
  const isVenteOuAchatDirect =
    !tiers && (cpNum.startsWith('70') || cpNum.startsWith('60') || cpNum.startsWith('61') || cpNum.startsWith('62'));
  const tvaInfo = isVenteOuAchatDirect ? resolveTvaFromTTC(amount, params.tauxTva) : { tauxTva: 0, montantHT: amount, montantTVA: 0, montantTTC: amount };

  let lignes: LigneEcriturePartieDouble[];
  if (type === 'Entrée') {
    if (tvaInfo.montantTVA > 0 && cpNum.startsWith('7')) {
      const prodInfo = COMPTES_IMPUTATION_VENTE.find((c) => c.numero === cpNum);
      const tvaCompte = prodInfo?.tvaCompte || (cpNum.startsWith('706') ? '4432' : '4431');
      const tvaIntitule =
        comptesMap.get(tvaCompte)?.intitule ||
        (tvaCompte === '4432'
          ? 'État, TVA facturée sur prestations de services'
          : 'État, TVA facturée sur ventes de biens (18 %)');
      lignes = [
        {
          ordre: 1,
          compteNumero: treso.compteNumero,
          compteIntitule: tresoIntitule,
          tiersId,
          tiersNom,
          libelle: `Encaissement TTC (${modePaiement}) — ${libelle}`,
          debit: tvaInfo.montantTTC,
          credit: 0,
        },
        {
          ordre: 2,
          compteNumero: cpNum,
          compteIntitule: cpIntitule,
          tiersId,
          tiersNom,
          libelle: `${libelle} (HT)`,
          debit: 0,
          credit: tvaInfo.montantHT,
        },
        {
          ordre: 3,
          compteNumero: tvaCompte,
          compteIntitule: tvaIntitule,
          tiersId,
          tiersNom,
          libelle: `TVA collectée ${tvaInfo.tauxTva} % — ${libelle}`,
          debit: 0,
          credit: tvaInfo.montantTVA,
        },
      ];
    } else {
      lignes = [
        {
          ordre: 1,
          compteNumero: treso.compteNumero,
          compteIntitule: tresoIntitule,
          tiersId,
          tiersNom,
          libelle: `Encaissement (${modePaiement}) — ${libelle}`,
          debit: amount,
          credit: 0,
        },
        {
          ordre: 2,
          compteNumero: cpNum,
          compteIntitule: cpIntitule,
          tiersId,
          tiersNom,
          libelle: tiers ? `Règlement client ${tiers.nom}` : libelle,
          debit: 0,
          credit: amount,
        },
      ];
    }
  } else if (tvaInfo.montantTVA > 0 && cpNum.startsWith('6')) {
    const achatInfo = COMPTES_IMPUTATION_ACHAT.find((c) => c.numero === cpNum);
    const tvaCompte = achatInfo?.tvaCompte || '4452';
    const tvaIntitule = comptesMap.get(tvaCompte)?.intitule || 'État, TVA récupérable sur achats';
    lignes = [
      {
        ordre: 1,
        compteNumero: cpNum,
        compteIntitule: cpIntitule,
        tiersId,
        tiersNom,
        libelle: `${libelle} (HT)`,
        debit: tvaInfo.montantHT,
        credit: 0,
      },
      {
        ordre: 2,
        compteNumero: tvaCompte,
        compteIntitule: tvaIntitule,
        tiersId,
        tiersNom,
        libelle: `TVA déductible ${tvaInfo.tauxTva} % — ${libelle}`,
        debit: tvaInfo.montantTVA,
        credit: 0,
      },
      {
        ordre: 3,
        compteNumero: treso.compteNumero,
        compteIntitule: tresoIntitule,
        tiersId,
        tiersNom,
        libelle: `Décaissement TTC (${modePaiement}) — ${libelle}`,
        debit: 0,
        credit: tvaInfo.montantTTC,
      },
    ];
  } else {
    lignes = [
      {
        ordre: 1,
        compteNumero: cpNum,
        compteIntitule: cpIntitule,
        tiersId,
        tiersNom,
        libelle: tiers ? `Règlement fournisseur ${tiers.nom}` : libelle,
        debit: amount,
        credit: 0,
      },
      {
        ordre: 2,
        compteNumero: treso.compteNumero,
        compteIntitule: tresoIntitule,
        tiersId,
        tiersNom,
        libelle: `Décaissement (${modePaiement}) — ${libelle}`,
        debit: 0,
        credit: amount,
      },
    ];
  }

  return {
    journalCode: treso.journalCode,
    origine: tiers ? 'PAIEMENT' : 'CAISSE',
    libelle: tiers ? `${type === 'Entrée' ? 'Encaissement' : 'Paiement'} ${tiers.nom} — ${libelle}` : libelle,
    referenceExterne: numeroPiece,
    lignes,
    compteContrepartie: cpNum,
  };
}

export function buildPaieValidationLignes(
  bulletins: BulletinPaie[],
  moisLabel: string,
  comptesMap: Map<string, CompteComptable>
): LigneEcriturePartieDouble[] {
  const totalBrut = bulletins.reduce((s, b) => s + b.salaireBrut, 0);
  const totalNet = bulletins.reduce((s, b) => s + b.netAPayer, 0);
  const totalCnssSal = bulletins.reduce((s, b) => s + b.cnssSalarie, 0);
  const totalCnssEmp = bulletins.reduce((s, b) => s + b.cnssEmployeur, 0);
  const totalIts = bulletins.reduce((s, b) => s + b.irpp, 0);
  const totalAutresRetenues = bulletins.reduce((s, b) => s + (b.autresRetenues || 0), 0);

  const label = (num: string, fallback: string) => comptesMap.get(num)?.intitule || fallback;

  const lignesPaie: LigneEcriturePartieDouble[] = [
    {
      ordre: 1,
      compteNumero: '661',
      compteIntitule: label('661', 'Rémunérations directes versées au personnel national'),
      tiersId: '',
      tiersNom: '',
      libelle: `Salaires bruts ${moisLabel} (${bulletins.length} salarié(s))`,
      debit: totalBrut,
      credit: 0,
    },
  ];
  if (totalCnssEmp > 0) {
    lignesPaie.push({
      ordre: lignesPaie.length + 1,
      compteNumero: '664',
      compteIntitule: label('664', 'Charges sociales'),
      tiersId: '',
      tiersNom: '',
      libelle: `Cotisations patronales CNSS — ${moisLabel}`,
      debit: totalCnssEmp,
      credit: 0,
    });
  }
  if (totalNet > 0) {
    lignesPaie.push({
      ordre: lignesPaie.length + 1,
      compteNumero: '422',
      compteIntitule: label('422', 'Personnel, rémunérations dues'),
      tiersId: '',
      tiersNom: 'Personnel salarié',
      libelle: `Salaires nets à payer — ${moisLabel}`,
      debit: 0,
      credit: totalNet,
    });
  }
  const totalCnss = totalCnssSal + totalCnssEmp;
  if (totalCnss > 0) {
    lignesPaie.push({
      ordre: lignesPaie.length + 1,
      compteNumero: '431',
      compteIntitule: label('431', 'Sécurité sociale'),
      tiersId: '',
      tiersNom: 'CNSS Congo',
      libelle: `Cotisations CNSS (salariale + patronale) — ${moisLabel}`,
      debit: 0,
      credit: totalCnss,
    });
  }
  if (totalIts > 0) {
    lignesPaie.push({
      ordre: lignesPaie.length + 1,
      compteNumero: '447',
      compteIntitule: label('447', 'État, impôts retenus à la source'),
      tiersId: '',
      tiersNom: 'Administration fiscale',
      libelle: `ITS retenu à la source — ${moisLabel}`,
      debit: 0,
      credit: totalIts,
    });
  }
  if (totalAutresRetenues > 0) {
    lignesPaie.push({
      ordre: lignesPaie.length + 1,
      compteNumero: '421',
      compteIntitule: label('421', 'Personnel, avances et acomptes'),
      tiersId: '',
      tiersNom: 'Personnel salarié',
      libelle: `Autres retenues sur salaires — ${moisLabel}`,
      debit: 0,
      credit: totalAutresRetenues,
    });
  }

  const sumD = lignesPaie.reduce((s, l) => s + l.debit, 0);
  const sumC = lignesPaie.reduce((s, l) => s + l.credit, 0);
  if (sumD !== sumC) {
    throw new Error(
      `Écart d’arrondi détecté sur les bulletins de ${moisLabel} (${formatFCFA(sumD)} ≠ ${formatFCFA(sumC)}). Vérifiez les retenues avant validation.`
    );
  }
  return lignesPaie;
}

export function buildPaiePaiementLignes(params: {
  totalNet: number;
  modePaiement: string;
  moisLabel: string;
  comptesMap: Map<string, CompteComptable>;
}): { journalCode: string; compteTresorerie: string; lignes: LigneEcriturePartieDouble[] } {
  const { totalNet, modePaiement, moisLabel, comptesMap } = params;
  const treso = resolveTresorerieMapping(modePaiement);
  const label = (num: string, fallback: string) => comptesMap.get(num)?.intitule || fallback;
  return {
    journalCode: treso.journalCode,
    compteTresorerie: treso.compteNumero,
    lignes: [
      {
        ordre: 1,
        compteNumero: '422',
        compteIntitule: label('422', 'Personnel, rémunérations dues'),
        tiersId: '',
        tiersNom: 'Personnel salarié',
        libelle: `Règlement nets à payer — ${moisLabel}`,
        debit: totalNet,
        credit: 0,
      },
      {
        ordre: 2,
        compteNumero: treso.compteNumero,
        compteIntitule: label(treso.compteNumero, treso.compteIntitule),
        tiersId: '',
        tiersNom: '',
        libelle: `Décaissement (${modePaiement}) salaires nets — ${moisLabel}`,
        debit: 0,
        credit: totalNet,
      },
    ],
  };
}

export function appendPaieValidationEntryToBatch(params: {
  batch: WriteBatch;
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  context: ComptaAutoContext;
  exercice: ExerciceComptable;
  mois: string;
  dateOperation: string;
  bulletins: BulletinPaie[];
}): { constatationId: string; numeroPiece: string } {
  const { batch, entrepriseId, actor, context, exercice, mois, dateOperation, bulletins } = params;
  const moisLabel = getMonthLabelFR(mois);
  const lignesPaie = buildPaieValidationLignes(bulletins, moisLabel, context.comptesMap);

  const constatation = appendAutoEcritureToBatch({
    batch,
    entrepriseId,
    actor,
    context,
    exercice,
    journalCode: 'PAIE',
    dateEcriture: dateOperation,
    libelle: `Validation paie ${moisLabel} — Constatation salaires et charges (661/664 → 421/431/447)`,
    referenceExterne: `PAIE-${mois}`,
    lignes: lignesPaie,
    origine: 'PAIE',
    sourceRefId: `paie_${mois}`,
  });

  return { constatationId: constatation.id, numeroPiece: constatation.numeroPiece };
}

export function appendPaiePaiementEntryToBatch(params: {
  batch: WriteBatch;
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  context: ComptaAutoContext;
  exercice: ExerciceComptable;
  mois: string;
  dateOperation: string;
  modePaiement: string;
  totalNet: number;
  totalCnss?: number;
  totalIts?: number;
  ecritureNetId: string;
  ecritureChgId?: string;
}): { paiementNetId: string; numeroPiece: string } {
  const {
    batch,
    entrepriseId,
    actor,
    context,
    exercice,
    mois,
    dateOperation,
    modePaiement,
    totalNet,
    totalCnss = 0,
    totalIts = 0,
  } = params;
  const moisLabel = getMonthLabelFR(mois);
  const label = (num: string, fallback: string) => context.comptesMap.get(num)?.intitule || fallback;
  const treso = resolveTresorerieMapping(modePaiement);

  let paiementNetId = '';
  let numeroPiece = '';

  if (totalNet > 0) {
    const paySpec = buildPaiePaiementLignes({
      totalNet,
      modePaiement,
      moisLabel,
      comptesMap: context.comptesMap,
    });
    const payEntry = appendAutoEcritureToBatch({
      batch,
      entrepriseId,
      actor,
      context,
      exercice,
      journalCode: paySpec.journalCode,
      dateEcriture: dateOperation,
      libelle: `Paiement salaires nets (${modePaiement}) — ${moisLabel}`,
      referenceExterne: `PAIE-${mois}-NET`,
      lignes: paySpec.lignes,
      origine: 'PAIE',
      sourceRefId: params.ecritureNetId,
    });
    paiementNetId = payEntry.id;
    numeroPiece = payEntry.numeroPiece;
  }

  const totalCharges = totalCnss + totalIts;
  if (totalCharges > 0 && params.ecritureChgId) {
    const lignesChg: LigneEcriturePartieDouble[] = [];
    if (totalCnss > 0) {
      lignesChg.push({
        ordre: 1,
        compteNumero: '431',
        compteIntitule: label('431', 'Sécurité sociale'),
        tiersId: '',
        tiersNom: 'CNSS Congo',
        libelle: `Versement CNSS — ${moisLabel}`,
        debit: totalCnss,
        credit: 0,
      });
    }
    if (totalIts > 0) {
      lignesChg.push({
        ordre: lignesChg.length + 1,
        compteNumero: '447',
        compteIntitule: label('447', 'État, impôts retenus à la source'),
        tiersId: '',
        tiersNom: 'Administration fiscale',
        libelle: `Reversement ITS — ${moisLabel}`,
        debit: totalIts,
        credit: 0,
      });
    }
    lignesChg.push({
      ordre: lignesChg.length + 1,
      compteNumero: treso.compteNumero,
      compteIntitule: label(treso.compteNumero, treso.compteIntitule),
      tiersId: '',
      tiersNom: '',
      libelle: `Décaissement (${modePaiement}) charges sociales & fiscales — ${moisLabel}`,
      debit: 0,
      credit: totalCharges,
    });

    appendAutoEcritureToBatch({
      batch,
      entrepriseId,
      actor,
      context,
      exercice,
      journalCode: treso.journalCode,
      dateEcriture: dateOperation,
      libelle: `Règlement CNSS & ITS (${modePaiement}) — ${moisLabel}`,
      referenceExterne: `PAIE-${mois}-SOC`,
      lignes: lignesChg,
      origine: 'PAIE',
      sourceRefId: params.ecritureChgId,
    });
  }

  return { paiementNetId, numeroPiece };
}

export function appendPaieDoubleEntriesToBatch(params: {
  batch: WriteBatch;
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  context: ComptaAutoContext;
  exercice: ExerciceComptable;
  mois: string;
  dateOperation: string;
  bulletins: BulletinPaie[];
  ecritureNetId: string;
  ecritureChgId: string;
  modePaiement?: string;
}): { constatationId: string } {
  const { constatationId } = appendPaieValidationEntryToBatch({
    batch: params.batch,
    entrepriseId: params.entrepriseId,
    actor: params.actor,
    context: params.context,
    exercice: params.exercice,
    mois: params.mois,
    dateOperation: params.dateOperation,
    bulletins: params.bulletins,
  });

  const totalNet = params.bulletins.reduce((s, b) => s + b.netAPayer, 0);
  const totalCnss = params.bulletins.reduce((s, b) => s + b.cnssSalarie + b.cnssEmployeur, 0);
  const totalIts = params.bulletins.reduce((s, b) => s + b.irpp, 0);

  appendPaiePaiementEntryToBatch({
    batch: params.batch,
    entrepriseId: params.entrepriseId,
    actor: params.actor,
    context: params.context,
    exercice: params.exercice,
    mois: params.mois,
    dateOperation: params.dateOperation,
    modePaiement: params.modePaiement || 'Virement',
    totalNet,
    totalCnss,
    totalIts,
    ecritureNetId: params.ecritureNetId,
    ecritureChgId: params.ecritureChgId,
  });

  return { constatationId };
}

export interface RattrapageComptaReport {
  facturesComptabilisees: number;
  paiementsCaisseComptabilises: number;
  paiesComptabilisees: number;
  ignoreesExerciceClosOuAbsent: number;
}

export async function rattraperEcrituresOperationsExistantes(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
}): Promise<RattrapageComptaReport> {
  const { entrepriseId, actor } = params;
  const context = await ensureComptaAutoContext(entrepriseId, actor);

  const [tiersSnap, facSnap, ecrCaisseSnap, paieSnap] = await Promise.all([
    getDocs(query(collection(db, 'entreprises', entrepriseId, 'tiers'), where('entrepriseId', '==', entrepriseId), limit(300))),
    getDocs(query(collection(db, 'entreprises', entrepriseId, 'factures_tiers'), where('entrepriseId', '==', entrepriseId), limit(500))),
    getDocs(query(collection(db, 'entreprises', entrepriseId, 'ecritures'), where('entrepriseId', '==', entrepriseId), limit(500))),
    getDocs(query(collection(db, 'entreprises', entrepriseId, 'paies'), where('entrepriseId', '==', entrepriseId), limit(500))),
  ]);

  const tiersById = new Map<string, Tiers>();
  tiersSnap.docs.forEach((d) => {
    const t = d.data() as Tiers;
    tiersById.set(t.id, t);
  });

  const postedRefs = new Set(
    context.ecritures
      .filter((e) => !e.estExtourne && !e.extourneeParId && e.sourceRefId)
      .map((e) => e.sourceRefId!)
  );

  const ops: Array<(batch: WriteBatch) => void> = [];
  let facturesComptabilisees = 0;
  let paiementsCaisseComptabilises = 0;
  let paiesComptabilisees = 0;
  let ignoreesExerciceClosOuAbsent = 0;

  // 1. Factures Tiers non encore comptabilisées en partie double
  for (const d of facSnap.docs) {
    const fac = d.data() as FactureTiers;
    if (postedRefs.has(fac.id)) continue;
    const tiers = tiersById.get(fac.tiersId);
    if (!tiers) continue;

    let ex: ExerciceComptable;
    try {
      ex = resolveOpenExerciceForDate(context.exercices, fac.dateFacture);
    } catch {
      ignoreesExerciceClosOuAbsent += 1;
      continue;
    }

    const input = buildFactureDoubleEntryInput({
      factureId: fac.id,
      sens: fac.sens,
      tiers,
      numeroFacture: fac.numeroFacture,
      dateFacture: fac.dateFacture,
      libelle: fac.libelle,
      montantTTC: fac.montantTTC,
      tauxTva: fac.tauxTva,
      compteImputation: fac.compteImputation,
      comptesMap: context.comptesMap,
    });

    postedRefs.add(fac.id);
    facturesComptabilisees += 1;
    ops.push((batch) => {
      const created = appendAutoEcritureToBatch({
        batch,
        entrepriseId,
        actor,
        context,
        exercice: ex,
        journalCode: input.journalCode,
        dateEcriture: fac.dateFacture,
        libelle: input.libelle,
        referenceExterne: input.referenceExterne,
        lignes: input.lignes,
        origine: 'FACTURE',
        sourceRefId: fac.id,
      });
      batch.update(doc(db, 'entreprises', entrepriseId, 'factures_tiers', fac.id), {
        ecritureComptaId: created.id,
        updatedAt: serverTimestamp(),
      });
    });
  }

  // 2. Paiements Tiers & Opérations de Caisse non liés à une paie
  for (const d of ecrCaisseSnap.docs) {
    const ecr = d.data() as EcritureComptable;
    if (ecr.paieMoisRef) continue; // traité au bloc Paie ci-dessous
    if (postedRefs.has(ecr.id)) continue;

    let ex: ExerciceComptable;
    try {
      ex = resolveOpenExerciceForDate(context.exercices, ecr.dateOperation);
    } catch {
      ignoreesExerciceClosOuAbsent += 1;
      continue;
    }

    const tiers = ecr.tiersId ? tiersById.get(ecr.tiersId) || null : null;
    const input = buildCaisseOrPaiementDoubleEntryInput({
      type: ecr.type,
      categorie: ecr.categorie,
      modePaiement: ecr.modePaiement,
      numeroPiece: ecr.numeroPiece,
      libelle: ecr.libelle,
      montant: ecr.montant,
      tiers,
      compteContrepartie: ecr.compteContrepartie,
      comptesMap: context.comptesMap,
    });

    postedRefs.add(ecr.id);
    paiementsCaisseComptabilises += 1;
    ops.push((batch) => {
      const created = appendAutoEcritureToBatch({
        batch,
        entrepriseId,
        actor,
        context,
        exercice: ex,
        journalCode: input.journalCode,
        dateEcriture: ecr.dateOperation,
        libelle: input.libelle,
        referenceExterne: input.referenceExterne,
        lignes: input.lignes,
        origine: input.origine,
        sourceRefId: ecr.id,
      });
      batch.update(doc(db, 'entreprises', entrepriseId, 'ecritures', ecr.id), {
        ecritureComptaId: created.id,
        updatedAt: serverTimestamp(),
      });
    });
  }

  // 3. Paies déjà comptabilisées par mois
  const paiesByMonth = new Map<string, BulletinPaie[]>();
  for (const d of paieSnap.docs) {
    const b = d.data() as BulletinPaie;
    if (!b.comptabilise) continue;
    const arr = paiesByMonth.get(b.mois) || [];
    arr.push(b);
    paiesByMonth.set(b.mois, arr);
  }

  for (const [mois, list] of paiesByMonth.entries()) {
    if (postedRefs.has(`paie_${mois}`)) continue;
    const dateOp = list[0]?.dateComptabilisation || `${mois}-28`;
    let ex: ExerciceComptable;
    try {
      ex = resolveOpenExerciceForDate(context.exercices, dateOp);
    } catch {
      ignoreesExerciceClosOuAbsent += 1;
      continue;
    }

    const netRefId =
      ecrCaisseSnap.docs.find(
        (d) => (d.data() as EcritureComptable).paieMoisRef === mois && (d.data() as EcritureComptable).numeroPiece.endsWith('-NET')
      )?.id || `paie_net_${mois}`;
    const chgRefId =
      ecrCaisseSnap.docs.find(
        (d) => (d.data() as EcritureComptable).paieMoisRef === mois && (d.data() as EcritureComptable).numeroPiece.endsWith('-SOC')
      )?.id || `paie_soc_${mois}`;

    postedRefs.add(`paie_${mois}`);
    paiesComptabilisees += 1;
    ops.push((batch) => {
      appendPaieDoubleEntriesToBatch({
        batch,
        entrepriseId,
        actor,
        context,
        exercice: ex,
        mois,
        dateOperation: dateOp,
        bulletins: list,
        ecritureNetId: netRefId,
        ecritureChgId: chgRefId,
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
        module: 'Comptabilité Partie Double',
        cibleId: entrepriseId,
        cibleLabel: 'Rattrapage automatique SYSCOHADA (Module 3)',
        details: `Factures: ${facturesComptabilisees} · Caisse/Paiements: ${paiementsCaisseComptabilises} · Paies: ${paiesComptabilisees}`,
      });
    });
    try {
      await commitOpsChunked(ops);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/ecritures_comptables`);
    }
  }

  return {
    facturesComptabilisees,
    paiementsCaisseComptabilises,
    paiesComptabilisees,
    ignoreesExerciceClosOuAbsent,
  };
}
